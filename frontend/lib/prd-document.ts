import type {
  AdvisoryRecommendation,
  BriefChangeEntry,
  BriefSectionApproval,
  ClarificationBriefEdits,
  ClarificationGeneratedBrief,
  ClarificationRequirement,
  ClarificationSession,
  DependencyItem,
  DimensionStatus,
  FeasibilityReport,
  FeasibilityVerdict,
  BriefUserRole,
} from './clarification-api'
import {
  buildRiskAndConflictItems,
  formatFeasibilityDate,
  normalizeFeasibilityReport,
  type ConsolidatedRiskItem,
  VERDICT_META,
} from './feasibility'

export const PRD_SECTION_NAV = [
  { id: 'prd-overview', label: 'Project overview' },
  { id: 'prd-problem-statement', label: 'Problem statement' },
  { id: 'prd-objectives', label: 'Objectives' },
  { id: 'prd-target-users', label: 'Target users' },
  { id: 'prd-scope', label: 'Scope' },
  { id: 'prd-requirements', label: 'Requirements' },
  { id: 'prd-workflows', label: 'User workflows' },
  { id: 'prd-features', label: 'Feature specifications' },
  { id: 'prd-deliverables', label: 'Deliverables' },
  { id: 'prd-acceptance-criteria', label: 'Acceptance criteria' },
  { id: 'prd-technical', label: 'Technical considerations' },
  { id: 'prd-decisions', label: 'Open decisions' },
  { id: 'prd-approvals', label: 'Approval and history' },
] as const

export const PRD_CONTENT_SECTIONS = [
  { number: '01', id: 'prd-document-info', title: 'Document information' },
  { number: '02', id: 'prd-overview', title: 'Project overview' },
  { number: '03', id: 'prd-problem-statement', title: 'Problem statement and objectives' },
  { number: '04', id: 'prd-target-users', title: 'Target users' },
  { number: '05', id: 'prd-scope', title: 'Scope and exclusions' },
  { number: '06', id: 'prd-requirements', title: 'Functional requirements' },
  { number: '07', id: 'prd-non-functional', title: 'Non-functional requirements' },
  { number: '08', id: 'prd-workflows', title: 'User workflows' },
  { number: '09', id: 'prd-features', title: 'Feature specifications' },
  { number: '10', id: 'prd-deliverables', title: 'Deliverables' },
  { number: '11', id: 'prd-acceptance-criteria', title: 'Acceptance criteria' },
  { number: '12', id: 'prd-technical', title: 'Technical considerations' },
  { number: '13', id: 'prd-decisions', title: 'Open decisions' },
  { number: '14', id: 'prd-client-answers', title: 'Client answers' },
  { number: '15', id: 'prd-approvals', title: 'Approval and version history' },
] as const

export interface PrdClientAnswerItem {
  questionId: string | null
  question: string
  relatedRequirementId: string | null
  answer: string
  selectedOptions: string[]
  required: boolean | null
  historyCount: number
  skipped: boolean
}

export interface PrdDocumentMetrics {
  totalRequirements: number
  confirmedCount: number
  unclearCount: number
  missingCount: number
  unresolvedCount: number
  answeredCount: number
  skippedUnresolvedCount: number
  completenessPercent: number | null
  completenessLabel: string
  clarificationAnswered: number | null
  clarificationTotal: number | null
}

export interface PrdFeasibilityModel {
  reportId: string
  reportVersion: number
  assessedAt: string
  verdict: FeasibilityVerdict
  verdictLabel: string
  verdictSummary: string
  isStale: boolean
  staleReason: string | null
  technicalStatus: DimensionStatus
  technicalSummary: string
  budgetStatus: DimensionStatus
  budgetSummary: string
  budgetProvided: boolean
  statedBudget: string | null
  budgetPreferenceOnly: string | null
  timelineStatus: DimensionStatus
  timelineSummary: string
  deadlineProvided: boolean
  statedDeadline: string | null
  deadlinePreferenceOnly: string | null
  dependencyStatus: DimensionStatus
  conflictStatus: DimensionStatus
  dependencies: DependencyItem[]
  majorRisks: ConsolidatedRiskItem[]
  recommendations: AdvisoryRecommendation[]
  informationGaps: string[]
}

