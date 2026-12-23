import {
  ApiRequestError,
  type AdvisoryRecommendation,
  type ClarificationQuestion,
  type ClarificationSession,
  type DimensionStatus,
  type FeasibilityEvidenceRef,
  type FeasibilityReport,
  type FeasibilityRevisionRequestEntry,
  type FeasibilityVerdict,
  type IntelligenceStatus,
  type KnowledgeSourceRef,
  type PlanApprovalRecord,
  type RevisionTargetArea,
  type RiskSeverity,
} from './clarification-api'

export const REVISION_TARGET_AREA_LABELS: Record<RevisionTargetArea, string> = {
  effort_estimate: 'Effort & hours estimate',
  budget: 'Budget feasibility',
  timeline: 'Timeline feasibility',
  dependencies: 'Dependencies & integrations',
  risks: 'Technical & delivery risks',
  milestones: 'Milestones & deliverables',
  recommendations: 'AI recommendations',
  scope_requirements: 'Scope & requirements',
}

export const REVISION_STATUS_META: Record<
  FeasibilityRevisionRequestEntry['status'],
  { label: string; badgeClass: string }
> = {
  open: { label: 'Open request', badgeClass: 'border-warning bg-warning-soft text-warning-foreground' },
  addressed: { label: 'Addressed by client', badgeClass: 'border-success bg-success-soft text-success' },
  dismissed: { label: 'Dismissed', badgeClass: 'border-input bg-muted text-foreground' },
}

export const INTELLIGENCE_STATUS_META: Record<
  IntelligenceStatus,
  { label: string; badgeClass: string }
> = {
  FEASIBLE: {
    label: 'FEASIBLE',
    badgeClass: 'border-success bg-success-soft text-success',
  },
  FEASIBLE_WITH_MODIFICATIONS: {
    label: 'FEASIBLE WITH MODIFICATIONS',
    badgeClass: 'border-warning bg-warning-soft text-warning-foreground',
  },
  REQUIRES_CLARIFICATION: {
    label: 'REQUIRES CLARIFICATION',
    badgeClass: 'border-input bg-muted text-foreground',
  },
  NOT_FEASIBLE: {
    label: 'NOT FEASIBLE',
    badgeClass: 'border-destructive bg-destructive-soft text-destructive',
  },
}

export const PLAN_APPROVAL_META: Record<
  PlanApprovalRecord['status'],
  { label: string; badgeClass: string }
> = {
  draft: { label: 'Draft plan', badgeClass: 'border-border bg-muted text-foreground' },
  client_approved: { label: 'Client approved', badgeClass: 'border-info bg-info-soft text-info' },
  freelancer_approved: { label: 'Freelancer approved', badgeClass: 'border-info bg-info-soft text-info' },
  mutually_approved: { label: 'Mutually approved', badgeClass: 'border-success bg-success-soft text-success' },
  superseded: { label: 'Superseded', badgeClass: 'border-border bg-muted text-muted-foreground' },
}

export function formatCurrencyRange(min: number, max: number, currency = 'USD'): string {
  const fmt = (val: number) =>
    `${currency} ${Math.round(Number.isFinite(val) ? val : 0).toLocaleString('en-US')}`
  return Math.round(min) === Math.round(max) ? fmt(min) : `${fmt(min)} – ${fmt(max)}`
}

export const VERDICT_META: Record<
  FeasibilityVerdict,
  { label: string; badgeClass: string; surfaceClass: string; description: string }
