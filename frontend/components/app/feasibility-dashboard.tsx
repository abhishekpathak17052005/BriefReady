'use client'

import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Cpu,
  GitBranch,
  HelpCircle,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import {
  assessSessionFeasibility,
  type AdvisoryRecommendation,
  type ClarificationSession,
  type FeasibilityEvidenceRef,
  type FeasibilityReport,
} from '@/lib/clarification-api'
import {
  AI_SUGGESTION_LABEL,
  buildFeasibilityDimensions,
  buildMissingInformationItems,
  buildRiskAndConflictItems,
  dedupeKnowledgeSources,
  DEPENDENCY_CATEGORY_LABELS,
  DIMENSION_STATUS_META,
  formatFeasibilityDate,
  formatBudgetOverride,
  normalizeFeasibilityReport,
  RECOMMENDATION_CATEGORY_LABELS,
  RECOMMENDATION_TARGET_DIMENSION_LABELS,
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

function RecommendationBadgeCard({ rec }: { rec: AdvisoryRecommendation }) {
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
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-violet-900">
          <Sparkles className="size-3" aria-hidden="true" />
          {AI_SUGGESTION_LABEL}
        </span>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-slate-700">{rec.recommendation}</p>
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
  onReportChange?: (report: FeasibilityReport) => void
  onRetryLoad?: () => void
  onJumpToQuestion?: (questionId: string) => void
}

export function FeasibilityDashboard({
  sessionId,
  report: rawReport,
  loading = false,
  loadError = '',
  session = null,
  readOnly = false,
  onReportChange,
  onRetryLoad,
  onJumpToQuestion,
}: FeasibilityDashboardProps) {
  const report = useMemo(() => (rawReport ? normalizeFeasibilityReport(rawReport) : null), [rawReport])
  const [assessing, setAssessing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [showConstraintInputs, setShowConstraintInputs] = useState(false)
  const [budgetInput, setBudgetInput] = useState('')
  const [budgetCurrency, setBudgetCurrency] = useState<(typeof SUPPORTED_BUDGET_CURRENCIES)[number]>('INR')
  const [deadlineInput, setDeadlineInput] = useState('')
  const inFlightRef = useRef(false)

  const dimensions = useMemo(() => (report ? buildFeasibilityDimensions(report) : []), [report])
  const risks = useMemo(() => (report ? buildRiskAndConflictItems(report) : []), [report])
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
    inFlightRef.current = true
    setAssessing(true)
    setActionError('')
    setStatusMessage('')
    try {
      const updated = await assessSessionFeasibility(sessionId, {
        force_refresh: forceRefresh,
        stated_budget: formatBudgetOverride(budgetInput, budgetCurrency),
        stated_deadline: deadlineInput.trim() || undefined,
      })
      onReportChange?.(updated)
      setStatusMessage(
        forceRefresh
          ? `Feasibility report v${updated.report_version} refreshed.`
          : `Feasibility report v${updated.report_version} generated.`,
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

  const constraintForm = showConstraintInputs && (
    <div className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
      <div>
        <label htmlFor="feasibility-budget-input" className="block text-xs font-semibold text-slate-700">
          Optional measurable budget
        </label>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
          <input
            id="feasibility-budget-input"
            type="number"
            min="0.01"
            step="any"
            disabled={assessing}
            value={budgetInput}
            onChange={(event) => setBudgetInput(event.target.value)}
            placeholder="e.g., 20000"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          />
          <label htmlFor="feasibility-budget-currency" className="sr-only">Budget currency</label>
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
          Optional measurable deadline
        </label>
        <input
          id="feasibility-deadline-input"
          type="text"
          maxLength={200}
          disabled={assessing}
          value={deadlineInput}
          onChange={(event) => setDeadlineInput(event.target.value)}
          placeholder="e.g., Launch in 8 weeks or by 15 March 2027"
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        />
      </div>
      <p className="text-xs text-slate-500 sm:col-span-2">
        Leave blank to evaluate strictly from the original request and saved client answers. Qualitative preferences alone remain marked as unmeasurable.
      </p>
      <div className="flex justify-end sm:col-span-2">
        <button
          type="button"
          disabled={assessing || readOnly}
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
      className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-800">
            Feasibility validation
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950">
            Project Feasibility &amp; Risk Dashboard
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Evaluates technical achievability, measurable budget and deadline constraints, dependencies, and open scope risks without modifying client-confirmed requirements.
          </p>
        </div>

        {report && !readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConstraintInputs((prev) => !prev)}
              disabled={assessing}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {showConstraintInputs ? 'Hide constraints' : 'Add budget / deadline'}
            </button>
            <button
              type="button"
              disabled={assessing}
              onClick={() => void runAssessment(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {assessing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden="true" />
              )}
              {assessing ? 'Reassessing…' : 'Reassess'}
            </button>
          </div>
        )}
      </div>

      {constraintForm}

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

      {/* Empty state */}
      {!loading && !report && (
        <div className="mt-6 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-6 text-center sm:p-8">
          <Layers className="mx-auto size-8 text-emerald-700" aria-hidden="true" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            No feasibility report has been generated yet
          </h3>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-600">
            Run a feasibility check to review technical complexity, measurable budget/timeline constraints, dependencies, conflicts, and open information gaps grounded in this session.
          </p>
          {!readOnly ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={assessing}
                onClick={() => void runAssessment(false)}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {assessing ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                )}
                {assessing ? 'Generating feasibility report…' : 'Generate Feasibility Report'}
              </button>
              <button
                type="button"
                disabled={assessing}
                onClick={() => setShowConstraintInputs((prev) => !prev)}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {showConstraintInputs ? 'Hide budget / deadline inputs' : 'Provide budget / deadline'}
              </button>
            </div>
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
              {!readOnly && (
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

          {/* A. Overall Assessment */}
          <section
            aria-labelledby="feasibility-overall-heading"
            className={`rounded-xl border p-5 ${VERDICT_META[report.overall_verdict].surfaceClass}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                  A. Overall assessment
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex rounded-full border px-3 py-1 text-sm font-bold ${VERDICT_META[report.overall_verdict].badgeClass}`}
                  >
                    {VERDICT_META[report.overall_verdict].label}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    Version {report.report_version} · {report.report_id}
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
              <div className="text-left text-xs text-slate-600 sm:text-right">
                <p><strong className="text-slate-800">Assessed:</strong> {formatFeasibilityDate(report.updated_at || report.created_at)}</p>
                <p><strong className="text-slate-800">Session revision:</strong> {report.session_revision}</p>
              </div>
            </div>

            <h3 id="feasibility-overall-heading" className="sr-only">Overall assessment</h3>
            <p className="mt-3 text-sm leading-6 text-slate-800">
              {report.verdict_summary || VERDICT_META[report.overall_verdict].description}
            </p>
            {report.disclaimer && (
              <p className="mt-3 text-xs text-slate-600">{report.disclaimer}</p>
            )}
          </section>

          {/* B. Feasibility Dimensions */}
          <section aria-labelledby="feasibility-dimensions-heading">
            <h3 id="feasibility-dimensions-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500">
              B. Feasibility dimensions
            </h3>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {dimensions.map((dim) => {
                const Icon = DIMENSION_ICONS[dim.key]
                const statusMeta = DIMENSION_STATUS_META[dim.status]
                return (
                  <article
                    key={dim.key}
                    className={`flex flex-col rounded-xl border border-slate-200 bg-white p-4 ${
                      dim.key === 'conflicts' ? 'md:col-span-2' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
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

          {/* C. Budget and Timeline */}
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
            {risks.length > 0 ? (
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Risk / conflict</th>
                      <th className="w-24 px-3 py-2.5 font-semibold">Severity</th>
                      <th className="px-3 py-2.5 font-semibold">Description &amp; impact</th>
                      <th className="w-32 px-3 py-2.5 font-semibold">Related items</th>
                      <th className="px-3 py-2.5 font-semibold">Suggested mitigation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {risks.map((risk) => {
                      const sev = RISK_SEVERITY_META[risk.severity]
                      return (
                        <tr key={risk.id} className="align-top">
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-900">{risk.title}</p>
                            <p className="font-mono text-[11px] text-slate-500">{risk.id} · {risk.dimension}</p>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${sev.badgeClass}`}>
                              {sev.label}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-xs leading-relaxed text-slate-700">
                            <p className="font-medium text-slate-900">{risk.description}</p>
                            <p className="mt-1 text-slate-600">{risk.impact}</p>
                          </td>
                          <td className="px-3 py-3 font-mono text-xs text-slate-600">
                            {risk.relatedRequirementIds.length ? risk.relatedRequirementIds.join(', ') : 'General scope'}
                          </td>
                          <td className="px-3 py-3 text-xs leading-relaxed text-slate-700">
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

          {/* E. Recommendations */}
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
                  <RecommendationBadgeCard key={rec.id} rec={rec} />
                ))}
              </div>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-600">
                No AI recommendations were generated for this report.
              </p>
            )}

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
    </section>
  )
}
