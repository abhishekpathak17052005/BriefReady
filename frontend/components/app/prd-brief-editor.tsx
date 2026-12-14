'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  Save,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import type {
  BriefApprovalState,
  BriefUserRole,
  ClarificationBriefEdits,
  ClarificationGeneratedBrief,
  ClarificationRequirement,
  ClarificationSession,
  FeasibilityReport,
} from '@/lib/clarification-api'
import { PrdUserWorkflows } from '@/components/app/prd-user-workflows'
import {
  generateBriefTechnologySuggestions,
  updateBriefApprovals,
  updateClarificationBrief,
} from '@/lib/clarification-api'
import { MutationFeedback, type MutationStatus } from '@/components/ui/mutation-feedback'
import { sharedMutationCoordinator } from '@/lib/mutations/optimistic-mutation'
import {
  areBriefEditsEqual,
  buildBriefEditsPayload,
  buildPrdDocumentModel,
  PRD_NOT_SPECIFIED,
  PRD_PENDING,
  PRD_CONTENT_SECTIONS,
} from '@/lib/prd-document'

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

const PRD_APPROVAL_SECTIONS: Record<string, BriefApprovalState> = {
  overview: 'approved',
  scope: 'approved',
  requirements: 'approved',
  deliverables: 'approved',
  acceptance_criteria: 'approved',
  technical_spec: 'approved',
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
    <div className="responsive-table rounded-lg border border-slate-200">
      <table role="table" className="w-full border-collapse text-left text-sm">
        <thead role="rowgroup" className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
          <tr role="row">
            <th role="columnheader" className="w-24 px-3 py-2.5 font-semibold">ID</th>
            <th role="columnheader" className="px-3 py-2.5 font-semibold">Requirement</th>
            <th role="columnheader" className="w-28 px-3 py-2.5 font-semibold">Status</th>
            <th role="columnheader" className="px-3 py-2.5 font-semibold">Original quote (read-only) &amp; separate client answer</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-slate-100 bg-white">
          {items.map((item) => (
            <tr role="row" key={item.id} className="align-top">
              <td role="cell" className="whitespace-nowrap px-3 py-3 font-mono text-xs font-semibold text-slate-600">{item.id}</td>
              <td role="cell" data-label="Requirement" className="px-3 py-3">
                <p className="font-medium text-slate-900">{item.requirement}</p>
                {item.reason && <p className="mt-1 text-xs text-slate-500">{item.reason}</p>}
              </td>
              <td role="cell" data-label="Status" className="px-3 py-3">
                <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${statusBadgeClass(item.status)}`}>
                  {item.status}
                </span>
              </td>
              <td role="cell" data-label="Evidence" className="px-3 py-3 space-y-2">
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

function rolesAreComplete(roles: BriefUserRole[]): boolean {
  const statementComplete = (statement: { text: string }) => Boolean(statement.text.trim())
  return roles.every((role) =>
    Boolean(role.name.trim())
    && statementComplete(role.description)
    && [...role.responsibilities, ...role.permissions, ...role.actions, ...role.relevant_features].every(statementComplete)
    && role.workflows.every((workflow) =>
      Boolean(workflow.title.trim())
      && statementComplete(workflow.goal)
      && (!workflow.trigger || statementComplete(workflow.trigger))
      && workflow.preconditions.every(statementComplete)
      && workflow.steps.length > 0
      && workflow.steps.every((step) => statementComplete(step.action) && (!step.system_response || statementComplete(step.system_response)))
      && statementComplete(workflow.expected_outcome)
      && workflow.alternatives.every((alternative) =>
        Boolean(alternative.label.trim())
        && statementComplete(alternative.condition)
        && alternative.steps.length > 0
        && alternative.steps.every((step) => statementComplete(step.action) && (!step.system_response || statementComplete(step.system_response)))
        && statementComplete(alternative.expected_outcome)
      )
      && workflow.open_questions.every((item) => Boolean(item.decision.trim()) && item.question.trim().length >= 5)
    )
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
  onWorkflowContinueStateChange,
}: {
  sessionId: string
  initialBrief: ClarificationGeneratedBrief
  session?: Partial<ClarificationSession> | null
  feasibilityReport?: FeasibilityReport | null
  readOnly?: boolean
  versionHistory?: string[]
  onSaved: (brief: ClarificationGeneratedBrief) => void
  onWorkflowContinueStateChange?: (canContinue: boolean) => void
}) {
  const [savedBrief, setSavedBrief] = useState(initialBrief)
  const [brief, setBrief] = useState(initialBrief)
  const [deliverablesText, setDeliverablesText] = useState((initialBrief.deliverables ?? []).join('\n'))
  const [criteriaText, setCriteriaText] = useState((initialBrief.brief?.acceptance_criteria ?? []).join('\n'))
  const [outOfScopeText, setOutOfScopeText] = useState((initialBrief.out_of_scope ?? []).join('\n'))
  const [problemStatementText, setProblemStatementText] = useState(initialBrief.problem_statement ?? '')
  const [objectivesText, setObjectivesText] = useState((initialBrief.objectives ?? []).join('\n'))
  const [targetUsersText, setTargetUsersText] = useState((initialBrief.target_users ?? []).join('\n'))
  const [userRoles, setUserRoles] = useState<BriefUserRole[]>(initialBrief.user_roles ?? [])
  const [userRolesDirty, setUserRolesDirty] = useState(false)
  const [featuresText, setFeaturesText] = useState((initialBrief.features_and_modules ?? []).join('\n'))
  const [nfrText, setNfrText] = useState((initialBrief.non_functional_requirements ?? []).join('\n'))
  const [techReqText, setTechReqText] = useState((initialBrief.technical_requirements ?? []).join('\n'))
  const [dependenciesText, setDependenciesText] = useState((initialBrief.dependencies ?? []).join('\n'))
  const [assumptionsText, setAssumptionsText] = useState((initialBrief.assumptions ?? []).join('\n'))
  const [saving, setSaving] = useState(false)
  const [approvingBrief, setApprovingBrief] = useState(false)
  const [generatingTechnologySuggestions, setGeneratingTechnologySuggestions] = useState(false)
  const [technologySuggestionError, setTechnologySuggestionError] = useState('')
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [briefMutationStatus, setBriefMutationStatus] = useState<MutationStatus>('idle')
  const [briefMutationMessage, setBriefMutationMessage] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const originalBrief = useRef(initialBrief)

  useEffect(() => {
    const storageKey = `briefready:original-prd:${sessionId}:${initialBrief.brief_id}`
    try {
      const stored = window.localStorage.getItem(storageKey)
      if (stored) {
        const parsed = JSON.parse(stored) as ClarificationGeneratedBrief
        if (parsed.brief_id === initialBrief.brief_id) originalBrief.current = parsed
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(initialBrief))
      }
    } catch {
      originalBrief.current = initialBrief
    }
  }, [sessionId, initialBrief.brief_id])

  useEffect(() => {
    setSavedBrief(initialBrief)
    setBrief(initialBrief)
    setDeliverablesText((initialBrief.deliverables ?? []).join('\n'))
    setCriteriaText((initialBrief.brief?.acceptance_criteria ?? []).join('\n'))
    setOutOfScopeText((initialBrief.out_of_scope ?? []).join('\n'))
    setProblemStatementText(initialBrief.problem_statement ?? '')
    setObjectivesText((initialBrief.objectives ?? []).join('\n'))
    setTargetUsersText((initialBrief.target_users ?? []).join('\n'))
    setUserRoles(initialBrief.user_roles ?? [])
    setUserRolesDirty(false)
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
    user_roles: Array.isArray(savedBrief.user_roles) ? savedBrief.user_roles : undefined,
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
      userRolesText: (brief.user_roles_and_permissions ?? []).join('\n'),
      userRoles: userRolesDirty || Array.isArray(brief.user_roles) ? userRoles : undefined,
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
      userRoles,
      userRolesDirty,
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

  useEffect(() => {
    onWorkflowContinueStateChange?.(!saving && !hasUnsavedChanges)
  }, [hasUnsavedChanges, onWorkflowContinueStateChange, saving])

  const model = useMemo(
    () => buildPrdDocumentModel(brief, session, feasibilityReport),
    [brief, session, feasibilityReport],
  )
  const savedModel = useMemo(
    () => buildPrdDocumentModel(savedBrief, session, feasibilityReport),
    [savedBrief, session, feasibilityReport],
  )

  useEffect(() => {
    setPageIndex(0)
  }, [brief.brief_id])

  const fieldClass = 'mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm leading-6 text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-emerald-600'
  const listClass = `${fieldClass} text-xs`

  function updateNarrative(key: 'title' | 'overview' | 'scope', value: string) {
    setBrief((current) => ({ ...current, brief: { ...current.brief, [key]: value } }))
  }

  async function save() {
    if (saving || !hasUnsavedChanges) return
    if (currentEdits.user_roles && !rolesAreComplete(currentEdits.user_roles)) {
      setError('Complete or remove every blank role, workflow, step, or open decision before saving.')
      return
    }
    setSaving(true)
    setError('')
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
          user_roles: editsSnapshot.user_roles ?? snap.brief.user_roles,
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
        setProblemStatementText(updated.problem_statement ?? '')
        setObjectivesText((updated.objectives ?? []).join('\n'))
        setTargetUsersText((updated.target_users ?? []).join('\n'))
        setUserRoles(updated.user_roles ?? [])
        setUserRolesDirty(false)
        setFeaturesText((updated.features_and_modules ?? []).join('\n'))
        setNfrText((updated.non_functional_requirements ?? []).join('\n'))
        setTechReqText((updated.technical_requirements ?? []).join('\n'))
        setDependenciesText((updated.dependencies ?? []).join('\n'))
        setAssumptionsText((updated.assumptions ?? []).join('\n'))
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

  async function generateTechnologySuggestions() {
    if (readOnly || saving || hasUnsavedChanges || generatingTechnologySuggestions) return
    setGeneratingTechnologySuggestions(true)
    setTechnologySuggestionError('')
    try {
      const updated = await generateBriefTechnologySuggestions(sessionId)
      setSavedBrief(updated)
      setBrief(updated)
      onSaved(updated)
    } catch (cause) {
      setTechnologySuggestionError(
        cause instanceof Error
          ? cause.message
          : 'Technology suggestions could not be generated. Please try again.',
      )
    } finally {
      setGeneratingTechnologySuggestions(false)
    }
  }

  async function approveBrief() {
    if (readOnly || saving || hasUnsavedChanges || approvingBrief || savedBrief.draft_status === 'approved') return
    setApprovingBrief(true)
    setError('')
    try {
      const updated = await updateBriefApprovals(sessionId, PRD_APPROVAL_SECTIONS)
      setSavedBrief(updated)
      setBrief(updated)
      onSaved(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project brief could not be approved. Please try again.')
    } finally {
      setApprovingBrief(false)
    }
  }

  async function undoApproval() {
    if (readOnly || saving || approvingBrief || savedBrief.draft_status !== 'approved') return
    setApprovingBrief(true)
    setError('')
    try {
      // Revert every approved section to draft; PRD content is left untouched.
      const reverted = Object.fromEntries(
        Object.keys(PRD_APPROVAL_SECTIONS).map((section) => [section, 'draft' as BriefApprovalState]),
      ) as Record<string, BriefApprovalState>
      const updated = await updateBriefApprovals(sessionId, reverted)
      setSavedBrief(updated)
      setBrief(updated)
      onSaved(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PRD approval could not be undone. Please try again.')
    } finally {
      setApprovingBrief(false)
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
    setUserRoles(savedBrief.user_roles ?? [])
    setUserRolesDirty(false)
    setFeaturesText((savedBrief.features_and_modules ?? []).join('\n'))
    setNfrText((savedBrief.non_functional_requirements ?? []).join('\n'))
    setTechReqText((savedBrief.technical_requirements ?? []).join('\n'))
    setDependenciesText((savedBrief.dependencies ?? []).join('\n'))
    setAssumptionsText((savedBrief.assumptions ?? []).join('\n'))
    setEditing(false)
    setError('')
  }

  async function resetToOriginal() {
    if (readOnly || saving || approvingBrief) return
    if (!window.confirm('Reset to Original will remove your saved PRD edits and restore the original generated brief. Continue?')) return
    const original = originalBrief.current
    const originalEdits = buildBriefEditsPayload(
      original,
      (original.deliverables ?? []).join('\n'),
      (original.brief?.acceptance_criteria ?? []).join('\n'),
      (original.out_of_scope ?? []).join('\n'),
      {
        problemStatement: original.problem_statement ?? '',
        objectivesText: (original.objectives ?? []).join('\n'),
        targetUsersText: (original.target_users ?? []).join('\n'),
        userRolesText: (original.user_roles_and_permissions ?? []).join('\n'),
        userRoles: original.user_roles ?? [],
        featuresText: (original.features_and_modules ?? []).join('\n'),
        nfrText: (original.non_functional_requirements ?? []).join('\n'),
        techReqText: (original.technical_requirements ?? []).join('\n'),
        dependenciesText: (original.dependencies ?? []).join('\n'),
        assumptionsText: (original.assumptions ?? []).join('\n'),
      },
    )
    setSaving(true)
    setError('')
    try {
      const updated = await updateClarificationBrief(sessionId, originalEdits)
      setSavedBrief(updated)
      setBrief(updated)
      setDeliverablesText((updated.deliverables ?? []).join('\n'))
      setCriteriaText((updated.brief?.acceptance_criteria ?? []).join('\n'))
      setOutOfScopeText((updated.out_of_scope ?? []).join('\n'))
      setProblemStatementText(updated.problem_statement ?? '')
      setObjectivesText((updated.objectives ?? []).join('\n'))
      setTargetUsersText((updated.target_users ?? []).join('\n'))
      setUserRoles(updated.user_roles ?? [])
      setUserRolesDirty(false)
      setFeaturesText((updated.features_and_modules ?? []).join('\n'))
      setNfrText((updated.non_functional_requirements ?? []).join('\n'))
      setTechReqText((updated.technical_requirements ?? []).join('\n'))
      setDependenciesText((updated.dependencies ?? []).join('\n'))
      setAssumptionsText((updated.assumptions ?? []).join('\n'))
      setEditing(false)
      onSaved(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The original PRD could not be restored.')
    } finally {
      setSaving(false)
    }
  }

  function navigateToSection(id: string) {
    const nextPage = PRD_CONTENT_SECTIONS.findIndex((item) => item.id === id)
    if (nextPage < 0) return
    setPageIndex(nextPage)
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function goToPage(index: number) {
    const section = PRD_CONTENT_SECTIONS[index]
    if (section) navigateToSection(section.id)
  }

  useEffect(() => {
    const sections = PRD_CONTENT_SECTIONS
      .map((section, index) => ({ element: document.getElementById(section.id), index }))
      .filter((item): item is { element: HTMLElement; index: number } => item.element instanceof HTMLElement)
    if (!sections.length) return
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0]
      if (visible) {
        const index = sections.find((item) => item.element === visible.target)?.index
        if (index !== undefined) setPageIndex(index)
      }
    }, { rootMargin: '-15% 0px -70% 0px' })
    sections.forEach(({ element }) => observer.observe(element))
    return () => observer.disconnect()
  }, [brief.brief_id])

  function updateUserRoles(next: BriefUserRole[]) {
    setUserRoles(next)
    setUserRolesDirty(true)
  }

  const activePage = PRD_CONTENT_SECTIONS[pageIndex]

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
      <header className="space-y-2.5 rounded-t-xl border-b border-slate-200 bg-white/95 px-3 py-3 backdrop-blur-sm sm:px-4">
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
              <span className="shrink-0 whitespace-nowrap rounded bg-emerald-900 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white">
                {model.documentType}
              </span>
              <h2 className="min-w-0 text-sm font-bold text-slate-900 sm:max-w-xs sm:truncate" title={model.title}>
                {model.title}
              </h2>
              <span className="shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                v{model.version ?? '—'}
              </span>
            </div>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {savedBrief.draft_status === 'approved' && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800" role="status">
                  <CheckCircle2 className="size-4" aria-hidden="true" /> PRD approved
                </span>
              )}
              <button
                type="button"
                onClick={() => void approveBrief()}
                disabled={saving || hasUnsavedChanges || approvingBrief || savedBrief.draft_status === 'approved'}
                title={hasUnsavedChanges ? 'Save your changes before approving the PRD.' : undefined}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {approvingBrief && savedBrief.draft_status !== 'approved' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
                Approve PRD
              </button>
              <button
                type="button"
                onClick={() => void undoApproval()}
                disabled={saving || approvingBrief || savedBrief.draft_status !== 'approved'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {approvingBrief && savedBrief.draft_status === 'approved' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Undo2 className="size-4" aria-hidden="true" />}
                Undo Approval
              </button>
            </div>
          )}
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {!editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  disabled={saving || approvingBrief}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Pencil className="size-4" aria-hidden="true" /> Edit PRD
                </button>
              )}
              <button
                type="button"
                onClick={() => void resetToOriginal()}
                disabled={saving || approvingBrief}
                title="Discard saved edits and restore the original generated PRD"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="size-4" aria-hidden="true" /> Reset to Original
              </button>
            </div>
          )}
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
                onRetry={hasUnsavedChanges ? () => void save() : undefined}
              />
            )}
            {model.metrics.clarificationTotal !== null && model.metrics.clarificationAnswered !== null && (
              <span className="text-xs text-slate-500">
                {model.metrics.clarificationAnswered}/{model.metrics.clarificationTotal} answered
              </span>
            )}
          </div>

          {(readOnly || editing) && <div className="flex flex-wrap items-center gap-2">
            {readOnly ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600">
                <Lock className="size-3.5" aria-hidden="true" />
                Read-only
              </span>
            ) : editing ? (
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
            ) : null}
          </div>}
        </div>
      </header>

      {hasUnsavedChanges && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
          role="status"
        >
          <span>You have unsaved narrative edits. Save or discard changes before continuing.</span>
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
      <div className="grid min-w-0 grid-cols-1 gap-3 p-2 sm:gap-5 sm:p-4 xl:grid-cols-[13rem_minmax(0,1fr)] xl:gap-6 xl:p-6">
        {/* Left Navigation Sidebar */}
        <aside className="min-w-0 xl:sticky xl:top-20 xl:self-start" aria-label="Document navigation">
          <label className="grid gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 xl:hidden">
            <span className="text-xs font-semibold text-slate-700">Document section</span>
            <select value={activePage.id} onChange={(event) => navigateToSection(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900">
              {PRD_CONTENT_SECTIONS.map((item, index) => (
                <option key={item.id} value={item.id}>{index + 1}. {item.title}</option>
              ))}
            </select>
          </label>

          <nav className="hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm xl:block" aria-label="PRD pages">
            <p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Document pages
            </p>
            <div className="grid gap-0.5">
              {PRD_CONTENT_SECTIONS.map((item, index) => {
                const active = pageIndex === index
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    aria-current={active ? 'page' : undefined}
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
                    <span className="mr-1.5 font-mono text-[10px] text-slate-400">{item.number}</span>
                    {item.title}
                  </a>
                )
              })}
            </div>
          </nav>
        </aside>

        {/* Main White Document Canvas */}
        <div className="min-w-0">
          <article
            className="prd-screen-document min-w-0 scroll-mt-16 rounded-md border border-slate-200/90 bg-white px-3 py-4 shadow-sm sm:px-8 sm:py-8 2xl:px-10 2xl:py-11"
            aria-label="Product Requirements Document"
          >
            <nav
              className="-mx-3 -mt-4 mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm sm:-mx-8 sm:-mt-8 sm:px-8 xl:sticky xl:top-[58px] xl:z-20 2xl:-mx-10 2xl:-mt-11 2xl:px-10"
              aria-label="PRD page navigation"
            >
              <div aria-live="polite" className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-800">Document page</p>
                <p className="text-sm font-semibold text-slate-900">
                  {activePage?.number ?? '01'} <span className="text-slate-400">/ {PRD_CONTENT_SECTIONS.length}</span>
                  <span className="ml-2 font-normal text-slate-600">{activePage?.title}</span>
                </p>
              </div>
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex - 1)}
                  disabled={pageIndex === 0}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" /> Previous
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex + 1)}
                  disabled={pageIndex === PRD_CONTENT_SECTIONS.length - 1}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-emerald-800 px-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-9 sm:px-3"
                >
                  Next page <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>

            <header hidden={pageIndex !== 0} className="mb-6 border-b-2 border-slate-900 pb-4 sm:mb-10 sm:pb-6">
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
                <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-950 sm:text-4xl">{model.title}</h1>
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
              <PrdUserWorkflows
                roles={userRoles}
                legacySummaries={model.userRolesAndPermissions}
                editing={editing && !readOnly}
                onChange={updateUserRoles}
              />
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
                    Technology options for the freelancer · advisory only
                  </h3>
                  <span className="rounded-full border border-violet-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                    Not confirmed scope
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => void generateTechnologySuggestions()}
                      disabled={generatingTechnologySuggestions || saving || hasUnsavedChanges}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-violet-300 bg-white px-2.5 text-xs font-semibold text-violet-900 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {generatingTechnologySuggestions ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
                      {generatingTechnologySuggestions ? 'Generating options…' : model.technicalSuggestions.length ? 'Refresh options' : 'Suggest technologies'}
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-violet-900">These candidates are never added to confirmed requirements automatically. The freelancer should check suitability and discuss any scope or cost impact with the client.</p>
                {technologySuggestionError && <p role="alert" className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{technologySuggestionError}</p>}
                {model.technicalSuggestions.length ? (
                  <ul className="mt-3 space-y-2 text-sm text-violet-950">
                    {model.technicalSuggestions.map((item, index) => (
                      <li key={`${index}-${item}`} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-violet-200/80 bg-white/80 px-3 py-2">
                        <span>{item}</span>
                        <span className="shrink-0 rounded bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-900">
                          Optional candidate; validate fit with the client
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-violet-900">
                    No project-specific technology options have been generated. The AI leaves this empty when it cannot identify a useful, relevant candidate.
                  </p>
                )}
              </div>
            </section>

            {/* 13. Open decisions */}
            <section id="prd-decisions" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="13" title="Open decisions" />
              {model.unresolved.length ? (
                <div className="responsive-table rounded-lg border border-amber-200">
                  <table role="table" className="w-full border-collapse text-left text-sm">
                    <thead role="rowgroup" className="bg-amber-50/80 text-[11px] uppercase tracking-wider text-amber-900">
                      <tr role="row">
                        <th role="columnheader" className="w-24 px-3 py-2 font-semibold">Req ID</th>
                        <th role="columnheader" className="px-3 py-2 font-semibold">Open decision</th>
                        <th role="columnheader" className="w-40 px-3 py-2 font-semibold">Status</th>
                        <th role="columnheader" className="px-3 py-2 font-semibold">Reason</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-amber-100 bg-white">
                      {model.unresolved.map((item) => (
                        <tr role="row" key={item.requirement_id} className="align-top">
                          <td role="cell" className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-600">{item.requirement_id}</td>
                          <td role="cell" data-label="Open decision" className="px-3 py-2.5 font-medium text-slate-900">{item.description}</td>
                          <td role="cell" data-label="Status" className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-amber-900">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              {item.status} · {item.skipped ? 'skipped' : 'pending'}
                            </span>
                          </td>
                          <td role="cell" data-label="Reason" className="px-3 py-2.5 text-slate-600">{item.reason}</td>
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

            {/* 14. Client answers */}
            <section id="prd-client-answers" className="prd-section mb-10 scroll-mt-24">
              <SectionHeading number="14" title="Client answers" />
              <p className="mb-3 text-xs text-slate-500">
                Explicit client responses collected during clarification, presented separately from original request quotes.
              </p>
              {model.clientAnswersDetailed.length ? (
                <div className="responsive-table rounded-lg border border-sky-200">
                  <table role="table" className="w-full border-collapse text-left text-sm">
                    <thead role="rowgroup" className="bg-sky-50/80 text-[11px] uppercase tracking-wider text-sky-900">
                      <tr role="row">
                        <th role="columnheader" className="w-28 px-3 py-2 font-semibold">Ref ID</th>
                        <th role="columnheader" className="px-3 py-2 font-semibold">Clarification question</th>
                        <th role="columnheader" className="px-3 py-2 font-semibold">Recorded client answer</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-sky-100 bg-white">
                      {model.clientAnswersDetailed.map((item, index) => (
                        <tr role="row" key={`${item.questionId ?? item.relatedRequirementId ?? 'ans'}-${index}`} className="align-top">
                          <td role="cell" className="px-3 py-2.5 font-mono text-xs text-slate-600">
                            {item.questionId || item.relatedRequirementId || `Q-${index + 1}`}
                          </td>
                          <td role="cell" data-label="Clarification question" className="px-3 py-2.5 text-slate-700">
                            <p className="font-medium text-slate-900">{item.question}</p>
                            {item.historyCount > 0 && (
                              <span className="mt-1 inline-block text-[11px] text-slate-500">
                                {item.historyCount} prior answer revision{item.historyCount === 1 ? '' : 's'}
                              </span>
                            )}
                          </td>
                          <td role="cell" data-label="Recorded client answer" className="px-3 py-2.5 whitespace-pre-wrap font-medium text-sky-950">
                            {item.skipped ? (
                              <span className="text-slate-500">Skipped by client</span>
                            ) : item.selectedOptions.length ? (
                              <div className="flex flex-wrap gap-1.5">
                                {item.selectedOptions.map((option) => (
                                  <span key={option} className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">{option}</span>
                                ))}
                              </div>
                            ) : item.answer}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No client answers are recorded.</p>
              )}
            </section>

            {/* 15. Approval and version history */}
            <section id="prd-approvals" className="prd-section scroll-mt-24">
              <SectionHeading number="15" title="Approval and version history" />
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full border-collapse text-left text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ['Client review status', model.status],
                      ['Technology suggestion status', model.technicalSuggestions.length ? 'Advisory only · not confirmed scope' : 'None generated'],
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
        <h2>08 · User workflows and roles</h2>
        {model.userRoles.length ? (
          <div className="brief-print-role-list">
            {model.userRoles.map((role) => (
              <article key={role.id} className="brief-print-role">
                <h3>{role.name} · {role.source_status === 'confirmed' ? 'Supported by confirmed input' : role.source_status === 'client_edited' ? 'Client edited' : 'Suggested'}</h3>
                <p>{role.description.text}</p>
                {role.evidence.map((item, index) => <blockquote key={`${item.requirement_id}-${index}`}><strong>{item.requirement_id} · {item.information_source === 'client_answer' ? 'Client answer' : 'Original request'}: </strong>{item.excerpt}</blockquote>)}
                {([
                  ['Responsibilities', role.responsibilities],
                  ['Permissions', role.permissions],
                  ['Key actions', role.actions],
                  ['Relevant features', role.relevant_features],
                ] as const).map(([label, statements]) => statements.length > 0 && <div key={label}><h4>{label}</h4><ul>{statements.map((item) => <li key={item.id}>{item.text} <span className="brief-print-muted">({item.support_status})</span>{item.evidence.map((reference, index) => <blockquote key={`${reference.requirement_id}-${index}`}><strong>{reference.requirement_id}: </strong>{reference.excerpt}</blockquote>)}</li>)}</ul></div>)}
                {role.workflows.map((workflow) => <section key={workflow.id} className="brief-print-workflow"><h4>{workflow.title} · {workflow.grounding_status.replaceAll('_', ' ')}</h4><p><strong>Goal: </strong>{workflow.goal.text}</p>{workflow.trigger && <p><strong>Trigger: </strong>{workflow.trigger.text}</p>}{workflow.preconditions.length > 0 && <p><strong>Preconditions: </strong>{workflow.preconditions.map((item) => item.text).join('; ')}</p>}<ol>{workflow.steps.map((step) => <li key={step.id}>{step.action.text}{step.system_response && <p><strong>System response: </strong>{step.system_response.text}</p>}{step.action.evidence.map((item, index) => <blockquote key={`${item.requirement_id}-${index}`}><strong>{item.requirement_id}: </strong>{item.excerpt}</blockquote>)}</li>)}</ol><p><strong>Expected outcome: </strong>{workflow.expected_outcome.text}</p>{workflow.alternatives.map((alternative) => <div key={alternative.id}><p><strong>Alternative · {alternative.label}: </strong>{alternative.condition.text}</p><ul>{alternative.steps.map((step) => <li key={step.id}>{step.action.text}</li>)}</ul><p><strong>Outcome: </strong>{alternative.expected_outcome.text}</p></div>)}{workflow.open_questions.map((item) => <p key={item.id}><strong>{item.status === 'unresolved' ? 'Unresolved' : 'Suggested decision'} · {item.decision}: </strong>{item.question}</p>)}</section>)}
              </article>
            ))}
          </div>
        ) : model.userRolesAndPermissions.length ? (
          <ul>{model.userRolesAndPermissions.map((item, idx) => <li key={`${idx}-${item}`}>{item}</li>)}</ul>
        ) : (
          <p>{PRD_PENDING} No project roles or workflows are specified.</p>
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
        <h3>Technology options for the freelancer · advisory only</h3>
        <div className="brief-print-advisory">
          <ul>
            {model.technicalSuggestions.length
              ? model.technicalSuggestions.map((item, index) => (
                <li key={`${index}-${item}`}>{item} — Optional candidate; not confirmed scope</li>
              ))
              : <li>No project-specific technology options were generated.</li>}
          </ul>
        </div>
      </section>

      <section>
        <h2>13 · Open decisions</h2>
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
        <h2>14 · Client answers</h2>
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
                  <td><p className="brief-print-answer brief-print-preserve">{item.skipped ? 'Skipped by client' : item.selectedOptions.length ? item.selectedOptions.join(', ') : item.answer}</p></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No client answers recorded.</p>
        )}
      </section>

      <section>
        <h2>15 · Approval and version history</h2>
        <table className="brief-print-table">
          <tbody>
            <tr><th>Client review status</th><td>{model.status}</td></tr>
            <tr><th>Technology suggestion status</th><td>{model.technicalSuggestions.length ? 'Advisory only · not confirmed scope' : 'None generated'}</td></tr>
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
