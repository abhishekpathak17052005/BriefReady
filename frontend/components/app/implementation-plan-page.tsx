'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  Sparkles,
  Send,
  Star,
} from 'lucide-react'
import { Link } from '@/components/navigation/link'
import { useAuth } from '@/components/auth/auth-provider'
import {
  approveImplementationPlan,
  completeImplementationPhase,
  generateImplementationPlan,
  getClarificationSession,
  getImplementationPlan,
  getImplementationPlanReview,
  getProjectAssignments,
  requestImplementationPlanAdjustment,
  submitImplementationPlanReview,
  type ClarificationSession,
  type ImplementationPhase,
  type ImplementationPlan,
  type ProjectReview,
} from '@/lib/clarification-api'

function phaseDependencyNames(phase: ImplementationPhase, phases: ImplementationPhase[]) {
  const names = new Map(phases.map((item) => [item.id, item.name]))
  return phase.depends_on.map((id) => names.get(id) ?? id)
}

function PhaseCard({
  phase,
  phases,
  canComplete,
  completionBusy,
  completedByName,
  onComplete,
}: {
  phase: ImplementationPhase
  phases: ImplementationPhase[]
  canComplete: boolean
  completionBusy: boolean
  completedByName?: string
  onComplete: () => void
}) {
  const dependencies = phaseDependencyNames(phase, phases)
  return (
    <article className="glass-panel rounded-2xl border p-4 md:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
          {phase.order}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-foreground">{phase.name}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{phase.objective}</p>
              {dependencies.length > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Depends on: {dependencies.join(', ')}
                </p>
              )}
            </div>
            {phase.completed_at ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                {completedByName ? `Completed by ${completedByName}` : 'Completed'}
              </span>
            ) : canComplete ? (
              <button type="button" disabled={completionBusy} onClick={onComplete} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-60">
                {completionBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-3.5" aria-hidden="true" />}
                {completionBusy ? 'Saving completion…' : 'Mark phase complete'}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="mt-4 grid gap-4 border-t border-border/60 pt-4 md:grid-cols-3">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Tasks</h4>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            {phase.tasks.map((task) => <li key={task}>• {task}</li>)}
          </ul>
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Deliverables</h4>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            {phase.deliverables.map((item) => <li key={item}>• {item}</li>)}
          </ul>
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Acceptance checks</h4>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            {phase.acceptance_criteria.map((item) => <li key={item}>• {item}</li>)}
          </ul>
        </div>
      </div>
      <p className="mt-3 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
        Grounded in confirmed requirements: {phase.related_requirement_ids.join(', ')}
      </p>
    </article>
  )
}

export default function ImplementationPlanPage() {
  const { user } = useAuth()
  const { sessionId = '' } = useParams()
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [plan, setPlan] = useState<ImplementationPlan | null>(null)
  const [assignedCount, setAssignedCount] = useState<number | null>(null)
  const [assignedFreelancers, setAssignedFreelancers] = useState<Array<{ id: string; full_name: string }>>([])
  const [projectReview, setProjectReview] = useState<ProjectReview | null>(null)
  const [loading, setLoading] = useState(true)
  const [action, setAction] = useState<'generate' | 'adjust' | 'approve' | null>(null)
  const [completionBusyId, setCompletionBusyId] = useState('')
  const [rating, setRating] = useState(0)
  const [reviewComment, setReviewComment] = useState('')
  const [submittingRating, setSubmittingRating] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    setError('')
    try {
      const [loadedSession, loadedPlan] = await Promise.all([
        getClarificationSession(sessionId),
        getImplementationPlan(sessionId),
      ])
      setSession(loadedSession)
      setPlan(loadedPlan)
      const phasesComplete = Boolean(loadedPlan?.phases.length && loadedPlan.phases.every((phase) => phase.completed_at))
      if (loadedPlan?.status === 'approved' && phasesComplete) {
        setProjectReview(await getImplementationPlanReview(sessionId))
      } else {
        setProjectReview(null)
      }
      if (user?.role === 'CLIENT') {
        const assignments = await getProjectAssignments(sessionId)
        setAssignedCount(assignments.assigned_freelancers.length)
        setAssignedFreelancers(assignments.assigned_freelancers.map(({ id, full_name }) => ({ id, full_name })))
      } else {
        setAssignedCount(null)
        setAssignedFreelancers([])
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The implementation plan could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [sessionId, user?.role])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if ((user?.role !== 'CLIENT' && user?.role !== 'FREELANCER') || !sessionId) return
    let active = true
    const refreshDelivery = async () => {
      try {
        const latest = await getImplementationPlan(sessionId)
        if (!active) return
        setPlan(latest)
        if (latest?.status === 'approved' && latest.phases.length && latest.phases.every((phase) => phase.completed_at)) {
          const review = await getImplementationPlanReview(sessionId)
          if (active) setProjectReview(review)
        }
      } catch {
        // The initial page load remains authoritative; the next poll can recover transient failures.
      }
    }
    const timer = window.setInterval(() => { void refreshDelivery() }, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [sessionId, user?.role])

  async function perform(actionType: 'generate' | 'adjust' | 'approve') {
    if (action) return
    if (actionType === 'adjust' && (!plan || feedback.trim().length < 10)) return
    if (actionType === 'approve' && !window.confirm(
      user?.role === 'FREELANCER'
        ? 'Approve this exact phase-plan version and send it to the client?'
        : 'Approve this exact phase-plan version for the project?',
    )) return

    setAction(actionType)
    setError('')
    setNotice('')
    try {
      const updated = actionType === 'generate'
        ? await generateImplementationPlan(sessionId)
        : actionType === 'adjust'
          ? await requestImplementationPlanAdjustment(sessionId, {
              expected_version: plan!.version,
              feedback: feedback.trim(),
            })
          : await approveImplementationPlan(sessionId, { expected_version: plan!.version })
      setPlan(updated)
      if (actionType === 'adjust') setFeedback('')
      setNotice(
        actionType === 'generate'
          ? 'AI phases are ready for the assigned freelancer to review.'
          : actionType === 'adjust'
            ? 'A revised AI phase plan was created as a new version and is awaiting freelancer review.'
            : user?.role === 'FREELANCER'
              ? 'Your approval was recorded. This version is now with the client for review.'
              : 'The implementation plan is approved for this project.',
      )
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action could not be completed. Please retry.')
    } finally {
      setAction(null)
    }
  }

  async function completePhase(phase: ImplementationPhase) {
    if (!plan || completionBusyId) return
    setCompletionBusyId(phase.id)
    setError('')
    setNotice('')
    try {
      const updated = await completeImplementationPhase(sessionId, phase.id, plan.version)
      setPlan(updated)
      setNotice(`Phase ${phase.order} was marked complete. A project chat update was recorded and the client email notification was queued.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The phase could not be marked complete. Please retry.')
    } finally {
      setCompletionBusyId('')
    }
  }

  async function submitRating() {
    if (!plan || !rating || submittingRating || projectReview) return
    setSubmittingRating(true)
    setError('')
    setNotice('')
    try {
      const review = await submitImplementationPlanReview(sessionId, {
        rating,
        comment: reviewComment.trim() || undefined,
      })
      setProjectReview(review)
      setNotice('Your project rating was saved and shared with the freelancer.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your project rating could not be saved. Please retry.')
    } finally {
      setSubmittingRating(false)
    }
  }

  const canGenerate = user?.role === 'CLIENT' && (!plan || plan.is_stale)
  const canFreelancerReview = user?.role === 'FREELANCER' && plan?.status === 'freelancer_review' && !plan.is_stale
  const canClientReview = user?.role === 'CLIENT' && plan?.status === 'client_review' && !plan.is_stale
  const allPhasesComplete = Boolean(plan?.phases.length && plan.phases.every((phase) => phase.completed_at))
  const nextIncompletePhaseId = plan?.phases.find((phase) => !phase.completed_at)?.id
  const finalPhase = plan?.phases.reduce<ImplementationPhase | null>(
    (latest, phase) => !latest || phase.order > latest.order ? phase : latest,
    null,
  ) ?? null
  const reviewTargetName = projectReview?.freelancer_name
    ?? assignedFreelancers.find((freelancer) => freelancer.id === finalPhase?.completed_by)?.full_name
    ?? (user?.role === 'FREELANCER' ? user.full_name : 'the assigned freelancer')

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Link
        href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}`}
        className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to project
      </Link>

      <header className="glass-panel rounded-2xl border p-5 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Project delivery plan</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight md:text-3xl">Implementation phases</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {session?.original_request || 'AI proposes an ordered delivery plan from confirmed project scope.'}
            </p>
          </div>
          {plan && (
            <span className="rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary">
              Version {plan.version} · {plan.status.replaceAll('_', ' ')}
            </span>
          )}
        </div>
        <div className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
          <p>1 · AI drafts scope-linked phases</p>
          <p>2 · Assigned freelancer reviews or requests an AI revision</p>
          <p>3 · Client approves the freelancer-reviewed version</p>
        </div>
      </header>

      {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}

      {loading ? (
        <section role="status" className="glass-panel flex items-center justify-center gap-3 rounded-2xl border p-10 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" /> Loading the current plan…
        </section>
      ) : !plan ? (
        <section className="glass-panel flex flex-col items-start gap-4 rounded-2xl border p-5 md:p-7">
          <div className="flex items-center gap-2 text-primary"><Sparkles className="size-5" aria-hidden="true" /><h2 className="font-semibold">Start with an AI draft</h2></div>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            BriefReady will use confirmed requirements, the client-approved brief when available, and the current feasibility summary. Unclear and missing items remain marked as unresolved and are not treated as agreed features.
          </p>
          {user?.role === 'CLIENT' ? (
            assignedCount === 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-amber-900">Assign a freelancer before creating a plan for review.</p>
                <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Assign freelancer</Link>
              </div>
            ) : (
              <button type="button" disabled={action !== null || assignedCount === null} onClick={() => void perform('generate')} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                {action === 'generate' ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {action === 'generate' ? 'Generating plan…' : 'Generate implementation phases'}
              </button>
            )
          ) : user?.role === 'FREELANCER' ? (
            <p className="rounded-lg border bg-white/70 px-4 py-3 text-sm text-muted-foreground">The project owner has not generated an implementation plan yet.</p>
          ) : (
            <p className="rounded-lg border bg-white/70 px-4 py-3 text-sm text-muted-foreground">No implementation plan has been created for this project.</p>
          )}
        </section>
      ) : (
        <>
          {plan.is_stale && (
            <div role="status" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><div><p className="font-semibold">This plan is out of date</p><p className="mt-1 text-xs">{plan.stale_reason}</p></div></div>
              {canGenerate && <button type="button" disabled={action !== null} onClick={() => void perform('generate')} className="inline-flex items-center gap-2 rounded-lg bg-amber-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><RefreshCw className="size-3.5" />Generate a new version</button>}
            </div>
          )}

          {plan.provisional && <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950"><p className="font-semibold">Provisional plan</p><ul className="mt-1 list-inside list-disc text-xs">{plan.provisional_reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}

          {!plan.visible_to_client ? (
            <section className="glass-panel flex items-start gap-3 rounded-2xl border p-5 md:p-7">
              <Clock3 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div><h2 className="font-semibold">Freelancer review in progress</h2><p className="mt-1 text-sm text-muted-foreground">{plan.review_message || plan.summary}</p><p className="mt-2 text-xs text-muted-foreground">Phase details will be shared with you after an assigned freelancer approves this version.</p></div>
            </section>
          ) : (
            <>
              <section className="glass-panel rounded-2xl border p-5 md:p-7">
                <h2 className="text-lg font-semibold">Plan overview</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{plan.summary}</p>
                <p className="mt-3 text-xs text-muted-foreground">Based on requirements contract v{plan.requirements_contract_version}, session revision {plan.source_session_revision}{plan.source_brief_version ? ` and approved brief v${plan.source_brief_version}` : ''}{plan.source_feasibility_report_id ? ` · feasibility ${plan.source_feasibility_report_id}` : ''}.</p>
              </section>

              {plan.scope_change_requests.length > 0 && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
                  <h2 className="text-sm font-semibold">Scope questions · not approved requirements</h2>
                  <p className="mt-1 text-xs">These AI-identified requests are kept separate from the implementation phases. Confirm them through clarification before adding them to project scope.</p>
                  <ul className="mt-3 list-inside list-disc space-y-1 text-sm">{plan.scope_change_requests.map((item) => <li key={item}>{item}</li>)}</ul>
                </section>
              )}

              {plan.revision_feedback && <section className="rounded-xl border bg-white/60 p-4 text-sm"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Feedback used for this revision</p><p className="mt-2">{plan.revision_feedback}</p></section>}

              <div className="space-y-3">
                {plan.phases.map((phase) => (
                  <PhaseCard
                    key={phase.id}
                    phase={phase}
                    phases={plan.phases}
                    canComplete={user?.role === 'FREELANCER' && plan.status === 'approved' && !plan.is_stale && phase.id === nextIncompletePhaseId}
                    completionBusy={completionBusyId === phase.id}
                    completedByName={assignedFreelancers.find((freelancer) => freelancer.id === phase.completed_by)?.full_name ?? (user && phase.completed_by === user.id ? user.full_name : undefined)}
                    onComplete={() => void completePhase(phase)}
                  />
                ))}
              </div>

              {plan.status === 'approved' && allPhasesComplete && (
                <section className="glass-panel rounded-2xl border border-emerald-200 p-5 md:p-7">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800"><Star className="size-5" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800">Project complete</p>
                      <h2 className="mt-1 text-lg font-semibold">{projectReview ? `Your rating for ${projectReview.freelancer_name}` : `Rate ${reviewTargetName}`}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">All implementation phases are complete. Share a rating for the freelancer who completed the final phase.</p>
                    </div>
                  </div>

                  {projectReview ? (
                    <div className="mt-4 rounded-xl border border-emerald-100 bg-white/80 p-4">
                      <div className="flex items-center gap-1" aria-label={`${projectReview.rating} out of 5 stars`}>
                        {Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-5 ${index < projectReview.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" />)}
                        <span className="ml-2 text-sm font-semibold text-foreground">{projectReview.rating}/5</span>
                      </div>
                      {projectReview.comment && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{projectReview.comment}</p>}
                      <p className="mt-2 text-xs text-muted-foreground">Submitted {new Date(projectReview.created_at).toLocaleDateString()}</p>
                    </div>
                  ) : user?.role === 'CLIENT' ? (
                    <div className="mt-4 space-y-3">
                      <div className="flex items-center gap-1" role="radiogroup" aria-label="Rate the freelancer from 1 to 5 stars">
                        {Array.from({ length: 5 }, (_, index) => {
                          const value = index + 1
                          return <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value === 1 ? '' : 's'}`} onClick={() => setRating(value)} className="rounded-md p-1.5 transition hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"><Star className={`size-7 ${value <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} aria-hidden="true" /></button>
                        })}
                        <span className="ml-2 text-sm text-muted-foreground">{rating ? `${rating} out of 5` : 'Choose a rating'}</span>
                      </div>
                      <label htmlFor="implementation-project-review" className="block text-sm font-medium">Comment (optional)</label>
                      <textarea id="implementation-project-review" value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength={2000} rows={3} disabled={submittingRating} placeholder="Share feedback about the completed project" className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                      <button type="button" disabled={!rating || submittingRating} onClick={() => void submitRating()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                        {submittingRating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Star className="size-4" aria-hidden="true" />}
                        Submit rating
                      </button>
                    </div>
                  ) : (
                    <p className="mt-4 rounded-xl border bg-white/70 p-4 text-sm text-muted-foreground">The client can now rate the completed project. The rating will appear here after submission.</p>
                  )}
                </section>
              )}
            </>
          )}

          {canFreelancerReview && (
            <section className="glass-panel rounded-2xl border p-5 md:p-7">
              <h2 className="font-semibold">Your review</h2>
              <p className="mt-1 text-sm text-muted-foreground">Approve this exact version to share it with the client, or explain what the AI should revise. Feedback does not change confirmed requirements.</p>
              <label htmlFor="phase-plan-feedback" className="mt-4 block text-sm font-medium">Revision feedback</label>
              <textarea id="phase-plan-feedback" value={feedback} onChange={(event) => setFeedback(event.target.value)} maxLength={2000} rows={4} placeholder="Describe what is missing, out of order, too broad, or not supported by the project scope…" className="mt-1.5 w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={action !== null || feedback.trim().length < 10} onClick={() => void perform('adjust')} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"><Sparkles className="size-4" />Ask AI to revise</button>
                <button type="button" disabled={action !== null} onClick={() => void perform('approve')} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{action === 'approve' ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}Approve and send to client</button>
              </div>
            </section>
          )}

          {canClientReview && (
            <section className="glass-panel rounded-2xl border p-5 md:p-7">
              <h2 className="font-semibold">Client approval</h2>
              <p className="mt-1 text-sm text-muted-foreground">This is the same version the assigned freelancer approved. Approve it for the project, or ask the AI for changes; revised phases return to freelancer review.</p>
              <label htmlFor="client-phase-feedback" className="mt-4 block text-sm font-medium">Request changes (optional)</label>
              <textarea id="client-phase-feedback" value={feedback} onChange={(event) => setFeedback(event.target.value)} maxLength={2000} rows={3} placeholder="Describe requested corrections. New product scope still needs clarification and confirmation." className="mt-1.5 w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={action !== null || feedback.trim().length < 10} onClick={() => void perform('adjust')} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className="size-4" />Request AI changes</button>
                <button type="button" disabled={action !== null} onClick={() => void perform('approve')} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{action === 'approve' ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}Approve implementation phases</button>
              </div>
            </section>
          )}

          {plan.status === 'client_review' && user?.role === 'FREELANCER' && <p className="rounded-xl border bg-white/60 p-4 text-sm text-muted-foreground">You approved this version. It is waiting for the client to approve or request changes.</p>}
          {plan.status === 'approved' && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm font-medium text-emerald-900"><CheckCircle2 className="mr-2 inline size-4" />This phase plan has been approved by the freelancer and client.</p>}
        </>
      )}
    </div>
  )
}
