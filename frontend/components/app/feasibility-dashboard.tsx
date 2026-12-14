'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Cpu,
  GitBranch,
  HelpCircle,
  History,
  Layers,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { AiAnalysisLoader } from '@/components/ui/ai-loader'
import { BriefReadyAiMark } from '@/components/ui/briefready-ai-mark'
import { Link } from '@/components/navigation/link'
import {
  assessSessionFeasibility,
  getSessionFeasibilityHistory,
  requestSessionFeasibilityRevision,
  resolveSessionFeasibilityRevision,
  updateSessionFeasibilityApprovals,
  getSessionCostProposal,
  type AdvisoryRecommendation,
  type ClarificationSession,
  type FeasibilityEvidenceRef,
  type FeasibilityReport,
  type FeasibilityRevisionRequestEntry,
  type ProjectCostProposal,
  type RecommendationDecisionRecord,
  type RevisionTargetArea,
} from '@/lib/clarification-api'
import {
  AI_SUGGESTION_LABEL,
  buildFeasibilityDimensions,
  buildMissingInformationItems,
  buildRiskAndConflictItems,
  dedupeKnowledgeSources,
  DIMENSION_STATUS_META,
  formatCurrencyRange,
  formatFeasibilityDate,
  formatBudgetOverride,
  normalizeFeasibilityReport,
  RECOMMENDATION_CATEGORY_LABELS,
  RECOMMENDATION_TARGET_DIMENSION_LABELS,
  REVISION_STATUS_META,
  REVISION_TARGET_AREA_LABELS,
  RISK_SEVERITY_META,
  safeFeasibilityErrorMessage,
  VERDICT_META,
} from '@/lib/feasibility'

const DIMENSION_ICONS = {
  technical: Cpu,
  budget: CircleDollarSign,
  timeline: CalendarClock,
  dependencies: GitBranch,
  conflicts: ShieldAlert,
} as const

const SUPPORTED_BUDGET_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'] as const
const FEASIBILITY_REPORT_PAGES = [
  'Overall assessment',
  'Feasibility dimensions',
  'Budget and risks',
  'Recommendations and open information',
  'Effort and cost',
  'Delivery plan and review',
] as const

