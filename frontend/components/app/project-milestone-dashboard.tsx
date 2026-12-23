'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  PlayCircle,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import {
  approveMilestoneWork,
  createMilestoneChangeRequest,
  listSessionMilestones,
  openMilestoneDispute,
  requestMilestoneRevision,
  startMilestoneWork,
  submitMilestoneWork,
  type MilestoneExecutionItem,
} from '@/lib/clarification-api'

export function ProjectMilestoneDashboard() {
  const { sessionId = '' } = useParams<{ sessionId: string }>()
  const { user } = useAuth()
  const role = user?.role ?? 'CLIENT'

  const [milestones, setMilestones] = useState<MilestoneExecutionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [submitDesc, setSubmitDesc] = useState<Record<string, string>>({})
  const [submitLink, setSubmitLink] = useState<Record<string, string>>({})
  const [revisionReason, setRevisionReason] = useState<Record<string, string>>({})
  const [disputeMsId, setDisputeMsId] = useState('')
  const [disputeDesc, setDisputeDesc] = useState('')
  const [crMsId, setCrMsId] = useState('')
  const [crReason, setCrReason] = useState('')

  const load = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    setError('')
    try {
      setMilestones(await listSessionMilestones(sessionId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load milestones.')
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load])

  async function runAction(milestoneId: string, fn: () => Promise<unknown>, msg: string) {
    if (busyId) return
    setBusyId(milestoneId)
    setError('')
    setNotice('')
    try {
      await fn()
      setNotice(msg)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Milestone action failed.')
    } finally {
      setBusyId('')
    }
  }

  async function handleOpenDispute(e: FormEvent) {
    e.preventDefault()
    if (!disputeMsId || disputeDesc.trim().length < 10) return
    await runAction(
      disputeMsId,
      () =>
        openMilestoneDispute(disputeMsId, {
          category: 'DELIVERABLE_QUALITY',
          description: disputeDesc.trim(),
        }),
      'Dispute opened and payment release held for human review.',
    )
    setDisputeMsId('')
    setDisputeDesc('')
  }

  async function handleCreateCR(e: FormEvent) {
    e.preventDefault()
    if (!crMsId || crReason.trim().length < 5) return
    await runAction(
      crMsId,
      () =>
        createMilestoneChangeRequest(crMsId, {
          proposed_changes: { note: crReason.trim() },
          reason: crReason.trim(),
        }),
      'Change request submitted for collaborator approval.',
    )
    setCrMsId('')
    setCrReason('')
  }

  const totalAmount = milestones.reduce((acc, m) => acc + (Number(m.amount) || 0), 0)
  const completedCount = milestones.filter((m) => m.status === 'COMPLETED' || m.status === 'APPROVED').length
  const currency = milestones[0]?.currency || 'INR'

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <div className="flex items-center justify-between">
        <Link href={`/dashboard/project-progress/${encodeURIComponent(sessionId)}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Project Progress
        </Link>
      </div>

      <header className="rounded-2xl border border-primary/10 bg-card p-6 shadow-sm">
        <p className="text-xs font-semibold text-primary">Project milestone dashboard</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground">Execution Milestones &amp; Payment Schedule</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-xl border bg-muted p-3">
            <p className="text-muted-foreground">Milestones</p>
            <p className="mt-0.5 text-base font-bold">{completedCount} / {milestones.length} Done</p>
          </div>
          <div className="rounded-xl border bg-muted p-3">
            <p className="text-muted-foreground">Agreed Total</p>
            <p className="mt-0.5 text-base font-bold">{currency} {totalAmount.toLocaleString()}</p>
          </div>
          <div className="rounded-xl border bg-muted p-3">
            <p className="text-muted-foreground">Role</p>
            <p className="mt-0.5 text-base font-bold">{role}</p>
          </div>
          <div className="rounded-xl border bg-accent p-3">
            <p className="text-primary">Completion</p>
            <p className="mt-0.5 text-base font-bold text-accent-foreground">
              {milestones.length ? Math.round((completedCount / milestones.length) * 100) : 0}%
            </p>
          </div>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-destructive bg-destructive-soft px-4 py-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-success bg-success-soft px-4 py-3 text-sm text-success">{notice}</p>}

      {loading ? (
        <div className="flex items-center gap-2 rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading milestones...
        </div>
      ) : milestones.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          Execution milestones are initialized once the official Project Services Agreement is executed.
        </div>
      ) : (
        <ol className="space-y-4">
          {milestones.map((m) => (
            <li key={m.milestone_id} className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-accent-foreground">
                      Milestone {m.sequence}
                    </span>
                    <span className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                      Delivery: {m.status.replaceAll('_', ' ')}
                    </span>
                    <span className="rounded-full border border-info bg-info-soft px-2.5 py-0.5 text-[11px] font-semibold text-info">
                      Payment: {m.payment_status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <h2 className="mt-2 text-lg font-bold text-foreground">{m.title}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{m.description}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold text-foreground">{m.currency} {Number(m.amount).toLocaleString()}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {m.percentage}% · Due {m.due_date || 'Per schedule'} · Revisions {m.revision_count}/{m.revision_allowance}
                  </p>
                </div>
              </div>

              {m.acceptance_criteria.length > 0 && (
                <div className="rounded-xl border border-border bg-muted p-3 text-xs">
                  <p className="font-semibold text-foreground">Acceptance Criteria</p>
                  <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                    {m.acceptance_criteria.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                </div>
              )}

              {role === 'FREELANCER' && (m.status === 'READY_TO_START' || m.status === 'UPCOMING') && (
                <button
                  type="button"
                  disabled={busyId !== ''}
                  onClick={() => void runAction(m.milestone_id, () => startMilestoneWork(sessionId, m.milestone_id), `Started ${m.title}.`)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                >
                  <PlayCircle className="h-3.5 w-3.5" /> Start Milestone
                </button>
              )}

              {role === 'FREELANCER' && (m.status === 'IN_PROGRESS' || m.status === 'READY_TO_START' || m.status === 'REVISION_REQUESTED') && (
                <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <input
                    type="text"
                    value={submitDesc[m.milestone_id] ?? ''}
                    onChange={(e) => setSubmitDesc((p) => ({ ...p, [m.milestone_id]: e.target.value }))}
                    placeholder="Completion summary (min 5 chars)..."
                    className="min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="url"
                    value={submitLink[m.milestone_id] ?? ''}
                    onChange={(e) => setSubmitLink((p) => ({ ...p, [m.milestone_id]: e.target.value }))}
                    placeholder="Deliverable link (optional)"
                    className="w-52 rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId !== '' || (submitDesc[m.milestone_id] ?? '').trim().length < 5}
                    onClick={() =>
                      void runAction(
                        m.milestone_id,
                        () =>
                          submitMilestoneWork(sessionId, m.milestone_id, {
                            description: submitDesc[m.milestone_id].trim(),
                            links: submitLink[m.milestone_id]?.trim() ? [submitLink[m.milestone_id].trim()] : [],
                          }),
                        `Submitted deliverables for ${m.title}.`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" /> Submit Work
                  </button>
                </div>
              )}

              {role === 'CLIENT' && (m.status === 'SUBMITTED' || m.status === 'UNDER_REVIEW') && (
                <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                  <button
                    type="button"
                    disabled={busyId !== ''}
                    onClick={() => void runAction(m.milestone_id, () => approveMilestoneWork(sessionId, m.milestone_id), `Approved ${m.title}.`)}
                    className="inline-flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve Milestone
                  </button>
                  <input
                    type="text"
                    value={revisionReason[m.milestone_id] ?? ''}
                    onChange={(e) => setRevisionReason((p) => ({ ...p, [m.milestone_id]: e.target.value }))}
                    placeholder="Revision reason (min 5 chars)..."
                    className="min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId !== '' || (revisionReason[m.milestone_id] ?? '').trim().length < 5}
                    onClick={() =>
                      void runAction(
                        m.milestone_id,
                        () => requestMilestoneRevision(sessionId, m.milestone_id, revisionReason[m.milestone_id]),
                        `Revision requested for ${m.title}.`,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-destructive bg-card px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive-soft disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Request Revision
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 border-t pt-2 text-xs">
                <button type="button" onClick={() => setCrMsId(m.milestone_id)} className="text-primary hover:underline">
                  Propose Change Request
                </button>
                <button type="button" onClick={() => setDisputeMsId(m.milestone_id)} className="inline-flex items-center gap-1 text-destructive hover:underline">
                  <ShieldAlert className="h-3.5 w-3.5" /> Open Dispute
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {crMsId && (
        <form onSubmit={handleCreateCR} className="rounded-2xl border bg-card p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold">Propose Change Request for {crMsId}</h3>
          <textarea
            rows={2}
            value={crReason}
            onChange={(e) => setCrReason(e.target.value)}
            placeholder="Describe proposed milestone changes and reason..."
            className="w-full rounded-xl border px-3 py-2 text-xs"
            required
          />
          <div className="flex gap-2">
            <button type="submit" className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Submit Change Request</button>
            <button type="button" onClick={() => setCrMsId('')} className="rounded-xl border px-4 py-2 text-xs">Cancel</button>
          </div>
        </form>
      )}

      {disputeMsId && (
        <form onSubmit={handleOpenDispute} className="rounded-2xl border border-destructive bg-destructive-soft/40 p-5 shadow-sm space-y-3">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-destructive">
            <AlertTriangle className="h-4 w-4" /> Open Milestone Dispute ({disputeMsId})
          </h3>
          <textarea
            rows={3}
            value={disputeDesc}
            onChange={(e) => setDisputeDesc(e.target.value)}
            placeholder="Describe the dispute and supporting agreement clause (min 10 chars)..."
            className="w-full rounded-xl border bg-card px-3 py-2 text-xs"
            required
          />
          <div className="flex gap-2">
            <button type="submit" className="rounded-xl bg-destructive-soft px-4 py-2 text-xs font-semibold text-destructive">Open Dispute</button>
            <button type="button" onClick={() => setDisputeMsId('')} className="rounded-xl border bg-card px-4 py-2 text-xs">Cancel</button>
          </div>
        </form>
      )}
    </div>
  )
}
