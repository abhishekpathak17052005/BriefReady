'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FileText,
  Loader2,
  Lock,
  Pencil,
  Printer,
  Save,
  Sparkles,
  X,
} from 'lucide-react'
import type {
  BriefApprovalState,
  ClarificationBriefEdits,
  ClarificationGeneratedBrief,
  ClarificationRequirement,
  ClarificationSession,
  FeasibilityReport,
} from '@/lib/clarification-api'
import { updateBriefApprovals, updateClarificationBrief } from '@/lib/clarification-api'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import {
  AI_SUGGESTION_LABEL,
  DEPENDENCY_CATEGORY_LABELS,
  DIMENSION_STATUS_META,
  RISK_SEVERITY_META,
  VERDICT_META,
} from '@/lib/feasibility'
import {
  areBriefEditsEqual,
  buildBriefEditsPayload,
  buildPrdDocumentModel,
  PRD_NOT_SPECIFIED,
  PRD_PENDING,
  PRD_SECTION_NAV,
} from '@/lib/prd-document'
import { requestBriefPrint } from '@/lib/brief-print'

function statusBadgeClass(status: ClarificationRequirement['status']): string {
  if (status === 'confirmed') return 'bg-emerald-50 text-emerald-800 border border-emerald-200'
  if (status === 'unclear') return 'bg-amber-50 text-amber-800 border border-amber-200'
  return 'bg-slate-100 text-slate-700 border border-slate-200'
}

function SectionHeading({ number, title }: { number: string; title: string }) {
  return (
    <div className="mb-4 flex items-baseline gap-3 border-b border-slate-200 pb-2.5">
      <span className="font-mono text-xs font-semibold tracking-wider text-emerald-700">{number}</span>
      <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
    </div>
  )
}

function ReadOnlyNote({ text }: { text: string }) {
  return (
    <p className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
      <Lock className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      <span>{text}</span>
    </p>
  )
}