function EvidenceList({ refs }: { refs: FeasibilityEvidenceRef[] }) {
  if (!refs.length) return null
  return (
    <div className="mt-3 space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        Supporting evidence
      </p>
      {refs.map((ref, idx) => (
        <div
          key={`${ref.requirement_id ?? 'ev'}-${ref.question_id ?? idx}`}
          className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
        >
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span className="font-mono font-semibold text-slate-700">
              {ref.requirement_id || ref.question_id || 'Scope source'}
            </span>
            <span>· {ref.information_source.replace('_', ' ')}</span>
            {ref.verified && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                Verified
              </span>
            )}
          </div>
          {ref.source_quote && (
            <blockquote className="mt-1 whitespace-pre-wrap border-l-2 border-emerald-400 pl-2 text-slate-700">
              {ref.source_quote}
            </blockquote>
          )}
          {ref.answer_excerpt && (
            <p className="mt-1 whitespace-pre-wrap rounded bg-sky-50/70 px-2 py-1 text-sky-900">
              Client answer: {ref.answer_excerpt}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

function RecommendationBadgeCard({
  rec,
  decisionRecord,
  readOnly,
  busy,
  onReview,
  onDefer,
}: {
  rec: AdvisoryRecommendation
  decisionRecord?: RecommendationDecisionRecord
  readOnly: boolean
  busy: boolean
  onReview: (decision: 'accepted' | 'ignored') => void
  onDefer?: () => void
}) {
  const categoryLabel = RECOMMENDATION_CATEGORY_LABELS[rec.category] ?? rec.category
  const targetDimensionLabel = RECOMMENDATION_TARGET_DIMENSION_LABELS[rec.target_dimension] ?? rec.target_dimension
  return (
    <article className="rounded-lg border border-violet-200 bg-violet-50/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-800">
            {categoryLabel} · {targetDimensionLabel}
          </p>
          <h4 className="mt-0.5 text-sm font-semibold text-slate-900">{rec.title}</h4>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#075B46]">
          <BriefReadyAiMark className="size-3" />
          {AI_SUGGESTION_LABEL}
        </span>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-slate-700">{rec.recommendation}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-violet-200/70 pt-3">
        <p className="text-xs text-slate-600">
          {decisionRecord?.decision && decisionRecord.decision !== 'pending'
            ? `Client decision: ${decisionRecord.decision}`
            : 'This suggestion does not change the confirmed project scope.'}
        </p>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || decisionRecord?.decision === 'accepted'} onClick={() => onReview('accepted')} className="rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">
              {busy ? 'Saving…' : 'Accept suggestion'}
            </button>
            {onDefer && (
              <button type="button" disabled={busy || decisionRecord?.decision === 'deferred'} onClick={onDefer} className="rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50">
                Defer
              </button>
            )}
            <button type="button" disabled={busy || decisionRecord?.decision === 'ignored'} onClick={() => onReview('ignored')} className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Dismiss
            </button>
          </div>
        )}
      </div>
      {rec.plain_language_risk_addressed && (
        <p className="mt-2 text-xs text-slate-600">
          <strong className="text-slate-800">Risk addressed:</strong> {rec.plain_language_risk_addressed}
        </p>
      )}

      {rec.related_requirement_ids.length > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          Related items:{' '}
          <span className="font-mono text-slate-700">{rec.related_requirement_ids.join(', ')}</span>
        </p>
      )}

      {rec.source_references.length > 0 && (
        <div className="mt-2.5 border-t border-violet-200/70 pt-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Source references
          </p>
          <ul className="mt-1 space-y-1 text-xs text-slate-600">
            {rec.source_references.map((src) => (
              <li key={src.doc_id}>
                <span className="font-medium text-slate-800">{src.title}</span> — {src.source}{' '}
                <span className="font-mono text-[11px] text-slate-400">({src.doc_id})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  )
}

export interface FeasibilityDashboardProps {
  sessionId: string
  report: FeasibilityReport | null
  loading?: boolean
  loadError?: string
  session?: Partial<ClarificationSession> | null
  readOnly?: boolean
  canApprovePlan?: boolean
  userRole?: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  onReportChange?: (report: FeasibilityReport) => void
  onRetryLoad?: () => void
  onJumpToQuestion?: (questionId: string) => void
  onFindFreelancer?: () => void
  onCostProposalChange?: (proposal: ProjectCostProposal | null) => void
}

export function FeasibilityDashboard({
  sessionId,
  report: rawReport,
  loading = false,
  loadError = '',
  session = null,
  readOnly = false,
  canApprovePlan,
  userRole,
  onReportChange,
  onRetryLoad,
  onJumpToQuestion,
  onFindFreelancer,
  onCostProposalChange,
}: FeasibilityDashboardProps) {
  const effectiveCanApprovePlan = canApprovePlan ?? (userRole === 'CLIENT' || userRole === 'FREELANCER')
  const [selectedVersionReport, setSelectedVersionReport] = useState<FeasibilityReport | null>(null)
  const activeRawReport = selectedVersionReport ?? rawReport
  const report = useMemo(() => (activeRawReport ? normalizeFeasibilityReport(activeRawReport) : null), [activeRawReport])
  const [history, setHistory] = useState<FeasibilityReport[]>([])
  const [reportPageIndex, setReportPageIndex] = useState(0)
  const [printingAllPages, setPrintingAllPages] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [updatingApprovals, setUpdatingApprovals] = useState(false)
  const [actionError, setActionError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [showConstraintInputs, setShowConstraintInputs] = useState(false)
  const [showAllRisks, setShowAllRisks] = useState(false)
  const [budgetInput, setBudgetInput] = useState('')
  const [budgetCurrency, setBudgetCurrency] = useState<(typeof SUPPORTED_BUDGET_CURRENCIES)[number]>('INR')
  const [deadlineInput, setDeadlineInput] = useState('')
  const [hourlyRateInput, setHourlyRateInput] = useState('')
  const [reviewBusyId, setReviewBusyId] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [showRevisionForm, setShowRevisionForm] = useState(false)
  const [revisionTargetArea, setRevisionTargetArea] = useState<RevisionTargetArea>('effort_estimate')
  const [revisionReason, setRevisionReason] = useState('')
  const [revisionSuggestion, setRevisionSuggestion] = useState('')
  const [submittingRevision, setSubmittingRevision] = useState(false)
  const [revisionError, setRevisionError] = useState('')
  const [resolvingRevisionId, setResolvingRevisionId] = useState('')
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({})
  const [costProposal, setCostProposal] = useState<ProjectCostProposal | null>(null)
  const inFlightRef = useRef(false)
  const isFreelancerView = userRole === 'FREELANCER'
  const canManageScope = !readOnly && !isFreelancerView

  const loadCostProposal = useCallback(async () => {
    if (!sessionId) return
    try {
      const proposal = await getSessionCostProposal(sessionId)
      setCostProposal(proposal)
      onCostProposalChange?.(proposal)
    } catch {
      setCostProposal(null)
      onCostProposalChange?.(null)
    }
  }, [sessionId, onCostProposalChange])

  useEffect(() => {
    setSelectedVersionReport(null)
  }, [rawReport?.report_id])

  useEffect(() => {
    if (!rawReport) return
    const statedBudget = rawReport.stated_budget_override ?? rawReport.budget_feasibility?.stated_budget ?? ''
    const currencyMatch = statedBudget.match(/\b(INR|USD|EUR|GBP|CAD|AUD)\b/i)
    if (currencyMatch) setBudgetCurrency(currencyMatch[1].toUpperCase() as typeof budgetCurrency)
    setBudgetInput(statedBudget.replace(/^\s*(INR|USD|EUR|GBP|CAD|AUD)\s*/i, '').trim())
    setDeadlineInput(rawReport.stated_deadline_override ?? rawReport.timeline_feasibility?.stated_deadline ?? '')
  }, [rawReport?.report_id])

  useEffect(() => {
    setReportPageIndex(0)
  }, [report?.report_id])

  useEffect(() => {
    if (!printingAllPages) return
    const afterPrint = () => setPrintingAllPages(false)
    window.addEventListener('afterprint', afterPrint)
    const frame = window.requestAnimationFrame(() => window.print())
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [printingAllPages])

  useEffect(() => {
    if (!sessionId || !rawReport) {
      setHistory([])
      return
    }
    let cancelled = false
    void getSessionFeasibilityHistory(sessionId)
      .then((items) => {
        if (!cancelled && Array.isArray(items)) {
          setHistory(items)
        }
      })
      .catch(() => {
        // Non-blocking: latest report stays visible if history endpoint is unavailable.
      })
    return () => {
      cancelled = true
    }
  }, [sessionId, rawReport?.report_id, rawReport?.updated_at])

  useEffect(() => {
    if (!sessionId) {
      setCostProposal(null)
      onCostProposalChange?.(null)
      return
    }
    void loadCostProposal()
  }, [sessionId, rawReport?.report_id, onCostProposalChange, loadCostProposal])

  async function reviewRecommendation(rec: AdvisoryRecommendation, decision: 'accepted' | 'ignored') {
    if (!report || updatingApprovals) return
    setReviewBusyId(rec.id)
    setUpdatingApprovals(true)
    setReviewError('')
    try {
      const updated = await updateSessionFeasibilityApprovals(sessionId, {
        report_id: report.report_id,
        recommendation_decisions: { [rec.id]: decision },
      })
      setSelectedVersionReport(updated)
      if (!rawReport || updated.report_id === rawReport.report_id) onReportChange?.(updated)
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : 'Recommendation decision could not be saved.')
    } finally {
      setReviewBusyId('')
      setUpdatingApprovals(false)
    }
  }

  const dimensions = useMemo(() => (report ? buildFeasibilityDimensions(report) : []), [report])
  const risks = useMemo(() => (report ? buildRiskAndConflictItems(report) : []), [report])
  const visibleRisks = useMemo(() => {
    const severityRank = { critical: 0, high: 1, medium: 2, low: 3 } as const
    const prioritized = [...risks].sort(
      (left, right) => severityRank[left.severity] - severityRank[right.severity],
    )
    return showAllRisks ? prioritized : prioritized.slice(0, 3)
  }, [risks, showAllRisks])
  const visibleCostItems = useMemo(
    () => report?.cost_estimate?.line_items.filter(
      (item) => item.necessity === 'required' || item.effort_hours_max > 0,
    ) ?? [],
    [report?.cost_estimate?.line_items],
  )
  const missingItems = useMemo(
    () => (report ? buildMissingInformationItems(report, session) : []),
    [report, session],
  )
  const knowledgeSources = useMemo(
    () => dedupeKnowledgeSources(report?.knowledge_references_used),
    [report],
  )

  async function runAssessment(forceRefresh: boolean) {
    if (inFlightRef.current || assessing || !sessionId) return
    if (userRole === 'CLIENT' && (!Number.isFinite(Number(budgetInput)) || Number(budgetInput) <= 0 || !deadlineInput.trim())) {
      setActionError('Enter both a project budget and expected completion date or duration before generating the feasibility report.')
      setShowConstraintInputs(true)
      return
    }
    inFlightRef.current = true
    setAssessing(true)
    setActionError('')
    setStatusMessage('')
    try {
      const parsedRate = Number(hourlyRateInput)
      const updated = await assessSessionFeasibility(sessionId, {
        force_refresh: forceRefresh,
        stated_budget: formatBudgetOverride(budgetInput, budgetCurrency),
        stated_deadline: deadlineInput.trim() || undefined,
        hourly_rate_override:
          hourlyRateInput.trim() && Number.isFinite(parsedRate) && parsedRate >= 1
            ? parsedRate
            : undefined,
        hourly_rate_currency: budgetCurrency,
      })
      setSelectedVersionReport(null)
      onReportChange?.(updated)
      setStatusMessage(
        forceRefresh
          ? `Project Intelligence report v${updated.report_version} refreshed (previous versions preserved).`
          : `Project Intelligence report v${updated.report_version} generated.`,
      )
      setShowConstraintInputs(false)
    } catch (cause) {
      setActionError(
        safeFeasibilityErrorMessage(cause, 'The feasibility assessment could not be completed. Please try again.'),
      )
    } finally {
      inFlightRef.current = false
      setAssessing(false)
    }
  }

  async function deferRecommendation(rec: AdvisoryRecommendation) {
    if (!report || updatingApprovals) return
    setReviewBusyId(rec.id)
    setUpdatingApprovals(true)
    setReviewError('')
    try {
      const updated = await updateSessionFeasibilityApprovals(sessionId, {
        report_id: report.report_id,
        recommendation_decisions: { [rec.id]: 'deferred' },
      })
      setSelectedVersionReport(updated)
      if (!rawReport || updated.report_id === rawReport.report_id) {
        onReportChange?.(updated)
      }
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : 'Recommendation decision could not be saved.')
    } finally {
      setReviewBusyId('')
      setUpdatingApprovals(false)
    }
  }

  async function handlePlanApproval() {
    if (!report || updatingApprovals) return
    setUpdatingApprovals(true)
    setActionError('')
    setStatusMessage('')
    try {
      const updated = await updateSessionFeasibilityApprovals(sessionId, {
        report_id: report.report_id,
        approve_plan: true,
      })
      setSelectedVersionReport(updated)
      if (!rawReport || updated.report_id === rawReport.report_id) {
        onReportChange?.(updated)
      }
      setStatusMessage(`Plan approval recorded for report v${updated.report_version}.`)
    } catch (cause) {
      setActionError(safeFeasibilityErrorMessage(cause, 'Could not record plan approval.'))
    } finally {
      setUpdatingApprovals(false)
    }
  }

  async function handleRequestRevision() {
    if (!report || submittingRevision || !sessionId) return
    const reason = revisionReason.trim()
    const suggested = revisionSuggestion.trim()
    if (reason.length < 5 || suggested.length < 5) {
      setRevisionError('Provide both a clear reason and suggested correction (at least 5 characters each).')
      return
    }
    setSubmittingRevision(true)
    setRevisionError('')
    setStatusMessage('')
    try {
      const updated = await requestSessionFeasibilityRevision(sessionId, {
        report_id: report.report_id,
        target_area: revisionTargetArea,
        reason,
        suggested_correction: suggested,
      })
      setSelectedVersionReport(updated)
      if (!rawReport || updated.report_id === rawReport.report_id) {
        onReportChange?.(updated)
      }
      setRevisionReason('')
      setRevisionSuggestion('')
      setShowRevisionForm(false)
      setStatusMessage(`Feasibility revision request submitted on report v${updated.report_version}.`)
    } catch (cause) {
      setRevisionError(safeFeasibilityErrorMessage(cause, 'Could not submit feasibility revision request.'))
    } finally {
      setSubmittingRevision(false)
    }
  }

  async function handleResolveRevision(
    entry: FeasibilityRevisionRequestEntry,
    status: 'addressed' | 'dismissed',
  ) {
    if (!report || resolvingRevisionId || !sessionId) return
    setResolvingRevisionId(entry.id)
    setRevisionError('')
    setStatusMessage('')
    try {
      const note = resolutionNotes[entry.id]?.trim() || undefined
      const updated = await resolveSessionFeasibilityRevision(sessionId, entry.id, {
        report_id: report.report_id,
        status,
        client_response_note: note ?? null,
      })
      setSelectedVersionReport(updated)
      if (!rawReport || updated.report_id === rawReport.report_id) {
        onReportChange?.(updated)
      }
      setStatusMessage(`Revision request ${entry.id} marked as ${status}.`)
    } catch (cause) {
      setRevisionError(safeFeasibilityErrorMessage(cause, 'Could not update feasibility revision request.'))
    } finally {
      setResolvingRevisionId('')
    }
  }

  const budgetMissing = !report?.budget_feasibility?.budget_provided || report?.budget_feasibility?.status === 'insufficient_information'
  const deadlineMissing = !report?.timeline_feasibility?.deadline_provided || report?.timeline_feasibility?.status === 'insufficient_information'
  const reportHasRequiredConstraints = Boolean(report?.budget_feasibility?.budget_provided && report?.timeline_feasibility?.deadline_provided)
  const requiredInputsProvided = Number.isFinite(Number(budgetInput)) && Number(budgetInput) > 0 && Boolean(deadlineInput.trim())
  const shouldShowConstraintInputs = showConstraintInputs || (userRole === 'CLIENT' && (!report || budgetMissing || deadlineMissing))
  const currentUserPlanApproval = userRole === 'CLIENT'
    ? report?.plan_approval?.client_approved
    : userRole === 'FREELANCER'
      ? report?.plan_approval?.freelancer_approved
      : false
  const showPlanApprovalAction = Boolean(
    report
    && effectiveCanApprovePlan
    && (userRole === 'CLIENT' || userRole === 'FREELANCER')
    && Boolean(report.timeline_plan)
    && report.timeline_plan?.plan_available !== false,
  )

  const constraintForm = shouldShowConstraintInputs && (
    <div className="mt-4 grid gap-3 rounded-xl border-2 border-emerald-400 bg-emerald-50/70 p-4 shadow-sm sm:grid-cols-2">
      <div className="flex items-center gap-2 border-b border-emerald-200 pb-2 sm:col-span-2">
        <CircleDollarSign className="size-4 text-emerald-700" aria-hidden="true" />
        <p className="text-xs font-bold uppercase tracking-wider text-emerald-900">
          Project budget, timeline &amp; rate configuration
        </p>
      </div>
      <div>
        <label htmlFor="feasibility-budget-input" className="block text-xs font-bold text-emerald-950">
          Project budget <span className="text-rose-700">(required)</span>
        </label>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
          <input
            id="feasibility-budget-input"
            type="number"
            min="0.01"
            step="any"
            required
            disabled={assessing}
            value={budgetInput}
            onChange={(event) => setBudgetInput(event.target.value)}
            placeholder="e.g., 20000"
            className="w-full rounded-md border-2 border-emerald-400 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          />
          <label htmlFor="feasibility-budget-currency" className="sr-only">Budget and planning currency</label>
          <select
            id="feasibility-budget-currency"
            disabled={assessing}
            value={budgetCurrency}
            onChange={(event) => setBudgetCurrency(event.target.value as typeof budgetCurrency)}
            className="rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            {SUPPORTED_BUDGET_CURRENCIES.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="feasibility-deadline-input" className="block text-xs font-semibold text-slate-700">
          Expected completion date or duration <span className="text-rose-700">(required)</span>
        </label>
        <input
          id="feasibility-deadline-input"
          type="text"
          maxLength={200}
          required
          disabled={assessing}
          value={deadlineInput}
          onChange={(event) => setDeadlineInput(event.target.value)}
          placeholder="e.g., Launch in 8 weeks or by 15 March 2027"
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        />
      </div>
      <div>
        <label htmlFor="feasibility-hourly-rate-input" className="block text-xs font-semibold text-slate-700">
          Optional planning hourly rate ({budgetCurrency}/hr)
        </label>
        <input
          id="feasibility-hourly-rate-input"
          type="number"
          min="1"
          step="any"
          disabled={assessing}
          value={hourlyRateInput}
          onChange={(event) => setHourlyRateInput(event.target.value)}
          placeholder="Enter your rate; leave blank to show effort only"
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        />
      </div>
      <p className="text-xs text-slate-500 sm:col-span-2">
        Provide a budget and an expected completion date or duration so the feasibility analysis can assess both constraints. The hourly rate is optional; cloud, AI usage, and third-party charges remain quote-required.
      </p>
      <div className="flex justify-end sm:col-span-2">
        <button
          type="button"
          disabled={assessing || readOnly || (userRole === 'CLIENT' && !requiredInputsProvided)}
          onClick={() => void runAssessment(Boolean(report))}
          className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
        >
          {assessing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
          {assessing
            ? 'Saving details…'
            : report
              ? 'Save details & reassess'
              : 'Save details & generate report'}
        </button>
      </div>
    </div>
  )

  return (
    <section
      id="feasibility-dashboard"
      aria-label="Feasibility validation dashboard"
      className="relative min-w-0 scroll-mt-24 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#075B46] ring-1 ring-emerald-200/80">
            <Layers className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-800">
              Feasibility validation
            </p>
            <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-950">
              Project Feasibility &amp; Risk Analysis
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Evaluate the technical approach, project constraints, dependencies, timeline, budget, and unresolved scope decisions.
            </p>
          </div>
        </div>

        {report && canManageScope && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConstraintInputs((prev) => !prev)}
              disabled={assessing || (userRole === 'CLIENT' && (budgetMissing || deadlineMissing))}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border px-3 text-xs font-semibold leading-none whitespace-nowrap transition disabled:opacity-50 ${
                budgetMissing
                  ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:bg-emerald-100'
              }`}
            >
              <CircleDollarSign className={`size-3.5 shrink-0 ${budgetMissing ? 'text-amber-700' : 'text-emerald-700'}`} aria-hidden="true" />
              {userRole === 'CLIENT' && (budgetMissing || deadlineMissing)
                ? 'Budget & timeline required'
                : showConstraintInputs ? 'Hide constraints' : 'Edit budget / deadline'}
            </button>
            <button
              type="button"
              onClick={() => setPrintingAllPages(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-slate-200 bg-white px-3 text-xs font-semibold leading-none whitespace-nowrap text-slate-700 hover:bg-slate-50"
            >
              <Printer className="size-3.5 shrink-0" aria-hidden="true" />
              Print Report
            </button>
            <button
              type="button"
              disabled={assessing}
              onClick={() => void runAssessment(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-slate-200 bg-white px-3 text-xs font-semibold leading-none whitespace-nowrap text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {assessing ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              {assessing ? 'Reassessing…' : 'Reassess'}
            </button>
            {userRole === 'CLIENT' && onFindFreelancer && (
              <button
                type="button"
                onClick={onFindFreelancer}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] bg-[#075B46] px-3.5 text-xs font-semibold leading-none whitespace-nowrap text-white shadow-xs transition hover:bg-[#094e3a]"
              >
                Next: Find a freelancer <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            )}
            {userRole === 'CLIENT' && reportHasRequiredConstraints && (
              <Link
                href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/cost-estimate`}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold leading-none whitespace-nowrap text-emerald-900 hover:bg-emerald-100"
              >
                {costProposal ? 'Review cost estimate' : 'Cost estimate'} <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}

        {report && isFreelancerView && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRevisionForm((prev) => !prev)}
              disabled={submittingRevision}
              className="inline-flex items-center gap-1.5 rounded-md border-2 border-indigo-500 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-950 shadow-sm transition hover:bg-indigo-100 disabled:opacity-50"
            >
              <ShieldAlert className="size-4 text-indigo-700" aria-hidden="true" />
              {showRevisionForm ? 'Close revision form' : 'Request Feasibility Revision'}
            </button>
          </div>
        )}

        {showPlanApprovalAction && report && (
          <div className="flex items-center">
            {report.is_stale ? (
              <span className="inline-flex h-9 items-center rounded-[9px] border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900">
                Reassess before approval
              </span>
            ) : currentUserPlanApproval ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="size-3.5" aria-hidden="true" /> Approved by you
              </span>
            ) : (
              <button
                type="button"
                disabled={updatingApprovals || assessing}
                onClick={() => void handlePlanApproval()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[9px] bg-[#075B46] px-3.5 text-xs font-semibold leading-none whitespace-nowrap text-white shadow-xs transition hover:bg-[#094e3a] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingApprovals
                  ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  : <Check className="size-3.5" aria-hidden="true" />}
                {updatingApprovals
                  ? 'Saving approval…'
                  : userRole === 'FREELANCER'
                    ? 'Approve as freelancer'
                    : 'Approve project plan'}
              </button>
            )}
          </div>
        )}
      </div>

      {canManageScope && constraintForm}

      {report && isFreelancerView && showRevisionForm && (
        <div className="mt-4 rounded-xl border-2 border-indigo-300 bg-indigo-50/70 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-indigo-200 pb-2">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-950">
              Request Feasibility Revision (Version {report.report_version})
            </p>
            <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-800 border border-indigo-200">
              Does not alter client-confirmed scope
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="feasibility-revision-area" className="block text-xs font-semibold text-slate-800">
                Section or estimate to challenge
              </label>
              <select
                id="feasibility-revision-area"
                value={revisionTargetArea}
                disabled={submittingRevision}
                onChange={(event) => setRevisionTargetArea(event.target.value as RevisionTargetArea)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              >
                {(Object.keys(REVISION_TARGET_AREA_LABELS) as RevisionTargetArea[]).map((areaKey) => (
                  <option key={areaKey} value={areaKey}>
                    {REVISION_TARGET_AREA_LABELS[areaKey]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="feasibility-revision-reason" className="block text-xs font-semibold text-slate-800">
                Why needs revision
              </label>
              <textarea
                id="feasibility-revision-reason"
                rows={3}
                disabled={submittingRevision}
                value={revisionReason}
                onChange={(event) => setRevisionReason(event.target.value)}
                placeholder="e.g., Payment webhook reconciliation and retry handling add backend testing effort."
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              />
            </div>
            <div>
              <label htmlFor="feasibility-revision-suggestion" className="block text-xs font-semibold text-slate-800">
                Suggested adjustment
              </label>
              <textarea
                id="feasibility-revision-suggestion"
                rows={3}
                disabled={submittingRevision}
                value={revisionSuggestion}
                onChange={(event) => setRevisionSuggestion(event.target.value)}
                placeholder="e.g., Increase backend integration estimate by 12–16 hours and add a dependency risk item."
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              />
            </div>
          </div>
          {revisionError && (
            <p role="alert" className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-800">
              {revisionError}
            </p>
          )}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={submittingRevision}
              onClick={() => setShowRevisionForm(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingRevision}
              onClick={() => void handleRequestRevision()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {submittingRevision && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {submittingRevision ? 'Submitting…' : 'Submit revision request'}
            </button>
          </div>
        </div>
      )}

      {statusMessage && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          {statusMessage}
        </p>
      )}

      {(loadError || actionError) && (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
          <span>{actionError || loadError}</span>
          {loadError && onRetryLoad && !actionError && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {/* Loading state */}
      {loading && !report && (
        <div role="status" className="mt-6 flex items-center justify-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-8 text-sm text-slate-600">
          <Loader2 className="size-5 animate-spin text-emerald-700" aria-hidden="true" />
          Checking saved feasibility report…
        </div>
      )}

      {/* Empty / Generating state */}
      {!loading && !report && assessing && (
        <div className="mt-6 rounded-xl border border-emerald-200/80 bg-emerald-50/35">
          <AiAnalysisLoader
            heading="Analyzing project feasibility"
            description="Evaluating confirmed requirements, technical constraints, budget and timeline inputs, and open scope risks."
          />
        </div>
      )}

      {!loading && !report && !assessing && (
        <div className="mt-6 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-6 text-center sm:p-8">
          <Layers className="mx-auto size-8 text-emerald-700" aria-hidden="true" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No feasibility report has been generated yet
          </h3>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-600">
            Run a feasibility check to review technical complexity, measurable budget/timeline constraints, dependencies, conflicts, and open information gaps grounded in this session.
          </p>
          {!readOnly ? (
            userRole === 'CLIENT' ? (
              <p className="mt-5 text-xs font-medium text-emerald-900">
                Complete the required project budget and expected completion details above to generate the report.
              </p>
            ) : (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={assessing}
                  onClick={() => void runAssessment(false)}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {assessing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
                  {assessing ? 'Generating feasibility report…' : 'Generate Feasibility Report'}
                </button>
                <button
                  type="button"
                  disabled={assessing}
                  onClick={() => setShowConstraintInputs((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-md border-2 border-emerald-600 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-950 shadow-sm ring-2 ring-emerald-500/20 transition hover:bg-emerald-100 disabled:opacity-50"
                >
                  <CircleDollarSign className="size-4 text-emerald-700" aria-hidden="true" />
                  {showConstraintInputs ? 'Hide budget / deadline inputs' : 'Provide budget / deadline'}
                </button>
              </div>
            )
          ) : (
            <p className="mt-4 text-xs font-medium text-slate-500">
              Only the project owner or an admin can generate or refresh a feasibility assessment.
            </p>
          )}
        </div>
      )}

      {/* Loaded Report */}
      {report && (
        <div className="mt-6 space-y-7">
          {report.is_stale && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <p className="font-semibold">This feasibility report is stale</p>
                  <p className="text-xs text-amber-900">
                    {report.stale_reason || 'Clarification answers or brief scope changed since this report was generated.'}
                  </p>
                </div>
              </div>
              {canManageScope && (
                <button
                  type="button"
                  disabled={assessing}
                  onClick={() => void runAssessment(true)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-950 disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {assessing ? 'Reassessing…' : 'Reassess now'}
                </button>
              )}
            </div>
          )}

          <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[190px_minmax(0,1fr)]">
            <label className="grid gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 print:hidden xl:hidden">
              <span className="text-xs font-semibold text-slate-700">Report section</span>
              <select value={reportPageIndex} onChange={(event) => setReportPageIndex(Number(event.target.value))} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900">
                {FEASIBILITY_REPORT_PAGES.map((page, index) => <option key={page} value={index}>{index + 1}. {page}</option>)}
              </select>
            </label>
            <nav
              aria-label="Feasibility report pages"
              className="hidden self-start rounded-xl border border-slate-200 bg-slate-50/70 p-3 xl:sticky xl:top-20 xl:block print:hidden"
            >
              <p className="px-2 pb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Report pages
              </p>
              <div className="grid gap-1.5">
                {FEASIBILITY_REPORT_PAGES.map((page, index) => (
                  <button
                    key={page}
                    type="button"
                    aria-current={reportPageIndex === index ? 'page' : undefined}
                    onClick={() => setReportPageIndex(index)}
                    className={`flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition lg:w-full ${
                      reportPageIndex === index
                        ? 'bg-emerald-100 font-semibold text-emerald-900 ring-1 ring-emerald-200'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-slate-400">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span>{page}</span>
                  </button>
                ))}
              </div>
            </nav>

            <div className="min-w-0 space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 print:hidden">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-800">
                      Report page {String(reportPageIndex + 1).padStart(2, '0')} / {String(FEASIBILITY_REPORT_PAGES.length).padStart(2, '0')}
                    </p>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                      {FEASIBILITY_REPORT_PAGES[reportPageIndex]}
                    </h3>
                  </div>
                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                    <button
                      type="button"
                      disabled={reportPageIndex === 0}
                      onClick={() => setReportPageIndex((current) => Math.max(0, current - 1))}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                    >
                      <ArrowRight className="size-3.5 rotate-180" aria-hidden="true" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={reportPageIndex === FEASIBILITY_REPORT_PAGES.length - 1}
                      onClick={() => setReportPageIndex((current) => Math.min(FEASIBILITY_REPORT_PAGES.length - 1, current + 1))}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-[#075B46] px-2 text-xs font-semibold text-white hover:bg-[#094e3a] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                    >
                      Next page
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-[width] duration-300"
                    style={{ width: `${((reportPageIndex + 1) / FEASIBILITY_REPORT_PAGES.length) * 100}%` }}
                  />
                </div>
              </div>

              <div aria-live="polite" aria-label={FEASIBILITY_REPORT_PAGES[reportPageIndex]}>
            {(printingAllPages || reportPageIndex === 0) && (
              <div className="space-y-6">
          {/* A. Overall Assessment */}
          <section
            aria-labelledby="feasibility-overall-heading"
            className={`rounded-2xl border p-3 shadow-sm sm:p-5 ${VERDICT_META[report.overall_verdict].surfaceClass}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-4">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                  Overall assessment
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex rounded-full border px-3 py-1 text-sm font-bold ${VERDICT_META[report.overall_verdict].badgeClass}`}
                  >
                    {VERDICT_META[report.overall_verdict].label}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
                    Version {report.report_version}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      report.is_stale
                        ? 'border border-amber-300 bg-amber-100 text-amber-900'
                        : 'border border-emerald-200 bg-white text-emerald-800'
                    }`}
                  >
                    {report.is_stale ? 'Stale' : 'Current'}
                  </span>
                </div>
              </div>
              <div className="shrink-0 rounded-lg border border-slate-200/80 bg-white/80 px-3 py-2 text-xs text-slate-600">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Assessed</p>
                <p className="mt-0.5 font-medium text-slate-800">{formatFeasibilityDate(report.updated_at || report.created_at)}</p>
              </div>
            </div>

            {history.length > 1 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs">
                <History className="size-3.5 text-slate-500" aria-hidden="true" />
                <span className="font-semibold text-slate-700">Report versions:</span>
                {history.map((item) => {
                  const selected = item.report_id === report.report_id
                  return (
                    <button
                      key={item.report_id}
                      type="button"
                      onClick={() => setSelectedVersionReport(item)}
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold transition ${
                        selected
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      v{item.report_version}
                      {item.is_approved ? ' · Mutually approved' : ''}
                    </button>
                  )
                })}
              </div>
            )}

            {report.estimates_provisional && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                <p className="font-semibold">
                  Provisional estimates: some requirements or budget/timeline constraints still need clarification.
                </p>
                {report.items_to_clarify && report.items_to_clarify.length > 0 && (
                  <p className="mt-1 text-amber-900">
                    Open items ({report.items_to_clarify.length}): {report.items_to_clarify.slice(0, 2).join(' · ')}
                  </p>
                )}
              </div>
            )}

            <h3 id="feasibility-overall-heading" className="sr-only">Overall assessment</h3>
            <p className="mt-3 text-sm leading-6 text-slate-800">
              {report.verdict_summary || VERDICT_META[report.overall_verdict].description}
            </p>
            {report.plan_approval && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-white/85 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Plan approval
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 font-semibold ${
                        report.plan_approval.client_approved
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      Client: {report.plan_approval.client_approved ? 'Approved' : 'Pending'}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-semibold ${
                        report.plan_approval.freelancer_approved
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      Freelancer: {report.plan_approval.freelancer_approved ? 'Approved' : 'Pending'}
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-slate-600">
                  Both parties must approve this report version before work proceeds.
                </p>
              </div>
            )}
            {report.recommendations.length > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Recommendations do not change confirmed scope.
              </p>
            )}
          </section>
              </div>
            )}

          {/* B. Feasibility Dimensions */}
            {(printingAllPages || reportPageIndex === 1) && (
              <div className="space-y-6">
          <section aria-labelledby="feasibility-dimensions-heading">
            <h3 id="feasibility-dimensions-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
              B. Feasibility dimensions
            </h3>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {dimensions.map((dim) => {
                const Icon = DIMENSION_ICONS[dim.key]
                const statusMeta = DIMENSION_STATUS_META[dim.status]
                const isBudget = dim.key === 'budget'
                const cardClass = isBudget
                  ? dim.status === 'insufficient_information' || dim.status === 'infeasible'
                    ? 'border-2 border-amber-400 bg-amber-50/40 shadow-sm ring-2 ring-amber-400/20'
                    : 'border-2 border-emerald-400 bg-emerald-50/40 shadow-sm ring-2 ring-emerald-500/15'
                  : 'border border-slate-200 bg-white'
                return (
                  <article
                    key={dim.key}
                    className={`flex flex-col rounded-xl p-4 ${cardClass} ${
                      dim.key === 'conflicts' ? 'md:col-span-2' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex size-8 items-center justify-center rounded-lg ${
                            isBudget
                              ? 'bg-emerald-700 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <h4 className="text-sm font-semibold text-slate-900">{dim.title}</h4>
                      </div>
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    {dim.metaLine && (
                      <p className="mt-2 text-xs font-medium text-slate-600">{dim.metaLine}</p>
                    )}
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">{dim.summary}</p>

                    {dim.risks.length > 0 && (
                      <div className="mt-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {dim.key === 'dependencies' ? 'Identified dependencies' : 'Constraints & risks'}
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-700">
                          {dim.risks.map((risk, idx) => (
                            <li key={`${dim.key}-r-${idx}`}>{risk}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <EvidenceList refs={dim.evidenceRefs} />

                    {dim.recommendations.length > 0 && (
                      <div className="mt-3 border-t border-slate-100 pt-2.5 space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-800">
                          Dimension recommendations
                        </p>
                        {dim.recommendations.map((rec) => (
                          <div key={rec.id} className="rounded border border-violet-200 bg-violet-50/40 p-2 text-xs text-slate-800">
                            <span className="mb-1 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-violet-900 border border-violet-200">
                              {AI_SUGGESTION_LABEL}
                            </span>
                            <p className="font-semibold text-slate-900">{rec.title}</p>
                            <p className="mt-0.5 text-slate-700">{rec.recommendation}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
              </div>
            )}

          {/* C. Budget and Timeline */}
            {(printingAllPages || reportPageIndex === 2) && (
              <div className="space-y-6">
          <section aria-labelledby="feasibility-constraints-heading">
            <h3 id="feasibility-constraints-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
              C. Budget and timeline constraints
            </h3>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">Budget analysis</h4>
                  <span className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                    {report.budget_feasibility.budget_provided ? 'Measurable budget provided' : 'Not measurable'}
                  </span>
                </div>
                <dl className="mt-3 space-y-2 text-sm">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Stated numeric budget</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {report.budget_feasibility.budget_provided && report.budget_feasibility.stated_budget
                        ? report.budget_feasibility.stated_budget
                        : 'No measurable budget specified'}
                    </dd>
                  </div>
                  {!report.budget_feasibility.budget_provided && report.budget_feasibility.vague_preference_noted && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                        Qualitative preference only (not a numeric budget)
                      </dt>
                      <dd className="mt-0.5 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                        “{report.budget_feasibility.vague_preference_noted}”
                      </dd>
                    </div>
                  )}
                  {report.budget_feasibility.cost_drivers.length > 0 && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Identified cost drivers</dt>
                      <dd>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                          {report.budget_feasibility.cost_drivers.map((item, idx) => <li key={idx}>{item}</li>)}
                        </ul>
                      </dd>
                    </div>
                  )}
                </dl>
                {report.budget_feasibility.budget_evidence && (
                  <EvidenceList refs={[report.budget_feasibility.budget_evidence]} />
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900">Timeline analysis</h4>
                  <span className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                    {report.timeline_feasibility.deadline_provided ? 'Measurable deadline provided' : 'Not measurable'}
                  </span>
                </div>
                <dl className="mt-3 space-y-2 text-sm">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Stated deadline / duration</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {report.timeline_feasibility.deadline_provided && report.timeline_feasibility.stated_deadline
                        ? report.timeline_feasibility.stated_deadline
                        : 'No measurable deadline specified'}
                    </dd>
                  </div>
                  {!report.timeline_feasibility.deadline_provided && report.timeline_feasibility.vague_preference_noted && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                        Qualitative preference only (not a fixed deadline)
                      </dt>
                      <dd className="mt-0.5 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                        “{report.timeline_feasibility.vague_preference_noted}”
                      </dd>
                    </div>
                  )}
                  {report.timeline_feasibility.critical_path_risks.length > 0 && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Critical-path constraints</dt>
                      <dd>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                          {report.timeline_feasibility.critical_path_risks.map((item, idx) => <li key={idx}>{item}</li>)}
                        </ul>
                      </dd>
                    </div>
                  )}
                </dl>
                {report.timeline_feasibility.deadline_evidence && (
                  <EvidenceList refs={[report.timeline_feasibility.deadline_evidence]} />
                )}
              </div>
            </div>
          </section>

          {/* D. Risks and Conflicts */}
          <section aria-labelledby="feasibility-risks-heading">
            <h3 id="feasibility-risks-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
              D. Risks and conflicts
            </h3>
            {risks.length > 3 && (
              <button
                type="button"
                className="mt-2 text-xs font-semibold text-emerald-800 underline underline-offset-2"
                onClick={() => setShowAllRisks((shown) => !shown)}
              >
                {showAllRisks ? 'Show top three' : `Show all ${risks.length} risks`}
              </button>
            )}
            {risks.length > 0 ? (
              <div className="mt-3 responsive-table rounded-xl border border-slate-200">
                <table role="table" className="w-full border-collapse text-left text-sm">
                  <thead role="rowgroup" className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr role="row">
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Risk / conflict</th>
                      <th role="columnheader" className="w-24 px-3 py-2.5 font-semibold">Severity</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Description &amp; impact</th>
                      <th role="columnheader" className="w-32 px-3 py-2.5 font-semibold">Related items</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Suggested mitigation</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-slate-100 bg-white">
                    {visibleRisks.map((risk) => {
                      const sev = RISK_SEVERITY_META[risk.severity]
                      return (
                        <tr role="row" key={risk.id} className="align-top">
                          <td role="cell" className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{risk.title}</p>
                            <p className="font-mono text-[11px] text-slate-500">{risk.id} · {risk.dimension}</p>
                          </td>
                          <td role="cell" data-label="Severity" className="px-3 py-3">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${sev.badgeClass}`}>
                              {sev.label}
                            </span>
                          </td>
                          <td role="cell" data-label="Description and impact" className="px-3 py-3 text-xs leading-relaxed text-slate-700">
                            <p className="font-medium text-slate-900">{risk.description}</p>
                            <p className="mt-1 text-slate-600">{risk.impact}</p>
                          </td>
                          <td role="cell" data-label="Related items" className="px-3 py-3 font-mono text-xs text-slate-600">
                            {risk.relatedRequirementIds.length ? risk.relatedRequirementIds.join(', ') : 'General scope'}
                          </td>
                          <td role="cell" data-label="Suggested mitigation" className="px-3 py-3 text-xs leading-relaxed text-slate-700">
                            {risk.mitigation ? (
                              <div>
                                <span className="mb-1 inline-block rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900 border border-violet-200">
                                  {AI_SUGGESTION_LABEL}
                                </span>
                                <p>{risk.mitigation}</p>
                              </div>
                            ) : (
                              <span className="text-slate-400">No mitigation suggestion recorded.</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-600">
                No delivery risks or requirement conflicts are recorded in this report.
              </p>
            )}
          </section>

              </div>
            )}

          {/* E. Recommendations */}
            {(printingAllPages || reportPageIndex === 3) && (
              <div className="space-y-6">
          <section aria-labelledby="feasibility-recommendations-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="feasibility-recommendations-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
                E. Recommendations
              </h3>
              <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-900">
                Advisory only — separate from confirmed requirements
              </span>
            </div>

            {report.recommendations.length > 0 ? (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {report.recommendations.map((rec) => (
                  <RecommendationBadgeCard
                    key={rec.id}
                    rec={rec}
                    decisionRecord={report.recommendation_decisions?.[rec.id]}
                    readOnly={readOnly}
                    busy={reviewBusyId === rec.id}
                    onReview={(decision) => void reviewRecommendation(rec, decision)}
                    onDefer={() => void deferRecommendation(rec)}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-600">
                No AI recommendations were generated for this report.
              </p>
            )}
            {reviewError && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{reviewError}</p>}

            {knowledgeSources.length > 0 && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">Knowledge references consulted</p>
                <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {knowledgeSources.map((src) => (
                    <li key={src.doc_id}>
                      {src.title} <span className="font-mono text-[11px] text-slate-400">({src.doc_id})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* F. Missing Information */}
          <section aria-labelledby="feasibility-missing-heading">
            <h3 id="feasibility-missing-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
              F. Missing information &amp; open clarification gaps
            </h3>
            {missingItems.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {missingItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3 text-sm"
                  >
                    <div className="flex items-start gap-2.5">
                      <HelpCircle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                      <div>
                        <p className="font-medium text-slate-900">{item.gap}</p>
                        {item.requirementId && (
                          <p className="mt-0.5 font-mono text-xs text-slate-500">
                            Related decision: {item.requirementId}
                          </p>
                        )}
                      </div>
                    </div>
                    {item.question ? (
                      onJumpToQuestion ? (
                        <button
                          type="button"
                          onClick={() => onJumpToQuestion(item.question!.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          Answer question
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        <a
                          href="#clarification-session"
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          Open clarification
                          <ArrowRight className="size-3.5" aria-hidden="true" />
                        </a>
                      )
                    ) : (
                      <a
                        href="#clarification-session"
                        className="text-xs font-semibold text-amber-900 underline underline-offset-2"
                      >
                        Review clarification session
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-600">
                No blocking information gaps were flagged in this feasibility assessment.
              </p>
            )}
          </section>
              </div>
            )}

          {/* G. Cost & Effort Estimation */}
            {(printingAllPages || reportPageIndex === 4) && userRole !== 'FREELANCER' && report.cost_estimate && (
              <div className="space-y-6">
            <section aria-labelledby="feasibility-cost-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="feasibility-cost-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
                  G. Effort &amp; cost breakdown
                </h3>
                {report.cost_estimate.provisional && (
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                    Provisional planning range
                  </span>
                )}
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold text-slate-500">Estimated Build Effort</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {report.cost_estimate.effort_estimate_available === false
                      ? 'Not available until scope is confirmed'
                      : `${report.cost_estimate.total_effort_hours_min}–${report.cost_estimate.total_effort_hours_max} hrs`}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <p className="text-xs font-semibold text-emerald-800">Estimated Build Cost</p>
                  <p className="mt-1 text-lg font-bold text-slate-950">
                    {report.cost_estimate.effort_estimate_available === false
                      ? 'Not available until scope is confirmed'
                      : report.cost_estimate.build_cost_min !== null && report.cost_estimate.build_cost_max !== null && report.cost_estimate.currency
                      ? formatCurrencyRange(report.cost_estimate.build_cost_min, report.cost_estimate.build_cost_max, report.cost_estimate.currency)
                      : 'Rate card not configured'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold text-slate-500">Recurring Infra &amp; 3rd-Party (Est.)</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {report.cost_estimate.recurring_expenses.length === 0
                      ? 'No recurring providers confirmed'
                      : report.cost_estimate.recurring_monthly_min !== null && report.cost_estimate.recurring_monthly_max !== null && report.cost_estimate.currency
                      ? formatCurrencyRange(report.cost_estimate.recurring_monthly_min, report.cost_estimate.recurring_monthly_max, report.cost_estimate.currency)
                      : 'Provider quote required'}
                    {report.cost_estimate.recurring_expenses.length > 0 && <span className="text-xs font-normal text-slate-600"> / mo</span>}
                  </p>
                </div>
              </div>

              {report.cost_estimate.effort_estimate_available === false ? (
                <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-600">
                  Workstream estimates will appear after at least one requirement or client decision is confirmed.
                </p>
              ) : (
              <div className="mt-3 responsive-table rounded-xl border border-slate-200">
                <table role="table" className="w-full border-collapse text-left text-sm">
                  <thead role="rowgroup" className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr role="row">
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Workstream</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Scope status</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Hours</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Cost range</th>
                      <th role="columnheader" className="px-3 py-2.5 font-semibold">Basis</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-slate-100 bg-white">
                    {visibleCostItems.map((item) => (
                      <tr role="row" key={item.category} className="align-top">
                        <td role="cell" className="px-3 py-2.5">
                          <p className="font-semibold text-slate-900">{item.label}</p>
                          <p className="text-xs text-slate-600">{item.description}</p>
                        </td>
                        <td role="cell" data-label="Scope status" className="px-3 py-2.5 text-xs">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${
                              item.necessity === 'required'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {item.is_recurring ? 'Optional recurring' : item.necessity}
                          </span>
                        </td>
                        <td role="cell" data-label="Hours" className="px-3 py-2.5 font-mono text-xs text-slate-700">
                          {report.cost_estimate?.effort_estimate_available === false
                            ? 'Not estimated · scope unconfirmed'
                            : item.necessity === 'optional' && item.effort_hours_max === 0
                              ? 'Not included in confirmed scope'
                              : `${item.effort_hours_min}–${item.effort_hours_max}h${item.hourly_rate !== null && item.currency ? ` @ ${item.currency} ${item.hourly_rate}/h` : ' · rate not configured'}`}
                        </td>
                        <td role="cell" data-label="Cost range" className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-900">
                          {item.cost_min !== null && item.cost_max !== null && item.currency
                            ? formatCurrencyRange(item.cost_min, item.cost_max, item.currency)
                            : 'Not priced'}
                          {item.is_recurring ? '/mo' : ''}
                        </td>
                        <td role="cell" data-label="Basis" className="px-3 py-2.5 text-xs text-slate-600">{item.calculation_basis}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}

              {report.cost_estimate.recurring_expenses.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Recurring costs and provider charges</h4>
                  <ul className="mt-2 space-y-2">
                    {report.cost_estimate.recurring_expenses.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 text-xs">
                        <div><p className="font-semibold text-slate-800">{item.name}{item.is_optional ? ' · optional' : ''}</p><p className="mt-0.5 text-slate-600">{item.reason}</p></div>
                        <span className="font-semibold text-slate-700">
                          {item.pricing_status === 'configured' && item.monthly_cost_min !== null && item.monthly_cost_max !== null && item.currency
                            ? `${formatCurrencyRange(item.monthly_cost_min, item.monthly_cost_max, item.currency)} / mo`
                            : 'Quote required'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(report.cost_estimate.assumptions.length > 0 || report.cost_estimate.exclusions.length > 0) && (
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700">
                    <p className="font-semibold text-slate-900">Assumptions</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {report.cost_estimate.assumptions.map((entry, idx) => (
                        <li key={idx}>{entry}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700">
                    <p className="font-semibold text-slate-900">Exclusions (separate from build quote)</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {report.cost_estimate.exclusions.map((entry, idx) => (
                        <li key={idx}>{entry}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <p className="mt-2 text-xs text-slate-500">{report.cost_estimate.disclaimer}</p>
            </section>
              </div>
            )}
            {(printingAllPages || reportPageIndex === 4) && userRole !== 'FREELANCER' && !report.cost_estimate && (
              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-600">
                Cost estimates are not available in this report.
              </p>
            )}

          {/* H. Dynamic Delivery Timeline & Milestones */}
            {(printingAllPages || reportPageIndex === 5) && (
              <div className="space-y-6">
          {report.timeline_plan && (
            <section aria-labelledby="feasibility-timeline-plan-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 id="feasibility-timeline-plan-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
                    H. Delivery timeline, milestones &amp; plan approval
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {report.timeline_plan.plan_available === false
                      ? 'A delivery plan will be available after project scope is confirmed.'
                      : <>Estimated duration: <strong className="text-slate-900">{report.timeline_plan.total_duration_weeks_min}–{report.timeline_plan.total_duration_weeks_max} weeks</strong> across {report.timeline_plan.milestones.length} scope-driven milestones.</>}
                  </p>
                </div>

                {effectiveCanApprovePlan && report.is_stale ? (
                  <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    {userRole === 'FREELANCER'
                      ? 'This report is stale. The project owner must reassess it before plan approval.'
                      : 'This report is stale. Reassess it before approving the plan.'}
                  </p>
                ) : null}
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {report.timeline_plan.milestones.map((ms) => (
                  <article key={ms.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] font-semibold uppercase text-emerald-800">
                          {ms.id} · {ms.duration_weeks_min}–{ms.duration_weeks_max} wks
                        </p>
                        <h4 className="mt-0.5 text-sm font-semibold text-slate-900">{ms.name}</h4>
                      </div>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        Suggested split: {ms.suggested_payment_percentage}%
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{ms.description}</p>

                    {ms.deliverables.length > 0 && (
                      <div className="mt-2.5 text-xs">
                        <p className="font-semibold text-slate-800">Deliverables</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                          {ms.deliverables.map((d, idx) => (
                            <li key={idx}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {ms.acceptance_criteria.length > 0 && (
                      <div className="mt-2.5 text-xs">
                        <p className="font-semibold text-slate-800">Acceptance criteria</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                          {ms.acceptance_criteria.map((ac, idx) => (
                            <li key={idx}>{ac}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {ms.dependencies.length > 0 && (
                      <p className="mt-2 text-[11px] text-slate-500">
                        <Clock className="mr-1 inline size-3" aria-hidden="true" />
                        Depends on: {ms.dependencies.join(', ')}
                      </p>
                    )}
                  </article>
                ))}
              </div>

              <p className="mt-2.5 text-xs text-slate-500">
                {report.timeline_plan.payment_disclaimer}
              </p>
            </section>
          )}

          {/* I. Collaborative Feasibility Revision Requests */}
          {((report.revision_requests?.length ?? 0) > 0 || isFreelancerView) && (
            <section aria-labelledby="feasibility-revisions-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 id="feasibility-revisions-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
                    I. Collaborative revision requests
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {isFreelancerView
                      ? 'Suggest effort, risk, dependency, budget, or milestone revisions for the client to review without modifying confirmed client requirements.'
                      : 'Revision challenges raised by the assigned freelancer. If you change scope, budget, or timeline to address a request, run Reassess to create a new version for mutual re-approval.'}
                  </p>
                </div>
                {isFreelancerView && !showRevisionForm && (
                  <button
                    type="button"
                    onClick={() => setShowRevisionForm(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
                  >
                    <ShieldAlert className="size-3.5" aria-hidden="true" />
                    Request Feasibility Revision
                  </button>
                )}
              </div>

              {revisionError && !showRevisionForm && (
                <p role="alert" className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {revisionError}
                </p>
              )}

              {report.revision_requests && report.revision_requests.length > 0 ? (
                <ul className="mt-3 space-y-3">
                  {report.revision_requests.map((entry) => {
                    const statusMeta = REVISION_STATUS_META[entry.status] ?? REVISION_STATUS_META.open
                    const busy = resolvingRevisionId === entry.id
                    return (
                      <li key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-[11px] font-semibold text-slate-600">
                              {entry.id} · {REVISION_TARGET_AREA_LABELS[entry.target_area] ?? entry.target_area} · v{entry.report_version}
                            </p>
                            <p className="mt-0.5 text-xs font-medium text-slate-800">
                              Raised by {entry.requested_by_name} ({entry.requested_by_role.toLowerCase()})
                            </p>
                          </div>
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                          <div className="rounded border border-slate-200 bg-white p-2.5">
                            <p className="font-semibold text-slate-700">Reason</p>
                            <p className="mt-0.5 text-slate-700">{entry.reason}</p>
                          </div>
                          <div className="rounded border border-indigo-200 bg-indigo-50/40 p-2.5">
                            <p className="font-semibold text-indigo-950">Suggested correction</p>
                            <p className="mt-0.5 text-slate-700">{entry.suggested_correction}</p>
                          </div>
                        </div>
                        {entry.client_response_note && (
                          <p className="mt-2 rounded border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-emerald-950">
                            <strong>Client note:</strong> {entry.client_response_note}
                          </p>
                        )}
                        {canManageScope && entry.status === 'open' && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                            <input
                              type="text"
                              disabled={busy}
                              value={resolutionNotes[entry.id] ?? ''}
                              onChange={(event) =>
                                setResolutionNotes((prev) => ({
                                  ...prev,
                                  [entry.id]: event.target.value,
                                }))
                              }
                              placeholder="Optional client response note…"
                              aria-label={`Response note for ${entry.id}`}
                              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-w-[14rem]"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResolveRevision(entry, 'addressed')}
                                className="rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                              >
                                {busy ? 'Saving…' : 'Mark addressed'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleResolveRevision(entry, 'dismissed')}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              >
                                Dismiss revision
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                  No feasibility revision requests have been raised on report v{report.report_version} yet.
                </p>
              )}
            </section>
          )}
          {(printingAllPages || reportPageIndex === 5) &&
            !report.timeline_plan &&
            !((report.revision_requests?.length ?? 0) > 0 || isFreelancerView) && (
              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-600">
                A delivery plan and collaboration review are not available in this report.
              </p>
            )}
              </div>
            )}

              </div>
              <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:justify-between sm:gap-3 print:hidden">
                <button
                  type="button"
                  disabled={reportPageIndex === 0}
                  onClick={() => setReportPageIndex((current) => Math.max(0, current - 1))}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                >
                  <ArrowRight className="size-3.5 rotate-180" aria-hidden="true" />
                  Previous page
                </button>
                <span className="col-span-2 row-start-2 text-center text-xs text-slate-500">
                  {String(reportPageIndex + 1).padStart(2, '0')} of {String(FEASIBILITY_REPORT_PAGES.length).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  disabled={reportPageIndex === FEASIBILITY_REPORT_PAGES.length - 1}
                  onClick={() => setReportPageIndex((current) => Math.min(FEASIBILITY_REPORT_PAGES.length - 1, current + 1))}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-[#075B46] px-1.5 text-xs font-semibold text-white hover:bg-[#094e3a] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                >
                  Next page
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