export interface PrdDocumentModel {
  title: string
  documentType: 'PRD'
  documentTypeLabel: string
  version: number | null
  status: string
  draftStatusCode: string
  updatedAt: string
  createdAt: string
  lastSavedLabel: string
  briefId: string
  clarificationSessionId: string
  sessionRevision: number | null
  summary: string
  originalRequest: string
  scope: string
  requirements: ClarificationRequirement[]
  confirmed: ClarificationRequirement[]
  unclear: ClarificationRequirement[]
  missing: ClarificationRequirement[]
  deliverables: string[]
  acceptanceCriteria: string[]
  outOfScope: string[]
  problemStatement: string
  objectives: string[]
  targetUsers: string[]
  userRolesAndPermissions: string[]
  userRoles: BriefUserRole[]
  featuresAndModules: string[]
  nonFunctionalRequirements: string[]
  technicalRequirements: string[]
  dependencies: string[]
  assumptions: string[]
  proceededWithUnresolved: boolean
  sectionApprovals: Record<string, BriefSectionApproval>
  changeHistory: BriefChangeEntry[]
  unresolved: NonNullable<ClarificationGeneratedBrief['unresolved_decisions']>
  answeredQuestions: NonNullable<ClarificationGeneratedBrief['clarification_questions']>
  clientAnswersDetailed: PrdClientAnswerItem[]
  technicalSuggestions: string[]
  metrics: PrdDocumentMetrics
  feasibility: PrdFeasibilityModel | null
}

function formatDateOnly(raw: string): string {
  if (!raw) return 'Not available'
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleDateString()
}

