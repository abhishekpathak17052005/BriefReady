'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Clock3, Loader2, ListChecks, RefreshCw, Star } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  completeImplementationPhase,
  generateImplementationPlan,
  getImplementationPlan,
  getImplementationPlanReview,
  getProjectAssignments,
  getSessionFeasibility,
  submitImplementationPlanReview,
  type ImplementationPhase,
  type ImplementationPlan,
  type FeasibilityReport,
  type ProjectMilestone,
  type ProjectReview,
} from '@/lib/clarification-api'

type ProjectPhaseTimelineProps = {
  sessionId: string
  role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  currentUserId?: string
  currentUserName?: string
}

export function ProjectPhaseTimeline({ sessionId, role, currentUserId, currentUserName }: ProjectPhaseTimelineProps) {
  const [plan, setPlan] = useState<ImplementationPlan | null>(null)
  const [feasibility, setFeasibility] = useState<FeasibilityReport | null>(null)
  const [review, setReview] = useState<ProjectReview | null>(null)
  const [freelancers, setFreelancers] = useState<Array<{ id: string; full_name: string }>>([])
  const [assignedCount, setAssignedCount] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [busyPhaseId, setBusyPhaseId] = useState('')
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)
  const [error, setError] = useState('')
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

  async function markComplete(phase: ImplementationPhase) {
    if (!plan || busyPhaseId || plan.status !== 'approved' || plan.is_stale || phase.id !== nextPhase?.id) return
    setBusyPhaseId(phase.id)
    setError('')
    setNotice('')
    try {
      const updated = await completeImplementationPhase(sessionId, phase.id, plan.version)
      setPlan(updated)
      setNotice(`“${phase.name}” is marked complete. The client was notified in project chat and by email.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The phase could not be marked complete.')
    } finally {
      setBusyPhaseId('')
    }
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
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-primary">Project delivery</p>
            <h2 id="project-phase-timeline-title" className="mt-0.5 text-lg font-bold">Timeline phases</h2>
            <p className="mt-1 text-sm text-muted-foreground">Follow each project phase and its completion status here.</p>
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
            <div className="rounded-xl border bg-white/75 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="text-sm font-semibold">{plan.summary}</p><p className="mt-1 text-xs text-muted-foreground">Version {plan.version} · {plan.status.replaceAll('_', ' ')}</p></div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">{completedCount} of {phases.length} complete</span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Project phase completion" aria-valuemin={0} aria-valuemax={phases.length} aria-valuenow={completedCount}>
                <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${phases.length ? (completedCount / phases.length) * 100 : 0}%` }} />
              </div>
              {plan.is_stale && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">This timeline is out of date and must be reviewed before phases can be marked complete.</p>}
            </div>

            <ol className="space-y-3" aria-label="Project delivery phases">
              {phases.map((phase, index) => {
                const isNext = phase.id === nextPhase?.id
                const completedBy = freelancers.find((person) => person.id === phase.completed_by)?.full_name
                  ?? (currentUserId && phase.completed_by === currentUserId ? 'you' : '')
                return (
                  <li key={phase.id} className="relative">
                    {index < phases.length - 1 && <span aria-hidden="true" className={`absolute left-[19px] top-10 h-[calc(100%+0.75rem)] w-px ${phase.completed_at ? 'bg-emerald-300' : 'bg-slate-200'}`} />}
                    <article className={`relative rounded-xl border p-3.5 md:p-4 ${phase.completed_at ? 'border-emerald-200 bg-emerald-50/35' : isNext ? 'border-primary/30 bg-white' : 'bg-white/70'}`}>
                      <div className="flex items-start gap-3">
                        <span className={`z-10 flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${phase.completed_at ? 'border-emerald-600 bg-emerald-600 text-white' : isNext ? 'border-primary bg-primary/5 text-primary' : 'border-slate-200 bg-white text-slate-500'}`}>
                          {phase.completed_at ? <CheckCircle2 className="size-5" aria-hidden="true" /> : String(phase.order).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{phase.name}</h3>{isNext && !phase.completed_at && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Next phase</span>}</div>
                            {phase.completed_at ? (
                              <span className="text-xs font-semibold text-emerald-800">{completedBy ? `Completed by ${completedBy}` : 'Completed'} · {new Date(phase.completed_at).toLocaleDateString()}</span>
                            ) : role === 'FREELANCER' && isNext && plan.status === 'approved' && !plan.is_stale ? (
                              <button type="button" disabled={busyPhaseId !== ''} onClick={() => void markComplete(phase)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60 sm:min-h-0">
                                {busyPhaseId === phase.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-3.5" aria-hidden="true" />}
                                {busyPhaseId === phase.id ? 'Saving…' : 'Mark complete'}
                              </button>
                            ) : (
                              <span className="text-xs font-medium text-muted-foreground">{plan.status === 'approved' ? 'Not started' : 'Awaiting plan approval'}</span>
                            )}
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{phase.objective}</p>
                          {phase.deliverables.length > 0 && <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-foreground/80">Deliverables:</span> {phase.deliverables.join(' · ')}</p>}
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