function RequirementTable({ items, emptyMessage }: { items: ClarificationRequirement[]; emptyMessage: string }) {
  if (!items.length) {
    return <p className="rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-500">{emptyMessage}</p>
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
        <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="w-24 px-3 py-2.5 font-semibold">ID</th>
            <th className="px-3 py-2.5 font-semibold">Requirement</th>
            <th className="w-28 px-3 py-2.5 font-semibold">Status</th>
            <th className="px-3 py-2.5 font-semibold">Original quote (read-only) &amp; separate client answer</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {items.map((item) => (
            <tr key={item.id} className="align-top">
              <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-semibold text-slate-600">{item.id}</td>
              <td className="px-3 py-3">
                <p className="font-medium text-slate-900">{item.requirement}</p>
                {item.reason && <p className="mt-1 text-xs text-slate-500">{item.reason}</p>}
              </td>
              <td className="px-3 py-3">
                <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${statusBadgeClass(item.status)}`}>
                  {item.status}
                </span>
              </td>
              <td className="px-3 py-3 space-y-2">
                {item.source_quote ? (
                  <blockquote className="whitespace-pre-wrap rounded border-l-2 border-emerald-400 bg-emerald-50/40 px-2.5 py-1.5 text-xs leading-relaxed text-slate-700">
                    <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                      Original client quote · read-only
                    </span>
                    {item.source_quote}
                  </blockquote>
                ) : (
                  <span className="block text-xs text-slate-400">No original source quote.</span>
                )}
                {item.client_answer && (
                  <div className="whitespace-pre-wrap rounded border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-sky-950">
                    <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-sky-800">
                      Client answer · recorded separately
                    </span>
                    {item.client_answer}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BulletList({ items, empty = PRD_NOT_SPECIFIED }: { items: string[]; empty?: string }) {
  return items.length ? (
    <ul className="list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
      {items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
    </ul>
  ) : (
    <p className="text-sm text-slate-500">{empty}</p>
  )
}

export function PrdBriefEditor({
  sessionId,
  initialBrief,
  session = null,
  feasibilityReport = null,
  readOnly = false,
  versionHistory = [],
  onSaved,
}: {
  sessionId: string
  initialBrief: ClarificationGeneratedBrief
  session?: Partial<ClarificationSession> | null
  feasibilityReport?: FeasibilityReport | null
  readOnly?: boolean
  versionHistory?: string[]
  onSaved: (brief: ClarificationGeneratedBrief) => void
}) {
  const [savedBrief, setSavedBrief] = useState(initialBrief)
  const [brief, setBrief] = useState(initialBrief)
  const [deliverablesText, setDeliverablesText] = useState((initialBrief.deliverables ?? []).join('\n'))
  const [criteriaText, setCriteriaText] = useState((initialBrief.brief?.acceptance_criteria ?? []).join('\n'))
  const [outOfScopeText, setOutOfScopeText] = useState((initialBrief.out_of_scope ?? []).join('\n'))
  const [problemStatementText, setProblemStatementText] = useState(initialBrief.problem_statement ?? '')
  const [objectivesText, setObjectivesText] = useState((initialBrief.objectives ?? []).join('\n'))
  const [targetUsersText, setTargetUsersText] = useState((initialBrief.target_users ?? []).join('\n'))
  const [userRolesText, setUserRolesText] = useState((initialBrief.user_roles_and_permissions ?? []).join('\n'))
  const [featuresText, setFeaturesText] = useState((initialBrief.features_and_modules ?? []).join('\n'))
  const [nfrText, setNfrText] = useState((initialBrief.non_functional_requirements ?? []).join('\n'))
  const [techReqText, setTechReqText] = useState((initialBrief.technical_requirements ?? []).join('\n'))
  const [dependenciesText, setDependenciesText] = useState((initialBrief.dependencies ?? []).join('\n'))
  const [assumptionsText, setAssumptionsText] = useState((initialBrief.assumptions ?? []).join('\n'))
  const [saving, setSaving] = useState(false)
  const [approvingSection, setApprovingSection] = useState('')
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [briefMutationStatus, setBriefMutationStatus] = useState<MutationStatus>('idle')
  const [briefMutationMessage, setBriefMutationMessage] = useState('')
  const [failedApproval, setFailedApproval] = useState<{ sectionKey: string; nextState: BriefApprovalState } | null>(null)
  const [activeNavId, setActiveNavId] = useState<string>(PRD_SECTION_NAV[0].id)

  useEffect(() => {
    setSavedBrief(initialBrief)
    setBrief(initialBrief)
    setDeliverablesText((initialBrief.deliverables ?? []).join('\n'))
    setCriteriaText((initialBrief.brief?.acceptance_criteria ?? []).join('\n'))
    setOutOfScopeText((initialBrief.out_of_scope ?? []).join('\n'))
    setProblemStatementText(initialBrief.problem_statement ?? '')
    setObjectivesText((initialBrief.objectives ?? []).join('\n'))
    setTargetUsersText((initialBrief.target_users ?? []).join('\n'))
    setUserRolesText((initialBrief.user_roles_and_permissions ?? []).join('\n'))
    setFeaturesText((initialBrief.features_and_modules ?? []).join('\n'))
    setNfrText((initialBrief.non_functional_requirements ?? []).join('\n'))
    setTechReqText((initialBrief.technical_requirements ?? []).join('\n'))
    setDependenciesText((initialBrief.dependencies ?? []).join('\n'))
    setAssumptionsText((initialBrief.assumptions ?? []).join('\n'))
    setEditing(false)
    setError('')
  }, [initialBrief.updated_at, initialBrief.brief_id])

  const baselineEdits = useMemo<ClarificationBriefEdits>(() => ({
    title: savedBrief.brief?.title || '',
    overview: savedBrief.brief?.overview || '',
    scope: savedBrief.brief?.scope || '',
    deliverables: (savedBrief.deliverables ?? []).map((item) => item.trim()).filter(Boolean),
    acceptance_criteria: (savedBrief.brief?.acceptance_criteria ?? []).map((item) => item.trim()).filter(Boolean),
    out_of_scope: (savedBrief.out_of_scope ?? []).map((item) => item.trim()).filter(Boolean),
    problem_statement: (savedBrief.problem_statement ?? '').trim(),
    objectives: (savedBrief.objectives ?? []).map((item) => item.trim()).filter(Boolean),
    target_users: (savedBrief.target_users ?? []).map((item) => item.trim()).filter(Boolean),
    user_roles_and_permissions: (savedBrief.user_roles_and_permissions ?? []).map((item) => item.trim()).filter(Boolean),
    features_and_modules: (savedBrief.features_and_modules ?? []).map((item) => item.trim()).filter(Boolean),
    non_functional_requirements: (savedBrief.non_functional_requirements ?? []).map((item) => item.trim()).filter(Boolean),
    technical_requirements: (savedBrief.technical_requirements ?? []).map((item) => item.trim()).filter(Boolean),
    dependencies: (savedBrief.dependencies ?? []).map((item) => item.trim()).filter(Boolean),
    assumptions: (savedBrief.assumptions ?? []).map((item) => item.trim()).filter(Boolean),
  }), [savedBrief])

  const currentEdits = useMemo(
    () => buildBriefEditsPayload(brief, deliverablesText, criteriaText, outOfScopeText, {
      problemStatement: problemStatementText,
      objectivesText,
      targetUsersText,
      userRolesText,
      featuresText,
      nfrText,
      techReqText,
      dependenciesText,
      assumptionsText,
    }),
    [
      brief,
      deliverablesText,
      criteriaText,
      outOfScopeText,
      problemStatementText,
      objectivesText,
      targetUsersText,
      userRolesText,
      featuresText,
      nfrText,
      techReqText,
      dependenciesText,
      assumptionsText,
    ],
  )

  const hasUnsavedChanges = useMemo(
    () => !areBriefEditsEqual(baselineEdits, currentEdits),
    [baselineEdits, currentEdits],
  )

  const model = useMemo(
    () => buildPrdDocumentModel(brief, session, feasibilityReport),
    [brief, session, feasibilityReport],
  )
  const savedModel = useMemo(
    () => buildPrdDocumentModel(savedBrief, session, feasibilityReport),
    [savedBrief, session, feasibilityReport],
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target.id) setActiveNavId(visible[0].target.id)
      },
      { rootMargin: '-20% 0px -65% 0px', threshold: 0 },
    )
    for (const item of PRD_SECTION_NAV) {
      const el = document.getElementById(item.id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [brief.brief_id])

  const fieldClass = 'mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm leading-6 text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600'
  const listClass = `${fieldClass} text-xs`

  function updateNarrative(key: 'title' | 'overview' | 'scope', value: string) {
    setBrief((current) => ({ ...current, brief: { ...current.brief, [key]: value } }))
  }

  async function save() {
    if (saving || !hasUnsavedChanges) return
    setSaving(true)
    setError('')
    setFailedApproval(null)
    const editsSnapshot = currentEdits

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: `brief-save:${sessionId}:${brief.brief_id}`,
      channel: `brief-save:${sessionId}`,
      getSnapshot: () => ({ savedBrief, brief }),
      applyOptimistic: (snap) => {
        setBrief({
          ...snap.brief,
          brief: {
            ...snap.brief.brief,
            title: editsSnapshot.title ?? snap.brief.brief.title,
            overview: editsSnapshot.overview ?? snap.brief.brief.overview,
            scope: editsSnapshot.scope ?? snap.brief.brief.scope,
            acceptance_criteria: editsSnapshot.acceptance_criteria ?? snap.brief.brief.acceptance_criteria,
          },
          deliverables: editsSnapshot.deliverables ?? snap.brief.deliverables,
          out_of_scope: editsSnapshot.out_of_scope ?? snap.brief.out_of_scope,
          problem_statement: editsSnapshot.problem_statement ?? snap.brief.problem_statement,
          objectives: editsSnapshot.objectives ?? snap.brief.objectives,
          target_users: editsSnapshot.target_users ?? snap.brief.target_users,
          user_roles_and_permissions:
            editsSnapshot.user_roles_and_permissions ?? snap.brief.user_roles_and_permissions,
          features_and_modules: editsSnapshot.features_and_modules ?? snap.brief.features_and_modules,
          non_functional_requirements:
            editsSnapshot.non_functional_requirements ?? snap.brief.non_functional_requirements,
          technical_requirements: editsSnapshot.technical_requirements ?? snap.brief.technical_requirements,
          dependencies: editsSnapshot.dependencies ?? snap.brief.dependencies,
          assumptions: editsSnapshot.assumptions ?? snap.brief.assumptions,
        })
      },
      mutationFn: () => updateClarificationBrief(sessionId, editsSnapshot),
      reconcile: (updated) => {
        setSavedBrief(updated)
        setBrief(updated)
        setDeliverablesText((updated.deliverables ?? []).join('\n'))
        setCriteriaText((updated.brief?.acceptance_criteria ?? []).join('\n'))
        setOutOfScopeText((updated.out_of_scope ?? []).join('\n'))
        onSaved(updated)
        setEditing(false)
      },
      rollback: (snap, cause) => {
        // Preserve user's entered text in form fields while restoring saved snapshot state.
        setSavedBrief(snap.savedBrief)
        setBrief(snap.brief)
        setError(
          cause instanceof Error
            ? `${cause.message} Your edits have been preserved.`
            : 'The draft could not be saved. Your edits have been preserved; please retry.',
        )
      },
      onStatusChange: (status, message) => {
        setBriefMutationStatus(status)
        setBriefMutationMessage(message ?? '')
      },
      messages: {
        pending: 'Saving brief draft…',
        saved: 'Brief draft saved',
        failed: (cause) =>
          cause instanceof Error
            ? `${cause.message} Your edits have been preserved.`
            : 'Unable to save draft. Retry when ready.',
      },
    })

    if (!outcome.skipped) {
      setSaving(false)
    }
  }

  function cancelEdits() {
    setBrief(savedBrief)
    setDeliverablesText((savedBrief.deliverables ?? []).join('\n'))
    setCriteriaText((savedBrief.brief?.acceptance_criteria ?? []).join('\n'))
    setOutOfScopeText((savedBrief.out_of_scope ?? []).join('\n'))
    setProblemStatementText(savedBrief.problem_statement ?? '')
    setObjectivesText((savedBrief.objectives ?? []).join('\n'))
    setTargetUsersText((savedBrief.target_users ?? []).join('\n'))
    setUserRolesText((savedBrief.user_roles_and_permissions ?? []).join('\n'))
    setFeaturesText((savedBrief.features_and_modules ?? []).join('\n'))
    setNfrText((savedBrief.non_functional_requirements ?? []).join('\n'))
    setTechReqText((savedBrief.technical_requirements ?? []).join('\n'))
    setDependenciesText((savedBrief.dependencies ?? []).join('\n'))
    setAssumptionsText((savedBrief.assumptions ?? []).join('\n'))
    setEditing(false)
    setError('')
  }

  async function toggleSectionApproval(sectionKey: string, nextState: BriefApprovalState) {
    if (readOnly || approvingSection || saving) return
    setApprovingSection(sectionKey)
    setError('')
    setFailedApproval(null)

    const outcome = await sharedMutationCoordinator.run({
      dedupeKey: `brief-approval:${sessionId}:${sectionKey}`,
      channel: `brief-approval:${sessionId}:${sectionKey}`,
      getSnapshot: () => ({ savedBrief, brief }),
      applyOptimistic: (snap) => {
        const existingApproval = snap.brief.section_approvals?.[sectionKey]
        const nextApprovals = {
          ...(snap.brief.section_approvals ?? {}),
          [sectionKey]: {
            status: nextState,
            updated_at: existingApproval?.updated_at ?? new Date().toISOString(),
            updated_by_id: existingApproval?.updated_by_id ?? null,
            updated_by_name: existingApproval?.updated_by_name ?? null,
            updated_by_role: existingApproval?.updated_by_role ?? null,
            note: existingApproval?.note ?? null,
          },
        }
        setBrief({ ...snap.brief, section_approvals: nextApprovals })
      },
      mutationFn: () => updateBriefApprovals(sessionId, { [sectionKey]: nextState }),
      reconcile: (updated) => {
        setSavedBrief(updated)
        setBrief(updated)
        onSaved(updated)
        setFailedApproval(null)
      },
      rollback: (snap, cause) => {
        setSavedBrief(snap.savedBrief)
        setBrief(snap.brief)
        setFailedApproval({ sectionKey, nextState })
        setError(cause instanceof Error ? cause.message : 'Section approval could not be updated.')
      },
      onStatusChange: (status, message) => {
        setBriefMutationStatus(status)
        setBriefMutationMessage(message ?? '')
      },
      messages: {
        pending: 'Updating section decision…',
        saved: 'Section decision saved',
        failed: (cause) =>
          cause instanceof Error ? cause.message : 'Section approval could not be updated.',
      },
    })

    if (!outcome.skipped) {
      setApprovingSection('')
    }
  }

  function printBrief() {
    if (saving || hasUnsavedChanges) {
      setError('Save or discard your edits before printing the saved PRD.')
      return
    }
    setError('')
    try {
      if (!document.querySelector('.brief-export-document')) throw new Error('Print document is not ready.')
      requestBriefPrint()
    } catch {
      setError('The print dialog could not be opened. Check browser print permissions and try again.')
    }
  }

  function navigateToSection(id: string) {
    setActiveNavId(id)
    const target = document.getElementById(id)
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const textarea = (
    label: string,
    id: string,
    value: string,
    onChange: (value: string) => void,
    rows = 3,
    list = false,
  ) => (editing ? (
    <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
      {label}
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={list ? listClass : fieldClass}
      />
    </label>
  ) : (
    <div>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h3>
      {value ? (
        <p className="whitespace-pre-wrap text-sm leading-7 text-slate-800">{value}</p>
      ) : (
        <p className="text-sm text-slate-500">{PRD_NOT_SPECIFIED}</p>
      )}
    </div>
  ))

  return (
    <section
      className="rounded-xl border border-slate-200 bg-slate-100/70 shadow-sm"
      aria-label="Product requirements document editor"
    >
      {/* Top PRD Toolbar Header */}
      <header className="sticky top-0 z-20 space-y-2.5 rounded-t-xl border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <a
              href="#clarification-session"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Clarification
            </a>
            <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
            <div className="flex min-w-0 items-center gap-2">
              <span className="rounded bg-emerald-900 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                {model.documentType}
              </span>
              <h2 className="max-w-48 truncate text-sm font-bold text-slate-900 sm:max-w-xs" title={model.title}>
                {model.title}
              </h2>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                v{model.version ?? '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Document status summary">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 font-medium text-emerald-900">
              Confirmed <strong className="tabular-nums">{model.metrics.confirmedCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50/70 px-2 py-1 font-medium text-amber-900">
              Unclear <strong className="tabular-nums">{model.metrics.unclearCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700">
              Missing <strong className="tabular-nums">{model.metrics.missingCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50/70 px-2 py-1 font-medium text-orange-900">
              Unresolved <strong className="tabular-nums">{model.metrics.unresolvedCount}</strong>
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1 font-medium text-slate-700"
              title={model.metrics.completenessLabel}
            >
              Completeness{' '}
              <strong className="tabular-nums text-emerald-800">
                {model.metrics.completenessPercent !== null ? `${model.metrics.completenessPercent}%` : 'N/A'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              {model.status}
            </span>
            <span
              aria-live="polite"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                saving
                  ? 'border border-sky-200 bg-sky-50 text-sky-800'
                  : hasUnsavedChanges
                    ? 'border border-amber-200 bg-amber-50 text-amber-900'
                    : 'border border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {saving ? (
                <>
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : hasUnsavedChanges ? (
                'Unsaved changes'
              ) : (
                <>
                  <Check className="size-3" aria-hidden="true" />
                  Saved · {savedModel.lastSavedLabel}
                </>
              )}
            </span>
            {briefMutationStatus !== 'idle' && (
              <MutationFeedback
                status={briefMutationStatus}
                message={briefMutationMessage}
                compact
                onRetry={
                  failedApproval
                    ? () => void toggleSectionApproval(failedApproval.sectionKey, failedApproval.nextState)
                    : hasUnsavedChanges
                      ? () => void save()
                      : undefined
                }
              />
            )}
            {model.metrics.clarificationTotal !== null && model.metrics.clarificationAnswered !== null && (
              <span className="text-xs text-slate-500">
                {model.metrics.clarificationAnswered}/{model.metrics.clarificationTotal} answered
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={printBrief}
              disabled={hasUnsavedChanges || saving}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Printer className="size-3.5" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              onClick={printBrief}
              disabled={hasUnsavedChanges || saving}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <FileText className="size-3.5" aria-hidden="true" />
              Download PDF
            </button>

            {readOnly ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600">
                <Lock className="size-3.5" aria-hidden="true" />
                Read-only
              </span>
            ) : !editing ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Edit PRD
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving || !hasUnsavedChanges}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
                >
                  {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Save className="size-3.5" aria-hidden="true" />}
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={cancelEdits}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {hasUnsavedChanges && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
          role="status"
        >
          <span>You have unsaved narrative edits. Save changes before printing or exporting PDF (exports always reflect the last saved version).</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="rounded bg-amber-900 px-2.5 py-1 font-semibold text-white hover:bg-amber-950 disabled:opacity-50"
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={cancelEdits}
              disabled={saving}
              className="font-semibold underline underline-offset-2"
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="mx-4 mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}

      {/* Responsive 2-column PRD Workspace */}
      <div className="grid gap-5 p-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6 lg:p-6">
        {/* Left Navigation Sidebar */}
        <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Document navigation">
          <details className="rounded-xl border border-slate-200 bg-white p-3 lg:hidden">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">Navigate PRD sections ({PRD_SECTION_NAV.length})</summary>
            <nav className="mt-2 grid gap-1" aria-label="Mobile PRD sections">
              {PRD_SECTION_NAV.map((item, index) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={(event) => {
                    event.preventDefault()
                    navigateToSection(item.id)
                  }}
                  className={`rounded-md px-2 py-1.5 text-xs ${
                    activeNavId === item.id ? 'bg-emerald-50 font-semibold text-emerald-900' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {String(index + 1).padStart(2, '0')} · {item.label}
                </a>
              ))}
            </nav>
          </details>

          <nav className="hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:block" aria-label="PRD sections">
            <p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Document sections
            </p>
            <div className="grid gap-0.5">
              {PRD_SECTION_NAV.map((item, index) => {
                const active = activeNavId === item.id
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'location' : undefined}
                    onClick={(event) => {
                      event.preventDefault()
                      navigateToSection(item.id)
                    }}
                    className={`rounded-md px-2 py-1.5 text-xs transition ${
                      active
                        ? 'bg-emerald-50 font-semibold text-emerald-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'
                    }`}
                  >
                    <span className="mr-1.5 font-mono text-[10px] text-slate-400">{String(index + 1).padStart(2, '0')}</span>
                    {item.label}
                  </a>
                )
              })}
            </div>
          </nav>
        </aside>

        {/* Main White Document Canvas */}
        <div className="min-w-0">
          <article
            className="prd-screen-document min-w-0 rounded-md border border-slate-200/90 bg-white px-5 py-7 shadow-sm sm:px-10 sm:py-11"
            aria-label="Product Requirements Document"
          >
            <header className="mb-10 border-b-2 border-slate-900 pb-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-800">
                  BriefReady · Product Requirements Document (PRD)
                </p>
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                  {model.briefId}
                </span>
              </div>

              {editing ? (
                <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="prd-title">
                  Project name
                  <input
                    id="prd-title"
                    maxLength={200}
                    value={brief.brief.title}
                    onChange={(event) => updateNarrative('title', event.target.value)}
                    className={`${fieldClass} text-2xl font-bold`}
                  />
                </label>
              ) : (
                <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{model.title}</h1>
              )}

              <div className="mt-5 grid gap-x-8 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600 sm:grid-cols-3">
                <p><strong className="text-slate-900">Document type:</strong> PRD</p>
                <p><strong className="text-slate-900">Version:</strong> {model.version ?? 'Not available'}</p>
                <p><strong className="text-slate-900">Review status:</strong> {model.status}</p>
                <p><strong className="text-slate-900">Created:</strong> {model.createdAt}</p>
                <p><strong className="text-slate-900">Last saved:</strong> {savedModel.lastSavedLabel}</p>
                <p><strong className="text-slate-900">Tracked requirements:</strong> {model.metrics.totalRequirements}</p>
              </div>
            </header>

            {/* 01. Document information */}
            <section id="prd-document-info" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="01" title="Document information" />
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['Project name', model.title],
                      ['Document type', model.documentTypeLabel],
                      ['Document ID', model.briefId],
                      ['Clarification session ID', model.clarificationSessionId],
                      ['Version', model.version === null ? 'Not available' : `Version ${model.version}`],
                      ['Draft / review status', model.status],
                      ['Last saved timestamp', savedModel.lastSavedLabel],
                      ['Source preservation rule', 'Original request text, verified source quotes, and client answers are locked read-only.'],
                    ].map(([label, value]) => (
                      <tr key={label}>
                        <th className="w-56 bg-slate-50 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</th>
                        <td className="px-3 py-2.5 text-slate-800">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 02. Project overview */}
            <section id="prd-overview" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="02" title="Project overview" />
              {textarea('Executive summary', 'prd-overview-summary', brief.brief.overview, (value) => updateNarrative('overview', value), 4)}
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Original client request · preserved verbatim
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Lock className="size-3" aria-hidden="true" /> Read-only
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">
                  {model.originalRequest || PRD_NOT_SPECIFIED}
                </p>
              </div>
            </section>

            {/* 03. Problem statement and objectives */}
            <section id="prd-problem-statement" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="03" title="Problem statement and objectives" />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Problem statement</h3>
                  {editing ? (
                    textarea('Problem statement', 'prd-problem-statement-input', problemStatementText, setProblemStatementText, 4)
                  ) : problemStatementText ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{problemStatementText}</p>
                  ) : (
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Not specified as a separate structured field in the generated brief. Refer to Section 02 (Executive summary and original client request).
                    </p>
                  )}
                </div>
                <div id="prd-objectives" className="scroll-mt-24 rounded-lg border border-slate-200 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Objectives &amp; expected outcomes</h3>
                  {editing ? (
                    textarea('Objectives · one item per line', 'prd-objectives-input', objectivesText, setObjectivesText, 4, true)
                  ) : model.objectives.length ? (
                    <div className="mt-2">
                      <BulletList items={model.objectives} />
                    </div>
                  ) : (
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Not specified as separate measurable objectives in the generated brief.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* 04. Target users */}
            <section id="prd-target-users" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="04" title="Target users" />
              {editing ? (
                textarea('Target users · one persona or group per line', 'prd-target-users-input', targetUsersText, setTargetUsersText, 3, true)
              ) : model.targetUsers.length ? (
                <BulletList items={model.targetUsers} />
              ) : (
                <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-600">
                  Not specified as a dedicated user-persona table in the available brief response. Check Section 06 for user roles explicitly mentioned in confirmed requirements.
                </p>
              )}
            </section>

            {/* 05. Scope and exclusions */}
            <section id="prd-scope" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="05" title="Scope and exclusions" />
              {textarea('In-scope narrative', 'prd-scope-narrative', brief.brief.scope, (value) => updateNarrative('scope', value), 5)}
              <div className="mt-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Confirmed requirements in scope ({model.confirmed.length})
                </h3>
                <BulletList
                  items={model.confirmed.map((item) => `${item.id}: ${item.requirement}`)}
                  empty="No requirements are currently confirmed."
                />
              </div>
              <div className="mt-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Exclusions · out of scope</h3>
                {editing ? (
                  textarea('Out of scope exclusions · one item per line', 'prd-out-of-scope', outOfScopeText, setOutOfScopeText, 3, true)
                ) : (
                  <BulletList items={model.outOfScope} empty="No exclusions specified." />
                )}
              </div>
            </section>

            {/* 06. Functional requirements */}
            <section id="prd-requirements" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="06" title="Functional requirements" />
              <p className="mb-4 text-sm text-slate-600">
                Tracked requirements are grouped by client verification status rather than inferred functional categories. Verified original client quotes and client answers are shown separately and cannot be edited here.
              </p>

              <h3 className="mb-2 text-sm font-semibold text-emerald-900">Confirmed requirements ({model.confirmed.length})</h3>
              <RequirementTable items={model.confirmed} emptyMessage="No confirmed requirements recorded." />

              {model.unclear.length > 0 && (
                <>
                  <h3 className="mb-2 mt-6 text-sm font-semibold text-amber-900">Unclear requirements ({model.unclear.length})</h3>
                  <RequirementTable items={model.unclear} emptyMessage="No unclear requirements recorded." />
                </>
              )}

              {model.missing.length > 0 && (
                <>
                  <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-800">Missing requirements / open items ({model.missing.length})</h3>
                  <RequirementTable items={model.missing} emptyMessage="No missing requirements recorded." />
                </>
              )}

              {brief.design_parameters && brief.design_parameters.length > 0 && (
                <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Visual design choices
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Unspecified preferences are optional design-stage choices, not project requirements.
                  </p>
                  <ul className="mt-3 grid gap-2.5 sm:grid-cols-3">
                    {brief.design_parameters.map((param) => {
                      const notSpecified = param.status !== 'confirmed'
                      return (
                        <li
                          key={param.key}
                          className={`rounded-lg border p-3 text-xs ${
                            notSpecified
                              ? 'border-slate-200 bg-white text-slate-700'
                              : 'border-emerald-200 bg-white text-slate-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-900">{param.label}</span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                notSpecified
                                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              {notSpecified ? 'Optional later' : 'Confirmed'}
                            </span>
                          </div>
                          <p className="mt-1.5 font-medium">
                            {param.selected_value ?? 'Not specified by client'}
                          </p>
                          <p className="mt-1 text-[11px] opacity-80">
                            {notSpecified ? 'Not specified; can be decided during design.' : param.note}
                          </p>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              <ReadOnlyNote text="Requirement statuses, source quotes, and client answers are read-only session records." />
            </section>

            {/* 07. Non-functional requirements */}
            <section id="prd-non-functional" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="07" title="Non-functional requirements" />
              {editing ? (
                textarea('Non-functional requirements · one item per line', 'prd-nfr-input', nfrText, setNfrText, 3, true)
              ) : model.nonFunctionalRequirements.length ? (
                <BulletList items={model.nonFunctionalRequirements} />
              ) : (
                <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-600">
                  Not separately classified in the generated brief. No performance targets, uptime SLAs, security standards, or compliance requirements have been inferred.
                </p>
              )}
            </section>

            {/* 08. User workflows */}
            <section id="prd-workflows" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="08" title="User workflows & roles" />
              {editing ? (
                textarea('User roles & permissions · one entry per line', 'prd-roles-input', userRolesText, setUserRolesText, 3, true)
              ) : model.userRolesAndPermissions.length ? (
                <BulletList items={model.userRolesAndPermissions} />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-sm font-medium text-slate-700">{PRD_PENDING}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    No structured user journeys, role permissions matrix, or step-by-step workflow specifications are stored in the brief data.
                  </p>
                </div>
              )}
            </section>

            {/* 09. Feature specifications */}
            <section id="prd-features" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="09" title="Feature specifications & modules" />
              {editing ? (
                textarea('Features & modules · one module per line', 'prd-features-input', featuresText, setFeaturesText, 4, true)
              ) : model.featuresAndModules.length ? (
                <BulletList items={model.featuresAndModules} />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-sm font-medium text-slate-700">{PRD_PENDING}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Detailed screen specs, edge cases, and business rules are not separately stored. Refer strictly to the confirmed requirements in Section 06 and deliverables in Section 10.
                  </p>
                </div>
              )}
            </section>

            {/* 10. Deliverables */}
            <section id="prd-deliverables" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="10" title="Deliverables" />
              {editing ? (
                textarea('Deliverables checklist · one item per line', 'prd-deliverables', deliverablesText, setDeliverablesText, 4, true)
              ) : model.deliverables.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="w-20 px-3 py-2 font-semibold">ID</th>
                        <th className="px-3 py-2 font-semibold">Deliverable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {model.deliverables.map((item, idx) => (
                        <tr key={`${idx}-${item}`}>
                          <td className="px-3 py-2.5 font-mono text-xs text-slate-500">DEL-{String(idx + 1).padStart(2, '0')}</td>
                          <td className="px-3 py-2.5 text-slate-800">{item}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Not specified — no deliverables recorded.</p>
              )}
            </section>

            {/* 11. Acceptance criteria */}
            <section id="prd-acceptance-criteria" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="11" title="Acceptance criteria" />
              {editing ? (
                textarea('Acceptance criteria · one criterion per line', 'prd-criteria', criteriaText, setCriteriaText, 4, true)
              ) : model.acceptanceCriteria.length ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="w-20 px-3 py-2 font-semibold">ID</th>
                        <th className="px-3 py-2 font-semibold">Verification criterion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {model.acceptanceCriteria.map((item, idx) => (
                        <tr key={`${idx}-${item}`}>
                          <td className="px-3 py-2.5 font-mono text-xs text-slate-500">AC-{String(idx + 1).padStart(2, '0')}</td>
                          <td className="px-3 py-2.5 text-slate-800">{item}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Pending clarification — no acceptance criteria recorded.</p>
              )}
            </section>

            {/* 12. Technical considerations */}
            <section id="prd-technical" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="12" title="Technical specification & assumptions" />
              {editing ? (
                <div className="space-y-4">
                  {textarea('Confirmed technical requirements · one item per line', 'prd-tech-req-input', techReqText, setTechReqText, 3, true)}
                  {textarea('Dependencies · one dependency per line', 'prd-dependencies-input', dependenciesText, setDependenciesText, 3, true)}
                  {textarea('Assumptions (kept separate from confirmed scope) · one item per line', 'prd-assumptions-input', assumptionsText, setAssumptionsText, 3, true)}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">Confirmed technical requirements</h3>
                      <BulletList
                        items={model.technicalRequirements}
                        empty="Not specified in the generated brief."
                      />
                    </div>
                    <div className="rounded-lg border border-slate-200 p-4">
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">Dependencies</h3>
                      <BulletList
                        items={model.dependencies}
                        empty="Not specified in the generated brief."
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                        Assumptions · separated from confirmed scope
                      </h3>
                      <span className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        Not confirmed requirements
                      </span>
                    </div>
                    <div className="mt-2">
                      <BulletList
                        items={model.assumptions}
                        empty="No implicit assumptions recorded."
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-5 rounded-lg border border-violet-200 bg-violet-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-violet-950">
                    <Sparkles className="size-4 text-violet-700" aria-hidden="true" />
                    AI recommendations · advisory only
                  </h3>
                  <span className="rounded-full border border-violet-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                    Not confirmed scope
                  </span>
                </div>
                {model.technicalSuggestions.length ? (
                  <ul className="mt-3 space-y-2 text-sm text-violet-950">
                    {model.technicalSuggestions.map((item, index) => (
                      <li key={`${index}-${item}`} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-violet-200/80 bg-white/80 px-3 py-2">
                        <span>{item}</span>
                        <span className="shrink-0 rounded bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                          Suggested — awaiting approval
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-violet-900">
                    No AI recommendations are stored. No architecture or technology choice is implied or approved here.
                  </p>
                )}
              </div>
            </section>

            {/* 13. Feasibility and constraints */}
            <section id="prd-feasibility" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="13" title="Feasibility and constraints" />
              {model.feasibility ? (
                <div className="space-y-5">
                  {model.feasibility.isStale && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
                    >
                      <span>
                        <strong>Stale feasibility report:</strong>{' '}
                        {model.feasibility.staleReason || 'Session answers or brief scope changed after assessment.'}
                      </span>
                      <a href="#feasibility-dashboard" className="font-semibold underline underline-offset-2">
                        Reassess in Feasibility Dashboard
                      </a>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${VERDICT_META[model.feasibility.verdict].badgeClass}`}
                      >
                        {model.feasibility.verdictLabel}
                      </span>
                      <span className="font-mono text-xs text-slate-600">
                        v{model.feasibility.reportVersion} · {model.feasibility.reportId}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          model.feasibility.isStale
                            ? 'border-amber-300 bg-amber-100 text-amber-900'
                            : 'border-emerald-200 bg-white text-emerald-800'
                        }`}
                      >
                        {model.feasibility.isStale ? 'Stale' : 'Current'}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">Assessed {model.feasibility.assessedAt}</span>
                  </div>

                  <p className="text-sm leading-6 text-slate-800">{model.feasibility.verdictSummary}</p>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="w-48 px-3 py-2 font-semibold">Dimension</th>
                          <th className="w-44 px-3 py-2 font-semibold">Status</th>
                          <th className="px-3 py-2 font-semibold">Assessment details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr>
                          <th className="bg-slate-50/70 px-3 py-2.5 font-medium text-slate-800">Technical feasibility</th>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${DIMENSION_STATUS_META[model.feasibility.technicalStatus].badgeClass}`}>
                              {DIMENSION_STATUS_META[model.feasibility.technicalStatus].label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{model.feasibility.technicalSummary || PRD_NOT_SPECIFIED}</td>
                        </tr>
                        <tr>
                          <th className="bg-slate-50/70 px-3 py-2.5 font-medium text-slate-800">Budget feasibility</th>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${DIMENSION_STATUS_META[model.feasibility.budgetStatus].badgeClass}`}>
                              {DIMENSION_STATUS_META[model.feasibility.budgetStatus].label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            <p>{model.feasibility.budgetSummary || PRD_NOT_SPECIFIED}</p>
                            {model.feasibility.budgetProvided && model.feasibility.statedBudget ? (
                              <p className="mt-1 text-xs font-medium text-slate-900">
                                Measurable budget: {model.feasibility.statedBudget}
                              </p>
                            ) : model.feasibility.budgetPreferenceOnly ? (
                              <p className="mt-1 text-xs text-amber-900">
                                Qualitative preference only (not numeric): “{model.feasibility.budgetPreferenceOnly}”
                              </p>
                            ) : null}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-slate-50/70 px-3 py-2.5 font-medium text-slate-800">Timeline feasibility</th>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${DIMENSION_STATUS_META[model.feasibility.timelineStatus].badgeClass}`}>
                              {DIMENSION_STATUS_META[model.feasibility.timelineStatus].label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            <p>{model.feasibility.timelineSummary || PRD_NOT_SPECIFIED}</p>
                            {model.feasibility.deadlineProvided && model.feasibility.statedDeadline ? (
                              <p className="mt-1 text-xs font-medium text-slate-900">
                                Measurable deadline: {model.feasibility.statedDeadline}
                              </p>
                            ) : model.feasibility.deadlinePreferenceOnly ? (
                              <p className="mt-1 text-xs text-amber-900">
                                Qualitative preference only (not numeric): “{model.feasibility.deadlinePreferenceOnly}”
                              </p>
                            ) : null}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-slate-50/70 px-3 py-2.5 font-medium text-slate-800">Dependencies</th>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${DIMENSION_STATUS_META[model.feasibility.dependencyStatus].badgeClass}`}>
                              {DIMENSION_STATUS_META[model.feasibility.dependencyStatus].label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {model.feasibility.dependencies.length ? (
                              <ul className="list-disc space-y-1 pl-4 text-xs">
                                {model.feasibility.dependencies.map((dep, idx) => (
                                  <li key={`${dep.name}-${idx}`}>
                                    <strong>{dep.name}</strong> ({DEPENDENCY_CATEGORY_LABELS[dep.category] ?? dep.category}): {dep.reason}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              'No external dependencies identified.'
                            )}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-slate-50/70 px-3 py-2.5 font-medium text-slate-800">Major risks &amp; conflicts</th>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${DIMENSION_STATUS_META[model.feasibility.conflictStatus].badgeClass}`}>
                              {DIMENSION_STATUS_META[model.feasibility.conflictStatus].label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            {model.feasibility.majorRisks.length ? (
                              <ul className="space-y-1.5 text-xs">
                                {model.feasibility.majorRisks.map((risk) => (
                                  <li key={risk.id} className="flex flex-wrap items-baseline gap-2">
                                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_SEVERITY_META[risk.severity].badgeClass}`}>
                                      {RISK_SEVERITY_META[risk.severity].label}
                                    </span>
                                    <span><strong>{risk.title}:</strong> {risk.description}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              'No major risks or requirement conflicts recorded.'
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {model.feasibility.recommendations.length > 0 && (
                    <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-violet-950">
                          Important feasibility recommendations
                        </h3>
                        <span className="rounded-full border border-violet-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                          {AI_SUGGESTION_LABEL}
                        </span>
                      </div>
                      <ul className="mt-2.5 space-y-2 text-xs text-slate-800">
                        {model.feasibility.recommendations.map((rec) => (
                          <li key={rec.id} className="rounded border border-violet-200 bg-white/85 px-3 py-2">
                            <p className="font-semibold text-slate-900">{rec.title}</p>
                            <p className="mt-0.5 text-slate-700">{rec.recommendation}</p>
                            {rec.source_references.length > 0 && (
                              <p className="mt-1 text-[11px] text-slate-500">
                                Sources: {rec.source_references.map((src) => `${src.title} (${src.doc_id})`).join('; ')}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Not assessed yet</p>
                      <p className="mt-1 text-xs text-slate-600">
                        Run the Feasibility Dashboard above to evaluate technical complexity, measurable budget/deadline constraints, dependencies, and open risks.
                      </p>
                    </div>
                    <a
                      href="#feasibility-dashboard"
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      Open Feasibility Dashboard
                    </a>
                  </div>
                </div>
              )}
            </section>

            {/* 14. Open decisions */}
            <section id="prd-decisions" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="14" title="Open decisions" />
              {model.unresolved.length ? (
                <div className="overflow-x-auto rounded-lg border border-amber-200">
                  <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                    <thead className="bg-amber-50/80 text-[11px] uppercase tracking-wider text-amber-900">
                      <tr>
                        <th className="w-24 px-3 py-2 font-semibold">Req ID</th>
                        <th className="px-3 py-2 font-semibold">Open decision</th>
                        <th className="w-40 px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100 bg-white">
                      {model.unresolved.map((item) => (
                        <tr key={item.requirement_id} className="align-top">
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-600">{item.requirement_id}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">{item.description}</td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-amber-900">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              {item.status} · {item.skipped ? 'skipped' : 'pending'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{item.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No unresolved decisions are recorded.</p>
              )}
              {editing && (
                <ReadOnlyNote text="Unresolved decisions cannot be marked resolved via text edits. Update answers in the clarification session." />
              )}
            </section>

            {/* 15. Client answers */}
            <section id="prd-client-answers" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="15" title="Client answers" />
              <p className="mb-3 text-xs text-slate-500">
                Explicit client responses collected during clarification, presented separately from original request quotes.
              </p>
              {model.clientAnswersDetailed.length ? (
                <div className="overflow-x-auto rounded-lg border border-sky-200">
                  <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                    <thead className="bg-sky-50/80 text-[11px] uppercase tracking-wider text-sky-900">
                      <tr>
                        <th className="w-28 px-3 py-2 font-semibold">Ref ID</th>
                        <th className="px-3 py-2 font-semibold">Clarification question</th>
                        <th className="px-3 py-2 font-semibold">Recorded client answer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100 bg-white">
                      {model.clientAnswersDetailed.map((item, index) => (
                        <tr key={`${item.questionId ?? item.relatedRequirementId ?? 'ans'}-${index}`} className="align-top">
                          <td className="px-3 py-2.5 font-mono text-xs text-slate-600">
                            {item.questionId || item.relatedRequirementId || `Q-${index + 1}`}
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">
                            <p className="font-medium text-slate-900">{item.question}</p>
                            {item.historyCount > 0 && (
                              <span className="mt-1 inline-block text-[11px] text-slate-500">
                                {item.historyCount} prior answer revision{item.historyCount === 1 ? '' : 's'}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-pre-wrap font-medium text-sky-950">{item.answer}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No client answers are recorded.</p>
              )}
            </section>

            {/* 16. Approval and version history */}
            <section id="prd-approvals" className="prd-section scroll-mt-24">
              <SectionHeading number="16" title="Approval and version history" />
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['Client review status', model.status],
                      ['AI recommendations approval', model.technicalSuggestions.length ? 'Unapproved · advisory only' : 'None recorded'],
                      ['Current PRD version', model.version === null ? 'Not available' : `Version ${model.version} (${model.briefId})`],
                      ['Clarification session revision', model.sessionRevision !== null ? `Revision ${model.sessionRevision}` : 'Not available'],
                      ['Last saved timestamp', savedModel.lastSavedLabel],
                    ].map(([label, value]) => (
                      <tr key={label}>
                        <th className="w-56 bg-slate-50 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</th>
                        <td className="px-3 py-2.5 text-slate-800">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Section approval status
                </h3>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      ['overview', 'Project overview'],
                      ['scope', 'Scope & exclusions'],
                      ['requirements', 'Requirements'],
                      ['deliverables', 'Deliverables'],
                      ['acceptance_criteria', 'Acceptance criteria'],
                      ['technical_spec', 'Technical specification'],
                    ] as const
                  ).map(([sectionKey, label]) => {
                    const entry = model.sectionApprovals[sectionKey]
                    const status = entry?.status ?? 'draft'
                    return (
                      <div key={sectionKey} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{label}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                              status === 'approved'
                                ? 'bg-emerald-100 text-emerald-900'
                                : status === 'needs_revision'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {status.replace('_', ' ')}
                          </span>
                        </div>
                        {entry?.updated_by_name && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            By {entry.updated_by_name}
                            {entry.updated_at ? ` · ${new Date(entry.updated_at).toLocaleDateString()}` : ''}
                          </p>
                        )}
                        {!readOnly && (
                          <div className="mt-2 flex gap-1.5">
                            <button
                              type="button"
                              disabled={approvingSection === sectionKey || status === 'approved'}
                              onClick={() => void toggleSectionApproval(sectionKey, 'approved')}
                              className="rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-40"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={approvingSection === sectionKey || status === 'needs_revision'}
                              onClick={() => void toggleSectionApproval(sectionKey, 'needs_revision')}
                              className="rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-40"
                            >
                              Needs revision
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="mt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Change history</h3>
                {model.changeHistory.length ? (
                  <ul className="mt-2 divide-y rounded-lg border border-slate-200 bg-white text-xs">
                    {[...model.changeHistory].reverse().map((entry) => (
                      <li key={`${entry.revision}-${entry.changed_at}`} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
                        <div>
                          <p className="font-semibold text-slate-900">
                            Rev {entry.revision} · {entry.summary}
                          </p>
                          <p className="mt-0.5 text-slate-500">
                            Changed by {entry.actor_name} ({entry.actor_role}) · Sections: {entry.sections_changed.join(', ')}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {new Date(entry.changed_at).toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-slate-500">No detailed edit history is recorded yet.</p>
                )}
              </div>

              <div className="mt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Previous brief versions</h3>
                {versionHistory.length ? (
                  <ul className="mt-2 list-disc pl-5 text-sm text-slate-700">
                    {versionHistory.map((id) => <li key={id} className="font-mono text-xs">{id}</li>)}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-slate-500">No previous versions are recorded.</p>
                )}
              </div>
            </section>

            <footer className="mt-10 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
              Source client requests, verified evidence quotes, requirement statuses, and client answers are presented exactly as stored. Neither AI recommendations nor unresolved decisions constitute approved project scope.
            </footer>
          </article>
        </div>
      </div>

      {/* Portal Print / Save as PDF View — strictly uses savedBrief & saved feasibilityReport */}
      <PrdPrintDocument
        brief={savedBrief}
        session={session}
        feasibilityReport={feasibilityReport}
        versionHistory={versionHistory}
      />
    </section>
  )
}

export function PrdPrintMarkup({
  brief,
  session = null,
  feasibilityReport = null,
  versionHistory = [],
}: {
  brief: ClarificationGeneratedBrief
  session?: Partial<ClarificationSession> | null
  feasibilityReport?: FeasibilityReport | null
  versionHistory?: string[]
}) {
  const model = buildPrdDocumentModel(brief, session, feasibilityReport)
  return (
    <article className="brief-export-document" aria-label="Printable Product Requirements Document">
      {/* Executive Cover Section */}
      <section className="brief-print-cover">
        <div className="brief-print-cover-bar" />
        <p className="brief-print-brand">BriefReady · Product Requirements Document</p>
        <h1>{model.title}</h1>
        <p className="brief-print-type">{model.documentTypeLabel}</p>
        <div className="brief-print-meta">
          <span>Document ID: {model.briefId}</span>
          <span>Version {model.version ?? 'Not available'}</span>
          <span>Saved {model.lastSavedLabel}</span>
          <span className="brief-print-status">{model.status}</span>
        </div>

        <table className="brief-print-table brief-print-cover-table">
          <tbody>
            <tr><th>Clarification session</th><td>{model.clarificationSessionId}</td></tr>
            <tr><th>Confirmed requirements</th><td>{model.metrics.confirmedCount}</td></tr>
            <tr><th>Unclear requirements</th><td>{model.metrics.unclearCount}</td></tr>
            <tr><th>Missing requirements</th><td>{model.metrics.missingCount}</td></tr>
            <tr><th>Unresolved decisions</th><td>{model.metrics.unresolvedCount}</td></tr>
            <tr>
              <th>Requirement confirmation</th>
              <td>{model.metrics.completenessPercent !== null ? `${model.metrics.completenessPercent}% (${model.metrics.completenessLabel})` : 'No requirements recorded'}</td>
            </tr>
            <tr>
              <th>Feasibility assessment</th>
              <td>
                {model.feasibility
                  ? `${model.feasibility.verdictLabel} (v${model.feasibility.reportVersion}${model.feasibility.isStale ? ' — Historical assessment / stale' : ''})`
                  : 'Not assessed'}
              </td>
            </tr>
          </tbody>
        </table>

        <p className="brief-print-cover-note">
          This document contains saved project scope only. Original client quotes and client answers are preserved separately, and AI technical recommendations remain unapproved until accepted by the client.
        </p>
      </section>

      <section>
        <h2>01 · Document information</h2>
        <table className="brief-print-table">
          <tbody>
            <tr><th>Project name</th><td>{model.title}</td></tr>
            <tr><th>Document type</th><td>{model.documentTypeLabel}</td></tr>
            <tr><th>Document ID</th><td>{model.briefId}</td></tr>
            <tr><th>Clarification session ID</th><td>{model.clarificationSessionId}</td></tr>
            <tr><th>Version</th><td>{model.version === null ? 'Not available' : `Version ${model.version}`}</td></tr>
            <tr><th>Draft / review status</th><td>{model.status}</td></tr>
            <tr><th>Last saved</th><td>{model.lastSavedLabel}</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>02 · Project overview</h2>
        <h3>Executive summary</h3>
        <p>{model.summary || PRD_NOT_SPECIFIED}</p>
        <h3>Original client request · preserved verbatim</h3>
        <blockquote className="brief-print-preserve">{model.originalRequest || PRD_NOT_SPECIFIED}</blockquote>
      </section>

      <section>
        <h2>03 · Problem statement and objectives</h2>
        <ul>
          <li><strong>Problem statement:</strong> {model.problemStatement || 'Not specified as a separate structured field in the generated brief.'}</li>
          <li><strong>Objectives &amp; expected outcomes:</strong> {model.objectives.length ? model.objectives.join(' | ') : 'Not specified as separate measurable objectives.'}</li>
        </ul>
      </section>

      <section>
        <h2>04 · Target users</h2>
        {model.targetUsers.length ? (
          <ul>{model.targetUsers.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}</ul>
        ) : (
          <p>Not specified as a separate user-persona table in the available brief data.</p>
        )}
      </section>

      <section>
        <h2>05 · Scope and exclusions</h2>
        <h3>In-scope narrative</h3>
        <p>{model.scope || PRD_NOT_SPECIFIED}</p>
        <h3>Confirmed requirements in scope</h3>
        <ul>
          {model.confirmed.length
            ? model.confirmed.map((item) => <li key={item.id}><strong>{item.id}:</strong> {item.requirement}</li>)
            : <li>No requirements are currently confirmed.</li>}
        </ul>
        <h3>Out of scope</h3>
        <ul>
          {model.outOfScope.length
            ? model.outOfScope.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)
            : <li>No exclusions specified.</li>}
        </ul>
      </section>

      <section>
        <h2>06 · Functional requirements</h2>
        <p>Requirements are grouped by verification status without inventing functional categories. Verified source quotes and client answers are kept separate.</p>
        {model.requirements.length ? (
          <table className="brief-print-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Requirement</th>
                <th>Status</th>
                <th>Original source quote &amp; separate client answer</th>
              </tr>
            </thead>
            <tbody>
              {model.requirements.map((item) => (
                <tr key={item.id} className="brief-print-requirement">
                  <td><strong>{item.id}</strong></td>
                  <td>
                    <p>{item.requirement}</p>
                    {item.reason && <p className="brief-print-muted">{item.reason}</p>}
                  </td>
                  <td style={{ textTransform: 'capitalize' }}>{item.status}</td>
                  <td>
                    {item.source_quote ? (
                      <blockquote>
                        <strong>Original source quote: </strong>
                        <span className="brief-print-preserve">{item.source_quote}</span>
                      </blockquote>
                    ) : (
                      <p className="brief-print-muted">No original source quote.</p>
                    )}
                    {item.client_answer && (
                      <p className="brief-print-answer">
                        <strong>Client answer · separate from source quote: </strong>
                        <span className="brief-print-preserve">{item.client_answer}</span>
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No tracked requirements recorded.</p>
        )}
      </section>

      <section>
        <h2>07 · Non-functional requirements</h2>
        {model.nonFunctionalRequirements.length ? (
          <ul>{model.nonFunctionalRequirements.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}</ul>
        ) : (
          <p>Not separately classified in the generated brief. No performance or security targets are inferred.</p>
        )}
      </section>

      <section>
        <h2>08 · User workflows</h2>
        {model.userRolesAndPermissions.length ? (
          <ul>{model.userRolesAndPermissions.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}</ul>
        ) : (
          <p>{PRD_PENDING} Structured user journeys and workflow diagrams are not stored in the brief data.</p>
        )}
      </section>

      <section>
        <h2>09 · Feature specifications</h2>
        {model.featuresAndModules.length ? (
          <ul>{model.featuresAndModules.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}</ul>
        ) : (
          <p>{PRD_PENDING} Detailed feature behavior is not stored separately. Refer strictly to Sections 06 and 10.</p>
        )}
      </section>

      <section>
        <h2>10 · Deliverables</h2>
        {model.deliverables.length ? (
          <table className="brief-print-table">
            <thead>
              <tr><th>ID</th><th>Deliverable</th></tr>
            </thead>
            <tbody>
              {model.deliverables.map((item, idx) => (
                <tr key={`${idx}-${item}`}>
                  <td>DEL-{String(idx + 1).padStart(2, '0')}</td>
                  <td>{item}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Not specified — no deliverables recorded.</p>
        )}
      </section>

      <section>
        <h2>11 · Acceptance criteria</h2>
        {model.acceptanceCriteria.length ? (
          <table className="brief-print-table">
            <thead>
              <tr><th>ID</th><th>Verification criterion</th></tr>
            </thead>
            <tbody>
              {model.acceptanceCriteria.map((item, idx) => (
                <tr key={`${idx}-${item}`}>
                  <td>AC-{String(idx + 1).padStart(2, '0')}</td>
                  <td>{item}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Pending clarification — no acceptance criteria available.</p>
        )}
      </section>

      <section>
        <h2>12 · Technical considerations</h2>
        <p>
          <strong>Technical requirements:</strong>{' '}
          {model.technicalRequirements.length ? model.technicalRequirements.join(' | ') : 'Not specified in the generated brief.'}
        </p>
        <p>
          <strong>Dependencies:</strong>{' '}
          {model.dependencies.length ? model.dependencies.join(' | ') : 'Not specified in the generated brief.'}
        </p>
        {model.assumptions.length > 0 && (
          <p>
            <strong>Assumptions (not confirmed scope):</strong> {model.assumptions.join(' | ')}
          </p>
        )}
        <h3>AI technical recommendations · advisory only</h3>
        <div className="brief-print-advisory">
          <ul>
            {model.technicalSuggestions.length
              ? model.technicalSuggestions.map((item, index) => (
                <li key={`${index}-${item}`}>{item} — Suggested — awaiting approval</li>
              ))
              : <li>No AI recommendations stored.</li>}
          </ul>
        </div>
      </section>

      <section>
        <h2>13 · Feasibility and constraints</h2>
        {model.feasibility ? (
          <>
            {model.feasibility.isStale && (
              <p className="brief-print-stale">
                <strong>Historical assessment — stale:</strong>{' '}
                {model.feasibility.staleReason || 'Project answers or brief scope changed after this feasibility report was generated.'}
              </p>
            )}
            <p>
              <strong>Verdict:</strong> {model.feasibility.verdictLabel} · <strong>Version {model.feasibility.reportVersion}</strong> ({model.feasibility.reportId}) · <strong>Assessed:</strong> {model.feasibility.assessedAt}
            </p>
            <p>{model.feasibility.verdictSummary}</p>
            <table className="brief-print-table">
              <thead>
                <tr><th>Dimension</th><th>Status</th><th>Details</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td>Technical feasibility</td>
                  <td>{DIMENSION_STATUS_META[model.feasibility.technicalStatus].label}</td>
                  <td>{model.feasibility.technicalSummary || PRD_NOT_SPECIFIED}</td>
                </tr>
                <tr>
                  <td>Budget feasibility</td>
                  <td>{DIMENSION_STATUS_META[model.feasibility.budgetStatus].label}</td>
                  <td>
                    {model.feasibility.budgetSummary || PRD_NOT_SPECIFIED}
                    {model.feasibility.budgetProvided && model.feasibility.statedBudget
                      ? ` Measurable budget: ${model.feasibility.statedBudget}.`
                      : model.feasibility.budgetPreferenceOnly
                        ? ` Qualitative preference noted: "${model.feasibility.budgetPreferenceOnly}" (not a numeric budget).`
                        : ''}
                  </td>
                </tr>
                <tr>
                  <td>Timeline feasibility</td>
                  <td>{DIMENSION_STATUS_META[model.feasibility.timelineStatus].label}</td>
                  <td>
                    {model.feasibility.timelineSummary || PRD_NOT_SPECIFIED}
                    {model.feasibility.deadlineProvided && model.feasibility.statedDeadline
                      ? ` Measurable deadline: ${model.feasibility.statedDeadline}.`
                      : model.feasibility.deadlinePreferenceOnly
                        ? ` Qualitative preference noted: "${model.feasibility.deadlinePreferenceOnly}" (not a measurable deadline).`
                        : ''}
                  </td>
                </tr>
                <tr>
                  <td>Dependencies</td>
                  <td>{DIMENSION_STATUS_META[model.feasibility.dependencyStatus].label}</td>
                  <td>
                    {model.feasibility.dependencies.length
                      ? model.feasibility.dependencies.map((dep) => `${dep.name}: ${dep.reason}`).join(' | ')
                      : 'No external dependencies identified.'}
                  </td>
                </tr>
                <tr>
                  <td>Risks &amp; conflicts</td>
                  <td>{DIMENSION_STATUS_META[model.feasibility.conflictStatus].label}</td>
                  <td>
                    {model.feasibility.majorRisks.length
                      ? model.feasibility.majorRisks.map((risk) => `[${RISK_SEVERITY_META[risk.severity].label}] ${risk.title}: ${risk.description}`).join(' | ')
                      : 'No major risks recorded.'}
                  </td>
                </tr>
              </tbody>
            </table>
            {model.feasibility.recommendations.length > 0 && (
              <>
                <h3>Feasibility recommendations · advisory only</h3>
                <div className="brief-print-advisory">
                  <ul>
                    {model.feasibility.recommendations.map((rec) => (
                      <li key={rec.id}>
                        <strong>{rec.title}</strong> ({AI_SUGGESTION_LABEL}): {rec.recommendation}
                        {rec.source_references.length > 0 && (
                          <span>
                            {' '}— Sources: {rec.source_references.map((src) => `${src.title} [${src.source}, ${src.doc_id}]`).join('; ')}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </>
        ) : (
          <p><strong>Not assessed:</strong> No saved feasibility report is attached to this clarification session.</p>
        )}
      </section>

      <section>
        <h2>14 · Open decisions</h2>
        {model.unresolved.length ? (
          <table className="brief-print-table">
            <thead>
              <tr><th>ID</th><th>Decision</th><th>Status</th><th>Reason</th></tr>
            </thead>
            <tbody>
              {model.unresolved.map((item) => (
                <tr key={item.requirement_id}>
                  <td>{item.requirement_id}</td>
                  <td>{item.description}</td>
                  <td>{item.status} · {item.skipped ? 'skipped' : 'pending clarification'}</td>
                  <td>{item.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No unresolved decisions recorded.</p>
        )}
      </section>

      <section>
        <h2>15 · Client answers</h2>
        {model.clientAnswersDetailed.length ? (
          <table className="brief-print-table">
            <thead>
              <tr><th>Ref</th><th>Clarification question</th><th>Recorded client answer</th></tr>
            </thead>
            <tbody>
              {model.clientAnswersDetailed.map((item, index) => (
                <tr key={`${item.questionId ?? item.relatedRequirementId ?? 'ans'}-${index}`}>
                  <td>{item.questionId || item.relatedRequirementId || `Q-${index + 1}`}</td>
                  <td>{item.question}</td>
                  <td><p className="brief-print-answer brief-print-preserve">{item.answer}</p></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No client answers recorded.</p>
        )}
      </section>

      <section>
        <h2>16 · Approval and version history</h2>
        <table className="brief-print-table">
          <tbody>
            <tr><th>Client review status</th><td>{model.status}</td></tr>
            <tr><th>AI recommendations approval</th><td>{model.technicalSuggestions.length ? 'Unapproved · advisory only' : 'None recorded'}</td></tr>
            <tr><th>Current version</th><td>{model.version === null ? 'Not available' : `Version ${model.version}`}</td></tr>
            <tr><th>Last saved</th><td>{model.lastSavedLabel}</td></tr>
          </tbody>
        </table>
        <h3>Previous brief versions</h3>
        <ul>
          {versionHistory.length
            ? versionHistory.map((id) => <li key={id}>{id}</li>)
            : <li>No previous versions recorded.</li>}
        </ul>
      </section>

      <footer>
        This saved PRD preserves stored requirements, original client quotes, and client answers. Advisory AI recommendations and unresolved decisions do not represent confirmed client scope.
      </footer>
    </article>
  )
}

function PrdPrintDocument({
  brief,
  session,
  feasibilityReport = null,
  versionHistory,
}: {
  brief: ClarificationGeneratedBrief
  session?: Partial<ClarificationSession> | null
  feasibilityReport?: FeasibilityReport | null
  versionHistory: string[]
}) {
  return typeof document === 'undefined'
    ? null
    : createPortal(
      <PrdPrintMarkup
        brief={brief}
        session={session}
        feasibilityReport={feasibilityReport}
        versionHistory={versionHistory}
      />,
      document.body,
    )
}
