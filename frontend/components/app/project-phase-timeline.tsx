'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CalendarDays, CheckCircle2, Clock3, Loader2, ListChecks, PlayCircle, RefreshCw, RotateCcw, Send, Star } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  ApiRequestError,
  approvePhaseDeliverables,
  completeImplementationPhase,
  generateImplementationPlan,
  getImplementationPlan,
  getImplementationPlanReview,
  getProjectAssignments,
  getSessionFeasibility,
  requestPhaseRevision,
  startImplementationPhase,
  submitImplementationPlanReview,
  submitPhaseForReview,
  type ImplementationPhase,
  type ImplementationPlan,
  type FeasibilityReport,
  type PhaseExecutionStatus,
  type ProjectMilestone,
  type ProjectReview,
} from '@/lib/clarification-api'

type ProjectPhaseTimelineProps = {
  sessionId: string
  role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  currentUserId?: string
  currentUserName?: string
  onPhaseChange?: () => void
}

export function ProjectPhaseTimeline({ sessionId, role, currentUserId, currentUserName, onPhaseChange }: ProjectPhaseTimelineProps) {
  const [plan, setPlan] = useState<ImplementationPlan | null>(null)
  const [feasibility, setFeasibility] = useState<FeasibilityReport | null>(null)
  const [review, setReview] = useState<ProjectReview | null>(null)
  const [freelancers, setFreelancers] = useState<Array<{ id: string; full_name: string }>>([])
  const [assignedCount, setAssignedCount] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [busyPhaseId, setBusyPhaseId] = useState('')
  const [revisionPhaseId, setRevisionPhaseId] = useState('')
  const [revisionReason, setRevisionReason] = useState('')
  const [submissionNote, setSubmissionNote] = useState('')
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)
  const [error, setError] = useState('')
  const [phaseError, setPhaseError] = useState<{ phaseId: string; message: string } | null>(null)
  const [notice, setNotice] = useState('')

  const load = useCallback(async (quiet = false) => {
    if (!sessionId) return
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const [currentPlan, assignments] = await Promise.all([
        getImplementationPlan(sessionId),
        role === 'CLIENT' ? getProjectAssignments(sessionId) : Promise.resolve(null),
      ])
      setPlan(currentPlan)
      if (!currentPlan) {
        try {
          setFeasibility(await getSessionFeasibility(sessionId))
        } catch {
          setFeasibility(null)
        }
      } else {
        setFeasibility(null)
      }
      if (assignments) {
        setAssignedCount(assignments.assigned_freelancers.length)
        setFreelancers(assignments.assigned_freelancers.map(({ id, full_name }) => ({ id, full_name })))
      }
      const sortedPhases = [...(currentPlan?.phases ?? [])].sort((a, b) => a.order - b.order)
      const fullyDelivered = currentPlan?.status === 'approved'
        && sortedPhases.length > 0
        && sortedPhases.every((phase) => Boolean(phase.completed_at))
      if (fullyDelivered) {
        setReview(await getImplementationPlanReview(sessionId))
      } else {
        setReview(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project timeline could not be loaded.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [role, sessionId])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (!sessionId || (role !== 'CLIENT' && role !== 'FREELANCER')) return
    const timer = window.setInterval(() => { void load(true) }, 5000)
    return () => window.clearInterval(timer)
  }, [load, role, sessionId])

  const phases = useMemo(() => [...(plan?.phases ?? [])].sort((a, b) => a.order - b.order), [plan?.phases])
  const feasibilityMilestones = useMemo(
    () => [...(feasibility?.timeline_plan?.milestones ?? [])].sort((a, b) => a.order - b.order),
    [feasibility?.timeline_plan?.milestones],
  )
  const completedCount = phases.filter((phase) => Boolean(phase.completed_at)).length
  const nextPhase = phases.find((phase) => !phase.completed_at)
  const allComplete = phases.length > 0 && completedCount === phases.length
  const finalPhase = phases.length ? phases[phases.length - 1] : undefined
  const reviewTargetName = review?.freelancer_name
    ?? freelancers.find((person) => person.id === finalPhase?.completed_by)?.full_name
    ?? (role === 'FREELANCER' ? currentUserName : 'the assigned freelancer')
  const showPlan = Boolean(plan && (role !== 'CLIENT' || plan.visible_to_client))

  async function runPhaseAction(
    phase: ImplementationPhase,
    action: () => Promise<ImplementationPlan>,
    successMsg: string,
  ) {
    if (!plan || busyPhaseId) return
    setBusyPhaseId(phase.id)
    setPhaseError(null)
    setNotice('')
    try {
      const updated = await action()
      setPlan(updated)
      setRevisionPhaseId('')
      setRevisionReason('')
      setSubmissionNote('')
      setNotice(successMsg)
      onPhaseChange?.()
    } catch (cause) {
      const message = cause instanceof ApiRequestError && cause.status === 401
        ? 'Your session has ended. Sign in again, then return to this project.'
        : cause instanceof Error ? cause.message : 'Phase timeline update failed.'
      setPhaseError({ phaseId: phase.id, message })
    } finally {
      setBusyPhaseId('')
    }
  }

  async function markComplete(phase: ImplementationPhase) {
    if (!plan || busyPhaseId || plan.status !== 'approved' || plan.is_stale || phase.id !== nextPhase?.id) return
    await runPhaseAction(
      phase,
      () => completeImplementationPhase(sessionId, phase.id, plan.version),
      `“${phase.name}” is marked complete. The client was notified in project chat and by email.`,
    )
  }

  async function createPlan() {
    if (role !== 'CLIENT' || generating || assignedCount === 0) return
    setGenerating(true)
    setError('')
    setNotice('')
    try {
      const created = await generateImplementationPlan(sessionId)
      setPlan(created)
      setNotice('The phase plan is ready for the assigned freelancer to review.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The phase plan could not be created. Please retry.')
    } finally {
      setGenerating(false)
    }
  }

  async function submitRating() {
    if (!rating || submittingReview || review) return
    setSubmittingReview(true)
    setError('')
    setNotice('')
    try {
      const savedReview = await submitImplementationPlanReview(sessionId, { rating, comment: comment.trim() || undefined })
      setReview(savedReview)
      setNotice('Your project rating was saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The rating could not be saved.')
    } finally {
      setSubmittingReview(false)
    }
  }

  return (
    <section aria-labelledby="project-phase-timeline-title" className="glass-panel overflow-hidden rounded-2xl border">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 px-4 py-4 md:px-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ListChecks className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-primary">Project Execution Timeline</p>
            <h2 id="project-phase-timeline-title" className="mt-0.5 text-lg font-bold">
              {plan?.auto_generated_from_agreement ? 'Agreement-Driven Delivery Timeline' : 'Timeline phases'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {plan?.auto_generated_from_agreement
                ? 'Automatically generated from your signed Project Services Agreement.'
                : 'Follow each project phase and its completion status here.'}
            </p>
          </div>
        </div>
        <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan`} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-primary/20 bg-white/80 px-3.5 py-2 text-sm font-semibold text-primary hover:bg-primary/5">
          View full plan <span aria-hidden="true">→</span>
        </Link>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}

        {loading ? (
          <div role="status" className="flex items-center gap-2 rounded-xl border bg-white/60 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading project phases…</div>
        ) : !plan && feasibilityMilestones.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white/75 p-4">
              <div>
                <p className="font-semibold">Delivery milestones from the feasibility report</p>
                <p className="mt-1 text-sm text-muted-foreground">These milestones give the project a visible timeline. Completion tracking starts after the client creates the phase plan and both sides approve it.</p>
              </div>
              {role === 'CLIENT' && (assignedCount ?? 0) > 0 && (
                <button type="button" disabled={generating} onClick={() => void createPlan()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ListChecks className="size-4" aria-hidden="true" />}
                  {generating ? 'Creating phases…' : 'Create phase plan for review'}
                </button>
              )}
              {role === 'CLIENT' && assignedCount === 0 && <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground">Assign freelancer</Link>}
            </div>
            <ol aria-label="Feasibility delivery milestones" className="space-y-3">
              {feasibilityMilestones.map((milestone) => <FeasibilityMilestone key={milestone.id} milestone={milestone} />)}
            </ol>
            {role === 'FREELANCER' && <p className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-950">The client still needs to create the formal phase workflow. Once both sides approve it, you can mark each phase complete here.</p>}
          </>
        ) : !plan ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-white/50 p-4">
            <div>
              <p className="font-semibold">{role === 'FREELANCER' ? 'Waiting for the client’s phase plan' : 'Create the project delivery timeline'}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {role === 'CLIENT'
                  ? assignedCount === 0
                    ? 'Assign a freelancer first. They will review the AI drafted phases before you approve them.'
                    : 'Generate phases from the confirmed project scope. The assigned freelancer reviews them before they become the approved timeline.'
                  : 'The client must generate the phase plan first. It will appear here after it is shared for review.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {role === 'CLIENT' && assignedCount === 0 && (
                <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground">Assign freelancer</Link>
              )}
              {role === 'CLIENT' && (assignedCount ?? 0) > 0 && (
                <button type="button" disabled={generating} onClick={() => void createPlan()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ListChecks className="size-4" aria-hidden="true" />}
                  {generating ? 'Creating phases…' : 'Generate phase plan'}
                </button>
              )}
              <button type="button" disabled={refreshing} onClick={() => void load(true)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-60"><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button>
            </div>
          </div>
        ) : !showPlan ? (
          <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-sky-950">
            <Clock3 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div><p className="font-semibold">The phase plan is being reviewed</p><p className="mt-1 text-sm text-sky-900/80">The freelancer’s approved version will appear here after it is shared with the client.</p></div>
          </div>
        ) : (
          <>
            <div className="rounded-xl border bg-white/75 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{plan.summary}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Version {plan.version} · {plan.status.replaceAll('_', ' ')}
                    {plan.total_duration ? ` · Total duration: ${plan.total_duration}` : ''}
                  </p>
                </div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
                  {completedCount} of {phases.length} complete
                </span>
              </div>
              {(plan.planned_start_date || plan.planned_completion_date) && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  {plan.planned_start_date && (
                    <span className="inline-flex items-center gap-1 rounded-md border bg-white px-2.5 py-1">
                      <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                      Start: <strong className="text-foreground">{plan.planned_start_date}</strong>
                    </span>
                  )}
                  {plan.planned_completion_date && (
                    <span className="inline-flex items-center gap-1 rounded-md border bg-white px-2.5 py-1">
                      <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                      {plan.schedule_is_draft ? 'Estimated finish:' : 'Agreed completion:'}{' '}
                      <strong className="text-foreground">{plan.planned_completion_date}</strong>
                    </span>
                  )}
                </div>
              )}
              <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Project phase completion" aria-valuemin={0} aria-valuemax={phases.length} aria-valuenow={completedCount}>
                <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${phases.length ? (completedCount / phases.length) * 100 : 0}%` }} />
              </div>
              {plan.schedule_conflict_warning && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{plan.schedule_conflict_warning}</span>
                </p>
              )}
              {plan.is_stale && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">This timeline is out of date and must be reviewed before phases can be marked complete.</p>}
            </div>

            <ol className="space-y-3" aria-label="Project delivery phases">
              {phases.map((phase, index) => {
                const phaseStatus: PhaseExecutionStatus = phase.status ?? (phase.completed_at ? 'COMPLETED' : 'UPCOMING')
                const isNext = phase.id === nextPhase?.id
                const earlierComplete = phases
                  .filter((p) => p.order < phase.order)
                  .every((p) => p.status === 'COMPLETED' || Boolean(p.completed_at))
                const completedBy = freelancers.find((person) => person.id === phase.completed_by)?.full_name
                  ?? (currentUserId && phase.completed_by === currentUserId ? 'you' : '')
                const badgeStyle =
                  phaseStatus === 'COMPLETED'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : phaseStatus === 'SUBMITTED_FOR_REVIEW'
                      ? 'border-sky-200 bg-sky-50 text-sky-900'
                      : phaseStatus === 'REVISION_REQUIRED'
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : phaseStatus === 'IN_PROGRESS'
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600'

                return (
                  <li key={phase.id} className="relative">
                    {index < phases.length - 1 && <span aria-hidden="true" className={`absolute left-[19px] top-10 h-[calc(100%+0.75rem)] w-px ${phase.completed_at ? 'bg-emerald-300' : 'bg-slate-200'}`} />}
                    <article className={`relative rounded-xl border p-3.5 md:p-4 ${phaseStatus === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50/35' : phaseStatus === 'IN_PROGRESS' || isNext ? 'border-primary/30 bg-white' : 'bg-white/70'}`}>
                      <div className="flex items-start gap-3">
                        <span className={`z-10 flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${phaseStatus === 'COMPLETED' ? 'border-emerald-600 bg-emerald-600 text-white' : phaseStatus === 'IN_PROGRESS' || isNext ? 'border-primary bg-primary/5 text-primary' : 'border-slate-200 bg-white text-slate-500'}`}>
                          {phaseStatus === 'COMPLETED' ? <CheckCircle2 className="size-5" aria-hidden="true" /> : String(phase.order).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold">{phase.name}</h3>
                              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeStyle}`}>
                                {phaseStatus.replaceAll('_', ' ')}
                              </span>
                              {phase.duration_value ? (
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                  {phase.duration_value} {phase.duration_unit || 'days'}
                                </span>
                              ) : null}
                            </div>
                            {(phase.start_date || phase.end_date) && (
                              <span className="text-xs text-muted-foreground">
                                {phase.start_date} → {phase.end_date}
                              </span>
                            )}
                          </div>

                          <p className="text-sm leading-relaxed text-muted-foreground">{phase.objective}</p>

                          {phase.tasks.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground/80">Tasks:</span> {phase.tasks.join(' · ')}
                            </p>
                          )}
                          {phase.deliverables.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground/80">Deliverables:</span> {phase.deliverables.join(' · ')}
                            </p>
                          )}
                          {phase.acceptance_criteria.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground/80">Acceptance criteria:</span> {phase.acceptance_criteria.join(' · ')}
                            </p>
                          )}
                          {phase.depends_on.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground/80">Dependencies:</span> {phase.depends_on.join(', ')}
                            </p>
                          )}
                          {phase.revision_reason && phaseStatus === 'REVISION_REQUIRED' && (
                            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                              <strong>Revision requested:</strong> {phase.revision_reason}
                            </p>
                          )}
                          {phase.submission_note && phaseStatus === 'SUBMITTED_FOR_REVIEW' && (
                            <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                              <strong>Submission note:</strong> {phase.submission_note}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {phaseStatus === 'COMPLETED' ? (
                              <span className="text-xs font-semibold text-emerald-800">
                                {completedBy ? `Completed by ${completedBy}` : 'Completed'}
                                {phase.completed_at ? ` · ${new Date(phase.completed_at).toLocaleDateString()}` : ''}
                              </span>
                            ) : plan.status === 'approved' && !plan.is_stale ? (
                              <>
                                {role === 'FREELANCER' && (phaseStatus === 'UPCOMING' || phaseStatus === 'REVISION_REQUIRED') && earlierComplete && (
                                  <button
                                    type="button"
                                    disabled={busyPhaseId !== ''}
                                    onClick={() =>
                                      void runPhaseAction(
                                        phase,
                                        () => startImplementationPhase(sessionId, phase.id, plan.version),
                                        `Started ${phase.name}.`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-white px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-60"
                                  >
                                    <PlayCircle className="size-3.5" aria-hidden="true" />
                                    Start Phase
                                  </button>
                                )}
                                {role === 'FREELANCER' && (phaseStatus === 'IN_PROGRESS' || phaseStatus === 'REVISION_REQUIRED') && earlierComplete && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <input
                                      type="text"
                                      value={submissionNote}
                                      maxLength={1000}
                                      onChange={(e) => setSubmissionNote(e.target.value)}
                                      placeholder="Optional delivery note..."
                                      className="rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={busyPhaseId !== ''}
                                      onClick={() =>
                                        void runPhaseAction(
                                          phase,
                                          () => submitPhaseForReview(sessionId, phase.id, plan.version, submissionNote),
                                          `Submitted ${phase.name} for client review.`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                                    >
                                      {busyPhaseId === phase.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Send className="size-3.5" aria-hidden="true" />}
                                      Submit for Review
                                    </button>
                                  </div>
                                )}
                                {role === 'CLIENT' && phaseStatus === 'SUBMITTED_FOR_REVIEW' && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={busyPhaseId !== ''}
                                      onClick={() =>
                                        void runPhaseAction(
                                          phase,
                                          () => approvePhaseDeliverables(sessionId, phase.id, plan.version),
                                          `Approved deliverables for ${phase.name}.`,
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                                    >
                                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                      Approve Deliverables
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyPhaseId !== ''}
                                      onClick={() => setRevisionPhaseId(revisionPhaseId === phase.id ? '' : phase.id)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                    >
                                      <RotateCcw className="size-3.5" aria-hidden="true" />
                                      Request Revision
                                    </button>
                                  </div>
                                )}
                                {role === 'FREELANCER' && isNext && !plan.auto_generated_from_agreement && phaseStatus === 'UPCOMING' && (
                                  <button type="button" disabled={busyPhaseId !== ''} onClick={() => void markComplete(phase)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-slate-50 disabled:opacity-60">
                                    Mark complete
                                  </button>
                                )}
                              </>
                            ) : (
                              <span className="text-xs font-medium text-muted-foreground">Awaiting plan approval</span>
                            )}
                          </div>

                          {phaseError?.phaseId === phase.id && (
                            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{phaseError.message}</p>
                          )}

                          {role === 'CLIENT' && revisionPhaseId === phase.id && (
                            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50/50 p-2.5">
                              <input
                                type="text"
                                value={revisionReason}
                                onChange={(e) => setRevisionReason(e.target.value)}
                                placeholder="Describe what needs revision (min 5 chars)..."
                                className="min-w-[220px] flex-1 rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busyPhaseId !== '' || revisionReason.trim().length < 5}
                                onClick={() =>
                                  void runPhaseAction(
                                    phase,
                                    () => requestPhaseRevision(sessionId, phase.id, plan.version, revisionReason),
                                    `Revision requested for ${phase.name}.`,
                                  )
                                }
                                className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                              >
                                Send Revision Request
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  </li>
                )
              })}
            </ol>

            {plan.status !== 'approved' && <p className="rounded-lg border bg-slate-50 px-3 py-2 text-xs text-muted-foreground">Phase completion becomes available after both the freelancer and client approve the plan.</p>}

            {allComplete && plan.status === 'approved' && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <div className="flex items-start gap-3"><Star className="mt-0.5 size-5 shrink-0 text-amber-500" aria-hidden="true" /><div><h3 className="font-semibold">Project delivery complete</h3><p className="mt-1 text-sm text-muted-foreground">{review ? `Rating for ${review.freelancer_name}` : `Rate ${reviewTargetName}`}</p></div></div>
                {review ? (
                  <div className="mt-3 rounded-lg border bg-white/80 p-3"><div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < review.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" />)}<span className="ml-1 text-sm font-semibold">{review.rating}/5</span></div>{review.comment && <p className="mt-2 text-sm text-muted-foreground">{review.comment}</p>}</div>
                ) : role === 'CLIENT' ? (
                  <div className="mt-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-y-1" role="radiogroup" aria-label="Rate the freelancer from 1 to 5 stars">
                      {Array.from({ length: 5 }, (_, index) => { const value = index + 1; return <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value === 1 ? '' : 's'}`} onClick={() => setRating(value)} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-amber-100"><Star className={`size-6 ${value <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" /></button> })}
                      <span className="w-full text-xs text-muted-foreground sm:ml-2 sm:w-auto">{rating ? `${rating}/5` : 'Choose a rating'}</span>
                    </div>
                    <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} rows={2} disabled={submittingReview} aria-label="Optional project review" placeholder="Add a comment (optional)" className="w-full resize-y rounded-lg border bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    <button type="button" disabled={!rating || submittingReview} onClick={() => void submitRating()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{submittingReview && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}Submit rating</button>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">The client can now rate the completed project.</p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function FeasibilityMilestone({ milestone }: { milestone: ProjectMilestone }) {
  return (
    <li className="rounded-xl border bg-white/75 p-3.5 md:p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-sm font-bold text-primary">{String(milestone.order).padStart(2, '0')}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{milestone.name}</h3>
            <span className="rounded-full border bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">Pending phase approval</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{milestone.description}</p>
          <p className="mt-2 text-xs text-muted-foreground">Estimated {milestone.duration_weeks_min}–{milestone.duration_weeks_max} weeks</p>
          {milestone.deliverables.length > 0 && <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-foreground/80">Deliverables:</span> {milestone.deliverables.join(' · ')}</p>}
        </div>
      </div>
    </li>
  )
}