> = {
  feasible: {
    label: 'Feasible',
    badgeClass: 'border-success bg-success-soft text-success',
    surfaceClass: 'border-success bg-success-soft/40',
    description: 'The stated scope, budget, and timeline align without major technical blockers.',
  },
  feasible_with_risks: {
    label: 'Feasible with risks',
    badgeClass: 'border-warning bg-warning-soft text-warning-foreground',
    surfaceClass: 'border-warning bg-warning-soft/40',
    description: 'Achievable overall, with identified delivery risks or tradeoffs to manage.',
  },
  at_risk: {
    label: 'At risk',
    badgeClass: 'border-warning bg-warning-soft text-warning-foreground',
    surfaceClass: 'border-warning bg-warning-soft/40',
    description: 'Significant technical, budget, timeline, or dependency risks threaten delivery.',
  },
  infeasible: {
    label: 'Infeasible',
    badgeClass: 'border-destructive bg-destructive-soft text-destructive',
    surfaceClass: 'border-destructive bg-destructive-soft/40',
    description: 'The current constraints and requested scope conflict in a way that blocks delivery.',
  },
  insufficient_information: {
    label: 'Insufficient information',
    badgeClass: 'border-input bg-muted text-foreground',
    surfaceClass: 'border-border bg-muted',
    description: 'Key budget, deadline, or scope decisions are missing for a complete feasibility call.',
  },
}

export const DIMENSION_STATUS_META: Record<
  DimensionStatus,
  { label: string; badgeClass: string }
> = {
  feasible: {
    label: 'Feasible',
    badgeClass: 'border-success bg-success-soft text-success',
  },
  risk_identified: {
    label: 'Risk identified',
    badgeClass: 'border-warning bg-warning-soft text-warning-foreground',
  },
  infeasible: {
    label: 'Infeasible',
    badgeClass: 'border-destructive bg-destructive-soft text-destructive',
  },
  insufficient_information: {
    label: 'Insufficient information',
    badgeClass: 'border-border bg-muted text-foreground',
  },
}

export const RISK_SEVERITY_META: Record<RiskSeverity, { label: string; badgeClass: string }> = {
  low: { label: 'Low', badgeClass: 'border-border bg-muted text-foreground' },
  medium: { label: 'Medium', badgeClass: 'border-warning bg-warning-soft text-warning-foreground' },
  high: { label: 'High', badgeClass: 'border-warning bg-warning-soft text-warning-foreground' },
  critical: { label: 'Critical', badgeClass: 'border-destructive bg-destructive-soft text-destructive' },
}

export const CONFLICT_TYPE_LABELS: Record<string, string> = {
  contradictory_requirements: 'Contradictory requirements',
  scope_vs_budget: 'Scope vs. budget',
  scope_vs_timeline: 'Scope vs. timeline',
  incompatible_expectation: 'Incompatible expectation',
  scope_vs_out_of_scope: 'Scope vs. out-of-scope',
}

export const RECOMMENDATION_CATEGORY_LABELS: Record<string, string> = {
  simpler_alternative: 'Simpler alternative',
  scope_reduction: 'Scope reduction',
  phased_delivery: 'Phased delivery',
  risk_mitigation: 'Risk mitigation',
  clarification_needed: 'Clarification needed',
  scope_management: 'Scope management',
}

export const RECOMMENDATION_TARGET_DIMENSION_LABELS: Record<string, string> = {
  technical: 'Technical',
  budget: 'Budget',
  timeline: 'Timeline',
  dependencies: 'Dependencies',
  conflicts: 'Conflicts',
  budget_and_timeline: 'Budget & timeline',
}

export const DEPENDENCY_CATEGORY_LABELS: Record<string, string> = {
  external_api: 'External API',
  third_party_service: 'Third-party service',
  hosting_infrastructure: 'Hosting & infrastructure',
  data_compliance: 'Data compliance',
  integration: 'Integration',
}

export const AI_SUGGESTION_LABEL = 'AI suggestion — awaiting client approval'

