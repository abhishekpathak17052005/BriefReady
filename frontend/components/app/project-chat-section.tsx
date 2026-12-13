'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Loader2, MessageSquare, Send, X } from 'lucide-react'
import { parseServerDate } from '@/lib/utils'
import {
  listProjectChatMessages,
  markProjectChatMessagesRead,
  sendProjectChatMessage,
  type ProjectChatMessage,
  type ProjectChatParticipant,
} from '@/lib/clarification-api'

function messageTime(value: string) {
  const date = parseServerDate(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

export function ProjectChatSection({
  sessionId,
  currentUserId,
  onClose,
}: {
  sessionId: string
  currentUserId: string
  onClose: () => void
}) {
  const [messages, setMessages] = useState<ProjectChatMessage[]>([])
  const [participants, setParticipants] = useState<ProjectChatParticipant[]>([])
  const [projectTitle, setProjectTitle] = useState('Project chat')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let firstLoad = true

    const refresh = async () => {
      try {
        const result = await listProjectChatMessages(sessionId)
        if (!active) return
        setMessages(result.items)
        setParticipants(result.participants)
        setProjectTitle(result.project_title)
        setError('')
        if (result.unread_count > 0) {
          await markProjectChatMessagesRead(sessionId)
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load project chat.')
      } finally {
        if (active && firstLoad) {
          firstLoad = false
          setLoading(false)
        }
      }
    }

    void refresh()
    const timer = window.setInterval(() => { void refresh() }, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [sessionId])

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [messages.length])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    setError('')
    try {
      const created = await sendProjectChatMessage(sessionId, content)
      setMessages((current) => [...current, created])
      setDraft('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Message could not be sent.')
    } finally {
      setSending(false)
    }
  }

  const participantNames = participants
    .filter((participant) => participant.id !== currentUserId)
    .map((participant) => `${participant.full_name} (${participant.role === 'CLIENT' ? 'Client' : participant.role === 'FREELANCER' ? 'Freelancer' : 'Admin'})`)
    .join(' · ')

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="approved-project-chat-heading" className="glass-panel flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-emerald-200 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><MessageSquare className="size-5" aria-hidden="true" /></span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-800">Project collaboration</p>
              <h2 id="approved-project-chat-heading" className="mt-0.5 text-base font-semibold text-foreground">{projectTitle}</h2>
              {participantNames && <p className="mt-0.5 text-xs text-muted-foreground">Chat with {participantNames}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">Cost approved</span>
            <button type="button" onClick={onClose} aria-label="Close project chat" className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-4" aria-hidden="true" /></button>
          </div>
        </header>

        <div ref={scrollRef} aria-live="polite" className="min-h-48 flex-1 space-y-3 overflow-y-auto bg-white/40 p-4">
          {loading ? (
            <p role="status" className="flex h-36 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading project chat…</p>
          ) : messages.length === 0 ? (
            <div className="flex min-h-36 flex-col items-center justify-center text-center">
              <MessageSquare className="size-6 text-emerald-700" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-foreground">Project chat is ready</p>
              <p className="mt-1 text-xs text-muted-foreground">Send a message to begin coordinating this project.</p>
            </div>
          ) : messages.map((item) => {
            const mine = item.sender_id === currentUserId
            return (
              <article key={item.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <p className="mb-1 text-[11px] text-muted-foreground">{mine ? 'You' : item.sender_name} · {item.sender_role === 'CLIENT' ? 'Client' : item.sender_role === 'FREELANCER' ? 'Freelancer' : item.sender_role} · {messageTime(item.created_at)}</p>
                <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-sm ${mine ? 'bg-primary text-primary-foreground' : 'border border-border/70 bg-white text-foreground'}`}>{item.content}</p>
              </article>
            )
          })}
        </div>

        {error && <p role="alert" className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}

        <form onSubmit={handleSend} className="flex shrink-0 items-end gap-2 border-t border-border/60 bg-white/60 p-3">
          <textarea
            rows={2}
            maxLength={2000}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
            aria-label="Project chat message"
            placeholder="Write a message… (Enter to send)"
            className="min-h-11 flex-1 resize-y rounded-lg border border-border/70 bg-white px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button type="submit" disabled={sending || !draft.trim()} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50">
            {sending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            Send
          </button>
        </form>
      </section>
    </div>
  )
}
