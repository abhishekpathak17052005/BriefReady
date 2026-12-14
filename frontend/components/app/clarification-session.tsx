'use client'

import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigate, useParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ArrowRight, Check, CircleHelp, FileText, ListChecks, Loader2, MessageCircle, PlayCircle, Quote, RefreshCw, Sparkles } from 'lucide-react'
import { RequirementExplanationPopover } from '@/components/ui/ai-explanation-popover'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import {
  ApiRequestError,
  explainClarificationTerm,
  forgetClarificationSession,
  generateClarificationBrief,
  getClarificationBrief,
  getClarificationSession,
  getDiscoverySummary,
  getProjectActivationStatus,
  getSessionClientProfile,
  getSessionFeasibility,
  rememberClarificationSession,
  requestDecisionRecommendation,
  retryProjectTimeline,
  startWorkingOnProject,
  submitClarificationAnswer,
  type ClarificationGeneratedBrief,
  type ClarificationQuestion,
  type ClarificationSession,
  type ClientProfile,
  type DiscoveryRecommendationResponse,
  type DiscoverySummaryResponse,
  type FeasibilityReport,
  type PlainLanguageExplanation,
  type ProjectActivationStatusResponse,
  type RequirementStatus,
} from '@/lib/clarification-api'
import { Link } from '@/components/navigation/link'
import { EASE_OUT } from '@/components/motion/primitives'
import { cn } from '@/lib/utils'
import { safeFeasibilityErrorMessage } from '@/lib/feasibility'
import { FeasibilityDashboard } from '@/components/app/feasibility-dashboard'
import { FreelancerAssignmentPanel } from '@/components/app/freelancer-assignment-panel'
import { PrdBriefEditor } from '@/components/app/prd-brief-editor'
import { ProjectWorkflowProgress } from '@/components/app/project-workflow'
import { ProjectPhaseTimeline } from '@/components/app/project-phase-timeline'
import { useAuth } from '@/components/auth/auth-provider'
import { clearMyProjectsReturn, projectBackHref } from '@/lib/project-navigation'
import { SectionErrorBoundary } from '@/components/ui/section-error-boundary'

const STATUS_GROUPS: { status: RequirementStatus; label: string; hint: string }[] = [
  { status: 'confirmed', label: 'Confirmed', hint: 'Supported by the original request or a client answer' },
  { status: 'unclear', label: 'Unclear', hint: 'Mentioned, but still needs a decision' },
  { status: 'missing', label: 'Missing', hint: 'Not specified yet' },
]

// --- Submit state reducer (Step 7) ---
type SubmitState = {
  saving: boolean
  answerMutationStatus: MutationStatus
  answerMutationMessage: string
  lastFailedSkipped: boolean | null
}

type SubmitAction =
  | { type: 'SUBMIT_START' }
  | { type: 'SUBMIT_SUCCESS' }
  | { type: 'SUBMIT_ERROR'; skipped: boolean | null; message: string }
  | { type: 'SUBMIT_RESET' }
  | { type: 'STATUS_CHANGE'; status: MutationStatus; message: string }

const initialSubmitState: SubmitState = {
  saving: false,
  answerMutationStatus: 'idle',
  answerMutationMessage: '',
  lastFailedSkipped: null,
}

function submitReducer(state: SubmitState, action: SubmitAction): SubmitState {
  switch (action.type) {
    case 'SUBMIT_START':
      return { ...state, saving: true }
    case 'SUBMIT_SUCCESS':
      return { ...state, saving: false, lastFailedSkipped: null }
    case 'SUBMIT_ERROR':
      return { ...state, saving: false, lastFailedSkipped: action.skipped }
    case 'SUBMIT_RESET':
      return { ...state, saving: false }
    case 'STATUS_CHANGE':
      return { ...state, answerMutationStatus: action.status, answerMutationMessage: action.message }
    default:
      return state
  }
}

