'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Clock, Loader2, Lock, Mail, RefreshCw, Sparkles } from 'lucide-react'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import {
  completeExecutionPhase,
  generateSessionExecutionPhases,
  getSessionExecutionPhases,
  type ExecutionPhaseItem,
  type ExecutionPlanResponse,
} from '@/lib/clarification-api'

export interface ExecutionPhasesPanelProps {
  sessionId: string
  userRole: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  initialPlan?: ExecutionPlanResponse | null
}

function phaseBadge(phase: ExecutionPhaseItem, currentOrder: number | null) {
  if (phase.status === 'completed') {
    return {
      label: 'Completed',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    }
  }
  if (currentOrder === phase.order) {
    return {
      label: 'Current active phase',
      badgeClass: 'border-indigo-300 bg-indigo-50 text-indigo-900',
    }
  }
  return {
    label: `Locked · Complete Phase ${phase.order - 1} first`,
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
  }
}

export function ExecutionPhasesPanel({
  sessionId,
  userRole,
  initialPlan = null,
}: ExecutionPhasesPanelProps) {
  const [plan, setPlan] = useState<ExecutionPlanResponse | null>(initialPlan)
  const [loading, setLoading] = useState(!initialPlan)
  const [error, setError] = useState('')
  const [busyPhaseId, setBusyPhaseId] = useState('')
  const [regenerating, setRegenerating] = useState(false)
  const [completionNotes, setCompletionNotes] = useState<Record<string, string>>({})
  const [statusMessage, setStatusMessage] = useState('')
  const [mutationStatus, setMutationStatus] = useState<MutationStatus>('idle')
  const [mutationMessage, setMutationMessage] = useState('')
  const [failedPhase, setFailedPhase] = useState<ExecutionPhaseItem | null>(null)

  const canCompletePhases = userRole === 'FREELANCER' || userRole === 'ADMIN'
  const canRegenerate = userRole === 'CLIENT' || userRole === 'ADMIN'

  useEffect(() => {
    if (initialPlan) {
      setPlan(initialPlan)
      setLoading(false)
      return
    }
    if (!sessionId) return
    let active = true
    setLoading(true)
    setError('')
    getSessionExecutionPhases(sessionId)
      .then((res) => {
        if (active) setPlan(res)
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Execution phases could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sessionId, initialPlan])

  async function handleCompletePhase(phase: ExecutionPhaseItem) {
    if (!plan || busyPhaseId) return
    setBusyPhaseId(phase.phase_id)
    setError('')
    setStatusMessage('')
    setFailedPhase(null)
    const note = completionNotes[phase.phase_id]?.trim() || undefined

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: `complete-phase:${sessionId}:${phase.phase_id}`,
      channel: `execution-phases:${sessionId}`,
      getSnapshot: () => plan,
      applyOptimistic: (snap) => {
        const nextPhase = snap.phases.find((item) => item.order === phase.order + 1)
        setPlan({
          ...snap,
          completed_count: Math.min(snap.total_count, snap.completed_count + 1),
          current_phase_order: nextPhase ? nextPhase.order : null,
          phases: snap.phases.map((item) =>
            item.phase_id === phase.phase_id
              ? { ...item, status: 'completed', completion_note: note ?? item.completion_note }
              : item,
          ),
        })
      },
      mutationFn: () =>
        completeExecutionPhase(sessionId, phase.phase_id, {
          completion_note: note ?? null,
        }),
      reconcile: (updated) => {
        setPlan(updated)
        setFailedPhase(null)
        const donePhase = updated.phases.find((item) => item.phase_id === phase.phase_id)
        const nextPhase = updated.phases.find((item) => item.order === phase.order + 1)
        const emailSummary = donePhase?.email_sent && donePhase.email_recipient
          ? `Confirmation email queued for ${donePhase.email_recipient}.`
          : donePhase?.email_recipient
            ? `Recorded completion for ${donePhase.email_recipient} (configure RESEND_API_KEY and RESEND_FROM_EMAIL to send external email).`
            : ''
        const nextSummary = nextPhase
          ? `Phase ${nextPhase.order} (${nextPhase.title}) is now unlocked.`
          : 'All execution phases are now completed.'
        setStatusMessage(
          `Phase ${phase.order} (${phase.title}) has been marked completed. ${nextSummary} ${emailSummary}`.trim(),
        )
      },
      rollback: (snap, cause) => {
        setPlan(snap)
        setFailedPhase(phase)
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not mark phase as completed. Your completion note has been preserved.',
        )
      },
      onStatusChange: (status, message) => {
        setMutationStatus(status)
        setMutationMessage(message ?? '')
      },
      messages: {
        pending: `Saving Phase ${phase.order} completion…`,
        saved: `Phase ${phase.order} synced`,
        failed: (cause) =>
          cause instanceof Error
            ? cause.message
            : 'Could not mark phase as completed. Retry when ready.',
      },
    })

    if (!outcome.skipped) {
      setBusyPhaseId('')
    }
  }

  async function handleRegenerate() {
    if (regenerating || !sessionId) return
    setRegenerating(true)
    setError('')
    setStatusMessage('')
    try {
      const updated = await generateSessionExecutionPhases(sessionId, { force_regenerate: true })
      setPlan(updated)
      setStatusMessage('Execution phases regenerated from the latest project brief.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not regenerate execution phases.')
    } finally {
      setRegenerating(false)
    }
  }

  const progressPct = plan && plan.total_count > 0
    ? Math.round((plan.completed_count / plan.total_count) * 100)
    : 0

  return (
    <section
      aria-labelledby="execution-phases-heading"
      className="glass-panel rounded-2xl border p-4 md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Project-specific execution roadmap
          </p>
          <h2 id="execution-phases-heading" className="mt-1 text-lg font-bold tracking-tight md:text-xl">
            Serial Delivery Phases
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Phases are tailored to this project brief and unlocked in sequence. Complete each phase before starting the next.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {plan && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
              {plan.completed_count} of {plan.total_count} completed ({progressPct}%)
            </span>
          )}
          {canRegenerate && plan && (
            <button
              type="button"
              disabled={regenerating || plan.completed_count > 0}
              onClick={() => void handleRegenerate()}
              title={plan.completed_count > 0 ? 'Phases cannot be regenerated after completion starts' : 'Regenerate project phases'}
              className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${regenerating ? 'animate-spin' : ''}`} aria-hidden="true" />
              {regenerating ? 'Generating…' : 'Regenerate phases'}
            </button>
          )}
        </div>
      </div>

      {plan && plan.total_count > 0 && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" aria-label={`Phase completion ${progressPct}%`}>
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-700 to-emerald-500 transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {mutationStatus !== 'idle' && (
        <div className="mt-3">
          <MutationFeedback
            status={mutationStatus}
            message={mutationMessage}
            onRetry={failedPhase ? () => void handleCompletePhase(failedPhase) : undefined}
          />
        </div>
      )}

      {statusMessage && (
        <p role="status" className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-950">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>{statusMessage}</span>
        </p>
      )}

      {error && mutationStatus !== 'failed' && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </p>
      )}

      {loading && !plan ? (
        <div role="status" className="mt-4 flex items-center gap-2 rounded-lg border bg-white/60 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
          Generating serial delivery phases from project requirements…
        </div>
      ) : plan && plan.phases.length > 0 ? (
        <ol className="mt-4 space-y-3">
          {plan.phases.map((phase) => {
            const badge = phaseBadge(phase, plan.current_phase_order)
            const isCurrent = phase.status !== 'completed' && plan.current_phase_order === phase.order
            const isLocked = phase.status !== 'completed' && !isCurrent
            const busy = busyPhaseId === phase.phase_id

            return (
              <li
                key={phase.phase_id}
                className={`rounded-xl border p-4 transition ${
                  phase.status === 'completed'
                    ? 'border-emerald-200 bg-emerald-50/35'
                    : isCurrent
                      ? 'border-indigo-300 bg-white shadow-sm ring-1 ring-indigo-200'
                      : 'border-slate-200 bg-slate-50/75 opacity-85'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                        phase.status === 'completed'
                          ? 'bg-emerald-700 text-white'
                          : isCurrent
                            ? 'bg-indigo-700 text-white'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {phase.order}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-slate-950">{phase.title}</h3>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Clock className="size-3" aria-hidden="true" />
                        Estimated duration: {phase.estimated_duration}
                      </p>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.badgeClass}`}>
                    {isLocked && <Lock className="size-3" aria-hidden="true" />}
                    {badge.label}
                  </span>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{phase.description}</p>

                {phase.deliverables.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
                    {phase.deliverables.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}

                {phase.status === 'completed' && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-emerald-200/70 pt-2.5 text-[11px] text-emerald-900">
                    <span>
                      Completed{phase.completed_by_name ? ` by ${phase.completed_by_name}` : ''}
                      {phase.completed_at ? ` on ${new Date(phase.completed_at).toLocaleDateString()}` : ''}
                    </span>
                    {phase.completion_note && (
                      <span className="rounded bg-white px-2 py-0.5 text-slate-700 border border-emerald-200">
                        Note: {phase.completion_note}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 border border-emerald-200 text-emerald-800">
                      <Mail className="size-3" aria-hidden="true" />
                      {phase.email_sent
                        ? `Email sent to ${phase.email_recipient}`
                        : phase.email_recipient
                          ? `Completion recorded (${phase.email_recipient})`
                          : 'Completion recorded'}
                    </span>
                  </div>
                )}

                {canCompletePhases && isCurrent && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                    <input
                      type="text"
                      disabled={busy}
                      value={completionNotes[phase.phase_id] ?? ''}
                      onChange={(event) =>
                        setCompletionNotes((prev) => ({
                          ...prev,
                          [phase.phase_id]: event.target.value,
                        }))
                      }
                      placeholder={`Optional notes for Phase ${phase.order}…`}
                      aria-label={`Completion notes for Phase ${phase.order}`}
                      className="min-w-[14rem] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCompletePhase(phase)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      )}
                      {busy ? 'Completing…' : `Mark Phase ${phase.order} as completed`}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      ) : plan ? (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
          Add project-specific requirements and deliverables to the brief, then regenerate the execution phases.
        </p>
      ) : null}
    </section>
  )
}
