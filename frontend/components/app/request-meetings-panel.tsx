'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, Check, Lock, PhoneCall, Plus, Video, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import {
  ApiRequestError,
  acceptRequestMeeting,
  cancelRequestMeeting,
  declineRequestMeeting,
  listRequestMeetings,
  relayMeetingSignal,
  scheduleRequestMeeting,
  type ProjectRequestMeeting,
} from '@/lib/clarification-api'

export function RequestMeetingsPanel({ requestId }: { requestId: string }) {
  const { user } = useAuth()
  const [meetings, setMeetings] = useState<ProjectRequestMeeting[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [scheduledStart, setScheduledStart] = useState('')
  const [durationMinutes, setDurationMinutes] = useState('30')
  const [agenda, setAgenda] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeSignalInfo, setActiveSignalInfo] = useState<string>('')

  const loadMeetings = useCallback(async () => {
    setError('')
    try {
      const res = await listRequestMeetings(requestId)
      setMeetings(res.items)
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Unable to load meetings.')
    } finally {
      setLoading(false)
    }
  }, [requestId])

  useEffect(() => {
    void loadMeetings()
  }, [loadMeetings])

  async function handleSchedule(e: FormEvent) {
    e.preventDefault()
    if (busy || !title.trim() || !scheduledStart) return
    setBusy(true)
    setError('')
    try {
      const iso = new Date(scheduledStart).toISOString()
      await scheduleRequestMeeting(requestId, {
        title: title.trim(),
        scheduled_start: iso,
        duration_minutes: Number(durationMinutes) || 30,
        agenda: agenda.trim() || null,
      })
      setShowForm(false)
      setTitle('')
      setScheduledStart('')
      setAgenda('')
      await loadMeetings()
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Unable to schedule meeting.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel(meetingId: string) {
    setError('')
    try {
      await cancelRequestMeeting(requestId, meetingId)
      await loadMeetings()
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Unable to cancel meeting.')
    }
  }

  async function handleStartEncryptedCall(meeting: ProjectRequestMeeting) {
    setError('')
    if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
      setActiveSignalInfo(`WebRTC is unavailable in this environment. Room token: ${meeting.room_token}`)
      return
    }
    try {
      const pc = new RTCPeerConnection()
      pc.createDataChannel('e2ee-check')
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await relayMeetingSignal(requestId, meeting.meeting_id, 'offer', offer.sdp || 'sdp-offer')
      pc.close()
      setActiveSignalInfo(
        `Peer-to-peer DTLS-SRTP offer signaled for "${meeting.title}". Room token: ${meeting.room_token}`,
      )
      await loadMeetings()
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Unable to initialize WebRTC signaling.')
    }
  }

  return (
    <section className="glass-panel rounded-2xl border p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Video className="size-4 text-brand" aria-hidden="true" />
            Private E2EE Meetings
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5 text-brand" aria-hidden="true" />
            BriefReady coordinates scheduling and peer signaling only. No server media access, recording, transcription, or AI analysis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((p) => !p)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-foreground"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Schedule Meeting
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 text-xs text-destructive">{error}</p> : null}
      {activeSignalInfo ? (
        <p role="status" className="mt-3 rounded-lg border border-success bg-success-soft p-3 text-xs text-success">
          {activeSignalInfo}
        </p>
      ) : null}

      {showForm && (
        <form onSubmit={handleSchedule} className="mt-4 grid gap-3 rounded-xl border bg-card/85 p-4 md:grid-cols-3">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Meeting title (e.g., Scope walkthrough)"
            className="h-9 rounded-lg border px-3 text-xs"
          />
          <input
            type="datetime-local"
            required
            value={scheduledStart}
            onChange={(e) => setScheduledStart(e.target.value)}
            className="h-9 rounded-lg border px-3 text-xs"
          />
          <select
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(e.target.value)}
            className="h-9 rounded-lg border bg-card px-3 text-xs"
          >
            <option value="15">15 minutes</option>
            <option value="30">30 minutes</option>
            <option value="45">45 minutes</option>
            <option value="60">60 minutes</option>
          </select>
          <input
            type="text"
            value={agenda}
            onChange={(e) => setAgenda(e.target.value)}
            placeholder="Optional agenda..."
            className="h-9 rounded-lg border px-3 text-xs md:col-span-2"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-brand px-3 text-xs font-semibold text-brand-foreground"
          >
            {busy ? 'Scheduling…' : 'Confirm Schedule'}
          </button>
        </form>
      )}

      <div className="mt-4 space-y-2.5">
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading scheduled meetings…</p>
        ) : meetings.length === 0 ? (
          <p className="text-xs text-muted-foreground">No meetings scheduled yet.</p>
        ) : (
          meetings.map((m) => (
            <div key={m.meeting_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/80 p-3.5 text-xs">
              <div>
                <p className="font-semibold text-foreground">{m.title}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <CalendarDays className="size-3" aria-hidden="true" />
                  {new Date(m.scheduled_start).toLocaleString()} · {m.duration_minutes} min · {m.status}
                </p>
                {m.agenda ? <p className="mt-1 text-[11px] text-muted-foreground">{m.agenda}</p> : null}
              </div>
              {(m.status === 'PROPOSED' || m.status === 'SCHEDULED' || m.status === 'RESCHEDULED') && (
                <div className="flex flex-wrap gap-2">
                  {(m.status === 'PROPOSED' || m.status === 'RESCHEDULED') && m.organizer_id !== user?.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => void acceptRequestMeeting(requestId, m.meeting_id).then(loadMeetings)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground"
                      >
                        <Check className="size-3" aria-hidden="true" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void declineRequestMeeting(requestId, m.meeting_id).then(loadMeetings)}
                        className="inline-flex items-center gap-1 rounded-lg border border-destructive bg-destructive-soft px-2.5 py-1.5 text-[11px] font-semibold text-destructive"
                      >
                        Decline
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleStartEncryptedCall(m)}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-semibold text-brand-foreground"
                  >
                    <PhoneCall className="size-3" aria-hidden="true" />
                    Signal P2P Call
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCancel(m.meeting_id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-destructive bg-destructive-soft px-2.5 py-1.5 text-[11px] font-semibold text-destructive"
                  >
                    <X className="size-3" aria-hidden="true" />
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  )
}