function ExplainButton({
  sessionId,
  term,
  questionId,
  requirementId,
}: {
  sessionId: string
  term: string
  questionId?: string
  requirementId?: string
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [explanation, setExplanation] = useState<PlainLanguageExplanation | null>(null)
  async function loadExplanation() {
    setOpen(true)
    if (loading || explanation) return
    setLoading(true)
    setError('')
    try {
      setExplanation(await explainClarificationTerm(sessionId, term, { questionId, requirementId }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'An explanation could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <RequirementExplanationPopover
      term={term}
      explanation={explanation}
      loading={loading}
      error={error}
      open={open}
      onToggle={() => (open ? setOpen(false) : void loadExplanation())}
      onClose={() => setOpen(false)}
      onRetry={() => void loadExplanation()}
    />
  )
}

function RequirementReview({ session }: { session: ClarificationSession }) {
  const activeRequirements = session.requirements.filter((item) => item.active)
  const confirmedCount = activeRequirements.filter((item) => item.status === 'confirmed').length
  const unclearCount = activeRequirements.filter((item) => item.status === 'unclear').length
  const missingCount = activeRequirements.filter((item) => item.status === 'missing').length
  return (
    <section aria-labelledby="requirements-heading" className="glass-panel flex flex-col gap-3 rounded-xl border p-3 md:p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="requirements-heading" className="text-base font-semibold">Refined requirements</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Client answers are shown separately from quotes in the original request.</p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs tabular-nums" aria-label="Requirement classification summary">
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900">
            Confirmed {confirmedCount}
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900">
            Unclear {unclearCount}
          </span>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700">
            Missing {missingCount}
          </span>
        </div>
      </div>
      {activeRequirements.length === 0 ? (
        <p className="rounded-lg bg-white/60 p-3 text-sm text-muted-foreground">
          No requirements have been recorded yet.
        </p>
      ) : (
        STATUS_GROUPS.map((group) => {
          const items = activeRequirements.filter((item) => item.status === group.status)
          if (items.length === 0) return null
          return (
            <section
              key={group.status}
              aria-label={`${group.label} requirements`}
              className={cn(
                'rounded-lg border p-2.5 sm:p-3',
                group.status === 'confirmed' && 'border-emerald-200/80 bg-emerald-50/40',
                group.status === 'unclear' && 'border-amber-200/80 bg-amber-50/40',
                group.status === 'missing' && 'border-slate-200/90 bg-slate-50/60',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {group.label} <span className="font-normal text-muted-foreground">· {group.hint}</span>
                </h3>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                    group.status === 'confirmed' && 'bg-emerald-100 text-emerald-900',
                    group.status === 'unclear' && 'bg-amber-100 text-amber-900',
                    group.status === 'missing' && 'bg-slate-200/80 text-slate-700',
                  )}
                >
                  {items.length}
                </span>
              </div>
              <ul className="mt-2 flex flex-col gap-2">
                {items.map((item) => {
                  const isSkipped = session.questions.some(
                    (question) =>
                      question.active &&
                      question.requirement_id === item.id &&
                      question.skipped,
                  )
                  const showPriority = item.priority === 'required' || item.priority === 'optional'
                  return (
                    <li
                      key={item.id}
                      className={cn(
                        'rounded-lg border bg-white/90 p-2.5 shadow-2xs',
                        group.status === 'confirmed' && 'border-emerald-200/70',
                        group.status === 'unclear' && 'border-amber-200/70',
                        group.status === 'missing' && 'border-slate-200/80',
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-1.5">
                          <p className="text-sm font-semibold text-foreground">{item.requirement}</p>
                          <ExplainButton key={item.id} sessionId={session.session_id} term={item.requirement} requirementId={item.id} />
                        </div>
                        {(showPriority || isSkipped) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showPriority && (
                              <span
                                className={cn(
                                  'rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize',
                                  item.priority === 'required'
                                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-600',
                                )}
                              >
                                {item.priority}
                              </span>
                            )}
                            {isSkipped && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                                Deferred by client
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {item.reason && (
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.reason}</p>
                      )}
                      {item.source_quote && (
                        <blockquote className="mt-2 rounded-lg border border-emerald-200/60 bg-emerald-50/50 px-2.5 py-1.5 text-xs text-foreground">
                          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#075B46]">
                            <Quote className="size-3 shrink-0" aria-hidden="true" />
                            Source evidence
                          </span>
                          <p className="mt-1 text-[13px] leading-snug text-foreground/90">“{item.source_quote}”</p>
                        </blockquote>
                      )}
                      {item.client_answer !== null && (
                        <div className="mt-2 rounded-lg border border-brand/25 bg-white px-2.5 py-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">Client answer</p>
                          <p className="mt-1 whitespace-pre-wrap text-[13px] text-foreground">{item.client_answer}</p>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })
      )}
    </section>
  )
}

export function ClarificationSessionPage() {
  const { user } = useAuth()
  const canAnswerClarifications = user?.role === 'CLIENT' || user?.role === 'ADMIN'
  const { sessionId = '' } = useParams()
  const [session, setSession] = useState<ClarificationSession | null>(null)
  const [continueWithUnresolved, setContinueWithUnresolved] = useState(false)
  const [selectedQuestionId, setSelectedQuestionId] = useState('')
  const [selectedOption, setSelectedOption] = useState('')
  const [selectedOptions, setSelectedOptions] = useState<string[]>([])
  const [customAnswer, setCustomAnswer] = useState('')
  const [structuredValues, setStructuredValues] = useState<Record<string, string>>({})
  const [additionalContext, setAdditionalContext] = useState('')
  const [showAdditionalContext, setShowAdditionalContext] = useState(false)
  const [recommending, setRecommending] = useState(false)
  const [recommendError, setRecommendError] = useState('')
  const [activeRecommendation, setActiveRecommendation] = useState<DiscoveryRecommendationResponse | null>(null)
  const [recommendationAccepted, setRecommendationAccepted] = useState(false)
  const [discoverySummary, setDiscoverySummary] = useState<DiscoverySummaryResponse | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [submitState, dispatchSubmit] = useReducer(submitReducer, initialSubmitState)
  const { saving, answerMutationStatus, answerMutationMessage, lastFailedSkipped } = submitState
  const [error, setError] = useState('')
  const [briefError, setBriefError] = useState('')
  const navigate = useNavigate()
  const [generatingBrief, setGeneratingBrief] = useState(false)
  const [startingWork, setStartingWork] = useState(false)
  const [startWorkError, setStartWorkError] = useState('')
  const [startWorkRequestId, setStartWorkRequestId] = useState('')
  const [activationStatus, setActivationStatus] = useState<ProjectActivationStatusResponse | null>(null)
  const [executionUiState, setExecutionUiState] = useState<
    'IDLE' | 'ACTIVATING' | 'GENERATING_TIMELINE' | 'AWAITING_REVIEW' | 'COMPLETED' | 'FAILED'
  >('IDLE')

  function applyActivationSnapshot(snapshot: ProjectActivationStatusResponse) {
    setActivationStatus(snapshot)
    if (snapshot.execution_status === 'TIMELINE_READY_FOR_REVIEW') {
      setExecutionUiState('AWAITING_REVIEW')
      setStartWorkError('')
      setStartWorkRequestId('')
      return
    }
    if (snapshot.timeline_operation_status === 'FAILED') {
      setExecutionUiState('FAILED')
      setStartWorkError(snapshot.safe_error || 'Timeline generation failed. You can retry safely below.')
      setStartWorkRequestId(snapshot.request_id || '')
      return
    }
    if (snapshot.timeline_operation_status === 'QUEUED' || snapshot.timeline_operation_status === 'PROCESSING') {
      setExecutionUiState('GENERATING_TIMELINE')
      setStartWorkError('')
      setStartWorkRequestId('')
      return
    }
    if (snapshot.project_activated) {
      setExecutionUiState('COMPLETED')
      setStartWorkError('')
      setStartWorkRequestId('')
      return
    }
    setExecutionUiState('IDLE')
  }

  useEffect(() => {
    const sessionId = session?.session_id
    if (!sessionId || user?.role !== 'FREELANCER') return
    let cancelled = false

    const checkInitialStatus = async () => {
      try {
        const snapshot = await getProjectActivationStatus(sessionId)
        if (!cancelled) applyActivationSnapshot(snapshot)
      } catch {
        // Non-executed sessions may not yet have an execution record; keep IDLE cleanly.
      }
    }

    void checkInitialStatus()
    return () => {
      cancelled = true
    }
  }, [session?.session_id, user?.role])

  useEffect(() => {
    const sessionId = session?.session_id
    if (!sessionId || user?.role !== 'FREELANCER' || executionUiState !== 'GENERATING_TIMELINE') return
    let cancelled = false
    let timerId: number | null = null
    let attempts = 0
    const MAX_POLLS = 12

    const pollStatus = async () => {
      if (cancelled) return
      attempts += 1
      try {
        const snapshot = await getProjectActivationStatus(sessionId)
        if (cancelled) return
        applyActivationSnapshot(snapshot)
        const pending =
          snapshot.timeline_operation_status === 'QUEUED' ||
          snapshot.timeline_operation_status === 'PROCESSING'
        if (pending && attempts < MAX_POLLS) {
          timerId = window.setTimeout(() => void pollStatus(), Math.min(2000 + attempts * 500, 5000))
        } else if (pending && attempts >= MAX_POLLS) {
          setExecutionUiState('FAILED')
          setStartWorkError('Timeline generation is taking longer than expected. Retry or refresh to check status.')
        }
      } catch {
        if (!cancelled && attempts < MAX_POLLS) {
          timerId = window.setTimeout(() => void pollStatus(), 2500)
        } else if (!cancelled) {
          setExecutionUiState('FAILED')
          setStartWorkError('Unable to verify timeline status. Retry below.')
        }
      }
    }

    timerId = window.setTimeout(() => void pollStatus(), 2000)
    return () => {
      cancelled = true
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [session?.session_id, user?.role, executionUiState])
  const [generatedBrief, setGeneratedBrief] = useState<ClarificationGeneratedBrief | null>(null)
  const [feasibilityReport, setFeasibilityReport] = useState<FeasibilityReport | null>(null)
  const [feasibilityLoading, setFeasibilityLoading] = useState(false)
  const [feasibilityError, setFeasibilityError] = useState('')
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(null)
  const briefSectionRef = useRef<HTMLDivElement | null>(null)
  // Ref-based deduplication: skip re-fetch if the generated_brief_id has not changed (Step 1)
  const lastFetchedBriefIdRef = useRef<string | null>(undefined as unknown as string | null)
  const hasFetchedRef = useRef(false)
  // Component-scoped debounce timestamp for the focus-refetch; must survive effect teardown/re-run
  const lastFetchedFocusRef = useRef(0)

  async function refreshFeasibility(targetSessionId: string): Promise<FeasibilityReport | null> {
    setFeasibilityLoading(true)
    setFeasibilityError('')
    try {
      const latest = await getSessionFeasibility(targetSessionId)
      setFeasibilityReport(latest)
      return latest
    } catch (cause) {
      setFeasibilityError(
        safeFeasibilityErrorMessage(cause, 'Saved feasibility report could not be loaded.'),
      )
      return null
    } finally {
      setFeasibilityLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setBriefError('')
    setFeasibilityError('')
    setSession(null)
    setGeneratedBrief(null)
    setFeasibilityReport(null)
    setClientProfile(null)
    setSelectedQuestionId('')
    const controller = new AbortController()
    getClarificationSession(sessionId, controller.signal)
      .then(async (result) => {
        if (!active) return
        setSession(result)
        rememberClarificationSession(result)
        setSelectedQuestionId(result.current_question?.id ?? result.questions.find((item) => item.active)?.id ?? '')
        const continueKey = `briefready:clarification-quiz-continued:${result.session_id}`
        let previouslyContinued = false
        try {
          previouslyContinued = window.sessionStorage.getItem(continueKey) === 'true'
        } catch {
          // The quiz remains usable when browser storage is unavailable.
        }
        setContinueWithUnresolved(previouslyContinued && result.progress.completion_status !== 'complete')
        // Show the quiz as soon as its session is available. Brief, feasibility,
        // and profile requests are deferred until the client finishes the quiz.
        setLoading(false)
      })
      .catch((cause) => {
        if (!active) return
        if (cause instanceof ApiRequestError && (cause.status === 404 || cause.status === 403)) {
          forgetClarificationSession(sessionId)
        }
        const msg = cause instanceof Error ? cause.message : 'This session could not be loaded.'
        const reqSuffix = cause instanceof ApiRequestError && cause.requestId ? ` (Request ID: ${cause.requestId})` : ''
        setError(`${msg}${reqSuffix}`)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => {
      active = false
      controller.abort()
    }
  }, [sessionId])

  const activeQuestions = useMemo(
    () => session?.questions.filter((item) => item.active) ?? [],
    [session],
  )
  const currentIndex = session?.current_question
    ? activeQuestions.findIndex((item) => item.id === session.current_question?.id)
    : activeQuestions.length - 1
  const selectedIndex = activeQuestions.findIndex((item) => item.id === selectedQuestionId)
  const question = selectedIndex >= 0 ? activeQuestions[selectedIndex] : null
  const questionPriority = question?.priority ?? (question?.required ? 'required' : 'optional')
  const quizFinished = session?.progress.completion_status === 'complete' || continueWithUnresolved
  const clientQuizOnly = user?.role === 'CLIENT'

  useEffect(() => {
    if (!session || user?.role === 'CLIENT') return
    // Skip if we already fetched for this session+brief combination (Step 1)
    const currentBriefId = session.generated_brief_id
    if (hasFetchedRef.current && lastFetchedBriefIdRef.current === currentBriefId) return
    let active = true
    const controller = new AbortController()
    const requests = [
      currentBriefId ? getClarificationBrief(session.session_id, controller.signal) : Promise.resolve(null),
      getSessionFeasibility(session.session_id, controller.signal),
      user?.role === 'FREELANCER'
        ? getSessionClientProfile(session.session_id).catch(() => null)
        : Promise.resolve(null),
    ] as const

    setFeasibilityLoading(true)
    void Promise.allSettled(requests).then(([briefResult, feasibilityResult, clientResult]) => {
      if (!active) return
      hasFetchedRef.current = true
      lastFetchedBriefIdRef.current = currentBriefId
      if (briefResult.status === 'fulfilled' && briefResult.value) {
        setGeneratedBrief(briefResult.value)
      } else if (briefResult.status === 'rejected') {
        setBriefError(briefResult.reason instanceof Error ? briefResult.reason.message : 'The project brief could not be loaded.')
      }
      if (feasibilityResult.status === 'fulfilled') {
        setFeasibilityReport(feasibilityResult.value)
      } else {
        setFeasibilityError(
          safeFeasibilityErrorMessage(feasibilityResult.reason, 'Saved feasibility report could not be loaded.'),
        )
      }
      if (clientResult.status === 'fulfilled' && clientResult.value) {
        setClientProfile(clientResult.value)
      }
      setFeasibilityLoading(false)
    })
    return () => { active = false; controller.abort() }
  }, [session?.session_id, session?.generated_brief_id, user?.role])

  useEffect(() => {
    if (user?.role !== 'FREELANCER' || !session?.session_id) return
    let active = true
    let refreshing = false
    const refreshLatestReport = async () => {
      if (refreshing || document.visibilityState !== 'visible') return
      if (Date.now() - lastFetchedFocusRef.current < 60_000) return
      refreshing = true
      try {
        const latest = await getSessionFeasibility(session.session_id)
        if (active) {
          setFeasibilityReport(latest)
          lastFetchedFocusRef.current = Date.now()
        }
      } catch {
        // Keep the currently visible report; the explicit refresh action can retry.
      } finally {
        refreshing = false
      }
    }
    window.addEventListener('focus', refreshLatestReport)
    document.addEventListener('visibilitychange', refreshLatestReport)
    return () => {
      active = false
      window.removeEventListener('focus', refreshLatestReport)
      document.removeEventListener('visibilitychange', refreshLatestReport)
    }
  }, [session?.session_id, user?.role])

  useEffect(() => {
    if (!question) {
      setSelectedOption('')
      setSelectedOptions([])
      setCustomAnswer('')
      setStructuredValues({})
      setAdditionalContext('')
      setShowAdditionalContext(false)
      setActiveRecommendation(null)
      setRecommendError('')
      setRecommendationAccepted(false)
      return
    }
    setAdditionalContext(question.additional_context ?? '')
    setShowAdditionalContext(Boolean(question.additional_context))
    setRecommendationAccepted(question.recommendation_status === 'accepted')
    setActiveRecommendation(
      question.ai_recommendation
        ? {
            question_id: question.id,
            ...question.ai_recommendation,
          }
        : null,
    )
    const answer = question.answer ?? ''
    const inputType = question.input_type ?? (question.allow_multiple ? 'multiple_choice' : 'single_choice')
    if (inputType === 'structured_group' && question.structured_fields?.length) {
      const nextMap: Record<string, string> = {}
      if (answer) {
        try {
          const parsed = JSON.parse(answer)
          if (parsed && typeof parsed === 'object') {
            for (const f of question.structured_fields) {
              nextMap[f.key] = String((parsed as Record<string, unknown>)[f.key] ?? '')
            }
          }
        } catch {
          // Fallback: leave empty or parse key: val lines
        }
      }
      setStructuredValues(nextMap)
      setSelectedOption('')
      setSelectedOptions([])
      setCustomAnswer(answer)
      return
    }
    if (inputType === 'short_text' || inputType === 'long_text' || inputType === 'number' || inputType === 'date_time') {
      setSelectedOption('')
      setSelectedOptions([])
      setCustomAnswer(answer)
      return
    }
    if (question.allow_multiple || inputType === 'multiple_choice') {
      const preset = Array.isArray(question.selected_options) && question.selected_options.length
        ? question.selected_options
        : answer
          ? answer.split(',').map((part) => part.trim()).filter(Boolean)
          : []
      const known = preset.filter((item) => question.suggested_options.includes(item) && item !== 'Other')
      const extra = preset.filter((item) => !known.includes(item))
      setSelectedOptions(known)
      setSelectedOption(extra.length ? 'Other' : known[0] ?? '')
      setCustomAnswer(extra.join(', '))
      return
    }
    setSelectedOptions([])
    const option = question.suggested_options.find((item) => item !== 'Other' && item === answer)
    setSelectedOption(option ?? (answer ? 'Other' : ''))
    setCustomAnswer(option ? '' : answer)
  }, [question?.id, question?.answer])

  useEffect(() => {
    if (!session?.session_id || !clientQuizOnly || !quizFinished) return
    let active = true
    setSummaryLoading(true)
    getDiscoverySummary(session.session_id)
      .then((res) => {
        if (active) setDiscoverySummary(res)
      })
      .catch(() => {
        if (active) setDiscoverySummary(null)
      })
      .finally(() => {
        if (active) setSummaryLoading(false)
      })
    return () => {
      active = false
    }
  }, [session?.session_id, session?.revision, clientQuizOnly, quizFinished])

  function toggleMultiOption(optionValue: string) {
    if (optionValue === 'Other') {
      setSelectedOption((current) => (current === 'Other' ? '' : 'Other'))
      return
    }
    setSelectedOptions((current) =>
      current.includes(optionValue)
        ? current.filter((item) => item !== optionValue)
        : [...current, optionValue],
    )
  }

  async function handleRequestRecommendation() {
    if (!session || !question || recommending) return
    setRecommending(true)
    setRecommendError('')
    try {
      const rec = await requestDecisionRecommendation(session.session_id, question.id)
      setActiveRecommendation(rec)
      setRecommendationAccepted(false)
    } catch (cause) {
      setRecommendError(
        cause instanceof Error && cause.message.includes('temporarily unavailable')
          ? cause.message
          : 'AI assistance is temporarily unavailable. You can still answer the question manually or try again.',
      )
    } finally {
      setRecommending(false)
    }
  }

  function applyRecommendedAnswer(acceptDirectly: boolean) {
    if (!activeRecommendation || !question) return
    const suggested = activeRecommendation.suggested_answer.trim()
    const inputType = question.input_type ?? (question.allow_multiple ? 'multiple_choice' : 'single_choice')
    if (inputType === 'short_text' || inputType === 'long_text' || inputType === 'number' || inputType === 'date_time') {
      setCustomAnswer(suggested)
    } else if (question.allow_multiple || inputType === 'multiple_choice') {
      const matched = question.suggested_options.find((opt) => opt.toLowerCase() === suggested.toLowerCase())
      if (matched && matched !== 'Other') {
        setSelectedOptions((prev) => (prev.includes(matched) ? prev : [...prev, matched]))
      } else {
        setSelectedOption('Other')
        setCustomAnswer(suggested)
      }
    } else {
      const matched = question.suggested_options.find((opt) => opt.toLowerCase() === suggested.toLowerCase())
      if (matched && matched !== 'Other') {
        setSelectedOption(matched)
        setCustomAnswer('')
      } else {
        setSelectedOption('Other')
        setCustomAnswer(suggested)
      }
    }
    setRecommendationAccepted(acceptDirectly)
  }

  async function saveAnswer(skipped = false) {
    if (!session || !question || saving) return
    let answer: string | null = null
    let chosenOptions: string[] | undefined
    const inputType = question.input_type ?? (question.allow_multiple ? 'multiple_choice' : 'single_choice')
    if (!skipped) {
      if (inputType === 'structured_group' && question.structured_fields?.length) {
        const filled = question.structured_fields.reduce<Record<string, string>>((acc, field) => {
          const val = (structuredValues[field.key] ?? '').trim()
          if (val) acc[field.key] = val
          return acc
        }, {})
        if (Object.keys(filled).length > 0) {
          answer = JSON.stringify(filled)
        }
      } else if (inputType === 'short_text' || inputType === 'long_text' || inputType === 'number' || inputType === 'date_time') {
        answer = customAnswer.trim()
      } else if (question.allow_multiple || inputType === 'multiple_choice') {
        const parts = [...selectedOptions]
        if (selectedOption === 'Other' && customAnswer.trim()) {
          parts.push(customAnswer.trim())
        }
        chosenOptions = Array.from(new Set(parts))
        answer = chosenOptions.join(', ')
      } else {
        answer = selectedOption === 'Other' ? customAnswer : selectedOption
      }
    }
    if (!skipped && !(answer ?? '').trim()) return
    dispatchSubmit({ type: 'SUBMIT_START' })
    setError('')
    setBriefError('')

    const targetSessionId = session.session_id
    const targetQuestionId = question.id
    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: `clarification-answer:${targetSessionId}:${targetQuestionId}`,
      channel: `clarification-session:${targetSessionId}`,
      getSnapshot: () => ({ session, selectedQuestionId }),
      applyOptimistic: (snap) => {
        setSession({
          ...snap.session,
          questions: snap.session.questions.map((item) =>
            item.id === targetQuestionId
              ? {
                  ...item,
                  answer: skipped ? null : answer,
                  selected_options: chosenOptions ?? item.selected_options,
                  skipped,
                }
              : item,
          ),
        })
      },
      mutationFn: () =>
        submitClarificationAnswer(
          targetSessionId,
          targetQuestionId,
          answer,
          skipped,
          chosenOptions,
          {
            recommendationAccepted,
            additionalContext: additionalContext.trim() || null,
          },
        ),
      reconcile: (updated) => {
        setSession(updated)
        setGeneratedBrief(null)
        // Reset hasFetchedRef so brief/feasibility reload for the updated session
        hasFetchedRef.current = false
        lastFetchedBriefIdRef.current = null
        rememberClarificationSession(updated)
        setSelectedQuestionId(updated.current_question?.id ?? targetQuestionId)
        dispatchSubmit({ type: 'SUBMIT_SUCCESS' })
        if (updated.questions.some((item) => item.active && !session.questions.some((current) => current.id === item.id))) {
          setContinueWithUnresolved(false)
          try {
            window.sessionStorage.removeItem(`briefready:clarification-quiz-continued:${updated.session_id}`)
          } catch {
            // The server state remains authoritative if browser storage is unavailable.
          }
        }
      },
      rollback: (snap, cause) => {
        setSession(snap.session)
        setSelectedQuestionId(snap.selectedQuestionId)
        dispatchSubmit({ type: 'SUBMIT_ERROR', skipped, message: cause instanceof Error ? cause.message : '' })
        setError(
          cause instanceof Error
            ? `${cause.message} Your text has been preserved; retry saving.`
            : 'Your answer could not be synchronized. Your text has been preserved; retry saving.',
        )
      },
      onStatusChange: (status, message) => {
        dispatchSubmit({ type: 'STATUS_CHANGE', status, message: message ?? '' })
      },
      messages: {
        pending: 'Saving answer…',
        saved: 'Answer saved',
        failed: (cause) =>
          cause instanceof Error
            ? cause.message
            : 'Your answer could not be synchronized. Your text has been preserved; retry saving.',
      },
    })

    if (!outcome.skipped) {
      dispatchSubmit({ type: 'SUBMIT_RESET' })
    }
  }

  function continueWithOpenDecisions() {
    setContinueWithUnresolved(true)
    if (!session) return
    try {
      window.sessionStorage.setItem(`briefready:clarification-quiz-continued:${session.session_id}`, 'true')
    } catch {
      // This is a view preference only; quiz answers remain persisted by the API.
    }
  }

  async function generateBrief(allowUnresolved = false) {
    if (!session || generatingBrief) return
    setGeneratingBrief(true)
    setBriefError('')
    try {
      const brief = await generateClarificationBrief(session.session_id, allowUnresolved)
      setGeneratedBrief(brief)
      setSession((current) => current
        ? { ...current, generated_brief_id: brief.brief_id }
        : current)
      window.requestAnimationFrame(() => {
        briefSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } catch (cause) {
      setBriefError(cause instanceof Error ? cause.message : 'The project brief could not be generated.')
    } finally {
      setGeneratingBrief(false)
    }
  }

  function selectQuestion(next: ClarificationQuestion) {
    setSelectedQuestionId(next.id)
    setError('')
  }

  function jumpToQuestion(questionId: string) {
    setSelectedQuestionId(questionId)
    setError('')
    window.requestAnimationFrame(() => {
      document.getElementById('question-heading')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  function handleBriefSaved(updatedBrief: ClarificationGeneratedBrief) {
    setGeneratedBrief(updatedBrief)
    if (session) {
      void refreshFeasibility(session.session_id)
    }
  }

  if (loading) {
    return (
      <div className="glass-panel flex min-h-64 items-center justify-center gap-3 rounded-2xl border p-8" role="status">
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
        <span className="text-sm text-muted-foreground">Loading your saved clarification session...</span>
      </div>
    )
  }

  if (error && !session) {
    return (
      <section className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-2xl border bg-card p-8 text-center" role="alert">
        <CircleHelp className="size-8 text-warning-foreground" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Could not open this session</h1>
        <p className="text-sm text-muted-foreground">{error}</p>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => window.location.reload()} className="rounded-lg border px-4 py-2 text-sm font-semibold">Try again</button>
          <Link
            href={user?.role === 'FREELANCER' ? '/dashboard/assigned' : '/dashboard/projects'}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            {user?.role === 'FREELANCER' ? 'Assigned projects' : 'My Projects'}
          </Link>
        </div>
      </section>
    )
  }

  if (!session) return null

  const saved = !!question && (question.answer !== null || question.skipped)
  const currentInputType = question?.input_type ?? (question?.allow_multiple ? 'multiple_choice' : 'single_choice')
  const visibleAnswer = (() => {
    if (!question) return ''
    if (currentInputType === 'structured_group' && question.structured_fields?.length) {
      const filled = question.structured_fields.reduce<Record<string, string>>((acc, f) => {
        const v = (structuredValues[f.key] ?? '').trim()
        if (v) acc[f.key] = v
        return acc
      }, {})
      return Object.keys(filled).length > 0 ? JSON.stringify(filled) : ''
    }
    if (currentInputType === 'short_text' || currentInputType === 'long_text' || currentInputType === 'number' || currentInputType === 'date_time') {
      return customAnswer
    }
    if (question.allow_multiple || currentInputType === 'multiple_choice') {
      return [...selectedOptions, ...(selectedOption === 'Other' && customAnswer.trim() ? [customAnswer.trim()] : [])].join(', ')
    }
    return selectedOption === 'Other' ? customAnswer : selectedOption
  })()
  const canProceedWithOptionalUnresolved =
    canAnswerClarifications
    && session.progress.remaining_questions > 0
    && !activeQuestions.some((item) => item.required && item.answer === null)
  const nextQuestion = selectedIndex >= 0 ? activeQuestions[selectedIndex + 1] : undefined
  const previousQuestion = selectedIndex > 0 ? activeQuestions[selectedIndex - 1] : undefined
  const canVisitNext = !!nextQuestion && (nextQuestion.id === session.current_question?.id || nextQuestion.answer !== null || nextQuestion.skipped)
  const completionPercent = session.progress.total_questions
    ? Math.round(((session.progress.answered_questions + session.progress.skipped_questions) / session.progress.total_questions) * 100)
    : 100

  return (
    <div className="flex flex-col gap-4">
      <Link href={user?.role === 'CLIENT' ? projectBackHref(sessionId, '/dashboard/projects') : '/dashboard'} onClick={clearMyProjectsReturn} id="clarification-session" className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden="true" /> {user?.role === 'CLIENT' ? 'My projects' : 'Back to projects'}
      </Link>

      {clientQuizOnly && <>
        <ProjectWorkflowProgress activeStep={2} />
        {!quizFinished && (
          <motion.header
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="workflow-step-header rounded-2xl p-4 md:p-5"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 2 of 6 · Project Discovery</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Let’s make the project specific</h1>
            <p className="mt-2 line-clamp-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">{session.original_request}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-white/85 px-2.5 py-1 font-medium text-emerald-950">
                {session.progress.resolved_decisions ?? session.progress.answered_questions} decisions resolved
              </span>
              <span className="rounded-full bg-white/85 px-2.5 py-1 font-medium text-amber-900">
                {session.progress.important_remaining ?? session.progress.remaining_questions} important decisions remaining
              </span>
              {(session.progress.required_remaining ?? 0) > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-950">
                  {session.progress.required_remaining} required remaining
                </span>
              )}
            </div>
          </motion.header>
        )}
      </>}

      {!clientQuizOnly && <nav aria-label="Project planning" className="flex flex-wrap gap-2">
        <Link
          href={user?.role === 'FREELANCER'
            ? `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility#delivery-project-brief-heading`
            : `/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/brief`}
          className="inline-flex items-center gap-2 rounded-lg border bg-white/70 px-3 py-2 text-xs font-semibold text-primary transition hover:bg-white"
        >
          <FileText className="size-3.5" aria-hidden="true" /> View project brief <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
        <Link
          href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`}
          className="inline-flex items-center gap-2 rounded-lg border bg-white/70 px-3 py-2 text-xs font-semibold text-primary transition hover:bg-white"
        >
          <Check className="size-3.5" aria-hidden="true" /> View feasibility report <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
        <Link
          href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan`}
          className="inline-flex items-center gap-2 rounded-lg border bg-white/70 px-3 py-2 text-xs font-semibold text-primary transition hover:bg-white"
        >
          <ListChecks className="size-3.5" aria-hidden="true" /> Implementation phases <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </nav>}

      {canAnswerClarifications ? (
        clientQuizOnly && quizFinished ? (
          <div className="space-y-4">
            <section className="workflow-step-header flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-100">Step 2 · Discovery Review</p>
                <h2 className="mt-1 text-lg font-semibold text-white">Review your project discovery summary</h2>
                <p className="mt-1 text-sm text-emerald-50/90">
                  Confirm your decisions or reopen any question before generating the project brief.
                </p>
              </div>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/brief`} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-white px-4 text-sm font-semibold text-emerald-950 shadow-sm hover:bg-emerald-50">
                Confirm &amp; Create Project Brief <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </section>

            {summaryLoading ? (
              <div className="glass-panel rounded-2xl border p-6 text-sm text-muted-foreground">
                Evaluating requirement coverage checklist...
              </div>
            ) : discoverySummary && (
              <section className="glass-panel rounded-2xl border p-5 space-y-5">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border bg-white/80 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                      Confirmed Requirements ({discoverySummary.confirmed_requirements.length})
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-foreground">
                      {discoverySummary.confirmed_requirements.slice(0, 8).map((r) => (
                        <li key={r.id}>• {r.client_answer ? `${r.requirement}: ${r.client_answer}` : r.requirement}</li>
                      ))}
                      {discoverySummary.confirmed_requirements.length === 0 && (
                        <li className="text-muted-foreground">None recorded yet.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-xl border bg-white/80 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-sky-900">
                      AI Suggestions Accepted ({discoverySummary.ai_suggestions_accepted.length})
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-foreground">
                      {discoverySummary.ai_suggestions_accepted.map((r) => (
                        <li key={r.id}>• {r.requirement}: {r.client_answer}</li>
                      ))}
                      {discoverySummary.ai_suggestions_accepted.length === 0 && (
                        <li className="text-muted-foreground">No AI-assisted suggestions accepted.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-xl border bg-white/80 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-amber-900">
                      Important Decisions Deferred ({discoverySummary.important_decisions_deferred.length})
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-foreground">
                      {discoverySummary.important_decisions_deferred.map((q) => (
                        <li key={q.id} className="flex items-center justify-between gap-2">
                          <span>• {q.question}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setContinueWithUnresolved(false)
                              setSelectedQuestionId(q.id)
                            }}
                            className="shrink-0 text-[11px] font-semibold text-primary underline"
                          >
                            Answer
                          </button>
                        </li>
                      ))}
                      {discoverySummary.important_decisions_deferred.length === 0 && (
                        <li className="text-muted-foreground">No deferred important decisions.</li>
                      )}
                    </ul>
                  </div>

                  <div className="rounded-xl border bg-white/80 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-rose-900">
                      Missing Info &amp; Potential Scope Risks ({discoverySummary.missing_information.length + discoverySummary.potential_scope_risks.length})
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-foreground">
                      {discoverySummary.potential_scope_risks.map((risk, idx) => (
                        <li key={idx}>• {risk}</li>
                      ))}
                      {discoverySummary.missing_information.map((q) => (
                        <li key={q.id} className="flex items-center justify-between gap-2">
                          <span>• {q.question}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setContinueWithUnresolved(false)
                              setSelectedQuestionId(q.id)
                            }}
                            className="shrink-0 text-[11px] font-semibold text-primary underline"
                          >
                            Reopen
                          </button>
                        </li>
                      ))}
                      {discoverySummary.missing_information.length === 0 && discoverySummary.potential_scope_risks.length === 0 && (
                        <li className="text-muted-foreground">No material scope risks detected.</li>
                      )}
                    </ul>
                  </div>
                </div>

                <div className="border-t pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    Requirement Coverage Checklist
                  </h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {discoverySummary.coverage_checklist.map((item) => (
                      <div key={item.dimension} className="rounded-lg border bg-white/75 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{item.dimension}</span>
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold capitalize text-primary">
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">{item.evidence_note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        ) : <>
          {!clientQuizOnly && <motion.header
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="glass-panel rounded-2xl border p-4 md:p-5"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step 2 of 4 · AI guided clarification</p>
            <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Let’s make the project specific</h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{session.original_request}</p>
          </motion.header>}

          {question ? (
            <motion.section
              key={question.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="glass-panel flex flex-col gap-4 rounded-2xl border p-4 md:p-6"
              aria-labelledby="question-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-primary">
                    {question.category || 'Core Functionality'}
                  </span>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Decision {selectedIndex + 1} · {session.progress.resolved_decisions ?? session.progress.answered_questions} resolved
                  </p>
                </div>
                <span className={cn(
                  'rounded-full px-2.5 py-1 text-xs font-medium',
                  questionPriority === 'required'
                    ? 'bg-warning-soft text-warning-foreground'
                    : questionPriority === 'important'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-muted text-muted-foreground',
                )}>{questionPriority === 'required' ? 'Required' : questionPriority === 'important' ? 'Important' : 'Optional'}</span>
              </div>

              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-label={`${completionPercent}% answered or skipped`}>
                <motion.div className="h-full rounded-full bg-gradient-to-r from-primary to-brand" animate={{ width: `${completionPercent}%` }} />
              </div>

              <div>
                <div className="flex items-start gap-1">
                  <h2 id="question-heading" className="text-lg font-semibold leading-snug text-balance md:text-xl">{question.question}</h2>
                  <ExplainButton key={question.id} sessionId={session.session_id} term={question.question} questionId={question.id} />
                </div>
                <p className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                  <MessageCircle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  {question.why_needed}
                </p>
              </div>

              <fieldset disabled={saving || !canAnswerClarifications}>
                {(currentInputType === 'short_text' || currentInputType === 'long_text' || currentInputType === 'number' || currentInputType === 'date_time') ? (
                  <div className="space-y-2">
                    <legend className="text-xs font-semibold text-foreground/80">
                      {question.helper_text || 'Provide your project-specific details below'}
                    </legend>
                    {currentInputType === 'long_text' ? (
                      <textarea
                        rows={3}
                        value={customAnswer}
                        onChange={(e) => setCustomAnswer(e.target.value)}
                        placeholder={question.placeholder || 'Describe the workflow, rule, or requirement in your own words...'}
                        className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    ) : (
                      <input
                        type={currentInputType === 'number' ? 'number' : currentInputType === 'date_time' ? 'date' : 'text'}
                        value={customAnswer}
                        onChange={(e) => setCustomAnswer(e.target.value)}
                        placeholder={question.placeholder || 'Enter your answer...'}
                        className="h-11 w-full rounded-xl border bg-white/80 px-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    )}
                  </div>
                ) : currentInputType === 'structured_group' && question.structured_fields?.length ? (
                  <div className="space-y-3">
                    <legend className="text-xs font-semibold text-foreground/80">
                      {question.helper_text || 'Fill in the relevant details below'}
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {question.structured_fields.map((field) => (
                        <div key={field.key}>
                          <label className="mb-1 block text-xs font-medium text-foreground/80">{field.label}</label>
                          {field.field_type === 'select' && field.options?.length ? (
                            <select
                              value={structuredValues[field.key] ?? ''}
                              onChange={(e) => setStructuredValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                              className="h-10 w-full rounded-xl border bg-white/80 px-3 text-sm"
                            >
                              <option value="">Select...</option>
                              {field.options.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.field_type === 'number' ? 'number' : field.field_type === 'time' ? 'time' : 'text'}
                              value={structuredValues[field.key] ?? ''}
                              onChange={(e) => setStructuredValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                              placeholder={field.placeholder || ''}
                              className="h-10 w-full rounded-xl border bg-white/80 px-3 text-sm"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <legend className="mb-2 text-xs font-semibold text-foreground/80">
                      {question.allow_multiple || currentInputType === 'multiple_choice'
                        ? 'Suggested answers — select all that apply or enter your own'
                        : 'Suggested answers — choose one or enter your own'}
                    </legend>
                    <p className="mb-2 text-xs text-muted-foreground">
                      {question.helper_text || 'These are suggestions only. A decision is recorded as confirmed only after you save your answer.'}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {question.suggested_options.map((option) => {
                        const isOther = option.trim().toLowerCase() === 'other'
                        const value = isOther ? 'Other' : option
                        const selected = question.allow_multiple || currentInputType === 'multiple_choice'
                          ? (isOther ? selectedOption === 'Other' : selectedOptions.includes(value))
                          : selectedOption === value
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              question.allow_multiple || currentInputType === 'multiple_choice'
                                ? toggleMultiOption(value)
                                : setSelectedOption(value)
                            }
                            className={cn(
                              'flex min-h-12 items-center justify-between rounded-xl border bg-white/75 px-4 py-3 text-left text-sm transition hover:border-brand/50 hover:bg-secondary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                              selected && 'border-primary bg-secondary/75 text-primary shadow-sm',
                            )}
                          >
                            <span>{option}</span>
                            {selected && <Check className="size-4 shrink-0" aria-hidden="true" />}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </fieldset>

              {selectedOption === 'Other' && (
                <div>
                  <label htmlFor="custom-answer" className="mb-1.5 block text-xs font-semibold">
                    Custom answer {question.helper_text ? `— ${question.helper_text}` : ''}
                  </label>
                  <textarea
                    id="custom-answer"
                    value={customAnswer}
                    onChange={(event) => setCustomAnswer(event.target.value)}
                    maxLength={4000}
                    rows={3}
                    disabled={saving || !canAnswerClarifications}
                    placeholder={question.placeholder || 'Describe how this should work for your project...'}
                    className="w-full resize-y rounded-xl border bg-white/80 p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              )}

              {/* AI-Assisted Decision ("Not sure — help me decide") & Additional Context */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={recommending || saving}
                  onClick={() => void handleRequestRecommendation()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/70 disabled:opacity-50"
                >
                  {recommending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
                  {recommending ? 'Analyzing options...' : 'Not sure — help me decide'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdditionalContext((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border bg-white/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  {showAdditionalContext ? 'Hide extra context' : 'Add more context'}
                </button>
              </div>

              {recommendError && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                  <span>{recommendError}</span>
                  <button
                    type="button"
                    disabled={recommending}
                    onClick={() => void handleRequestRecommendation()}
                    className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-900 hover:bg-rose-100"
                  >
                    Try again
                  </button>
                </div>
              )}

              {activeRecommendation && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-950">AI Advisory Recommendation (Not Confirmed Yet)</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={recommending}
                        onClick={() => void handleRequestRecommendation()}
                        className="text-emerald-800 underline"
                      >
                        Ask again
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRecommendation(null)
                          setRecommendationAccepted(false)
                        }}
                        className="text-emerald-800 underline"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-white/80 p-2.5">
                    <p className="font-semibold text-emerald-950">
                      Recommended decision: {activeRecommendation.recommended_decision || activeRecommendation.suggested_answer}
                    </p>
                    <p className="mt-1 text-emerald-900 leading-relaxed">
                      {activeRecommendation.explanation || activeRecommendation.recommendation}
                    </p>
                  </div>
                  {activeRecommendation.project_impact && (
                    <p className="text-emerald-950">
                      <span className="font-semibold">Project impact:</span> {activeRecommendation.project_impact}
                    </p>
                  )}
                  {activeRecommendation.advantages.length > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-900">Advantages:</span>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5 text-emerald-900">
                        {activeRecommendation.advantages.map((adv, idx) => <li key={idx}>{adv}</li>)}
                      </ul>
                    </div>
                  )}
                  {activeRecommendation.limitations.length > 0 && (
                    <div>
                      <span className="font-semibold text-amber-900">Disadvantages &amp; trade-offs:</span>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5 text-amber-900">
                        {activeRecommendation.limitations.map((lim, idx) => <li key={idx}>{lim}</li>)}
                      </ul>
                    </div>
                  )}
                  {activeRecommendation.alternative_options && activeRecommendation.alternative_options.length > 0 && (
                    <div>
                      <span className="font-semibold text-emerald-900">Alternative options (click to select):</span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {activeRecommendation.alternative_options.map((alt) => (
                          <button
                            key={alt}
                            type="button"
                            onClick={() => {
                              setSelectedOption('Other')
                              setCustomAnswer(alt)
                              setRecommendationAccepted(false)
                            }}
                            className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
                          >
                            {alt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => applyRecommendedAnswer(true)}
                      className="rounded-lg bg-emerald-800 px-3 py-1.5 font-semibold text-white hover:bg-emerald-900"
                    >
                      Accept Recommendation
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOption('Other')
                        setCustomAnswer(activeRecommendation.suggested_answer)
                        setRecommendationAccepted(false)
                      }}
                      className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-50"
                    >
                      Edit Answer
                    </button>
                    <span className="text-[11px] text-emerald-800">
                      (Click Save answer below to confirm)
                    </span>
                  </div>
                </div>
              )}

              {showAdditionalContext && (
                <div>
                  <label htmlFor="additional-context" className="mb-1 block text-xs font-medium text-muted-foreground">
                    Additional context or edge cases (optional)
                  </label>
                  <textarea
                    id="additional-context"
                    rows={2}
                    maxLength={1000}
                    value={additionalContext}
                    onChange={(e) => setAdditionalContext(e.target.value)}
                    placeholder="Add any extra rules, exceptions, or notes for this decision..."
                    className="w-full rounded-xl border bg-white/80 p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              )}

              {answerMutationStatus !== 'idle' && (
                <MutationFeedback
                  status={answerMutationStatus}
                  message={answerMutationMessage}
                  onRetry={lastFailedSkipped !== null ? () => void saveAnswer(lastFailedSkipped) : undefined}
                  className="self-start"
                />
              )}

              {error && answerMutationStatus !== 'failed' && (
                <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center justify-between gap-2 sm:justify-start">
                  <button
                    type="button"
                    disabled={!previousQuestion || saving}
                    onClick={() => previousQuestion && selectQuestion(previousQuestion)}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border px-3.5 text-sm font-medium leading-none whitespace-nowrap disabled:pointer-events-none disabled:opacity-40"
                  >
                    <ArrowLeft className="size-4 shrink-0" aria-hidden="true" /> Previous
                  </button>
                  {question.required ? (
                    <span className="px-2 text-xs text-muted-foreground">Please answer this required question.</span>
                  ) : (
                    <button
                      type="button"
                      disabled={saving || saved}
                      onClick={() => void saveAnswer(true)}
                      className="inline-flex h-10 items-center justify-center rounded-[var(--radius-control)] px-3 text-sm font-medium leading-none whitespace-nowrap text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-40"
                    >Skip for now</button>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2">
                  {nextQuestion && (
                    <button
                      type="button"
                      disabled={!canVisitNext || saving}
                      onClick={() => selectQuestion(nextQuestion)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border px-3.5 text-sm font-semibold leading-none whitespace-nowrap disabled:pointer-events-none disabled:opacity-40"
                    >Next <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving || !visibleAnswer.trim() || (saved && question.answer === visibleAnswer && !question.skipped)}
                    onClick={() => void saveAnswer(false)}
                    className="inline-flex h-10 min-w-32 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold leading-none whitespace-nowrap text-primary-foreground disabled:pointer-events-none disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Check className="size-4 shrink-0" aria-hidden="true" />}
                    {saving ? 'Saving...' : saved ? 'Update answer' : 'Save answer'}
                  </button>
                </div>
              </div>

              {activeQuestions.length > 1 && (
                <nav aria-label="Question navigation" className="flex flex-wrap gap-2 border-t pt-3">
                  {activeQuestions.map((item, index) => {
                    const isAccessible = index <= currentIndex || item.answer !== null || item.skipped
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!isAccessible || saving}
                        onClick={() => selectQuestion(item)}
                        aria-label={`Go to question ${index + 1}${item.answer !== null ? ', answered' : item.skipped ? ', skipped' : ''}`}
                        aria-current={item.id === question.id ? 'step' : undefined}
                        className={cn(
                          'flex size-11 items-center justify-center rounded-full border text-xs font-semibold disabled:opacity-30 sm:size-8',
                          item.id === question.id && 'border-primary bg-primary text-primary-foreground',
                          item.id !== question.id && (item.answer !== null || item.skipped) && 'border-brand/40 bg-secondary text-primary',
                        )}
                      >{index + 1}</button>
                    )
                  })}
                </nav>
              )}
            </motion.section>
          ) : (
            <section className="glass-panel flex flex-col items-center gap-3 rounded-2xl border p-8 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-primary"><Check className="size-6" /></span>
              <h2 className="text-lg font-semibold">You’re up to date</h2>
              <p className="max-w-lg text-sm text-muted-foreground">
                There are no unanswered questions. Review the current requirement statuses below; optional skipped decisions remain marked as missing.
              </p>
            </section>
          )}
          {clientQuizOnly && !quizFinished && canProceedWithOptionalUnresolved && (
            <section className="glass-panel flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold text-foreground">All required questions are answered</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Continue while keeping {session.progress.remaining_questions} optional decision(s) unresolved. They will remain clearly marked as open.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={continueWithOpenDecisions}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-amber-300 bg-white px-4 text-sm font-semibold leading-none whitespace-nowrap text-amber-950 hover:bg-amber-50 disabled:pointer-events-none disabled:opacity-50"
              >Continue with open decisions</button>
            </section>
          )}
        </>
      ) : (
        <>
          <motion.header
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className={`glass-panel rounded-2xl border ${user?.role === 'FREELANCER' ? 'p-3 md:p-4' : 'p-4 md:p-5'}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Assigned project workspace</p>
              <span className={`rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-900 ${user?.role === 'FREELANCER' ? 'text-[10px]' : 'text-xs'}`}>
                {session.progress.answered_questions} of {session.progress.total_questions} client selections recorded
              </span>
            </div>
            <h1 className={`mt-1 font-bold tracking-tight ${user?.role === 'FREELANCER' ? 'text-lg md:text-xl' : 'text-xl md:text-2xl'}`}>Client Scope &amp; Selected Decisions</h1>
            <p className={`mt-1.5 max-w-3xl leading-relaxed text-muted-foreground ${user?.role === 'FREELANCER' ? 'text-xs' : 'text-sm'}`}>{session.original_request}</p>
          </motion.header>

          {user?.role === 'FREELANCER' && (
            <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800">Project execution</p>
                <h2 className="mt-1 text-base font-semibold text-neutral-900">
                  {executionUiState === 'ACTIVATING'
                    ? 'Verifying agreement & activating project...'
                    : executionUiState === 'GENERATING_TIMELINE'
                      ? 'Generating project timeline...'
                      : executionUiState === 'AWAITING_REVIEW'
                        ? 'Timeline ready for review'
                        : executionUiState === 'COMPLETED'
                          ? 'Project execution active'
                          : executionUiState === 'FAILED'
                            ? 'Project activation needs attention'
                            : 'Ready to start working?'}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {executionUiState === 'ACTIVATING'
                    ? 'Recording execution status and preparing your Project Progress workspace.'
                    : executionUiState === 'GENERATING_TIMELINE'
                      ? 'Building your phase-wise schedule. You can open Project Progress as soon as this completes.'
                      : executionUiState === 'AWAITING_REVIEW'
                        ? 'Review your timeline phases before beginning milestone delivery in Project Progress.'
                        : executionUiState === 'COMPLETED'
                          ? 'Your phase-wise timeline is active in Project Progress.'
                          : executionUiState === 'FAILED'
                            ? 'Check the error below before retrying activation.'
                            : 'Activate your phase-wise timeline and move this project into your Project Progress workspace.'}
                </p>
                {startWorkError && (
                  <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {startWorkError}
                      {startWorkRequestId ? ` (Request ID: ${startWorkRequestId})` : ''}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(executionUiState === 'COMPLETED' || executionUiState === 'AWAITING_REVIEW' || activationStatus?.project_activated) && (
                  <>
                    {executionUiState === 'AWAITING_REVIEW' && (
                      <Link
                        href={`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/implementation-plan`}
                        className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50"
                      >
                        <ListChecks className="size-4" aria-hidden="true" />
                        Review Timeline
                      </Link>
                    )}
                    {activationStatus?.project_activated && (
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/project-progress/${encodeURIComponent(session.session_id)}?tab=timeline`)}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900"
                      >
                        <PlayCircle className="size-4" aria-hidden="true" />
                        Open Project Progress
                      </button>
                    )}
                  </>
                )}

                {executionUiState === 'FAILED' && (
                  <button
                    type="button"
                    disabled={startingWork}
                    onClick={async () => {
                      if (startingWork) return
                      setStartingWork(true)
                      setExecutionUiState('GENERATING_TIMELINE')
                      setStartWorkError('')
                      setStartWorkRequestId('')
                      try {
                        const updated = await retryProjectTimeline(session.session_id)
                        applyActivationSnapshot(updated)
                        if (updated.project_activated && updated.timeline_operation_status === 'COMPLETED') {
                          navigate(`/dashboard/project-progress/${encodeURIComponent(session.session_id)}?tab=timeline`)
                        }
                      } catch (err) {
                        setExecutionUiState('FAILED')
                        setStartWorkError(err instanceof Error ? err.message : 'Unable to retry timeline generation.')
                        setStartWorkRequestId(err instanceof ApiRequestError && err.requestId ? err.requestId : '')
                      } finally {
                        setStartingWork(false)
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                  >
                    {startingWork ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
                    {startingWork ? 'Retrying timeline...' : 'Retry Timeline Generation'}
                  </button>
                )}

                {(executionUiState === 'IDLE' || executionUiState === 'ACTIVATING' || executionUiState === 'GENERATING_TIMELINE') && (
                  <button
                    type="button"
                    disabled={startingWork || executionUiState === 'ACTIVATING' || executionUiState === 'GENERATING_TIMELINE'}
                    onClick={async () => {
                      if (startingWork) return
                      setStartingWork(true)
                      setExecutionUiState('ACTIVATING')
                      setStartWorkError('')
                      setStartWorkRequestId('')
                      try {
                        await startWorkingOnProject(session.session_id)
                        const snapshot = await getProjectActivationStatus(session.session_id)
                        applyActivationSnapshot(snapshot)
                        if (snapshot.project_activated && snapshot.timeline_operation_status === 'COMPLETED') {
                          navigate(`/dashboard/project-progress/${encodeURIComponent(session.session_id)}?tab=timeline`)
                        }
                      } catch (err) {
                        setExecutionUiState('FAILED')
                        setStartWorkError(err instanceof Error ? err.message : 'Unable to start working on this project.')
                        setStartWorkRequestId(err instanceof ApiRequestError && err.requestId ? err.requestId : '')
                      } finally {
                        setStartingWork(false)
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
                  >
                    {startingWork || executionUiState === 'ACTIVATING' || executionUiState === 'GENERATING_TIMELINE' ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <PlayCircle className="size-4" aria-hidden="true" />
                    )}
                    {executionUiState === 'ACTIVATING'
                      ? 'Activating project...'
                      : executionUiState === 'GENERATING_TIMELINE'
                        ? 'Generating project timeline...'
                        : 'Start Working & Move to Project Progress'}
                  </button>
                )}
              </div>
            </section>
          )}

          {user?.role === 'FREELANCER' && (
            <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Project estimate</p>
                <h2 className="mt-1 text-base font-semibold">Prepare or review your cost proposal</h2>
                <p className="mt-1 text-sm text-muted-foreground">Price the feasibility workstreams and send your estimate to the client from its dedicated page.</p>
              </div>
              <Link href={`/dashboard/clarification-sessions/${encodeURIComponent(session.session_id)}/cost-estimate`} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
                Open cost estimate <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </section>
          )}

          <ProjectPhaseTimeline
            sessionId={session.session_id}
            feasibilityReport={feasibilityReport}
            role={user?.role === 'FREELANCER' ? 'FREELANCER' : user?.role === 'ADMIN' ? 'ADMIN' : 'CLIENT'}
            currentUserId={user?.id}
            currentUserName={user?.full_name}
          />

        </>
      )}

      {!clientQuizOnly && user?.role !== 'FREELANCER' && <>
      <RequirementReview session={session} />

      {!generatedBrief && session.progress.completion_status !== 'complete' && (
        <p className="rounded-lg border bg-white/60 p-3 text-sm text-muted-foreground">
          No brief is available to print yet. Complete the clarification session and generate a draft first.
        </p>
      )}

      {canAnswerClarifications
        && session.progress.completion_status === 'complete'
        && !session.generated_brief_id
        && !generatedBrief && (
        <section className="glass-panel flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Ready for your project brief?</h2>
            <p className="mt-1 text-sm text-muted-foreground">Generate an editable draft using the original request and your answers first, then generate your feasibility report below.</p>
          </div>
          <button
            type="button"
            disabled={generatingBrief}
            onClick={() => void generateBrief(false)}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] bg-primary px-4 text-sm font-semibold leading-none whitespace-nowrap text-primary-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {generatingBrief ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <FileText className="size-4 shrink-0" aria-hidden="true" />}
            {generatingBrief ? 'Generating draft...' : session.generated_brief_id ? 'Open saved draft' : 'Generate project brief'}
          </button>
        </section>
      )}
      {canProceedWithOptionalUnresolved && (
        <section className="glass-panel flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-foreground">All required questions answered</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              You can generate your draft project brief now while keeping {session.progress.remaining_questions} optional open question(s) visible as unresolved.
            </p>
          </div>
          <button
            type="button"
            disabled={generatingBrief}
            onClick={() => void generateBrief(true)}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-amber-300 bg-white px-4 text-sm font-semibold leading-none whitespace-nowrap text-amber-950 hover:bg-amber-50 disabled:pointer-events-none disabled:opacity-50"
          >
            {generatingBrief ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <FileText className="size-4 shrink-0" aria-hidden="true" />}
            Proceed with unresolved questions
          </button>
        </section>
      )}
      {!canAnswerClarifications && !generatedBrief && session.progress.completion_status === 'complete' && (
        <p className="rounded-lg border bg-white/60 p-3 text-sm text-muted-foreground">
          No generated PRD has been published by the project owner yet.
        </p>
      )}
      {briefError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{briefError}</p>}
      {error && session && !question && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {generatedBrief && (
        <div ref={briefSectionRef}>
          <PrdBriefEditor
            key={generatedBrief.brief_id}
            sessionId={session.session_id}
            initialBrief={generatedBrief}
            session={session}
            feasibilityReport={feasibilityReport}
            readOnly={!canAnswerClarifications}
            versionHistory={session.generated_brief_history}
            onSaved={handleBriefSaved}
          />
        </div>
      )}

      <SectionErrorBoundary fallback="Feasibility data could not be loaded">
        <FeasibilityDashboard
          sessionId={session.session_id}
          report={feasibilityReport}
          loading={feasibilityLoading}
          loadError={feasibilityError}
          session={session}
          readOnly={!canAnswerClarifications}
          userRole={user?.role === 'ADMIN' ? 'ADMIN' : 'CLIENT'}
          canApprovePlan={user?.role === 'CLIENT' || user?.role === 'ADMIN'}
          onReportChange={(nextReport) => {
            setFeasibilityReport(nextReport)
            setFeasibilityError('')
          }}
          onRetryLoad={() => void refreshFeasibility(session.session_id)}
          onJumpToQuestion={jumpToQuestion}
        />
      </SectionErrorBoundary>

      {canAnswerClarifications ? (
        <div className="space-y-4">
          <FreelancerAssignmentPanel sessionId={session.session_id} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="rounded-xl border border-slate-200 bg-white/75 px-4 py-3 text-sm text-slate-600" role="status">
            <strong>Read-only review mode:</strong> You are viewing an assigned project. Only the project owner or an administrator can edit clarification answers, manage assignments, assess feasibility, or edit the PRD.
          </p>
          {clientProfile && (
            <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Project client</p>
                <p className="mt-0.5 text-sm font-semibold text-foreground">
                  {clientProfile.full_name}
                  {clientProfile.organization_name ? ` · ${clientProfile.organization_name}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  {clientProfile.headline || 'Client profile available for your assigned project.'}
                </p>
              </div>
              <Link
                href={`/dashboard/clients/${encodeURIComponent(clientProfile.user_id)}`}
                className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100"
              >
                View client profile
              </Link>
            </div>
          )}
        </div>
      )}
      </>}
    </div>
  )
}
