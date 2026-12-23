'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, CheckCircle2, Clock3, History, Loader2, ListChecks, MessageSquare, Pencil, PlayCircle, Plus, RefreshCw, RotateCcw, Save, Send, Star, Trash2 } from 'lucide-react'
import { Link } from '@/components/navigation/link'
import {
  ApiRequestError,
  addTimelinePhaseComment,
  approveImplementationPlan,
  approvePhaseDeliverables,
  completeImplementationPhase,
  generateImplementationPlan,
  getImplementationPlan,
  getImplementationPlanReview,
  getSessionFeasibility,
  listImplementationPlanVersions,
  requestPhaseRevision,
  startImplementationPhase,
  submitImplementationPlanReview,
  submitPhaseForReview,
  updateImplementationPlanDraft,
  type ImplementationPhase,
  type ImplementationPlan,
  type FeasibilityReport,
  type PhaseExecutionStatus,
  type ProjectMilestone,
  type ProjectReview,
  type TimelinePhaseEditItem,
} from '@/lib/clarification-api'

type ProjectPhaseTimelineProps = {
  sessionId: string
  role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  currentUserId?: string
  currentUserName?: string
  onPhaseChange?: () => void
  feasibilityReport?: FeasibilityReport | null
}

export function ProjectPhaseTimeline({
  sessionId, role, currentUserId, currentUserName, onPhaseChange, feasibilityReport,
}: ProjectPhaseTimelineProps) {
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

  // Freelancer timeline draft editor state
  const [editingDraft, setEditingDraft] = useState(false)
  const [draftSummary, setDraftSummary] = useState('')
  const [draftPhases, setDraftPhases] = useState<TimelinePhaseEditItem[]>([])
  const [savingDraft, setSavingDraft] = useState(false)

  // Client / Freelancer phase comments & version history state
  const [commentPhaseId, setCommentPhaseId] = useState('')
  const [commentBody, setCommentBody] = useState('')
  const [commentType, setCommentType] = useState<'COMMENT' | 'CHANGE_REQUEST' | 'FREELANCER_REPLY'>('COMMENT')
  const [submittingComment, setSubmittingComment] = useState(false)
  const [versions, setVersions] = useState<ImplementationPlan[]>([])
  const [showVersions, setShowVersions] = useState(false)
  const [approvingPlan, setApprovingPlan] = useState(false)

  const loadFeasibilityHere = feasibilityReport === undefined
  const load = useCallback(async (quiet = false, refreshFeasibility = !quiet) => {
    if (!sessionId) return
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const currentPlan = await getImplementationPlan(sessionId)
      setPlan(currentPlan)
      if (!currentPlan && refreshFeasibility && loadFeasibilityHere) {
        try {
          setFeasibility(await getSessionFeasibility(sessionId))
        } catch {
          setFeasibility(null)
        }
      } else if (currentPlan) {
        setFeasibility(null)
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
  }, [sessionId, loadFeasibilityHere])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (!sessionId || (role !== 'CLIENT' && role !== 'FREELANCER')) return
    const timer = window.setInterval(() => { void load(true) }, 5000)
    return () => window.clearInterval(timer)
  }, [load, role, sessionId])

  const phases = useMemo(() => [...(plan?.phases ?? [])].sort((a, b) => a.order - b.order), [plan?.phases])
  const fallbackFeasibility = loadFeasibilityHere ? feasibility : feasibilityReport
  const feasibilityMilestones = useMemo(
    () => [...(fallbackFeasibility?.timeline_plan?.milestones ?? [])].sort((a, b) => a.order - b.order),
    [fallbackFeasibility?.timeline_plan?.milestones],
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
    if (role !== 'FREELANCER' || generating) return
    setGenerating(true)
    setError('')
    setNotice('')
    try {
      const created = await generateImplementationPlan(sessionId)
      setPlan(created)
      setNotice('Timeline draft generated. Review or edit your phases before submitting to the client.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Timeline generation failed. Review the error and retry.')
    } finally {
      setGenerating(false)
    }
  }

  function startEditingDraft() {
    if (!plan || role !== 'FREELANCER') return
    setDraftSummary(plan.summary)
    setDraftPhases(
      phases.map((p, idx) => ({
        id: p.id,
        order: idx + 1,
        name: p.name,
        objective: p.objective,
        tasks: p.tasks.length ? [...p.tasks] : ['Execute phase work items'],
        deliverables: p.deliverables.length ? [...p.deliverables] : ['Phase deliverable package'],
        acceptance_criteria: p.acceptance_criteria.length ? [...p.acceptance_criteria] : ['Client acceptance sign-off'],
        depends_on: [...(p.depends_on ?? [])],
        related_requirement_ids: [...(p.related_requirement_ids ?? [])],
        duration_value: p.duration_value ?? null,
        duration_unit: p.duration_unit ?? 'days',
        start_date: p.start_date ?? null,
        end_date: p.end_date ?? null,
      })),
    )
    setEditingDraft(true)
    setError('')
    setNotice('')
  }

  async function saveDraft(submitToClient: boolean) {
    if (!plan || role !== 'FREELANCER' || savingDraft) return
    setSavingDraft(true)
    setError('')
    setNotice('')
    try {
      const updated = await updateImplementationPlanDraft(sessionId, {
        expected_version: plan.version,
        summary: draftSummary.trim() || plan.summary,
        phases: draftPhases.map((p, idx) => ({
          ...p,
          id: `PHASE-${String(idx + 1).padStart(2, '0')}`,
          order: idx + 1,
          tasks: p.tasks.map((t) => t.trim()).filter((t) => t.length >= 3),
          deliverables: p.deliverables.map((d) => d.trim()).filter((d) => d.length >= 3),
          acceptance_criteria: p.acceptance_criteria.map((c) => c.trim()).filter((c) => c.length >= 3),
        })),
        submit_to_client: submitToClient,
      })
      setPlan(updated)
      setEditingDraft(false)
      setNotice(submitToClient ? 'Timeline submitted for client review.' : 'Timeline draft saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save timeline draft.')
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleClientApprovePlan() {
    if (!plan || role !== 'CLIENT' || approvingPlan) return
    setApprovingPlan(true)
    setError('')
    setNotice('')
    try {
      const updated = await approveImplementationPlan(sessionId, { expected_version: plan.version })
      setPlan(updated)
      setNotice('Project timeline approved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to approve the timeline.')
    } finally {
      setApprovingPlan(false)
    }
  }

  async function handleSubmitComment(phaseId: string) {
    if (!plan || submittingComment || commentBody.trim().length < 3) return
    setSubmittingComment(true)
    setError('')
    setNotice('')
    try {
      const updated = await addTimelinePhaseComment(sessionId, {
        expected_version: plan.version,
        phase_id: phaseId,
        comment_type: role === 'FREELANCER' ? 'FREELANCER_REPLY' : commentType,
        body: commentBody.trim(),
      })
      setPlan(updated)
      setCommentBody('')
      setCommentPhaseId('')
      setNotice(
        commentType === 'CHANGE_REQUEST' && role === 'CLIENT'
          ? 'Your feedback has been sent to the freelancer.'
          : 'Comment added to phase.',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not post comment.')
    } finally {
      setSubmittingComment(false)
    }
  }

  async function toggleVersions() {
    if (showVersions) {
      setShowVersions(false)
      return
    }
    try {
      setVersions(await listImplementationPlanVersions(sessionId))
      setShowVersions(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load timeline history.')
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
            <p className="text-xs font-semibold text-primary">Project Execution Timeline</p>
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
        <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan`} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-primary/20 bg-card/80 px-3.5 py-2 text-sm font-semibold text-primary hover:bg-primary/5">
          View full plan <span aria-hidden="true">→</span>
        </Link>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-success bg-success-soft px-3 py-2 text-sm text-success">{notice}</p>}

        {loading ? (
          <div role="status" className="flex items-center gap-2 rounded-xl border bg-card/60 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading project phases…</div>
        ) : !plan && feasibilityMilestones.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/75 p-4">
              <div>
                <p className="font-semibold">
                  {role === 'FREELANCER'
                    ? 'Create the project delivery timeline.'
                    : 'Waiting for Freelancer’s Timeline'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {role === 'FREELANCER'
                    ? 'Define the phases, tasks, durations, deadlines and deliverables based on the signed agreement.'
                    : 'The assigned freelancer is preparing the project delivery plan. You will be able to review the phases, expected durations and deliverables once it is submitted.'}
                </p>
              </div>
              {role === 'FREELANCER' && (
                <button type="button" disabled={generating} onClick={() => void createPlan()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ListChecks className="size-4" aria-hidden="true" />}
                  {generating ? 'Generating timeline…' : 'Generate Project Timeline'}
                </button>
              )}
            </div>
            <ol aria-label="Feasibility delivery milestones" className="space-y-3">
              {feasibilityMilestones.map((milestone) => <FeasibilityMilestone key={milestone.id} milestone={milestone} />)}
            </ol>
          </>
        ) : !plan ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-card/50 p-4">
            <div>
              <p className="font-semibold">
                {role === 'FREELANCER' ? 'Create the project delivery timeline.' : "Waiting for Freelancer's Timeline"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {role === 'FREELANCER'
                  ? 'Create the delivery plan for this project. Define the phases, tasks, durations, deadlines and deliverables based on the signed agreement.'
                  : 'Waiting for the freelancer to prepare the delivery timeline. You will be able to review phases, durations, and deliverables once submitted.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {role === 'FREELANCER' && (
                <button type="button" disabled={generating} onClick={() => void createPlan()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ListChecks className="size-4" aria-hidden="true" />}
                  {generating ? 'Generating timeline…' : 'Generate Project Timeline'}
                </button>
              )}
              <button type="button" disabled={refreshing} onClick={() => void load(true, true)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-60"><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button>
            </div>
          </div>
        ) : !showPlan ? (
          <div className="flex items-start gap-3 rounded-xl border border-info bg-info-soft/70 p-4 text-info">
            <Clock3 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Waiting for Freelancer&apos;s Timeline</p>
              <p className="mt-1 text-sm text-info/80">Waiting for the freelancer to prepare the delivery timeline. Phases, durations, and deliverables will appear here once submitted.</p>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-xl border bg-card/75 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">
                    {plan.timeline_lifecycle_status === 'APPROVED' || plan.status === 'approved'
                      ? 'Project timeline approved.'
                      : plan.timeline_lifecycle_status === 'CLIENT_FEEDBACK_RECEIVED'
                        ? role === 'FREELANCER'
                          ? 'Client feedback received — review and update your timeline.'
                          : 'Your feedback has been sent to the freelancer.'
                        : plan.status === 'client_review'
                          ? 'Timeline submitted for client review.'
                          : 'Freelancer timeline draft'}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Version {plan.version} · {plan.summary}
                    {plan.total_duration ? ` · Total duration: ${plan.total_duration}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void toggleVersions()} className="inline-flex items-center gap-1 rounded-lg border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted">
                    <History className="size-3.5" aria-hidden="true" />
                    {showVersions ? 'Hide versions' : 'Versions'}
                  </button>
                  {role === 'FREELANCER' && plan.status !== 'approved' && !editingDraft && (
                    <button type="button" onClick={startEditingDraft} className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-card px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/5">
                      <Pencil className="size-3.5" aria-hidden="true" />
                      {plan.status === 'client_review' ? 'Revise Timeline' : 'Edit Draft'}
                    </button>
                  )}
                  {role === 'FREELANCER' && plan.status === 'freelancer_review' && !editingDraft && (
                    <button
                      type="button"
                      disabled={savingDraft}
                      onClick={() => void saveDraft(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                    >
                      <Send className="size-3.5" aria-hidden="true" />
                      Submit to Client
                    </button>
                  )}
                  {role === 'CLIENT' && plan.status === 'client_review' && !plan.is_stale && (
                    <button
                      type="button"
                      disabled={approvingPlan}
                      onClick={() => void handleClientApprovePlan()}
                      className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      {approvingPlan ? 'Approving...' : 'Approve Timeline'}
                    </button>
                  )}
                  <span className="rounded-full border border-success bg-success-soft px-3 py-1 text-xs font-semibold text-success">
                    {completedCount} of {phases.length} complete
                  </span>
                </div>
              </div>
              {(plan.planned_start_date || plan.planned_completion_date) && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  {plan.planned_start_date && (
                    <span className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1">
                      <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                      Start: <strong className="text-foreground">{plan.planned_start_date}</strong>
                    </span>
                  )}
                  {plan.planned_completion_date && (
                    <span className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1">
                      <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                      {plan.schedule_is_draft ? 'Estimated finish:' : 'Agreed completion:'}{' '}
                      <strong className="text-foreground">{plan.planned_completion_date}</strong>
                    </span>
                  )}
                </div>
              )}
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Project phase completion" aria-valuemin={0} aria-valuemax={phases.length} aria-valuenow={completedCount}>
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${phases.length ? (completedCount / phases.length) * 100 : 0}%` }} />
              </div>
              {plan.schedule_conflict_warning && (
                <p className="flex items-start gap-2 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{plan.schedule_conflict_warning}</span>
                </p>
              )}
              {plan.is_stale && <p className="rounded-lg border border-warning bg-warning-soft px-3 py-2 text-xs text-warning-foreground">This timeline is out of date and must be reviewed before phases can be marked complete.</p>}
            </div>

            {showVersions && versions.length > 0 && (
              <div className="rounded-xl border bg-muted/80 p-3 space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">Immutable Timeline Versions</p>
                <ul className="space-y-1.5 text-xs">
                  {versions.map((ver) => (
                    <li key={ver.plan_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
                      <span><strong>v{ver.version}</strong> · {ver.timeline_lifecycle_status ?? ver.status} · {ver.phases.length} phases</span>
                      <span className="text-muted-foreground">{new Date(ver.updated_at).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {editingDraft && role === 'FREELANCER' && (
              <div className="rounded-xl border border-border bg-accent/30 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-accent-foreground">Edit Freelancer Timeline Draft (v{plan.version})</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftPhases((prev) => [
                        ...prev,
                        {
                          order: prev.length + 1,
                          name: `Phase ${prev.length + 1}`,
                          objective: 'Define phase scope objective and delivery goals.',
                          tasks: ['Implement phase deliverables'],
                          deliverables: ['Phase deliverable package'],
                          acceptance_criteria: ['Client accepts deliverables'],
                          depends_on: prev.length ? [`PHASE-${String(prev.length).padStart(2, '0')}`] : [],
                          duration_value: 7,
                          duration_unit: 'days',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border bg-card px-2.5 py-1 text-xs font-semibold text-accent-foreground"
                  >
                    <Plus className="size-3.5" aria-hidden="true" /> Add Phase
                  </button>
                </div>
                <label className="block text-xs font-semibold">
                  Timeline Summary
                  <input
                    type="text"
                    value={draftSummary}
                    onChange={(e) => setDraftSummary(e.target.value)}
                    className="mt-1 w-full rounded-lg border bg-card px-3 py-1.5 text-sm font-normal"
                  />
                </label>
                <div className="space-y-3">
                  {draftPhases.map((dp, idx) => (
                    <div key={idx} className="rounded-xl border bg-card p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-primary">PHASE-{String(idx + 1).padStart(2, '0')}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setDraftPhases((prev) => {
                                const next = [...prev]
                                ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
                                return next
                              })
                            }
                            aria-label="Move phase up"
                            className="rounded border p-1 disabled:opacity-40"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftPhases.length - 1}
                            onClick={() =>
                              setDraftPhases((prev) => {
                                const next = [...prev]
                                ;[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]
                                return next
                              })
                            }
                            aria-label="Move phase down"
                            className="rounded border p-1 disabled:opacity-40"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          {draftPhases.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setDraftPhases((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label="Remove phase"
                              className="rounded border border-destructive p-1 text-destructive hover:bg-destructive-soft"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid gap-2 md:grid-cols-3">
                        <input
                          type="text"
                          value={dp.name}
                          onChange={(e) =>
                            setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                          }
                          placeholder="Phase title"
                          className="rounded-lg border px-2.5 py-1.5 text-xs md:col-span-2"
                        />
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={dp.duration_value ?? ''}
                            onChange={(e) =>
                              setDraftPhases((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, duration_value: e.target.value ? Number(e.target.value) : null } : x)),
                              )
                            }
                            placeholder="Duration"
                            className="w-20 rounded-lg border px-2 py-1.5 text-xs"
                          />
                          <select
                            value={dp.duration_unit ?? 'days'}
                            onChange={(e) =>
                              setDraftPhases((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, duration_unit: e.target.value as 'days' | 'weeks' | 'months' } : x)),
                              )
                            }
                            className="rounded-lg border px-2 py-1.5 text-xs"
                          >
                            <option value="days">days</option>
                            <option value="weeks">weeks</option>
                            <option value="months">months</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid gap-2 md:grid-cols-2">
                        <input
                          type="date"
                          value={dp.start_date ?? ''}
                          onChange={(e) =>
                            setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, start_date: e.target.value || null } : x)))
                          }
                          className="rounded-lg border px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="date"
                          value={dp.end_date ?? ''}
                          onChange={(e) =>
                            setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, end_date: e.target.value || null } : x)))
                          }
                          className="rounded-lg border px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={dp.objective}
                        onChange={(e) =>
                          setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, objective: e.target.value } : x)))
                        }
                        placeholder="Phase objective"
                        className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      />
                      <div className="grid gap-2 md:grid-cols-2">
                        <textarea
                          rows={2}
                          value={dp.tasks.join('\n')}
                          onChange={(e) =>
                            setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, tasks: e.target.value.split('\n') } : x)))
                          }
                          placeholder="Tasks (one per line)"
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                        />
                        <textarea
                          rows={2}
                          value={dp.deliverables.join('\n')}
                          onChange={(e) =>
                            setDraftPhases((prev) => prev.map((x, i) => (i === idx ? { ...x, deliverables: e.target.value.split('\n') } : x)))
                          }
                          placeholder="Deliverables (one per line)"
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" disabled={savingDraft} onClick={() => setEditingDraft(false)} className="rounded-lg border bg-card px-3 py-1.5 text-xs font-semibold">Cancel</button>
                  <button type="button" disabled={savingDraft} onClick={() => void saveDraft(false)} className="inline-flex items-center gap-1 rounded-lg border bg-card px-3 py-1.5 text-xs font-semibold text-accent-foreground">
                    <Save className="size-3.5" aria-hidden="true" />
                    {savingDraft ? 'Saving...' : 'Save Draft'}
                  </button>
                  <button type="button" disabled={savingDraft} onClick={() => void saveDraft(true)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary">
                    <Send className="size-3.5" aria-hidden="true" />
                    Submit Timeline to Client
                  </button>
                </div>
              </div>
            )}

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
                    ? 'border-success bg-success-soft text-success'
                    : phaseStatus === 'SUBMITTED_FOR_REVIEW'
                      ? 'border-info bg-info-soft text-info'
                      : phaseStatus === 'REVISION_REQUIRED'
                        ? 'border-destructive bg-destructive-soft text-destructive'
                        : phaseStatus === 'IN_PROGRESS'
                          ? 'border-warning bg-warning-soft text-warning-foreground'
                          : 'border-border bg-muted text-muted-foreground'

                return (
                  <li key={phase.id} className="relative">
                    {index < phases.length - 1 && <span aria-hidden="true" className={`absolute left-[19px] top-10 h-[calc(100%+0.75rem)] w-px ${phase.completed_at ? 'bg-success-soft' : 'bg-muted'}`} />}
                    <article className={`relative rounded-xl border p-3.5 md:p-4 ${phaseStatus === 'COMPLETED' ? 'border-success bg-success-soft/35' : phaseStatus === 'IN_PROGRESS' || isNext ? 'border-primary/30 bg-card' : 'bg-card/70'}`}>
                      <div className="flex items-start gap-3">
                        <span className={`z-10 flex size-10 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${phaseStatus === 'COMPLETED' ? 'border-success bg-success-soft text-success' : phaseStatus === 'IN_PROGRESS' || isNext ? 'border-primary bg-primary/5 text-primary' : 'border-border bg-card text-muted-foreground'}`}>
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
                                <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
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
                            <p className="rounded-lg border border-destructive bg-destructive-soft px-3 py-2 text-xs text-destructive">
                              <strong>Revision requested:</strong> {phase.revision_reason}
                            </p>
                          )}
                          {phase.submission_note && phaseStatus === 'SUBMITTED_FOR_REVIEW' && (
                            <p className="rounded-lg border border-info bg-info-soft px-3 py-2 text-xs text-info">
                              <strong>Submission note:</strong> {phase.submission_note}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {phaseStatus === 'COMPLETED' ? (
                              <span className="text-xs font-semibold text-success">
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
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-card px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-60"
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
                                      className="rounded-lg border bg-card px-2.5 py-1.5 text-xs"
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
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                                    >
                                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                      Approve Deliverables
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyPhaseId !== ''}
                                      onClick={() => setRevisionPhaseId(revisionPhaseId === phase.id ? '' : phase.id)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-destructive bg-card px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive-soft"
                                    >
                                      <RotateCcw className="size-3.5" aria-hidden="true" />
                                      Request Revision
                                    </button>
                                  </div>
                                )}
                                {role === 'FREELANCER' && isNext && !plan.auto_generated_from_agreement && phaseStatus === 'UPCOMING' && (
                                  <button type="button" disabled={busyPhaseId !== ''} onClick={() => void markComplete(phase)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60">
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
                            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-destructive bg-destructive-soft/50 p-2.5">
                              <input
                                type="text"
                                value={revisionReason}
                                onChange={(e) => setRevisionReason(e.target.value)}
                                placeholder="Describe what needs revision (min 5 chars)..."
                                className="min-w-[220px] flex-1 rounded-lg border bg-card px-2.5 py-1.5 text-xs"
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
                                className="rounded-lg bg-destructive-soft px-3 py-1.5 text-xs font-semibold text-destructive disabled:opacity-60"
                              >
                                Send Revision Request
                              </button>
                            </div>
                          )}

                          {plan.visible_to_client && (
                            <div className="mt-2 border-t border-border/60 pt-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCommentPhaseId(commentPhaseId === phase.id ? '' : phase.id)
                                    setCommentType(role === 'FREELANCER' ? 'FREELANCER_REPLY' : 'COMMENT')
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                >
                                  <MessageSquare className="size-3.5" aria-hidden="true" />
                                  {role === 'FREELANCER' ? 'Reply / Add Note' : 'Add Comment'}
                                </button>
                                {role === 'CLIENT' && plan.status === 'client_review' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCommentPhaseId(phase.id)
                                      setCommentType('CHANGE_REQUEST')
                                    }}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-warning-foreground hover:underline"
                                  >
                                    Request Timeline Changes
                                  </button>
                                )}
                              </div>
                              {(plan.phase_comments ?? []).filter((c) => c.phase_id === phase.id).length > 0 && (
                                <ul className="mt-2 space-y-1.5">
                                  {(plan.phase_comments ?? [])
                                    .filter((c) => c.phase_id === phase.id)
                                    .map((c) => (
                                      <li key={c.comment_id} className="rounded-lg border bg-muted/80 px-2.5 py-1.5 text-xs">
                                        <span className="font-semibold">{c.author_name}</span>{' '}
                                        <span className="text-muted-foreground">({c.comment_type === 'CHANGE_REQUEST' ? 'Change request' : c.author_role}) · v{c.plan_version}</span>
                                        <p className="mt-0.5 text-foreground">{c.body}</p>
                                      </li>
                                    ))}
                                </ul>
                              )}
                              {commentPhaseId === phase.id && (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <input
                                    type="text"
                                    value={commentBody}
                                    onChange={(e) => setCommentBody(e.target.value)}
                                    placeholder={commentType === 'CHANGE_REQUEST' ? 'Explain requested timeline change...' : 'Add comment on this phase...'}
                                    className="min-w-[220px] flex-1 rounded-lg border bg-card px-2.5 py-1.5 text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={submittingComment || commentBody.trim().length < 3}
                                    onClick={() => void handleSubmitComment(phase.id)}
                                    className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                                  >
                                    {submittingComment ? 'Sending...' : commentType === 'CHANGE_REQUEST' ? 'Submit Change Request' : 'Post Comment'}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  </li>
                )
              })}
            </ol>

            {plan.status !== 'approved' && <p className="rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">Phase completion becomes available after both the freelancer and client approve the plan.</p>}

            {allComplete && plan.status === 'approved' && (
              <section className="rounded-xl border border-border bg-accent/50 p-4">
                <div className="flex items-start gap-3"><Star className="mt-0.5 size-5 shrink-0 text-warning-foreground" aria-hidden="true" /><div><h3 className="font-semibold">Project delivery complete</h3><p className="mt-1 text-sm text-muted-foreground">{review ? `Rating for ${review.freelancer_name}` : `Rate ${reviewTargetName}`}</p></div></div>
                {review ? (
                  <div className="mt-3 rounded-lg border bg-card/80 p-3"><div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < review.rating ? 'fill-amber-400 text-warning-foreground' : 'text-muted-foreground'}`} aria-hidden="true" />)}<span className="ml-1 text-sm font-semibold">{review.rating}/5</span></div>{review.comment && <p className="mt-2 text-sm text-muted-foreground">{review.comment}</p>}</div>
                ) : role === 'CLIENT' ? (
                  <div className="mt-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-y-1" role="radiogroup" aria-label="Rate the freelancer from 1 to 5 stars">
                      {Array.from({ length: 5 }, (_, index) => { const value = index + 1; return <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} star${value === 1 ? '' : 's'}`} onClick={() => setRating(value)} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-warning-soft"><Star className={`size-6 ${value <= rating ? 'fill-amber-400 text-warning-foreground' : 'text-muted-foreground'}`} aria-hidden="true" /></button> })}
                      <span className="w-full text-xs text-muted-foreground sm:ml-2 sm:w-auto">{rating ? `${rating}/5` : 'Choose a rating'}</span>
                    </div>
                    <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} rows={2} disabled={submittingReview} aria-label="Optional project review" placeholder="Add a comment (optional)" className="w-full resize-y rounded-lg border bg-card px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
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
    <li className="rounded-xl border bg-card/75 p-3.5 md:p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-sm font-bold text-primary">{String(milestone.order).padStart(2, '0')}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{milestone.name}</h3>
            <span className="rounded-full border bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">Pending phase approval</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{milestone.description}</p>
          <p className="mt-2 text-xs text-muted-foreground">Estimated {milestone.duration_weeks_min}–{milestone.duration_weeks_max} weeks</p>
          {milestone.deliverables.length > 0 && <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-foreground/80">Deliverables:</span> {milestone.deliverables.join(' · ')}</p>}
        </div>
      </div>
    </li>
  )
}