export function formatFeasibilityDate(raw?: string | null): string {
  if (!raw) return 'Not available'
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return 'Not available'
  return `${parsed.toLocaleDateString()} · ${parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}

export function normalizeFeasibilityReport(raw: Partial<FeasibilityReport>): FeasibilityReport {
  const technical = raw.technical_feasibility ?? ({} as FeasibilityReport['technical_feasibility'])
  const budget = raw.budget_feasibility ?? ({} as FeasibilityReport['budget_feasibility'])
  const timeline = raw.timeline_feasibility ?? ({} as FeasibilityReport['timeline_feasibility'])
  const deps = raw.dependency_analysis ?? ({} as FeasibilityReport['dependency_analysis'])
  const conflicts = raw.conflict_detection ?? ({} as FeasibilityReport['conflict_detection'])

  return {
    overall_verdict: raw.overall_verdict ?? 'insufficient_information',
    verdict_summary: raw.verdict_summary ?? '',
    information_gaps: Array.isArray(raw.information_gaps) ? raw.information_gaps : [],
    technical_feasibility: {
      status: technical.status ?? 'insufficient_information',
      complexity_level: technical.complexity_level ?? 'insufficient_information',
      risk_severity: technical.risk_severity ?? null,
      summary: technical.summary ?? '',
      technical_constraints: Array.isArray(technical.technical_constraints) ? technical.technical_constraints : [],
      implementation_challenges: Array.isArray(technical.implementation_challenges)
        ? technical.implementation_challenges
        : [],
      evidence_refs: Array.isArray(technical.evidence_refs) ? technical.evidence_refs : [],
    },
    budget_feasibility: {
      status: budget.status ?? 'insufficient_information',
      budget_provided: Boolean(budget.budget_provided),
      stated_budget: budget.stated_budget ?? null,
      vague_preference_noted: budget.vague_preference_noted ?? null,
      budget_evidence: budget.budget_evidence ?? null,
      summary: budget.summary ?? '',
      cost_drivers: Array.isArray(budget.cost_drivers) ? budget.cost_drivers : [],
      risks: Array.isArray(budget.risks) ? budget.risks : [],
    },
    timeline_feasibility: {
      status: timeline.status ?? 'insufficient_information',
      deadline_provided: Boolean(timeline.deadline_provided),
      stated_deadline: timeline.stated_deadline ?? null,
      vague_preference_noted: timeline.vague_preference_noted ?? null,
      deadline_evidence: timeline.deadline_evidence ?? null,
      summary: timeline.summary ?? '',
      critical_path_risks: Array.isArray(timeline.critical_path_risks) ? timeline.critical_path_risks : [],
    },
    dependency_analysis: {
      status: deps.status ?? 'insufficient_information',
      risk_severity: deps.risk_severity ?? null,
      summary: deps.summary ?? '',
      dependencies: Array.isArray(deps.dependencies) ? deps.dependencies : [],
    },
    conflict_detection: {
      status: conflicts.status ?? 'feasible',
      summary: conflicts.summary ?? '',
      conflicts: Array.isArray(conflicts.conflicts) ? conflicts.conflicts : [],
    },
    recommendations: Array.isArray(raw.recommendations) ? raw.recommendations : [],
    knowledge_retrieval_status: raw.knowledge_retrieval_status ?? null,
    knowledge_references_used: Array.isArray(raw.knowledge_references_used) ? raw.knowledge_references_used : [],
    disclaimer:
      raw.disclaimer
      ?? 'Advisory feasibility assessment only. Recommendations do not alter confirmed client requirements.',
    report_id: raw.report_id ?? 'Not assigned',
    report_version: typeof raw.report_version === 'number' ? raw.report_version : 1,
    session_id: raw.session_id ?? '',
    session_revision: typeof raw.session_revision === 'number' ? raw.session_revision : 0,
    generated_brief_id: raw.generated_brief_id ?? null,
    stated_budget_override: raw.stated_budget_override ?? null,
    stated_deadline_override: raw.stated_deadline_override ?? null,
    context_hash: raw.context_hash ?? '',
    is_stale: Boolean(raw.is_stale),
    stale_reason: raw.stale_reason ?? null,
    created_at: raw.created_at ?? '',
    updated_at: raw.updated_at ?? raw.created_at ?? '',
    project_status: raw.project_status,
    estimates_provisional: Boolean(raw.estimates_provisional),
    items_to_clarify: Array.isArray(raw.items_to_clarify) ? raw.items_to_clarify : [],
    requirements_contract_version: raw.requirements_contract_version ?? null,
    cost_estimate: raw.cost_estimate ?? null,
    timeline_plan: raw.timeline_plan ?? null,
    recommendation_decisions: raw.recommendation_decisions ?? {},
    plan_approval: raw.plan_approval ?? {
      status: 'draft',
      client_approved: false,
      client_approved_by: null,
      client_approved_at: null,
      freelancer_approved: false,
      freelancer_approved_by: null,
      freelancer_approved_at: null,
      notes: null,
    },
    revision_requests: Array.isArray(raw.revision_requests) ? raw.revision_requests : [],
    is_approved: Boolean(raw.plan_approval?.client_approved && raw.plan_approval?.freelancer_approved),
  }
}

export interface FeasibilityDimensionCard {
  key: 'technical' | 'budget' | 'timeline' | 'dependencies' | 'conflicts'
  title: string
  status: DimensionStatus
  summary: string
  metaLine: string | null
  evidenceRefs: FeasibilityEvidenceRef[]
  risks: string[]
  recommendations: AdvisoryRecommendation[]
}

export function buildFeasibilityDimensions(rawReport: FeasibilityReport): FeasibilityDimensionCard[] {
  const report = normalizeFeasibilityReport(rawReport)
  const recsByDimension = (dim: FeasibilityDimensionCard['key']) =>
    report.recommendations.filter(
      (rec) => rec.target_dimension === dim
        || (rec.target_dimension === 'budget_and_timeline' && (dim === 'budget' || dim === 'timeline')),
    )

  const tech = report.technical_feasibility
  const budget = report.budget_feasibility
  const timeline = report.timeline_feasibility
  const deps = report.dependency_analysis
  const conflicts = report.conflict_detection

  const depEvidence = deps.dependencies.flatMap((dep) => dep.evidence_refs ?? [])
  const conflictEvidence = conflicts.conflicts.flatMap((conflict) => conflict.evidence_refs ?? [])

  return [
    {
      key: 'technical',
      title: 'Technical feasibility',
      status: tech.status,
      summary: tech.summary || 'No technical summary recorded.',
      metaLine:
        tech.complexity_level && tech.complexity_level !== 'insufficient_information'
          ? `Estimated complexity: ${tech.complexity_level.replace('_', ' ')}`
          : null,
      evidenceRefs: tech.evidence_refs,
      risks: [...tech.technical_constraints, ...tech.implementation_challenges],
      recommendations: recsByDimension('technical'),
    },
    {
      key: 'budget',
      title: 'Budget feasibility',
      status: budget.status,
      summary: budget.summary || 'No budget summary recorded.',
      metaLine: budget.budget_provided && budget.stated_budget
        ? `Measurable budget: ${budget.stated_budget}`
        : budget.vague_preference_noted
          ? `Qualitative preference noted: "${budget.vague_preference_noted}" (not numeric)`
          : 'No measurable budget provided',
      evidenceRefs: budget.budget_evidence ? [budget.budget_evidence] : [],
      risks: [...budget.cost_drivers, ...budget.risks],
      recommendations: recsByDimension('budget'),
    },
    {
      key: 'timeline',
      title: 'Timeline feasibility',
      status: timeline.status,
      summary: timeline.summary || 'No timeline summary recorded.',
      metaLine: timeline.deadline_provided && timeline.stated_deadline
        ? `Measurable deadline: ${timeline.stated_deadline}`
        : timeline.vague_preference_noted
          ? `Qualitative preference noted: "${timeline.vague_preference_noted}" (not a concrete deadline)`
          : 'No measurable deadline provided',
      evidenceRefs: timeline.deadline_evidence ? [timeline.deadline_evidence] : [],
      risks: timeline.critical_path_risks,
      recommendations: recsByDimension('timeline'),
    },
    {
      key: 'dependencies',
      title: 'Dependencies',
      status: deps.status,
      summary: deps.summary || 'No dependency summary recorded.',
      metaLine: deps.dependencies.length
        ? `${deps.dependencies.length} ${deps.dependencies.length === 1 ? 'dependency' : 'dependencies'} identified`
        : 'No external dependencies identified',
      evidenceRefs: depEvidence,
      risks: deps.dependencies.map(
        (dep) => `${dep.name} (${DEPENDENCY_CATEGORY_LABELS[dep.category] ?? dep.category}): ${dep.reason}`,
      ),
      recommendations: recsByDimension('dependencies'),
    },
    {
      key: 'conflicts',
      title: 'Conflicts and risks',
      status: conflicts.status,
      summary: conflicts.summary || 'No conflict summary recorded.',
      metaLine: conflicts.conflicts.length
        ? `${conflicts.conflicts.length} scope ${conflicts.conflicts.length === 1 ? 'conflict' : 'conflicts'} detected`
        : 'No contradictory requirements detected',
      evidenceRefs: conflictEvidence,
      risks: conflicts.conflicts.map(
        (conflict) => `${conflict.id}: ${conflict.description}`,
      ),
      recommendations: recsByDimension('conflicts'),
    },
  ]
}

export interface ConsolidatedRiskItem {
  id: string
  title: string
  dimension: string
  severity: RiskSeverity
  description: string
  relatedRequirementIds: string[]
  impact: string
  mitigation: string | null
}

export function buildRiskAndConflictItems(rawReport: FeasibilityReport): ConsolidatedRiskItem[] {
  const report = normalizeFeasibilityReport(rawReport)
  const items: ConsolidatedRiskItem[] = []

  const findMitigation = (
    dimension: AdvisoryRecommendation['target_dimension'],
    reqIds: string[],
  ): string | null => {
    const matchesDimension = (rec: AdvisoryRecommendation) =>
      rec.target_dimension === dimension
      || (rec.target_dimension === 'budget_and_timeline' && (dimension === 'budget' || dimension === 'timeline'))
    const exactMatch = report.recommendations.find(
      (rec) =>
        matchesDimension(rec)
        && (reqIds.length === 0 || rec.related_requirement_ids.some((id) => reqIds.includes(id))),
    )
    const fallback = report.recommendations.find(matchesDimension)
    const chosen = exactMatch ?? fallback
    return chosen ? `${chosen.title}: ${chosen.recommendation}` : null
  }

  for (const conflict of report.conflict_detection.conflicts) {
    items.push({
      id: conflict.id,
      title: CONFLICT_TYPE_LABELS[conflict.conflict_type] ?? conflict.conflict_type,
      dimension: 'Conflicts',
      severity: conflict.severity,
      description: conflict.description,
      relatedRequirementIds: conflict.related_requirement_ids,
      impact: conflict.plain_language_impact,
      mitigation: findMitigation('conflicts', conflict.related_requirement_ids),
    })
  }

  for (const [idx, challenge] of report.technical_feasibility.implementation_challenges.entries()) {
    items.push({
      id: `TECH-RISK-${idx + 1}`,
      title: 'Technical implementation risk',
      dimension: 'Technical',
      severity: report.technical_feasibility.risk_severity ?? 'medium',
      description: challenge,
      relatedRequirementIds: [],
      impact: 'May increase build complexity or require technical validation during implementation.',
      mitigation: findMitigation('technical', []),
    })
  }

  for (const [idx, risk] of report.budget_feasibility.risks.entries()) {
    items.push({
      id: `BUDGET-RISK-${idx + 1}`,
      title: 'Budget risk',
      dimension: 'Budget',
      severity: report.budget_feasibility.status === 'infeasible' ? 'critical' : 'medium',
      description: risk,
      relatedRequirementIds: [],
      impact: 'Could push project costs beyond stated or assumed expectations.',
      mitigation: findMitigation('budget', []),
    })
  }

  for (const [idx, risk] of report.timeline_feasibility.critical_path_risks.entries()) {
    items.push({
      id: `TIME-RISK-${idx + 1}`,
      title: 'Schedule / critical-path risk',
      dimension: 'Timeline',
      severity: report.timeline_feasibility.status === 'infeasible' ? 'critical' : 'medium',
      description: risk,
      relatedRequirementIds: [],
      impact: 'Could delay target delivery unless phased or scoped carefully.',
      mitigation: findMitigation('timeline', []),
    })
  }

  return items
}

export interface MissingInformationLinkItem {
  id: string
  gap: string
  question: ClarificationQuestion | null
  requirementId: string | null
}

export function buildMissingInformationItems(
  rawReport: FeasibilityReport,
  session?: Partial<ClarificationSession> | null,
): MissingInformationLinkItem[] {
  const report = normalizeFeasibilityReport(rawReport)
  const activeQuestions = (Array.isArray(session?.questions) ? session.questions : [])
    .filter((q) => q.active !== false)
  const activeRequirements = (Array.isArray(session?.requirements) ? session.requirements : [])
    .filter((r) => r.active !== false)

  return report.information_gaps.map((gap, index) => {
    const normalizedGap = gap.toLowerCase()
    const matchedReq = activeRequirements.find(
      (req) =>
        normalizedGap.includes(req.id.toLowerCase())
        || (req.requirement && normalizedGap.includes(req.requirement.toLowerCase())),
    )
    const matchedQuestion = activeQuestions.find((q) => {
      if (matchedReq && q.requirement_id === matchedReq.id) return true
      if (normalizedGap.includes(q.id.toLowerCase()) || normalizedGap.includes(q.requirement_id.toLowerCase())) {
        return true
      }
      const words = q.question
        .toLowerCase()
        .split(/\W+/)
        .filter((word) => word.length >= 5)
      return words.some((word) => normalizedGap.includes(word))
    }) ?? null

    return {
      id: `GAP-${index + 1}`,
      gap,
      question: matchedQuestion,
      requirementId: matchedQuestion?.requirement_id ?? matchedReq?.id ?? null,
    }
  })
}

export function safeFeasibilityErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof ApiRequestError) {
    if (cause.status === 409) {
      return 'Clarification answers changed while assessing feasibility. Refresh and run Reassess.'
    }
    if (cause.status === 503) {
      if (cause.code === 'DATABASE_ERROR') {
        const message = cause.message || fallback
        return cause.requestId ? `${message} (Request ID: ${cause.requestId})` : message
      }
      return 'Feasibility validation is temporarily unavailable. Check AI service availability and try again.'
    }
    if (cause.status === 502 && cause.code === 'AI_PROCESSING_ERROR') {
      const details = cause.details && typeof cause.details === 'object'
        ? cause.details as { stage?: unknown; validation_fields?: unknown }
        : {}
      const fields = Array.isArray(details.validation_fields)
        ? details.validation_fields.filter((field): field is string => typeof field === 'string')
        : []
      const stage = typeof details.stage === 'string' ? details.stage.replaceAll('_', ' ') : 'AI processing'
      const fieldHint = fields.length ? ` Fields: ${fields.join(', ')}.` : ''
      return `The AI feasibility response failed during ${stage}.${fieldHint} Retry; if this repeats, share this diagnostic with the backend maintainer.`
    }
    if (cause.status === 502 && cause.code === 'EVIDENCE_VALIDATION_ERROR') {
      return 'The feasibility evidence could not be validated. Retry; if this repeats, check the backend EVIDENCE_VALIDATION_ERROR log.'
    }
    if (cause.status === 422) {
      return cause.message || 'Check budget or deadline input length and try again.'
    }
    if (cause.status >= 500) {
      return 'The backend encountered an unexpected error during feasibility assessment. Check its error log and try again.'
    }
    return cause.message || fallback
  }
  if (cause instanceof Error && cause.message && !cause.message.includes('\n')) {
    return cause.message
  }
  return fallback
}

export function formatBudgetOverride(amount: string, currency: string): string | undefined {
  const normalizedAmount = amount.trim()
  return normalizedAmount ? `${currency} ${normalizedAmount}` : undefined
}

export function dedupeKnowledgeSources(sources: KnowledgeSourceRef[] | undefined): KnowledgeSourceRef[] {
  if (!Array.isArray(sources)) return []
  const seen = new Set<string>()
  const result: KnowledgeSourceRef[] = []
  for (const src of sources) {
    if (!src?.doc_id || seen.has(src.doc_id)) continue
    seen.add(src.doc_id)
    result.push(src)
  }
  return result
}