function formatDateTime(raw: string): string {
  if (!raw) return 'Not available'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return 'Not available'
  return `${date.toLocaleDateString()} · ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

export function buildPrdDocumentModel(
  brief: ClarificationGeneratedBrief,
  session?: Partial<ClarificationSession> | null,
  feasibilityReport?: FeasibilityReport | null,
): PrdDocumentModel {
  const source = brief as Partial<ClarificationGeneratedBrief>
  const rawRequirements = Array.isArray(source.requirements) ? source.requirements : []
  const sessionReqById = new Map(
    (Array.isArray(session?.requirements) ? session.requirements : []).map((item) => [item.id, item]),
  )
  const requirements = rawRequirements.map((item) => {
    const match = sessionReqById.get(item.id)
    if (!match) return item
    return {
      ...item,
      reason: item.reason || match.reason,
      information_source: item.information_source ?? match.information_source,
    }
  })

  const confirmed = requirements.filter((item) => item.status === 'confirmed')
  const unclear = requirements.filter((item) => item.status === 'unclear')
  const missing = requirements.filter((item) => item.status === 'missing')

  const unresolved = Array.isArray(source.unresolved_decisions) && source.unresolved_decisions.length
    ? source.unresolved_decisions
    : requirements
      .filter((item) => item.status === 'unclear' || item.status === 'missing')
      .map((item) => ({
        requirement_id: item.id,
        description: item.requirement,
        status: item.status as 'unclear' | 'missing',
        reason: item.reason || 'Pending clarification.',
        skipped: false,
        question_id: null,
      }))

  const rawQuestions = Array.isArray(source.clarification_questions) ? source.clarification_questions : []
  const answeredQuestions = rawQuestions.filter(
    (item) => typeof item.answer === 'string' && item.answer.trim().length > 0,
  )

  const sessionQuestions = Array.isArray(session?.questions) ? session.questions : []
  const sessionQuestionByText = new Map(sessionQuestions.map((item) => [item.question, item]))
  const sessionQuestionByReqId = new Map(
    sessionQuestions
      .filter((item) => item.active && item.answer && item.answer.trim().length > 0)
      .map((item) => [item.requirement_id, item]),
  )

  const answersFromBrief: PrdClientAnswerItem[] = answeredQuestions.map((item) => {
    const matched = sessionQuestionByText.get(item.question)
      ?? (item.related_requirement_id ? sessionQuestionByReqId.get(item.related_requirement_id) : undefined)
    return {
      questionId: matched?.id ?? null,
      question: item.question,
      relatedRequirementId: item.related_requirement_id ?? null,
      answer: item.answer ?? '',
      selectedOptions: Array.isArray(matched?.selected_options) ? matched.selected_options : [],
      required: typeof item.required === 'boolean' ? item.required : matched?.required ?? null,
      historyCount: Array.isArray(matched?.history) ? matched.history.length : 0,
      skipped: false,
    }
  })
  const answersFromSession: PrdClientAnswerItem[] = sessionQuestions
    .filter((item) => item.active && (Boolean(item.answer?.trim()) || item.skipped))
    .map((item) => ({
      questionId: item.id,
      question: item.question,
      relatedRequirementId: item.requirement_id || null,
      answer: item.answer?.trim() ?? '',
      selectedOptions: Array.isArray(item.selected_options) ? item.selected_options : [],
      required: item.required,
      historyCount: Array.isArray(item.history) ? item.history.length : 0,
      skipped: item.skipped,
    }))
  const clientAnswersDetailed = answersFromSession.length ? answersFromSession : answersFromBrief

  const rawUpdated = source.updated_at || source.created_at || ''
  const rawCreated = source.created_at || ''

  const totalRequirements = requirements.length
  const confirmedCount = confirmed.length
  const completenessPercent = totalRequirements > 0
    ? Math.round((confirmedCount / totalRequirements) * 100)
    : null
  const completenessLabel = totalRequirements > 0
    ? `${confirmedCount} of ${totalRequirements} requirements confirmed`
    : 'No requirements recorded'

  return {
    title: source.brief?.title || 'Project brief',
    documentType: 'PRD',
    documentTypeLabel: 'Product Requirements Document (PRD)',
    version: typeof source.brief_version === 'number' ? source.brief_version : null,
    draftStatusCode: source.draft_status || 'draft',
    updatedAt: formatDateOnly(rawUpdated),
    createdAt: formatDateOnly(rawCreated),
    lastSavedLabel: formatDateTime(rawUpdated),
    briefId: source.brief_id || 'Not assigned',
    clarificationSessionId: source.clarification_session_id || session?.session_id || PRD_NOT_SPECIFIED,
    sessionRevision: typeof session?.revision === 'number' ? session.revision : null,
    summary: source.brief?.overview || '',
    originalRequest: source.original_request || '',
    scope: source.brief?.scope || '',
    requirements,
    confirmed,
    unclear,
    missing,
    deliverables: Array.isArray(source.deliverables) ? source.deliverables : [],
    acceptanceCriteria: Array.isArray(source.brief?.acceptance_criteria) ? source.brief.acceptance_criteria : [],
    outOfScope: Array.isArray(source.out_of_scope) ? source.out_of_scope : [],
    problemStatement: typeof source.problem_statement === 'string' ? source.problem_statement : '',
    objectives: Array.isArray(source.objectives) ? source.objectives : [],
    targetUsers: Array.isArray(source.target_users) ? source.target_users : [],
    userRolesAndPermissions: Array.isArray(source.user_roles_and_permissions) ? source.user_roles_and_permissions : [],
    userRoles: Array.isArray(source.user_roles) ? source.user_roles : [],
    featuresAndModules: Array.isArray(source.features_and_modules) ? source.features_and_modules : [],
    nonFunctionalRequirements: Array.isArray(source.non_functional_requirements) ? source.non_functional_requirements : [],
    technicalRequirements: Array.isArray(source.technical_requirements) ? source.technical_requirements : [],
    dependencies: Array.isArray(source.dependencies) ? source.dependencies : [],
    assumptions: Array.isArray(source.assumptions) ? source.assumptions : [],
    proceededWithUnresolved: Boolean(source.proceeded_with_unresolved),
    sectionApprovals: source.section_approvals && typeof source.section_approvals === 'object'
      ? source.section_approvals
      : {},
    changeHistory: Array.isArray(source.change_history) ? source.change_history : [],
    status: source.draft_status === 'approved'
      ? 'Approved by client'
      : source.draft_status === 'draft_awaiting_client_review'
        ? 'Draft · awaiting client review'
        : 'Draft',
    unresolved,
    answeredQuestions,
    clientAnswersDetailed,
    technicalSuggestions: Array.isArray(source.technical_suggestions) ? source.technical_suggestions : [],
    metrics: {
      totalRequirements,
      confirmedCount,
      unclearCount: unclear.length,
      missingCount: missing.length,
      unresolvedCount: unresolved.length,
      answeredCount: answeredQuestions.length,
      skippedUnresolvedCount: unresolved.filter((item) => item.skipped).length,
      completenessPercent,
      completenessLabel,
      clarificationAnswered: typeof session?.progress?.answered_questions === 'number'
        ? session.progress.answered_questions
        : null,
      clarificationTotal: typeof session?.progress?.total_questions === 'number'
        ? session.progress.total_questions
        : null,
    },
    feasibility: feasibilityReport
      ? (() => {
        const normalized = normalizeFeasibilityReport(feasibilityReport)
        return {
          reportId: normalized.report_id,
          reportVersion: normalized.report_version,
          assessedAt: formatFeasibilityDate(normalized.updated_at || normalized.created_at),
          verdict: normalized.overall_verdict,
          verdictLabel: VERDICT_META[normalized.overall_verdict].label,
          verdictSummary: normalized.verdict_summary || VERDICT_META[normalized.overall_verdict].description,
          isStale: normalized.is_stale,
          staleReason: normalized.stale_reason,
          technicalStatus: normalized.technical_feasibility.status,
          technicalSummary: normalized.technical_feasibility.summary,
          budgetStatus: normalized.budget_feasibility.status,
          budgetSummary: normalized.budget_feasibility.summary,
          budgetProvided: normalized.budget_feasibility.budget_provided,
          statedBudget: normalized.budget_feasibility.stated_budget,
          budgetPreferenceOnly: normalized.budget_feasibility.vague_preference_noted,
          timelineStatus: normalized.timeline_feasibility.status,
          timelineSummary: normalized.timeline_feasibility.summary,
          deadlineProvided: normalized.timeline_feasibility.deadline_provided,
          statedDeadline: normalized.timeline_feasibility.stated_deadline,
          deadlinePreferenceOnly: normalized.timeline_feasibility.vague_preference_noted,
          dependencyStatus: normalized.dependency_analysis.status,
          conflictStatus: normalized.conflict_detection.status,
          dependencies: normalized.dependency_analysis.dependencies,
          majorRisks: buildRiskAndConflictItems(normalized),
          recommendations: normalized.recommendations,
          informationGaps: normalized.information_gaps,
        }
      })()
      : null,
  }
}

export function normalizeLinesInput(value: string): string[] {
  return value.split('\n').map((item) => item.trim()).filter(Boolean)
}

export function buildBriefEditsPayload(
  brief: ClarificationGeneratedBrief,
  deliverablesText: string,
  criteriaText: string,
  outOfScopeText: string,
  extraSpec?: {
    problemStatement?: string
    objectivesText?: string
    targetUsersText?: string
    userRolesText?: string
    userRoles?: BriefUserRole[]
    featuresText?: string
    nfrText?: string
    techReqText?: string
    dependenciesText?: string
    assumptionsText?: string
  },
): ClarificationBriefEdits {
  const payload: ClarificationBriefEdits = {
    title: brief.brief.title,
    overview: brief.brief.overview,
    scope: brief.brief.scope,
    deliverables: normalizeLinesInput(deliverablesText),
    acceptance_criteria: normalizeLinesInput(criteriaText),
    out_of_scope: normalizeLinesInput(outOfScopeText),
  }
  if (extraSpec) {
    if (extraSpec.problemStatement !== undefined) payload.problem_statement = extraSpec.problemStatement.trim()
    if (extraSpec.objectivesText !== undefined) payload.objectives = normalizeLinesInput(extraSpec.objectivesText)
    if (extraSpec.targetUsersText !== undefined) payload.target_users = normalizeLinesInput(extraSpec.targetUsersText)
    if (extraSpec.userRolesText !== undefined) payload.user_roles_and_permissions = normalizeLinesInput(extraSpec.userRolesText)
    if (extraSpec.userRoles !== undefined) payload.user_roles = extraSpec.userRoles
    if (extraSpec.featuresText !== undefined) payload.features_and_modules = normalizeLinesInput(extraSpec.featuresText)
    if (extraSpec.nfrText !== undefined) payload.non_functional_requirements = normalizeLinesInput(extraSpec.nfrText)
    if (extraSpec.techReqText !== undefined) payload.technical_requirements = normalizeLinesInput(extraSpec.techReqText)
    if (extraSpec.dependenciesText !== undefined) payload.dependencies = normalizeLinesInput(extraSpec.dependenciesText)
    if (extraSpec.assumptionsText !== undefined) payload.assumptions = normalizeLinesInput(extraSpec.assumptionsText)
  }
  return payload
}

export function areBriefEditsEqual(
  left: ClarificationBriefEdits,
  right: ClarificationBriefEdits,
): boolean {
  if (
    left.title !== right.title
    || left.overview !== right.overview
    || left.scope !== right.scope
    || (left.problem_statement ?? '') !== (right.problem_statement ?? '')
  ) {
    return false
  }
  const sameArray = (a?: string[], b?: string[]) => {
    const aa = a ?? []
    const bb = b ?? []
    return aa.length === bb.length && aa.every((item, idx) => item === bb[idx])
  }
  return (
    sameArray(left.deliverables, right.deliverables)
    && sameArray(left.acceptance_criteria, right.acceptance_criteria)
    && sameArray(left.out_of_scope, right.out_of_scope)
    && sameArray(left.objectives, right.objectives)
    && sameArray(left.target_users, right.target_users)
    && sameArray(left.user_roles_and_permissions, right.user_roles_and_permissions)
    && JSON.stringify(left.user_roles ?? []) === JSON.stringify(right.user_roles ?? [])
    && sameArray(left.features_and_modules, right.features_and_modules)
    && sameArray(left.non_functional_requirements, right.non_functional_requirements)
    && sameArray(left.technical_requirements, right.technical_requirements)
    && sameArray(left.dependencies, right.dependencies)
    && sameArray(left.assumptions, right.assumptions)
  )
}

export const PRD_NOT_SPECIFIED = 'Not specified in the available project data.'
export const PRD_PENDING = 'Pending clarification. No approved detail is available yet.'
