import { activeDemoRole, csrfHeaders, demoSessionHeaders, refreshCsrfHeaders, requestSessionRecheck } from './auth-api'
import { API_BASE_URL } from './api-base'

export { API_BASE_URL } from './api-base'

export type RequirementStatus = 'confirmed' | 'unclear' | 'missing'
export type InformationSource = 'original_request' | 'client_answer' | 'none'

export interface ClarificationRequirement {
  id: string
  requirement: string
  status: RequirementStatus
  reason: string
  priority?: 'required' | 'important' | 'optional'
  source_quote: string | null
  evidence: Record<string, unknown> | null
  client_answer: string | null
  information_source: InformationSource
  active: boolean
  based_on_requirement_id: string | null
  parent_decision_id: string | null
}

export interface AnswerRevision {
  previous_answer: string | null
  previous_skipped: boolean
  answer: string | null
  skipped: boolean
  changed_at: string
}

export type ClarificationInputType =
  | 'single_choice'
  | 'multiple_choice'
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'date_time'
  | 'yes_no_followup'
  | 'structured_group'

export interface StructuredFieldSpec {
  key: string
  label: string
  field_type: 'text' | 'number' | 'time' | 'select'
  placeholder?: string | null
  options?: string[]
  required?: boolean
}

export interface DiscoveryRecommendationResponse {
  question_id: string
  recommended_decision?: string
  explanation?: string
  alternative_options?: string[]
  recommendation: string
  advantages: string[]
  limitations: string[]
  project_impact?: string
  suggested_answer: string
  status: 'pending_review' | 'accepted' | 'rejected'
}

export interface CoverageDimensionItem {
  dimension: string
  status: 'sufficiently_specified' | 'partially_specified' | 'missing' | 'not_applicable'
  evidence_note: string
}

export interface DiscoverySummaryResponse {
  session_id: string
  confirmed_requirements: ClarificationRequirement[]
  ai_suggestions_accepted: ClarificationRequirement[]
  important_decisions_deferred: ClarificationQuestion[]
  missing_information: ClarificationQuestion[]
  potential_scope_risks: string[]
  coverage_checklist: CoverageDimensionItem[]
  can_complete_discovery: boolean
}

export interface ClarificationQuestion {
  id: string
  requirement_id: string
  category?: string
  input_type?: ClarificationInputType
  question: string
  why_needed: string
  helper_text?: string | null
  placeholder?: string | null
  suggested_options: string[]
  allow_multiple?: boolean
  allow_custom_answer?: boolean
  structured_fields?: StructuredFieldSpec[]
  validation_rules?: Record<string, unknown>
  priority?: 'required' | 'important' | 'optional'
  required: boolean
  answer: string | null
  selected_options?: string[]
  skipped: boolean
  deferred?: boolean
  ai_recommendation?: Omit<DiscoveryRecommendationResponse, 'question_id'> | null
  recommendation_status?: 'none' | 'pending_review' | 'accepted' | 'rejected'
  additional_context?: string | null
  parent_question_id: string | null
  active: boolean
  history: AnswerRevision[]
}

export interface ClarificationSession {
  session_id: string
  original_request: string
  requirements: ClarificationRequirement[]
  questions: ClarificationQuestion[]
  current_question: ClarificationQuestion | null
  progress: {
    total_questions: number
    answered_questions: number
    skipped_questions: number
    remaining_questions: number
    completion_status: 'in_progress' | 'complete'
    required_total?: number
    required_answered?: number
    required_remaining?: number
    important_total?: number
    important_answered?: number
    important_remaining?: number
    optional_total?: number
    optional_answered?: number
    resolved_decisions?: number
  }
  status: 'in_progress' | 'complete'
  created_at: string
  updated_at: string
  revision: number
  generated_brief_id: string | null
  generated_brief_history: string[]
}

export type BriefApprovalState = 'draft' | 'approved' | 'needs_revision'

export interface BriefSectionApproval {
  status: BriefApprovalState
  updated_by_id: string | null
  updated_by_name: string | null
  updated_by_role: string | null
  note: string | null
  updated_at: string | null
}

export interface BriefChangeEntry {
  revision: number
  actor_id: string
  actor_name: string
  actor_role: string
  action: 'generated' | 'updated' | 'section_approval_updated'
  sections_changed: string[]
  summary: string
  changed_at: string
}

export interface WorkflowEvidenceReference {
  requirement_id: string
  information_source: 'original_request' | 'client_answer'
  excerpt: string
  question_id: string | null
}

export interface WorkflowStatement {
  id: string
  text: string
  evidence: WorkflowEvidenceReference[]
  support_status: 'supported' | 'suggested' | 'client_edited'
  provenance: 'ai_generated' | 'client_edited'
}

export interface BriefWorkflowStep {
  id: string
  action: WorkflowStatement
  system_response: WorkflowStatement | null
}

export interface BriefWorkflowAlternative {
  id: string
  label: string
  condition: WorkflowStatement
  steps: BriefWorkflowStep[]
  expected_outcome: WorkflowStatement
}

export interface BriefWorkflowOpenQuestion {
  id: string
  decision: string
  question: string
  related_requirement_id: string | null
  question_id: string | null
  status: 'unresolved' | 'suggested'
}

export interface BriefUserWorkflow {
  id: string
  actor_role_id: string
  title: string
  goal: WorkflowStatement
  trigger: WorkflowStatement | null
  preconditions: WorkflowStatement[]
  steps: BriefWorkflowStep[]
  expected_outcome: WorkflowStatement
  alternatives: BriefWorkflowAlternative[]
  open_questions: BriefWorkflowOpenQuestion[]
  grounding_status: 'supported' | 'partially_supported' | 'suggested'
  provenance: 'ai_generated' | 'client_edited'
}

export interface BriefUserRole {
  id: string
  name: string
  description: WorkflowStatement
  responsibilities: WorkflowStatement[]
  permissions: WorkflowStatement[]
  actions: WorkflowStatement[]
  relevant_features: WorkflowStatement[]
  evidence: WorkflowEvidenceReference[]
  source_status: 'confirmed' | 'suggested' | 'client_edited'
  provenance: 'ai_generated' | 'client_edited'
  workflows: BriefUserWorkflow[]
}

export interface ClarificationGeneratedBrief {
  brief_id: string
  brief_version: number
  clarification_session_id: string
  draft_status: 'draft_awaiting_client_review' | 'approved'
  original_request: string
  requirements: ClarificationRequirement[]
  clarification_questions: Array<{
    question: string
    related_requirement_id: string | null
    answer?: string | null
    skipped?: boolean
    priority?: 'required' | 'important' | 'optional'
    required?: boolean
    why_needed?: string
  }>
  deliverables: string[]
  out_of_scope: string[]
  problem_statement?: string
  objectives?: string[]
  target_users?: string[]
  user_roles_and_permissions?: string[]
  user_roles?: BriefUserRole[]
  features_and_modules?: string[]
  non_functional_requirements?: string[]
  technical_requirements?: string[]
  dependencies?: string[]
  assumptions?: string[]
  proceeded_with_unresolved?: boolean
  design_parameters?: Array<{
    key: 'theme_colors' | 'font_style' | 'animation_3d'
    label: string
    status: 'confirmed' | 'missing_rollback_to_client' | 'not_specified'
    selected_value: string | null
    question_id: string | null
    note: string
  }>
  section_approvals?: Record<string, BriefSectionApproval>
  change_history?: BriefChangeEntry[]
  unresolved_decisions: Array<{
    requirement_id: string
    description: string
    status: 'unclear' | 'missing'
    reason: string
    skipped: boolean
    question_id: string | null
  }>
  missing_information: ClarificationGeneratedBrief['unresolved_decisions']
  technical_suggestions: string[]
  brief: {
    title: string
    overview: string
    scope: string
    acceptance_criteria: string[]
  }
  created_at: string
  updated_at: string
}

export type ClarificationBriefEdits = Pick<
  ClarificationGeneratedBrief['brief'],
  'title' | 'overview' | 'scope' | 'acceptance_criteria'
> & Pick<ClarificationGeneratedBrief, 'deliverables' | 'out_of_scope'> & {
  problem_statement?: string
  objectives?: string[]
  target_users?: string[]
  user_roles_and_permissions?: string[]
  user_roles?: BriefUserRole[]
  features_and_modules?: string[]
  non_functional_requirements?: string[]
  technical_requirements?: string[]
  dependencies?: string[]
  assumptions?: string[]
}

export interface RequirementsOutputContract {
  contract_version: string
  session_id: string
  original_request: string
  session_status: 'in_progress' | 'complete'
  session_revision: number
  confirmed_requirements: ClarificationRequirement[]
  unclear_requirements: ClarificationRequirement[]
  missing_requirements: ClarificationRequirement[]
  client_approved_decisions: ClarificationRequirement[]
  explicit_constraints: ClarificationRequirement[]
  unresolved_questions: ClarificationQuestion[]
  project_scope_and_deliverables: {
    brief_id: string | null
    brief_version: number | null
    draft_status: string | null
    title: string | null
    overview: string | null
    scope: string | null
    deliverables: string[]
    out_of_scope: string[]
    acceptance_criteria: string[]
    non_functional_requirements: string[]
    technical_requirements: string[]
    dependencies: string[]
    assumptions: string[]
  }
}

export interface PlainLanguageExplanation {
  meaning: string
  example: string
  why_it_matters: string
}

export type FeasibilityVerdict =
  | 'feasible'
  | 'feasible_with_risks'
  | 'at_risk'
  | 'infeasible'
  | 'insufficient_information'

export type DimensionStatus =
  | 'feasible'
  | 'risk_identified'
  | 'infeasible'
  | 'insufficient_information'

export type RiskSeverity = 'low' | 'medium' | 'high' | 'critical'
export type FeasibilityEvidenceSource = 'original_request' | 'client_answer' | 'brief_scope' | 'none'

export interface FeasibilityEvidenceRef {
  requirement_id: string | null
  question_id: string | null
  information_source: FeasibilityEvidenceSource
  source_quote: string | null
  answer_excerpt: string | null
  verified: boolean
}

export interface TechnicalFeasibility {
  status: DimensionStatus
  complexity_level: 'low' | 'medium' | 'high' | 'very_high' | 'insufficient_information'
  risk_severity: RiskSeverity | null
  summary: string
  technical_constraints: string[]
  implementation_challenges: string[]
  evidence_refs: FeasibilityEvidenceRef[]
}

export interface BudgetFeasibility {
  status: DimensionStatus
  budget_provided: boolean
  stated_budget: string | null
  vague_preference_noted: string | null
  budget_evidence: FeasibilityEvidenceRef | null
  summary: string
  cost_drivers: string[]
  risks: string[]
}

export interface TimelineFeasibility {
  status: DimensionStatus
  deadline_provided: boolean
  stated_deadline: string | null
  vague_preference_noted: string | null
  deadline_evidence: FeasibilityEvidenceRef | null
  summary: string
  critical_path_risks: string[]
}

export interface DependencyItem {
  name: string
  category:
    | 'external_api'
    | 'third_party_service'
    | 'hosting_infrastructure'
    | 'data_compliance'
    | 'integration'
  necessity: 'required_by_scope' | 'conditional_on_unresolved_decision'
  reason: string
  evidence_refs: FeasibilityEvidenceRef[]
}

export interface DependencyAnalysis {
  status: DimensionStatus
  risk_severity: RiskSeverity | null
  summary: string
  dependencies: DependencyItem[]
}

export interface RequirementConflict {
  id: string
  conflict_type:
    | 'contradictory_requirements'
    | 'scope_vs_budget'
    | 'scope_vs_timeline'
    | 'incompatible_expectation'
    | 'scope_vs_out_of_scope'
  severity: RiskSeverity
  description: string
  plain_language_impact: string
  related_requirement_ids: string[]
  evidence_refs: FeasibilityEvidenceRef[]
}

export interface ConflictDetection {
  status: DimensionStatus
  summary: string
  conflicts: RequirementConflict[]
}

export interface KnowledgeSourceRef {
  doc_id: string
  title: string
  source: string
  source_type: string | null
}

export interface AdvisoryRecommendation {
  id: string
  category:
    | 'simpler_alternative'
    | 'scope_reduction'
    | 'phased_delivery'
    | 'risk_mitigation'
    | 'clarification_needed'
    | 'scope_management'
  title: string
  recommendation: string
  plain_language_risk_addressed: string
  target_dimension:
    | 'technical'
    | 'budget'
    | 'timeline'
    | 'dependencies'
    | 'conflicts'
    | 'budget_and_timeline'
  related_requirement_ids: string[]
  source_references: KnowledgeSourceRef[]
  origin: 'ai_recommendation'
  approved_by_client: false
}

export type IntelligenceStatus =
  | 'FEASIBLE'
  | 'FEASIBLE_WITH_MODIFICATIONS'
  | 'REQUIRES_CLARIFICATION'
  | 'NOT_FEASIBLE'

export interface EstimationRatesConfig {
  currency: string
  rate_source: string
  ui_ux_hourly_rate: number
  frontend_hourly_rate: number
  backend_hourly_rate: number
  database_hourly_rate: number
  security_hourly_rate: number
  ai_hourly_rate: number
  integration_hourly_rate: number
  infra_hourly_rate: number
  qa_devops_hourly_rate: number
  maintenance_monthly_rate: number | null
  complexity_multiplier?: number | null
}

export interface CostLineItem {
  category:
    | 'ui_ux_design'
    | 'frontend_development'
    | 'backend_development'
    | 'database_implementation'
    | 'authentication_and_security'
    | 'ai_integration'
    | 'third_party_integrations'
    | 'cloud_infrastructure'
    | 'testing_and_deployment'
    | 'optional_maintenance'
  label: string
  description: string
  necessity: 'required' | 'optional' | 'recurring'
  is_recurring: boolean
  effort_hours_min: number
  effort_hours_max: number
  hourly_rate: number | null
  cost_min: number | null
  cost_max: number | null
  currency: string | null
  calculation_basis: string
  dependencies: string[]
}

export interface RecurringCostItem {
  id: string
  name: string
  category: 'cloud_infrastructure' | 'third_party_service' | 'ai_usage' | 'maintenance'
  monthly_cost_min: number | null
  monthly_cost_max: number | null
  currency: string | null
  reason: string
  is_optional: boolean
  pricing_status: 'configured' | 'quote_required'
}

export interface CostEstimateSummary {
  effort_estimate_available?: boolean
  provisional: boolean
  pricing_status: 'configured' | 'rate_configuration_missing'
  currency: string | null
  total_effort_hours_min: number
  total_effort_hours_max: number
  build_cost_min: number | null
  build_cost_max: number | null
  optional_maintenance_monthly_min: number | null
  optional_maintenance_monthly_max: number | null
  recurring_monthly_min: number | null
  recurring_monthly_max: number | null
  line_items: CostLineItem[]
  recurring_expenses: RecurringCostItem[]
  assumptions: string[]
  exclusions: string[]
  rate_card_used: EstimationRatesConfig | null
  disclaimer: string
}

export interface ProjectMilestone {
  id: string
  order: number
  name: string
  description: string
  tasks: string[]
  deliverables: string[]
  duration_weeks_min: number
  duration_weeks_max: number
  dependencies: string[]
  acceptance_criteria: string[]
  suggested_payment_percentage: number
  related_requirement_ids: string[]
}

export interface TimelinePlan {
  plan_available?: boolean
  provisional: boolean
  total_duration_weeks_min: number
  total_duration_weeks_max: number
  milestones: ProjectMilestone[]
  critical_path: string[]
  deliverables_summary: string[]
  acceptance_criteria_summary: string[]
  payment_disclaimer: string
}

export type PhaseExecutionStatus =
  | 'UPCOMING'
  | 'IN_PROGRESS'
  | 'SUBMITTED_FOR_REVIEW'
  | 'REVISION_REQUIRED'
  | 'COMPLETED'
  | 'BLOCKED'

export interface ImplementationPhase {
  id: string
  order: number
  name: string
  objective: string
  tasks: string[]
  deliverables: string[]
  acceptance_criteria: string[]
  depends_on: string[]
  related_requirement_ids: string[]
  completed_at: string | null
  completed_by: string | null
  phase_id?: string | null
  phase_number?: number | null
  status?: PhaseExecutionStatus
  duration_value?: number | null
  duration_unit?: 'days' | 'weeks' | 'months'
  start_date?: string | null
  end_date?: string | null
  progress_percentage?: number
  submitted_at?: string | null
  submitted_by?: string | null
  submission_note?: string | null
  approved_by?: string | null
  approved_at?: string | null
  revision_reason?: string | null
  updated_at?: string | null
}

export type ImplementationPlanStatus = 'freelancer_review' | 'client_review' | 'approved'

export type TimelineLifecycleStatus =
  | 'AWAITING_FREELANCER_PLAN'
  | 'GENERATING'
  | 'DRAFT'
  | 'SUBMITTED_FOR_CLIENT_REVIEW'
  | 'CLIENT_FEEDBACK_RECEIVED'
  | 'REVISION_IN_PROGRESS'
  | 'APPROVED'
  | 'FAILED'

export type TimelineCommentType = 'COMMENT' | 'CHANGE_REQUEST' | 'FREELANCER_REPLY'

export interface TimelinePhaseComment {
  comment_id: string
  plan_version: number
  phase_id: string
  author_id: string
  author_name: string
  author_role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  comment_type: TimelineCommentType
  body: string
  status: 'OPEN' | 'RESOLVED'
  created_at: string
}

export interface TimelinePhaseCommentPayload {
  expected_version: number
  phase_id: string
  comment_type: TimelineCommentType
  body: string
}

export interface TimelinePhaseEditItem {
  id?: string
  order: number
  name: string
  objective: string
  tasks: string[]
  deliverables: string[]
  acceptance_criteria: string[]
  depends_on?: string[]
  related_requirement_ids?: string[]
  duration_value?: number | null
  duration_unit?: 'days' | 'weeks' | 'months'
  start_date?: string | null
  end_date?: string | null
}

export interface ImplementationPlanDraftUpdatePayload {
  expected_version: number
  summary?: string | null
  phases: TimelinePhaseEditItem[]
  submit_to_client?: boolean
  submission_note?: string | null
}

export interface ImplementationPlan {
  plan_id: string
  session_id: string
  version: number
  status: ImplementationPlanStatus
  timeline_lifecycle_status?: TimelineLifecycleStatus
  author_id?: string | null
  author_name?: string | null
  client_feedback_received?: boolean
  phase_comments?: TimelinePhaseComment[]
  summary: string
  phases: ImplementationPhase[]
  scope_change_requests: string[]
  requirements_contract_version: string
  source_session_revision: number
  source_brief_version: number | null
  source_feasibility_report_id: string | null
  provisional: boolean
  provisional_reasons: string[]
  is_stale: boolean
  stale_reason: string | null
  visible_to_client: boolean
  review_message: string | null
  revision_feedback: string | null
  freelancer_approved_at: string | null
  client_approved_at: string | null
  agreement_id?: string | null
  agreement_version?: number | null
  total_duration?: string | null
  planned_start_date?: string | null
  planned_completion_date?: string | null
  schedule_is_draft?: boolean
  schedule_conflict_warning?: string | null
  auto_generated_from_agreement?: boolean
  created_at: string
  updated_at: string
}

export interface ImplementationPlanFeedbackPayload {
  expected_version: number
  feedback: string
}

export interface ImplementationPlanApprovalPayload {
  expected_version: number
  note?: string | null
}

export interface ProjectReview {
  review_id: string
  session_id: string
  plan_id: string
  plan_version: number
  freelancer_id: string
  freelancer_name: string
  rating: number
  comment: string | null
  created_at: string
}

export interface ProjectReviewPayload {
  rating: number
  comment?: string | null
}

export type RecommendationDecisionStatus = 'pending' | 'accepted' | 'deferred' | 'ignored'

export type RevisionTargetArea =
  | 'effort_estimate'
  | 'budget'
  | 'timeline'
  | 'dependencies'
  | 'risks'
  | 'milestones'
  | 'recommendations'
  | 'scope_requirements'

export interface FeasibilityRevisionRequestEntry {
  id: string
  report_id: string
  report_version: number
  requested_by_user_id: string
  requested_by_name: string
  requested_by_role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  target_area: RevisionTargetArea
  reason: string
  suggested_correction: string
  status: 'open' | 'addressed' | 'dismissed'
  client_response_note: string | null
  resolved_by_user_id: string | null
  resolved_at: string | null
  created_at: string
}

export interface FeasibilityRevisionCreatePayload {
  report_id?: string | null
  target_area: RevisionTargetArea
  reason: string
  suggested_correction: string
}

export interface FeasibilityRevisionResolvePayload {
  report_id?: string | null
  status: 'addressed' | 'dismissed'
  client_response_note?: string | null
}

export interface RecommendationDecisionRecord {
  recommendation_id: string
  decision: RecommendationDecisionStatus
  decided_by_user_id: string | null
  decided_at: string | null
  note: string | null
}

export interface PlanApprovalRecord {
  status: 'draft' | 'client_approved' | 'freelancer_approved' | 'mutually_approved' | 'superseded'
  client_approved: boolean
  client_approved_by: string | null
  client_approved_at: string | null
  freelancer_approved: boolean
  freelancer_approved_by: string | null
  freelancer_approved_at: string | null
  notes: string | null
}

export interface FeasibilityReport {
  overall_verdict: FeasibilityVerdict
  verdict_summary: string
  information_gaps: string[]
  technical_feasibility: TechnicalFeasibility
  budget_feasibility: BudgetFeasibility
  timeline_feasibility: TimelineFeasibility
  dependency_analysis: DependencyAnalysis
  conflict_detection: ConflictDetection
  recommendations: AdvisoryRecommendation[]
  knowledge_retrieval_status?: string | null
  knowledge_references_used?: KnowledgeSourceRef[]
  disclaimer?: string
  report_id: string
  report_version: number
  session_id: string
  session_revision: number
  generated_brief_id: string | null
  stated_budget_override: string | null
  stated_deadline_override: string | null
  context_hash: string
  is_stale: boolean
  stale_reason: string | null
  created_at: string
  updated_at: string
  project_status?: IntelligenceStatus
  estimates_provisional?: boolean
  items_to_clarify?: string[]
  requirements_contract_version?: string | null
  cost_estimate?: CostEstimateSummary | null
  timeline_plan?: TimelinePlan | null
  recommendation_decisions?: Record<string, RecommendationDecisionRecord>
  plan_approval?: PlanApprovalRecord
  revision_requests?: FeasibilityRevisionRequestEntry[]
  is_approved?: boolean
}

export type ProjectCostCurrency = 'INR' | 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD'
export type ProjectCostProposalStatus = 'pending' | 'approved' | 'rejected' | 'superseded'

export interface ProjectCostProposalLineItem {
  category: CostLineItem['category'] | null
  area: string
  amount: number
  description: string | null
  is_recurring: boolean
  necessity: 'required' | 'optional' | 'recurring'
  effort_hours_min: number | null
  effort_hours_max: number | null
  calculation_basis: string | null
}

export interface ProjectCostProposal {
  proposal_id: string
  session_id: string
  version: number
  source_feasibility_report_id: string
  currency: ProjectCostCurrency
  items: ProjectCostProposalLineItem[]
  total_amount: number
  monthly_recurring_amount: number
  title: string
  summary: string
  assumptions: string[]
  exclusions: string[]
  status: ProjectCostProposalStatus
  freelancer_name: string
  submitted_at: string
  freelancer_approved_at: string | null
  decided_at: string | null
  decision_note: string | null
  is_stale: boolean
}

export interface ProjectCostProposalCreatePayload {
  source_feasibility_report_id: string
  currency: ProjectCostCurrency
  items: Array<{ category: CostLineItem['category']; amount: number; description?: string | null }>
  supersedes_proposal_id?: string | null
  title: string
  summary: string
  assumptions: string[]
  exclusions: string[]
}

export interface ProjectCostProposalDraftPayload {
  source_feasibility_report_id: string
  currency: ProjectCostCurrency
  items: Array<{ category: CostLineItem['category']; amount: number; description?: string | null }>
}

export interface ProjectCostProposalDraft extends Omit<ProjectCostProposalCreatePayload, 'items'> {
  items: ProjectCostProposalLineItem[]
  total_amount: number
  monthly_recurring_amount: number
}

export interface FeasibilityRequestPayload {
  stated_budget?: string | null
  stated_deadline?: string | null
  force_refresh?: boolean
  hourly_rate_override?: number | null
  hourly_rate_currency?: 'INR' | 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD'
  rate_config?: Partial<EstimationRatesConfig> | null
}

export interface FeasibilityApprovalUpdatePayload {
  report_id?: string | null
  recommendation_decisions?: Record<string, RecommendationDecisionStatus>
  recommendation_notes?: Record<string, string>
  approve_plan?: boolean
  approval_notes?: string | null
}

export interface RecentClarificationSession {
  sessionId: string
  projectDescription: string
}

export interface ProjectListItem {
  session_id: string
  original_request: string
  status: 'in_progress' | 'complete'
  created_at: string
  updated_at: string
  revision: number
  has_brief: boolean
  progress: ClarificationSession['progress']
}

export interface ProjectListResponse {
  items: ProjectListItem[]
  total: number
  offset: number
  limit: number
}

export interface PortfolioPreview {
  title: string
  description: string
  domain: string
  technologies: string[]
  project_url: string | null
  role_and_contribution: string
}

export interface FreelancerTeam {
  name: string
  size: number
  summary: string
}

export type FreelancerProviderType = 'individual' | 'team'
export type FreelancerSort = 'name' | 'rating' | 'experience'

export interface FreelancerMarketplaceDetails {
  team?: FreelancerTeam | null
  rating_average?: number | null
  rating_count?: number
}

export function freelancerRatingLabel(profile: FreelancerMarketplaceDetails): string {
  const count = profile.rating_count ?? 0
  if (!count || profile.rating_average == null) return 'No project reviews yet'
  return `${profile.rating_average.toFixed(1)}/5 (${count} review${count === 1 ? '' : 's'})`
}

export interface FreelancerOption extends FreelancerMarketplaceDetails {
  id: string
  full_name: string
  active?: boolean
  joined_at?: string | null
  photo_url?: string | null
  headline?: string
  primary_domains?: string[]
  secondary_domains?: string[]
  skills?: string[]
  technologies_and_tools?: string[]
  years_of_experience?: number | null
  preferred_project_types?: string[]
  portfolio_preview?: PortfolioPreview[]
}

export type FreelancerDirectoryItem = FreelancerOption

export interface FreelancerDirectoryResponse {
  items: FreelancerOption[]
  total: number
  offset: number
  limit: number
}

export interface ProjectAssignmentsResponse {
  assigned_freelancers: Array<Required<Omit<FreelancerOption, keyof FreelancerMarketplaceDetails>>>
}

export type AdminUserRole = 'CLIENT' | 'FREELANCER' | 'ADMIN'
export type AdminUserStatus = 'ACTIVE' | 'INACTIVE'

export interface AdminUserItem {
  id: string
  full_name: string
  email: string
  role: AdminUserRole
  status: AdminUserStatus
  created_at?: string | null
  updated_at?: string | null
  assigned_project_count: number
  owned_project_count: number
}

export interface AdminUserDirectoryResponse {
  items: AdminUserItem[]
  total: number
  offset: number
  limit: number
}

export interface SecurityAuditEvent {
  audit_id: string
  event: string
  actor_id: string
  actor_role?: string | null
  session_id?: string | null
  target_user_id?: string | null
  outcome?: string | null
  reason?: string | null
  details: Record<string, unknown>
  timestamp: string
}

export interface SecurityAuditResponse {
  items: SecurityAuditEvent[]
  total: number
  offset: number
  limit: number
}

export class ApiRequestError extends Error {
  status: number
  code?: string
  details?: unknown
  requestId?: string

  constructor(message: string, status: number, code?: string, details?: unknown, requestId?: string) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

const RECENT_SESSIONS_KEY = 'briefready:clarification-sessions:v1'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase()
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method)
  const demoRole = activeDemoRole()

  const send = async (forceCsrfRefresh: boolean): Promise<Response> => {
    const csrf = isMutation
      ? await (forceCsrfRefresh ? refreshCsrfHeaders(demoRole) : csrfHeaders(demoRole))
      : {}
    try {
      return await fetch(`${API_BASE_URL}/api/v1${path}`, {
        ...init,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...demoSessionHeaders(demoRole), ...csrf, ...init?.headers },
      })
    } catch {
      throw new ApiRequestError('Could not connect to BriefReady. Try again in a moment.', 0, 'CONNECTION_ERROR')
    }
  }

  let response = await send(false)

  if (!response.ok && response.status === 403 && isMutation) {
    const cloned = response.clone()
    const peekBody = await cloned.json().catch(() => ({}))
    const peekDetail = String(peekBody?.error?.message ?? peekBody?.detail ?? '')
    if (/csrf/i.test(peekDetail)) {
      response = await send(true)
    }
  }

  if (!response.ok) {
    let message = `Request failed (${response.status}). Please try again.`
    let code: string | undefined
    let details: unknown
    let requestId = response.headers.get('x-request-id') ?? undefined
    try {
      const body = await response.json()
      const detail = body?.error?.message ?? body?.detail
      code = typeof body?.error?.code === 'string' ? body.error.code : undefined
      details = body?.error?.details
      requestId = body?.error?.request_id ?? requestId
      if (typeof detail === 'string') {
        message = detail
      } else if (Array.isArray(detail) && detail.length > 0) {
        const firstMsg = detail.find((entry) => typeof entry?.msg === 'string')?.msg
        if (firstMsg) message = firstMsg
      }
    } catch {
      // Keep the safe status-based message when the server did not return JSON.
    }
    if (response.status === 401 || (response.status === 403 && message === 'This operation is not permitted for your role')) {
      requestSessionRecheck(demoRole)
    }
    throw new ApiRequestError(message, response.status, code, details, requestId)
  }

  return response.json() as Promise<T>
}

export interface StructuredProjectInputs {
  objectives?: string | null
  expected_functionalities?: string | null
  target_audience?: string | null
  business_requirements?: string | null
  additional_instructions?: string | null
}

export interface WebsiteReferenceSummary {
  url: string
  title?: string | null
  typography: string[]
  color_palette: string[]
  navigation_items: string[]
  layout_patterns: string[]
  visual_direction?: string | null
  fetched_at?: string | null
}

export interface ProjectInputFileResponse {
  file_id: string
  owner_id: string
  filename: string
  content_type: string
  category: 'document' | 'image' | 'audio'
  size_bytes: number
  extracted_text?: string | null
  extraction_status: 'extracted' | 'transcribed' | 'analyzed' | 'stored_only'
  extraction_note?: string | null
  download_url: string
  created_at: string
}

export function createClarificationSession(
  projectDescription: string,
  options?: {
    structured_inputs?: StructuredProjectInputs | null
    voice_transcript?: string | null
    website_references?: WebsiteReferenceSummary[]
    attachment_file_ids?: string[]
  },
): Promise<ClarificationSession> {
  return request<ClarificationSession>('/clarification-sessions', {
    method: 'POST',
    body: JSON.stringify({
      project_description: projectDescription,
      ...(options?.structured_inputs ? { structured_inputs: options.structured_inputs } : {}),
      ...(options?.voice_transcript ? { voice_transcript: options.voice_transcript } : {}),
      ...(options?.website_references?.length ? { website_references: options.website_references } : {}),
      ...(options?.attachment_file_ids?.length ? { attachment_file_ids: options.attachment_file_ids } : {}),
    }),
  })
}

export function uploadProjectInputFile(input: {
  filename: string
  content_type: string
  category: 'document' | 'image' | 'audio'
  data_base64: string
}): Promise<ProjectInputFileResponse> {
  return request<ProjectInputFileResponse>('/project-inputs/upload', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function analyzeWebsiteReference(url: string): Promise<WebsiteReferenceSummary> {
  return request<WebsiteReferenceSummary>('/project-inputs/analyze-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  })
}

export function listClarificationSessions(options: {
  offset?: number
  limit?: number
  status?: 'in_progress' | 'complete'
  scope?: 'all' | 'legacy' | 'owned'
} = {}): Promise<ProjectListResponse> {
  const params = new URLSearchParams()
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.status) params.set('status', options.status)
  if (options.scope) params.set('scope', options.scope)
  const query = params.size ? `?${params.toString()}` : ''
  return request<ProjectListResponse>(`/clarification-sessions${query}`)
}

export function listFreelancers(options: {
  offset?: number; limit?: number; search?: string; domain?: string; skills?: string
  technologies?: string; min_experience?: number; max_experience?: number
  min_rating?: number; provider_type?: FreelancerProviderType; sort_by?: FreelancerSort
} = {}): Promise<FreelancerDirectoryResponse> {
  const params = new URLSearchParams()
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.search && options.search.trim()) params.set('search', options.search.trim())
  if (options.domain?.trim()) params.set('domain', options.domain.trim())
  if (options.skills?.trim()) params.set('skills', options.skills.trim())
  if (options.technologies?.trim()) params.set('technologies', options.technologies.trim())
  if (options.min_experience !== undefined) params.set('min_experience', String(options.min_experience))
  if (options.max_experience !== undefined) params.set('max_experience', String(options.max_experience))
  if (options.min_rating !== undefined) params.set('min_rating', String(options.min_rating))
  if (options.provider_type) params.set('provider_type', options.provider_type)
  if (options.sort_by && options.sort_by !== 'name') params.set('sort_by', options.sort_by)
  const query = params.size ? `?${params.toString()}` : ''
  return request<FreelancerDirectoryResponse>(`/users/freelancers${query}`)
}

export interface ProjectRequirementHints {
  project_domain: string | null
  explicit_skills: string[]
  explicit_technologies: string[]
  suggested_skills: string[]
  suggested_technologies: string[]
  project_type: string | null
  complexity_indicators: string[]
  minimum_years_experience: number | null
}

export interface FreelancerRecommendationResult {
  freelancer: FreelancerOption
  reasons: string[]
}

export interface FreelancerRecommendationsResponse {
  requirements: ProjectRequirementHints
  extraction_method: 'gemini' | 'deterministic_fallback'
  recommendations: FreelancerRecommendationResult[]
}

export function getFreelancerRecommendations(projectDescription: string, signal?: AbortSignal): Promise<FreelancerRecommendationsResponse> {
  return request<FreelancerRecommendationsResponse>('/freelancers/recommendations', {
    method: 'POST',
    body: JSON.stringify({ project_description: projectDescription }),
    signal,
  })
}

export function getClarificationBrief(sessionId: string, signal?: AbortSignal): Promise<ClarificationGeneratedBrief> {
  return request<ClarificationGeneratedBrief>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/brief`,
    { signal },
  )
}

export function generateBriefTechnologySuggestions(sessionId: string): Promise<ClarificationGeneratedBrief> {
  return request<ClarificationGeneratedBrief>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/brief/technical-suggestions`,
    { method: 'POST' },
  )
}

export function getProjectAssignments(sessionId: string): Promise<ProjectAssignmentsResponse> {
  return request<ProjectAssignmentsResponse>(`/clarification-sessions/${encodeURIComponent(sessionId)}/assignments`)
}

export function updateProjectAssignments(sessionId: string, assignedFreelancerIds: string[]): Promise<{ message: string }> {
  return request<{ message: string }>(`/clarification-sessions/${encodeURIComponent(sessionId)}/assignments`, {
    method: 'PUT',
    body: JSON.stringify({ assigned_freelancer_ids: assignedFreelancerIds }),
  })
}

export function listAdminUsers(options: {
  offset?: number
  limit?: number
  search?: string
  role?: AdminUserRole
  status?: AdminUserStatus
} = {}): Promise<AdminUserDirectoryResponse> {
  const params = new URLSearchParams()
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.search && options.search.trim()) params.set('search', options.search.trim())
  if (options.role) params.set('role', options.role)
  if (options.status) params.set('status', options.status)
  const query = params.size ? `?${params.toString()}` : ''
  return request<AdminUserDirectoryResponse>(`/admin/users${query}`)
}

export function updateUserAccountStatus(
  userId: string,
  payload: { status: AdminUserStatus; reason?: string },
): Promise<AdminUserItem> {
  return request<AdminUserItem>(`/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function adoptLegacyProjectOwner(
  sessionId: string,
  payload: { owner_id: string; reason: string },
): Promise<SecurityAuditEvent> {
  return request<SecurityAuditEvent>(`/admin/projects/${encodeURIComponent(sessionId)}/owner`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function listSecurityAuditLogs(options: {
  offset?: number
  limit?: number
} = {}): Promise<SecurityAuditResponse> {
  const params = new URLSearchParams()
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  const query = params.size ? `?${params.toString()}` : ''
  return request<SecurityAuditResponse>(`/admin/audit-logs${query}`)
}

export function getClarificationSession(sessionId: string, signal?: AbortSignal): Promise<ClarificationSession> {
  return request<ClarificationSession>(`/clarification-sessions/${encodeURIComponent(sessionId)}`, { signal })
}

export function submitClarificationAnswer(
  sessionId: string,
  questionId: string,
  answer: string | null,
  skipped = false,
  selectedOptions?: string[],
  extras?: { recommendationAccepted?: boolean; additionalContext?: string | null },
): Promise<ClarificationSession> {
  const payload: Record<string, unknown> = { answer, skipped }
  if (!skipped && selectedOptions && selectedOptions.length > 0) {
    payload.selected_options = selectedOptions
  }
  if (extras?.recommendationAccepted) {
    payload.recommendation_accepted = true
  }
  if (extras?.additionalContext !== undefined && extras.additionalContext !== null) {
    payload.additional_context = extras.additionalContext
  }
  return request<ClarificationSession>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/answers/${encodeURIComponent(questionId)}`,
    { method: 'PUT', body: JSON.stringify(payload) },
  )
}

export function requestDecisionRecommendation(
  sessionId: string,
  questionId: string,
): Promise<DiscoveryRecommendationResponse> {
  return request<DiscoveryRecommendationResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/recommend`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export function getDiscoverySummary(sessionId: string): Promise<DiscoverySummaryResponse> {
  return request<DiscoverySummaryResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/discovery-summary`,
  )
}

export async function generateClarificationBrief(
  sessionId: string,
  allowUnresolved = false,
): Promise<ClarificationGeneratedBrief> {
  const suffix = allowUnresolved ? '?allow_unresolved=true' : ''
  try {
    return await request<ClarificationGeneratedBrief>(
      `/clarification-sessions/${encodeURIComponent(sessionId)}/generate-brief${suffix}`,
      { method: 'POST' },
    )
  } catch (cause) {
    if (!(cause instanceof ApiRequestError) || ![0, 409, 502, 503, 504].includes(cause.status)) throw cause

    // The server might have saved the brief before the connection closed.
    // Check for it without repeating the generation request.
    try {
      return await getClarificationBrief(sessionId)
    } catch {
      throw cause
    }
  }
}

export function updateBriefApprovals(
  sessionId: string,
  sectionApprovals: Record<string, BriefApprovalState>,
  note?: string,
): Promise<ClarificationGeneratedBrief> {
  const body: Record<string, unknown> = { section_approvals: sectionApprovals }
  if (note && note.trim()) body.note = note.trim()
  return request<ClarificationGeneratedBrief>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/brief/approvals`,
    { method: 'PATCH', body: JSON.stringify(body) },
  )
}

export function getRequirementsContract(sessionId: string): Promise<RequirementsOutputContract> {
  return request<RequirementsOutputContract>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/requirements-contract`,
  )
}

export function updateClarificationBrief(
  sessionId: string,
  changes: ClarificationBriefEdits,
): Promise<ClarificationGeneratedBrief> {
  return request<ClarificationGeneratedBrief>(
    '/clarification-sessions/' + encodeURIComponent(sessionId) + '/brief',
    { method: 'PUT', body: JSON.stringify(changes) },
  )
}

export function explainClarificationTerm(
  sessionId: string,
  term: string,
  context: { questionId?: string; requirementId?: string },
): Promise<PlainLanguageExplanation> {
  return request<PlainLanguageExplanation>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/explain`,
    {
      method: 'POST',
      body: JSON.stringify({
        term,
        question_id: context.questionId,
        requirement_id: context.requirementId,
      }),
    },
  )
}

export async function getImplementationPlan(sessionId: string): Promise<ImplementationPlan | null> {
  try {
    return await request<ImplementationPlan>(
      `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan`,
    )
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 404) return null
    throw cause
  }
}

export function generateImplementationPlan(sessionId: string): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export function requestImplementationPlanAdjustment(
  sessionId: string,
  payload: ImplementationPlanFeedbackPayload,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/adjustments`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function approveImplementationPlan(
  sessionId: string,
  payload: ImplementationPlanApprovalPayload,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/approvals`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function updateImplementationPlanDraft(
  sessionId: string,
  payload: ImplementationPlanDraftUpdatePayload,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/draft`,
    { method: 'PUT', body: JSON.stringify(payload) },
  )
}

export function listImplementationPlanVersions(sessionId: string): Promise<ImplementationPlan[]> {
  return request<ImplementationPlan[]>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/versions`,
  )
}

export function addTimelinePhaseComment(
  sessionId: string,
  payload: TimelinePhaseCommentPayload,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/comments`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function completeImplementationPhase(
  sessionId: string,
  phaseId: string,
  expectedVersion: number,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/phases/${encodeURIComponent(phaseId)}/completion`,
    { method: 'POST', body: JSON.stringify({ expected_version: expectedVersion }) },
  )
}

export function startImplementationPhase(
  sessionId: string,
  phaseId: string,
  expectedVersion: number,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/phases/${encodeURIComponent(phaseId)}/start`,
    { method: 'POST', body: JSON.stringify({ expected_version: expectedVersion }) },
  )
}

export function submitPhaseForReview(
  sessionId: string,
  phaseId: string,
  expectedVersion: number,
  note?: string,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/phases/${encodeURIComponent(phaseId)}/submit-review`,
    { method: 'POST', body: JSON.stringify({ expected_version: expectedVersion, note: note?.trim() || null }) },
  )
}

export function approvePhaseDeliverables(
  sessionId: string,
  phaseId: string,
  expectedVersion: number,
  note?: string,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/phases/${encodeURIComponent(phaseId)}/client-approve`,
    { method: 'POST', body: JSON.stringify({ expected_version: expectedVersion, note: note?.trim() || null }) },
  )
}

export function requestPhaseRevision(
  sessionId: string,
  phaseId: string,
  expectedVersion: number,
  reason: string,
): Promise<ImplementationPlan> {
  return request<ImplementationPlan>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/phases/${encodeURIComponent(phaseId)}/request-revision`,
    { method: 'POST', body: JSON.stringify({ expected_version: expectedVersion, reason: reason.trim() }) },
  )
}

export function getImplementationPlanReview(sessionId: string): Promise<ProjectReview | null> {
  return request<ProjectReview | null>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/review`,
    { cache: 'no-store' },
  )
}

export function submitImplementationPlanReview(
  sessionId: string,
  payload: ProjectReviewPayload,
): Promise<ProjectReview> {
  return request<ProjectReview>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/implementation-plan/review`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export async function getSessionFeasibility(sessionId: string, signal?: AbortSignal): Promise<FeasibilityReport | null> {
  try {
    return await request<FeasibilityReport>(
      `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`,
      { cache: 'no-store', signal },
    )
  } catch (cause) {
    if (cause instanceof ApiRequestError && cause.status === 404) {
      return null
    }
    throw cause
  }
}

export function assessSessionFeasibility(
  sessionId: string,
  payload: FeasibilityRequestPayload = {},
): Promise<FeasibilityReport> {
  const body: FeasibilityRequestPayload = {
    force_refresh: payload.force_refresh ?? false,
  }
  if (typeof payload.stated_budget === 'string' && payload.stated_budget.trim()) {
    body.stated_budget = payload.stated_budget.trim()
  }
  if (typeof payload.stated_deadline === 'string' && payload.stated_deadline.trim()) {
    body.stated_deadline = payload.stated_deadline.trim()
  }
  if (typeof payload.hourly_rate_override === 'number' && Number.isFinite(payload.hourly_rate_override)) {
    body.hourly_rate_override = payload.hourly_rate_override
    body.hourly_rate_currency = payload.hourly_rate_currency ?? 'USD'
  }
  if (payload.rate_config && typeof payload.rate_config === 'object') {
    body.rate_config = payload.rate_config
  }
  return request<FeasibilityReport>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export function reassessSessionFeasibility(
  sessionId: string,
  payload: Omit<FeasibilityRequestPayload, 'force_refresh'> = {},
): Promise<FeasibilityReport> {
  return assessSessionFeasibility(sessionId, { ...payload, force_refresh: true })
}

export function getSessionFeasibilityHistory(sessionId: string): Promise<FeasibilityReport[]> {
  return request<FeasibilityReport[]>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility/history`,
    { cache: 'no-store' },
  )
}

export function getSessionCostProposal(sessionId: string): Promise<ProjectCostProposal | null> {
  return request<ProjectCostProposal | null>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/cost-proposal`,
    { cache: 'no-store' },
  )
}

export function generateSessionCostProposalDraft(
  sessionId: string,
  payload: ProjectCostProposalDraftPayload,
): Promise<ProjectCostProposalDraft> {
  return request<ProjectCostProposalDraft>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/cost-proposal/draft`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function submitSessionCostProposal(
  sessionId: string,
  payload: ProjectCostProposalCreatePayload,
): Promise<ProjectCostProposal> {
  return request<ProjectCostProposal>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/cost-proposal`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function decideSessionCostProposal(
  sessionId: string,
  proposalId: string,
  payload: { version: number; decision: 'approved' | 'rejected'; note?: string },
): Promise<ProjectCostProposal> {
  return request<ProjectCostProposal>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/cost-proposal/${encodeURIComponent(proposalId)}/decision`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  )
}

export function updateSessionFeasibilityApprovals(
  sessionId: string,
  payload: FeasibilityApprovalUpdatePayload,
): Promise<FeasibilityReport> {
  return request<FeasibilityReport>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility/approvals`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export function requestSessionFeasibilityRevision(
  sessionId: string,
  payload: FeasibilityRevisionCreatePayload,
): Promise<FeasibilityReport> {
  return request<FeasibilityReport>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility/revisions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function resolveSessionFeasibilityRevision(
  sessionId: string,
  revisionId: string,
  payload: FeasibilityRevisionResolvePayload,
): Promise<FeasibilityReport> {
  return request<FeasibilityReport>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/feasibility/revisions/${encodeURIComponent(revisionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}

export function getRecentClarificationSessions(): RecentClarificationSession[] {
  if (typeof window === 'undefined') return []
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RECENT_SESSIONS_KEY) || '[]')
    if (!Array.isArray(stored)) return []
    return stored.filter(
      (item): item is RecentClarificationSession =>
        typeof item?.sessionId === 'string' && typeof item?.projectDescription === 'string',
    )
  } catch {
    return []
  }
}

export function rememberClarificationSession(session: ClarificationSession): void {
  if (typeof window === 'undefined') return
  const recent = getRecentClarificationSessions().filter((item) => item.sessionId !== session.session_id)
  recent.unshift({ sessionId: session.session_id, projectDescription: session.original_request })
  try {
    window.localStorage.setItem(RECENT_SESSIONS_KEY, JSON.stringify(recent.slice(0, 10)))
  } catch {
    // The URL still allows reopening the session if browser storage is unavailable.
  }
}

export function forgetClarificationSession(sessionId: string): void {
  if (typeof window === 'undefined') return
  try {
    const recent = getRecentClarificationSessions().filter((item) => item.sessionId !== sessionId)
    window.localStorage.setItem(RECENT_SESSIONS_KEY, JSON.stringify(recent.slice(0, 10)))
  } catch {
    // Ignore storage errors cleanly.
  }
  try {
    window.sessionStorage.removeItem(`briefready:clarification-quiz-continued:${sessionId}`)
  } catch {
    // Ignore storage errors cleanly.
  }
}

export type AvailabilityStatus = 'ACTIVE' | 'INACTIVE'

export interface PortfolioProject {
  title: string
  description: string
  domain: string
  technologies: string[]
  project_url: string | null
  role_and_contribution: string
}

export interface FreelancerProfile extends FreelancerMarketplaceDetails {
  user_id: string
  full_name: string
  photo_url: string | null
  headline: string
  about_me: string
  location: string | null
  primary_domains: string[]
  secondary_domains: string[]
  skills: string[]
  technologies_and_tools: string[]
  years_of_experience: number | null
  preferred_project_types: string[]
  portfolio: PortfolioProject[]
  availability_status: AvailabilityStatus
  availability_updated_at: string | null
  preferred_budget_range: string | null
  preferred_project_duration: string | null
  weekly_capacity: string | null
  // Rate card fields
  preferred_currency: string
  hourly_rate: number | null
  ui_ux_hourly_rate: number | null
  frontend_hourly_rate: number | null
  backend_hourly_rate: number | null
  database_hourly_rate: number | null
  security_hourly_rate: number | null
  ai_hourly_rate: number | null
  integration_hourly_rate: number | null
  infra_hourly_rate: number | null
  qa_devops_hourly_rate: number | null
  maintenance_monthly_rate: number | null
  rate_card_configured: boolean
  profile_completed: boolean
  completion_percentage: number
  missing_required_fields: string[]
  created_at: string | null
  updated_at: string | null
}

export interface FreelancerProfileUpdateInput {
  team?: FreelancerTeam | null
  photo_url: string | null
  headline: string
  about_me: string
  location: string | null
  primary_domains: string[]
  secondary_domains: string[]
  skills: string[]
  technologies_and_tools: string[]
  years_of_experience: number | null
  preferred_project_types: string[]
  portfolio: PortfolioProject[]
  availability_status: AvailabilityStatus
  preferred_budget_range: string | null
  preferred_project_duration: string | null
  weekly_capacity: string | null
  // Rate card fields
  preferred_currency?: string
  hourly_rate?: number | null
  ui_ux_hourly_rate?: number | null
  frontend_hourly_rate?: number | null
  backend_hourly_rate?: number | null
  database_hourly_rate?: number | null
  security_hourly_rate?: number | null
  ai_hourly_rate?: number | null
  integration_hourly_rate?: number | null
  infra_hourly_rate?: number | null
  qa_devops_hourly_rate?: number | null
  maintenance_monthly_rate?: number | null
}

export interface ClientProfile {
  user_id: string
  full_name: string
  photo_url: string | null
  headline: string
  about: string
  organization_name: string | null
  industry: string | null
  location: string | null
  website: string | null
  preferred_project_categories: string[]
  profile_completed: boolean
  completion_percentage: number
  missing_required_fields: string[]
  created_at: string | null
  updated_at: string | null
}

export interface ClientProfileUpdateInput {
  photo_url: string | null
  headline: string
  about: string
  organization_name: string | null
  industry: string | null
  location: string | null
  website: string | null
  preferred_project_categories: string[]
}

export interface MyProfileResponse {
  role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  full_name: string
  freelancer_profile: FreelancerProfile | null
  client_profile: ClientProfile | null
}

export interface AvailabilityStatusResponse {
  freelancer_id: string
  availability_status: AvailabilityStatus
  availability_updated_at: string | null
}

export function getMyProfile(): Promise<MyProfileResponse> {
  return request<MyProfileResponse>('/profiles/me')
}

export function updateMyFreelancerProfile(input: FreelancerProfileUpdateInput): Promise<MyProfileResponse> {
  return request<MyProfileResponse>('/profiles/me', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function updateMyClientProfile(input: ClientProfileUpdateInput): Promise<MyProfileResponse> {
  return request<MyProfileResponse>('/profiles/me', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function updateMyFreelancerAvailability(
  availabilityStatus: AvailabilityStatus,
): Promise<AvailabilityStatusResponse> {
  return request<AvailabilityStatusResponse>('/freelancers/me/availability', {
    method: 'PATCH',
    body: JSON.stringify({ availability_status: availabilityStatus }),
  })
}

export function getFreelancerPublicProfile(freelancerId: string): Promise<FreelancerProfile> {
  return request<FreelancerProfile>(`/freelancers/${encodeURIComponent(freelancerId)}/profile`)
}

export function getClientPublicProfile(clientId: string): Promise<ClientProfile> {
  return request<ClientProfile>(`/clients/${encodeURIComponent(clientId)}/profile`)
}

export function getSessionClientProfile(sessionId: string): Promise<ClientProfile> {
  return request<ClientProfile>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/client-profile`,
  )
}

export type NotificationType =
  // Legacy invitation events remain readable for existing notification history.
  | 'INVITATION_RECEIVED'
  | 'INVITATION_ACCEPTED'
  | 'INVITATION_DECLINED'
  | 'INVITATION_CANCELLED'
  | 'PROJECT_ASSIGNED'
  | 'PROJECT_ASSIGNMENT_REVOKED'
  | 'REQUIREMENTS_PHASE_COMPLETED'
  | 'PROJECT_BRIEF_READY'
  | 'PROJECT_BRIEF_UPDATED'
  | 'PROJECT_BRIEF_APPROVED'
  | 'FEASIBILITY_REPORT_READY'
  | 'FEASIBILITY_PLAN_APPROVAL_UPDATED'
  | 'IMPLEMENTATION_PLAN_READY_FOR_REVIEW'
  | 'IMPLEMENTATION_PLAN_ADJUSTMENT_REQUESTED'
  | 'IMPLEMENTATION_PLAN_READY_FOR_CLIENT'
  | 'IMPLEMENTATION_PLAN_APPROVED'
  | 'PROJECT_COST_PROPOSAL_SUBMITTED'
  | 'PROJECT_COST_PROPOSAL_DECIDED'
  | 'PROJECT_PROPOSAL_RECEIVED'
  | 'PROJECT_REQUEST_OFFER_RECEIVED'
  | 'PROJECT_TERMS_AGREED'
  | 'PROJECT_COUNTER_OFFER_REJECTED'
  | 'PROJECT_REQUEST_REJECTED'
  | 'PROJECT_REQUEST_WITHDRAWN'
  | 'PROJECT_REQUEST_NEGOTIATION'
  | 'PROJECT_MEETING_PROPOSED'
  | 'PROJECT_MEETING_SCHEDULED'
  | 'PROJECT_MEETING_RESCHEDULED'
  | 'PROJECT_MEETING_CANCELLED'
  | 'AGREEMENT_DRAFT_CREATED'
  | 'AGREEMENT_READY_FOR_SIGNATURE'
  | 'AGREEMENT_EXECUTED'

export interface AppNotification {
  id: string
  recipient_id: string
  type: NotificationType
  title: string
  message: string
  related_session_id: string | null
  link: string | null
  is_read: boolean
  created_at: string
  read_at: string | null
}

export interface NotificationListResponse {
  items: AppNotification[]
  total: number
  unread_count: number
  offset: number
  limit: number
}

export function listNotifications(
  params: { unreadOnly?: boolean; offset?: number; limit?: number } = {},
): Promise<NotificationListResponse> {
  const query = new URLSearchParams()
  query.set('offset', String(params.offset ?? 0))
  query.set('limit', String(params.limit ?? 20))
  if (params.unreadOnly) query.set('unread_only', 'true')
  return request<NotificationListResponse>(`/notifications?${query.toString()}`)
}

export function markNotificationRead(notificationId: string): Promise<AppNotification> {
  return request<AppNotification>(`/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
    body: JSON.stringify({}),
  })
}

export function markAllNotificationsRead(): Promise<{ message: string }> {
  return request<{ message: string }>('/notifications/read-all', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export interface ProjectChatParticipant {
  id: string
  full_name: string
  role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
}

export interface ProjectChatMessage {
  id: string
  session_id: string
  sender_id: string
  sender_name: string
  sender_role: string
  content: string
  created_at: string
  is_read: boolean
}

export interface ProjectChatThreadSummary {
  session_id: string
  project_title: string
  client: ProjectChatParticipant | null
  assigned_freelancers: ProjectChatParticipant[]
  last_message: ProjectChatMessage | null
  unread_count: number
  updated_at: string
}

export interface ProjectChatThreadListResponse {
  items: ProjectChatThreadSummary[]
  total_unread: number
}

export interface ProjectChatMessageListResponse {
  session_id: string
  project_title: string
  participants: ProjectChatParticipant[]
  items: ProjectChatMessage[]
  unread_count: number
}

export function listProjectChatThreads(): Promise<ProjectChatThreadListResponse> {
  return request<ProjectChatThreadListResponse>('/chats')
}

export function listProjectChatMessages(
  sessionId: string,
  limit = 100,
): Promise<ProjectChatMessageListResponse> {
  return request<ProjectChatMessageListResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/messages?limit=${encodeURIComponent(String(limit))}`,
  )
}

export function sendProjectChatMessage(
  sessionId: string,
  content: string,
): Promise<ProjectChatMessage> {
  return request<ProjectChatMessage>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ content }),
    },
  )
}

export function markProjectChatMessagesRead(sessionId: string): Promise<{ message: string }> {
  return request<{ message: string }>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/messages/read`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  )
}

export type AgreementStatus =
  | 'PENDING'
  | 'ACCEPTED_BY_CLIENT'
  | 'ACCEPTED_BY_FREELANCER'
  | 'FULLY_EXECUTED'

export type AgreementPricingMethod = 'FIXED_PRICE' | 'HOURLY' | 'DAILY'
export type AgreementProjectType = 'WEBSITE' | 'SOFTWARE' | 'DESIGN' | 'OTHER'

export interface ProjectAgreementQuotation {
  total_fee: string
  pricing_method: AgreementPricingMethod
  advance_payment: string
  milestone_payments: string
  final_payment: string
  estimated_duration: string
  revisions_included: number
  additional_hourly_rate: string
  applicable_taxes: string
  quotation_validity_days: number
  included_expenses: string
  excluded_expenses: string
  payment_method: string
  payment_beneficiary: string
  cancellation_amount: string
}

export interface ProjectAgreementMilestone {
  code: string
  trigger: string
  fee: string
  due_date: string
}

export interface ProjectAgreementScheduleA {
  project_title: string
  project_description: string
  client_requirements: string
  deliverables: string
  tech_stack: string
  exclusions: string
  start_date: string
  estimated_completion: string
  warranty_days: number
  maintenance_included: boolean
  client_dependencies: string
}

export interface ProjectAgreementScheduleC {
  identified_work: string
  rights_assigned: string
  territory: string
  duration: string
  consideration: string
  effective_date: string
  excluded_background_materials: string
  third_party_materials: string
}

export interface ProjectAgreementAcceptanceRecord {
  party_role: 'CLIENT' | 'FREELANCER'
  user_id: string
  full_name: string
  signature_name: string
  accepted_at: string
}

export interface ProjectAgreementAmendmentEntry {
  version: number
  amended_by_id: string
  amended_by_name: string
  reason: string
  amended_at: string
}

export type WorkflowAgreementState =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'REVISION_REQUESTED'
  | 'READY_TO_SIGN'
  | 'PARTIALLY_SIGNED'
  | 'EXECUTED'

export interface AgreementRevisionRequestDetail {
  revision_request_id: string
  section: string
  description: string
  requested_correction: string
  requested_by_id: string
  requested_by_name: string
  requested_by_role: string
  status: 'OPEN' | 'RESOLVED'
  created_at: string
}

export interface AgreementVersionDetail {
  agreement_id: string
  version: number
  workflow_state: WorkflowAgreementState
  document_hash: string
  created_at: string
  frozen_at?: string | null
  executed_at?: string | null
}

export interface AgreementSignatureDetail {
  signature_id: string
  agreement_id: string
  agreement_version: number
  signer_id: string
  signer_role: 'CLIENT' | 'FREELANCER'
  signer_name: string
  signature_provider: string
  provider_transaction_id: string
  document_hash: string
  verification_status: string
  evidence_ref: string
  signed_at: string
}

export interface FormalAmendmentDetail {
  amendment_id: string
  original_agreement_id: string
  amendment_version: number
  request_id?: string | null
  proposed_changes: string
  affected_sections: string[]
  cost_impact?: string | null
  timeline_impact?: string | null
  status: 'PENDING_SIGNATURES' | 'EXECUTED'
  document_hash: string
  client_signed_at?: string | null
  freelancer_signed_at?: string | null
  executed_at?: string | null
  created_at: string
}

export interface ExecutionStatusResponse {
  session_id: string
  execution_locked: boolean
  activation_status: 'NOT_ACTIVATED' | 'ACTIVE'
  agreement_id?: string | null
  agreement_version?: number | null
  request_id?: string | null
  assigned_freelancer_ids: string[]
  activated_at?: string | null
}

export interface ProjectAgreementResponse {
  agreement_id: string
  session_id: string
  request_id?: string | null
  agreed_offer_id?: string | null
  version: number
  status: AgreementStatus
  workflow_state?: WorkflowAgreementState
  template_id?: string
  template_version?: string
  document_hash?: string | null
  frozen_at?: string | null
  locked_at?: string | null
  execution_locked?: boolean
  client_reviewed_at?: string | null
  freelancer_reviewed_at?: string | null
  revision_requests?: AgreementRevisionRequestDetail[]
  amendment_history?: ProjectAgreementAmendmentEntry[]
  project_type: AgreementProjectType
  city_state: string
  client_name: string
  freelancer_names: string[]
  has_assigned_freelancer: boolean
  quotation: ProjectAgreementQuotation
  schedule_a: ProjectAgreementScheduleA
  milestones: ProjectAgreementMilestone[]
  schedule_c: ProjectAgreementScheduleC
  client_acceptance: ProjectAgreementAcceptanceRecord | null
  freelancer_acceptance: ProjectAgreementAcceptanceRecord | null
  updated_at: string
}

export interface ProjectAgreementUpdateInput {
  project_type: AgreementProjectType
  city_state: string
  quotation: ProjectAgreementQuotation
  schedule_a: ProjectAgreementScheduleA
  milestones: ProjectAgreementMilestone[]
  schedule_c: ProjectAgreementScheduleC
}

export function getProjectAgreement(sessionId: string): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/agreement`,
  )
}

export function updateProjectAgreement(
  sessionId: string,
  input: ProjectAgreementUpdateInput,
): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/agreement`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  )
}

export function acceptProjectAgreement(
  sessionId: string,
  signatureName: string,
): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/agreement/accept`,
    {
      method: 'POST',
      body: JSON.stringify({ signature_name: signatureName, declared_accepted: true }),
    },
  )
}

export function amendProjectAgreement(
  sessionId: string,
  reason: string,
  agreement: ProjectAgreementUpdateInput,
): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/agreement/amendment`,
    {
      method: 'POST',
      body: JSON.stringify({ reason, agreement }),
    },
  )
}

export function generateRequestAgreement(requestId: string): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/agreement`,
    { method: 'POST' },
  )
}

export function getAgreementById(agreementId: string): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(`/agreements/${encodeURIComponent(agreementId)}`)
}

export function listAgreementVersions(agreementId: string): Promise<AgreementVersionDetail[]> {
  return request<AgreementVersionDetail[]>(`/agreements/${encodeURIComponent(agreementId)}/versions`)
}

export function markAgreementReviewed(agreementId: string): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(`/agreements/${encodeURIComponent(agreementId)}/review`, {
    method: 'POST',
  })
}

export function requestAgreementRevision(
  agreementId: string,
  input: { section: string; description: string; requested_correction: string },
): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(`/agreements/${encodeURIComponent(agreementId)}/revision-requests`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function freezeAgreementForSigning(agreementId: string): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(`/agreements/${encodeURIComponent(agreementId)}/freeze`, {
    method: 'POST',
  })
}

export function initiateAgreementSigning(
  agreementId: string,
  signatureName: string,
  expectedVersion: number,
  idempotencyKey?: string,
): Promise<ProjectAgreementResponse> {
  return request<ProjectAgreementResponse>(`/agreements/${encodeURIComponent(agreementId)}/signing-session`, {
    method: 'POST',
    body: JSON.stringify({
      signature_name: signatureName,
      declared_accepted: true,
      expected_version: expectedVersion,
      idempotency_key: idempotencyKey || undefined,
    }),
  })
}

export function listAgreementSignatures(agreementId: string): Promise<AgreementSignatureDetail[]> {
  return request<AgreementSignatureDetail[]>(`/agreements/${encodeURIComponent(agreementId)}/signatures`)
}

export function activateProjectFromAgreement(agreementId: string): Promise<ExecutionStatusResponse> {
  return request<ExecutionStatusResponse>(`/agreements/${encodeURIComponent(agreementId)}/activate-project`, {
    method: 'POST',
  })
}

export function getSessionExecutionStatus(sessionId: string): Promise<ExecutionStatusResponse> {
  return request<ExecutionStatusResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/execution-status`,
  )
}

export function createFormalAmendment(
  agreementId: string,
  input: { proposed_changes: string; affected_sections: string[]; cost_impact?: string | null; timeline_impact?: string | null },
): Promise<FormalAmendmentDetail> {
  return request<FormalAmendmentDetail>(`/agreements/${encodeURIComponent(agreementId)}/amendments`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function listFormalAmendments(agreementId: string): Promise<FormalAmendmentDetail[]> {
  return request<FormalAmendmentDetail[]>(`/agreements/${encodeURIComponent(agreementId)}/amendments`)
}

export function signFormalAmendment(amendmentId: string): Promise<FormalAmendmentDetail> {
  return request<FormalAmendmentDetail>(`/amendments/${encodeURIComponent(amendmentId)}/signing-session`, {
    method: 'POST',
  })
}

export interface MeetingSignal {
  signal_id: string
  sender_id: string
  signal_type: 'offer' | 'answer' | 'ice-candidate'
  payload: string
  created_at: string
}

export interface ProjectRequestMeeting {
  meeting_id: string
  request_id: string
  session_id: string
  organizer_id: string
  participant_ids: string[]
  title: string
  scheduled_start: string
  duration_minutes: number
  timezone: string
  agenda?: string | null
  status: 'PROPOSED' | 'SCHEDULED' | 'DECLINED' | 'RESCHEDULED' | 'CANCELLED' | 'COMPLETED'
  room_token: string
  e2ee_protocol: string
  server_media_access: boolean
  recording_enabled: boolean
  ai_analysis_enabled: boolean
  signals: MeetingSignal[]
  created_at: string
}

export function listRequestMeetings(
  requestId: string,
): Promise<{ request_id: string; items: ProjectRequestMeeting[] }> {
  return request<{ request_id: string; items: ProjectRequestMeeting[] }>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings`,
  )
}

export function scheduleRequestMeeting(
  requestId: string,
  input: { title: string; scheduled_start: string; duration_minutes: number; timezone?: string; agenda?: string | null },
): Promise<ProjectRequestMeeting> {
  return request<ProjectRequestMeeting>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export function acceptRequestMeeting(requestId: string, meetingId: string): Promise<ProjectRequestMeeting> {
  return request<ProjectRequestMeeting>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings/${encodeURIComponent(meetingId)}/accept`,
    { method: 'POST' },
  )
}

export function declineRequestMeeting(requestId: string, meetingId: string): Promise<ProjectRequestMeeting> {
  return request<ProjectRequestMeeting>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings/${encodeURIComponent(meetingId)}/decline`,
    { method: 'POST' },
  )
}

export function cancelRequestMeeting(
  requestId: string,
  meetingId: string,
): Promise<ProjectRequestMeeting> {
  return request<ProjectRequestMeeting>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings/${encodeURIComponent(meetingId)}/cancel`,
    { method: 'POST' },
  )
}

export function relayMeetingSignal(
  requestId: string,
  meetingId: string,
  signal_type: 'offer' | 'answer' | 'ice-candidate',
  payload: string,
): Promise<ProjectRequestMeeting> {
  return request<ProjectRequestMeeting>(
    `/project-requests/${encodeURIComponent(requestId)}/meetings/${encodeURIComponent(meetingId)}/signal`,
    {
      method: 'POST',
      body: JSON.stringify({ signal_type, payload }),
    },
  )
}

export type ProjectRequestStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'NEGOTIATING'
  | 'COUNTER_LIMIT_REACHED'
  | 'READY_FOR_AGREEMENT'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'WITHDRAWN_BY_CLIENT'
  | 'FREELANCER_CHANGED'
  | 'EXPIRED'

export type ProposalWorkflowStep =
  | 'proposal_details'
  | 'review_proposal'
  | 'freelancer_response'
  | 'negotiation'
  | 'final_terms'
  | 'agreement'
  | 'summary'

export type ProposalSectionStep =
  | 'scope'
  | 'budget'
  | 'timeline'
  | 'conditions'
  | 'review'

export type OfferDecisionStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'SUPERSEDED'

export interface WorkProposalConditions {
  payment_type: 'FIXED' | 'MILESTONE' | 'HOURLY' | 'RETAINER'
  advance_terms?: string | null
  remaining_payment_conditions?: string | null
  additional_expenses?: string | null
  proposed_start_date?: string | null
  delivery_expectations?: string | null
  revision_rounds?: number | null
  communication_expectations?: string | null
  meeting_expectations?: string | null
  availability_expectations?: string | null
  support_maintenance_conditions?: string | null
  required_integrations?: string | null
  ip_expectations?: string | null
  confidentiality_expectations?: string | null
  other_conditions?: string | null
}

export interface RequestBudgetInput {
  amount: number
  currency: string
}

export interface RequestTimelineInput {
  duration?: number | null
  unit: 'days' | 'weeks' | 'months'
  target_date?: string | null
}

export interface RequestMilestoneSuggestion {
  title: string
  duration_days?: number | null
  amount?: number | null
  deliverables?: string | null
}

export interface ProjectRequestOffer {
  offer_id: string
  request_id: string
  version: number
  sender_id: string
  sender_name: string
  sender_role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  proposed_budget: number
  currency: string
  proposed_duration: number
  proposed_duration_unit: 'days' | 'weeks' | 'months'
  proposed_completion_date?: string | null
  milestones: RequestMilestoneSuggestion[]
  scope_adjustments?: string | null
  assumptions?: string | null
  exclusions?: string | null
  conditions?: WorkProposalConditions | null
  message: string
  decision_status: OfferDecisionStatus
  decision_by_id?: string | null
  decision_note?: string | null
  decision_at?: string | null
  created_at: string
}

export interface ProjectRequestMessage {
  id: string
  request_id: string
  session_id: string
  sender_id: string
  sender_name: string
  sender_role: 'CLIENT' | 'FREELANCER' | 'ADMIN'
  content: string
  created_at: string
  read_by_user_ids: string[]
}

export interface ProjectRequestFeasibilitySnapshot {
  report_id?: string | null
  overall_verdict?: string | null
  technical_feasibility?: string | null
  budget_estimate?: string | null
  budget_currency?: string | null
  estimated_duration?: string | null
  estimated_hours?: string | null
  risks: string[]
  recommendations: string[]
  dependencies: string[]
  timeline_milestones: string[]
  evidence: string[]
  is_current: boolean
  full_report?: Record<string, unknown> | null
}

export interface ProjectRequestScopeSnapshot {
  confirmed_requirements: Array<Record<string, unknown>>
  unclear_requirements: Array<Record<string, unknown>>
  missing_requirements: Array<Record<string, unknown>>
  deliverables: string[]
  acceptance_criteria: string[]
  technical_stack: string[]
  scope_exclusions: string[]
  dependencies: string[]
}

export interface ProjectRequestClientPreview {
  user_id: string
  full_name: string
  organization_name?: string | null
  headline?: string | null
  location?: string | null
}

export interface ProjectRequestSummary {
  request_id: string
  session_id: string
  client_id: string
  freelancer_id: string
  freelancer_name?: string | null
  freelancer_email?: string | null
  status: ProjectRequestStatus
  project_title: string
  short_description: string
  project_category?: string | null
  project_location?: string | null
  technologies: string[]
  client: ProjectRequestClientPreview
  client_budget?: RequestBudgetInput | null
  client_target_timeline?: RequestTimelineInput | null
  feasibility_summary?: ProjectRequestFeasibilitySnapshot | null
  latest_offer?: ProjectRequestOffer | null
  unread_messages_count: number
  counter_offer_count?: number
  max_counter_offers?: number
  negotiation_limit_reached?: boolean
  final_decision?: string | null
  requested_at: string
  responded_at?: string | null
  expires_at?: string | null
  updated_at: string
  version: number
}

export interface ProjectRequestDetail extends ProjectRequestSummary {
  project_description: string
  source_brief_id?: string | null
  source_feasibility_report_id?: string | null
  source_session_revision: number
  feasibility_is_current: boolean
  scope: ProjectRequestScopeSnapshot
  offers: ProjectRequestOffer[]
  messages_count: number
  decision_reason?: string | null
  initial_offer_id?: string | null
  agreed_offer_id?: string | null
  current_offer_version?: number
  agreed_terms_snapshot?: Record<string, unknown> | null
  conditions?: WorkProposalConditions | null
  can_freelancer_access_full_brief: boolean
  current_step?: ProposalWorkflowStep | null
  active_section?: ProposalSectionStep | null
  workflow_status?: string | null
  completion_state?: Record<string, boolean>
  last_visited_at?: string | null
  last_saved_at?: string | null
  proposal_draft?: ProposalDraftPayload | null
  latest_offer_id?: string | null
  negotiation_status?: string | null
  client_decision?: string | null
  freelancer_decision?: string | null
  next_action?: string | null
  agreement_id?: string | null
}

export interface ProposalDraftPayload {
  selected_section?: ProposalSectionStep | null
  completed_sections?: ProposalSectionStep[]
  scope_reviewed?: boolean
  budget_amount?: number | null
  currency?: string | null
  payment_type?: 'FIXED' | 'MILESTONE' | 'HOURLY' | 'RETAINER' | null
  advance_terms?: string | null
  milestone_preferences?: string | null
  remaining_payment_conditions?: string | null
  proposed_start_date?: string | null
  target_completion_date?: string | null
  estimated_duration?: number | null
  duration_unit?: 'days' | 'weeks' | 'months' | null
  milestone_dates?: string | null
  delivery_expectations?: string | null
  revision_rounds?: number | null
  communication_expectations?: string | null
  meeting_expectations?: string | null
  support_requirements?: string | null
  conditions_note?: string | null
  message?: string | null
  milestones?: RequestMilestoneSuggestion[]
  project_category?: string | null
  project_location?: string | null
  expected_version?: number | null
}

export interface ProposalResumeTarget {
  path: string
  step: ProposalWorkflowStep
  section?: ProposalSectionStep | null
  label: string
  description: string
}

export interface ProposalWorkflowStateResponse {
  request_id: string
  session_id: string
  status: ProjectRequestStatus
  current_step: ProposalWorkflowStep
  active_section?: ProposalSectionStep | null
  workflow_status: string
  completion_state: Record<string, boolean>
  completed_sections: ProposalSectionStep[]
  first_incomplete_section?: ProposalSectionStep | null
  last_visited_at?: string | null
  last_saved_at?: string | null
  proposal_draft?: ProposalDraftPayload | null
  latest_offer_id?: string | null
  latest_offer_version: number
  negotiation_status: string
  client_decision?: string | null
  freelancer_decision?: string | null
  next_action: string
  resume_target: ProposalResumeTarget
  unread_messages_count: number
  counter_offer_count?: number
  max_counter_offers?: number
  negotiation_limit_reached?: boolean
  final_decision?: string | null
  agreement_id?: string | null
  updated_at: string
  version: number
}

export interface ClientProposalSummaryItem {
  request_id: string
  session_id: string
  project_title: string
  freelancer_id: string
  freelancer_name?: string | null
  freelancer_email?: string | null
  freelancer_avatar_url?: string | null
  latest_budget?: number | null
  latest_currency?: string | null
  latest_duration?: number | null
  latest_duration_unit?: string | null
  latest_completion_date?: string | null
  status: ProjectRequestStatus
  workflow_status: string
  current_step: ProposalWorkflowStep
  next_action: string
  resume_target: ProposalResumeTarget
  unread_messages_count: number
  needs_client_action: boolean
  counter_offer_count?: number
  max_counter_offers?: number
  negotiation_limit_reached?: boolean
  final_decision?: string | null
  agreement_id?: string | null
  last_activity_at: string
  updated_at: string
}

export interface ClientProposalListResponse {
  items: ClientProposalSummaryItem[]
  total: number
  action_required_count: number
}

export interface FreelancerProjectRequestListResponse {
  items: ProjectRequestSummary[]
  total: number
  pending_count: number
  negotiating_count: number
}

export interface ClientProjectRequestListResponse {
  session_id: string
  items: ProjectRequestSummary[]
  total: number
}

export interface CreateProjectRequestInput {
  freelancer_id: string
  client_budget?: RequestBudgetInput | null
  client_target_timeline?: RequestTimelineInput | null
  milestones?: RequestMilestoneSuggestion[]
  conditions?: WorkProposalConditions | null
  project_category?: string | null
  project_location?: string | null
  message?: string | null
  expires_in_days?: number | null
}

export interface CreateProjectRequestOfferInput {
  proposed_budget: number
  currency: string
  proposed_duration: number
  proposed_duration_unit: 'days' | 'weeks' | 'months'
  proposed_completion_date?: string | null
  milestones?: RequestMilestoneSuggestion[]
  scope_adjustments?: string | null
  assumptions?: string | null
  exclusions?: string | null
  conditions?: WorkProposalConditions | null
  message: string
}

export const PROJECT_REQUESTS_UPDATED_EVENT = 'briefready:project-requests-updated'

export function notifyProjectRequestsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROJECT_REQUESTS_UPDATED_EVENT))
  }
}

export function sendProjectRequest(
  sessionId: string,
  input: CreateProjectRequestInput,
): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/project-requests`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export function listSessionProjectRequests(
  sessionId: string,
): Promise<ClientProjectRequestListResponse> {
  return request<ClientProjectRequestListResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/project-requests`,
  )
}

export function listClientProposals(params?: {
  sessionId?: string
}): Promise<ClientProposalListResponse> {
  const query = new URLSearchParams()
  if (params?.sessionId) query.set('session_id', params.sessionId)
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return request<ClientProposalListResponse>(`/client/project-requests${suffix}`)
}

export function createOrResumeProposalDraft(
  sessionId: string,
  input: {
    freelancer_id: string
    draft?: ProposalDraftPayload | null
    reuse_from_request_id?: string | null
  },
): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/proposals/draft`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export function getProposalWorkflowState(
  requestId: string,
): Promise<ProposalWorkflowStateResponse> {
  return request<ProposalWorkflowStateResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/workflow`,
  )
}

export function updateProposalWorkflowState(
  requestId: string,
  input: {
    current_step?: ProposalWorkflowStep | null
    active_section?: ProposalSectionStep | null
    mark_visited?: boolean
  },
): Promise<ProposalWorkflowStateResponse> {
  return request<ProposalWorkflowStateResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/workflow`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  )
}

export function saveProposalDraft(
  requestId: string,
  draft: ProposalDraftPayload,
): Promise<ProposalWorkflowStateResponse> {
  return request<ProposalWorkflowStateResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/draft`,
    {
      method: 'PUT',
      body: JSON.stringify(draft),
    },
  )
}

export function submitProposalDraft(requestId: string): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/project-requests/${encodeURIComponent(requestId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  )
}

export function getProposalResumeState(
  requestId: string,
): Promise<ProposalWorkflowStateResponse> {
  return request<ProposalWorkflowStateResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/resume`,
  )
}

export function listFreelancerProjectRequests(params?: {
  status?: string
  search?: string
}): Promise<FreelancerProjectRequestListResponse> {
  const qs = new URLSearchParams()
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status)
  if (params?.search?.trim()) qs.set('search', params.search.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return request<FreelancerProjectRequestListResponse>(`/freelancer/project-requests${suffix}`)
}

export function getFreelancerProjectRequest(requestId: string): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(`/freelancer/project-requests/${encodeURIComponent(requestId)}`)
}

export function getProjectRequest(requestId: string): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(`/project-requests/${encodeURIComponent(requestId)}`)
}

export function acceptProjectRequest(requestId: string): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/project-requests/${encodeURIComponent(requestId)}/accept`,
    { method: 'POST' },
  )
}

export function rejectProjectRequest(
  requestId: string,
  reason?: string,
): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/project-requests/${encodeURIComponent(requestId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason?.trim() || null }),
    },
  )
}

export function withdrawProjectRequest(
  requestId: string,
  reason?: string,
): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/project-requests/${encodeURIComponent(requestId)}/withdraw`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason?.trim() || null }),
    },
  )
}

export function changeFreelancerForRequest(
  requestId: string,
  reason?: string,
): Promise<ProjectRequestDetail> {
  return request<ProjectRequestDetail>(
    `/project-requests/${encodeURIComponent(requestId)}/change-freelancer`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: reason?.trim() || null }),
    },
  )
}

export function listProjectRequestOffers(
  requestId: string,
): Promise<{ request_id: string; items: ProjectRequestOffer[] }> {
  return request<{ request_id: string; items: ProjectRequestOffer[] }>(
    `/project-requests/${encodeURIComponent(requestId)}/offers`,
  )
}

export function submitProjectRequestOffer(
  requestId: string,
  input: CreateProjectRequestOfferInput,
): Promise<ProjectRequestOffer> {
  return request<ProjectRequestOffer>(
    `/project-requests/${encodeURIComponent(requestId)}/offers`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export function decideProjectRequestOffer(
  requestId: string,
  offerId: string,
  decision: 'ACCEPTED' | 'REJECTED',
  note?: string,
): Promise<ProjectRequestOffer> {
  if (decision === 'ACCEPTED') {
    return request<ProjectRequestOffer>(
      `/project-requests/${encodeURIComponent(requestId)}/offers/${encodeURIComponent(offerId)}/accept`,
      { method: 'POST' },
    )
  }
  return request<ProjectRequestOffer>(
    `/project-requests/${encodeURIComponent(requestId)}/offers/${encodeURIComponent(offerId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: note?.trim() || null }),
    },
  )
}

export function listProjectRequestMessages(
  requestId: string,
): Promise<{ request_id: string; items: ProjectRequestMessage[]; unread_count: number }> {
  return request<{ request_id: string; items: ProjectRequestMessage[]; unread_count: number }>(
    `/project-requests/${encodeURIComponent(requestId)}/messages`,
  )
}

export function sendProjectRequestMessage(
  requestId: string,
  content: string,
  idempotencyKey?: string,
): Promise<ProjectRequestMessage> {
  return request<ProjectRequestMessage>(
    `/project-requests/${encodeURIComponent(requestId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        content,
        idempotency_key: idempotencyKey || undefined,
      }),
    },
  )
}

export function markProjectRequestMessagesRead(requestId: string): Promise<{ updated: number }> {
  return request<{ updated: number }>(
    `/project-requests/${encodeURIComponent(requestId)}/messages/read`,
    { method: 'POST' },
  )
}

export type ProjectExecutionStatus =
  | 'AWAITING_AGREEMENT'
  | 'READY_FOR_ACTIVATION'
  | 'ACTIVE'
  | 'IN_PROGRESS'
  | 'UNDER_REVIEW'
  | 'BLOCKED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DISPUTED'

export type ClientPaymentStatus =
  | 'NOT_DUE'
  | 'DUE'
  | 'CHECKOUT_CREATED'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'DISPUTED'

export type FreelancerTransferStatus =
  | 'NOT_ELIGIBLE'
  | 'PENDING'
  | 'PROCESSING'
  | 'TRANSFERRED'
  | 'FAILED'
  | 'REVERSED'
  | 'ON_HOLD'

export interface ProjectMilestoneItem {
  milestone_id: string
  execution_id: string
  session_id: string
  order: number
  phase_id?: string | null
  title: string
  description: string
  agreed_amount: number
  currency: string
  payment_trigger: string
  due_condition: string
  due_date?: string | null
  status: ClientPaymentStatus
  agreement_version: number
  payment_obligation_id?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export interface DeliverableFileRef {
  name: string
  url: string
  content_type?: string | null
  size_bytes?: number | null
}

export interface DeliverableSubmissionItem {
  submission_id: string
  execution_id: string
  session_id: string
  phase_id: string
  freelancer_id: string
  freelancer_name?: string | null
  description: string
  links: string[]
  file_references: DeliverableFileRef[]
  version: number
  review_status: 'PENDING_REVIEW' | 'APPROVED' | 'REVISION_REQUIRED'
  client_feedback?: string | null
  submitted_at: string
  reviewed_at?: string | null
  reviewed_by?: string | null
}

export interface ProjectExecutionSummary {
  execution_id: string
  session_id: string
  agreement_id: string
  agreement_reference?: string | null
  agreement_version: number
  project_title: string
  status: ProjectExecutionStatus
  client_id: string
  client_name?: string | null
  freelancer_id: string
  freelancer_name?: string | null
  planned_start_date?: string | null
  planned_completion_date?: string | null
  total_progress: number
  total_phases: number
  completed_phases: number
  current_active_phase?: string | null
  upcoming_milestone?: string | null
  next_deadline?: string | null
  next_payment_milestone?: string | null
  next_payment_amount?: number | null
  next_payment_currency?: string | null
  payment_status: string
  unread_chat_count: number
  last_activity_at: string
  activated_at: string
  completed_at?: string | null
}

export interface ProjectProgressListResponse {
  items: ProjectExecutionSummary[]
  total: number
  page: number
  page_size: number
}

export interface ProjectExecutionDetail extends ProjectExecutionSummary {
  total_agreed_amount: number
  currency: string
  amount_paid: number
  amount_pending: number
  phases: ImplementationPhase[]
  milestones: ProjectMilestoneItem[]
  submissions: DeliverableSubmissionItem[]
  change_requests: Array<Record<string, unknown>>
  timeline_summary: Record<string, unknown>
}

export interface PaymentTransactionItem {
  internal_transaction_id: string
  payment_obligation_id: string
  gateway_name: string
  gateway_order_id?: string | null
  gateway_payment_id?: string | null
  transaction_amount: number
  currency: string
  payment_status: ClientPaymentStatus
  failure_reason?: string | null
  provider_event_reference?: string | null
  verified_at?: string | null
  created_at: string
}

export interface PaymentTransferItem {
  transfer_id: string
  payment_transaction_id: string
  payee_id: string
  gateway_transfer_id?: string | null
  amount: number
  currency: string
  transfer_status: FreelancerTransferStatus
  settlement_reference?: string | null
  failure_reason?: string | null
  settled_at?: string | null
  created_at: string
}

export interface PaymentObligationDetail {
  payment_obligation_id: string
  execution_id: string
  session_id: string
  milestone_id: string
  milestone_title: string
  linked_phase_id?: string | null
  due_condition: string
  due_date?: string | null
  payer_id: string
  payee_id: string
  gross_amount: number
  currency: string
  platform_fee: number
  net_amount: number
  status: ClientPaymentStatus
  transfer_status: FreelancerTransferStatus
  agreement_reference?: string | null
  latest_transaction?: PaymentTransactionItem | null
  latest_transfer?: PaymentTransferItem | null
  created_at: string
  updated_at: string
}

export interface ProjectPaymentsOverview {
  session_id: string
  execution_id: string
  agreement_reference?: string | null
  currency: string
  total_agreed_amount: number
  amount_paid: number
  amount_pending: number
  amount_refunded: number
  failed_payments_count: number
  total_transferred_to_freelancer: number
  platform_fee_percent: number
  payout_account_status: string
  upcoming_milestone?: PaymentObligationDetail | null
  obligations: PaymentObligationDetail[]
  transactions: PaymentTransactionItem[]
  transfers: PaymentTransferItem[]
}

export interface CheckoutSessionResponse {
  internal_transaction_id: string
  payment_obligation_id: string
  milestone_id: string
  milestone_title: string
  gateway_name: string
  gateway_key_id: string
  gateway_order_id: string
  amount_minor: number
  amount: number
  currency: string
  status: ClientPaymentStatus
}

export interface FreelancerPayoutAccountResponse {
  freelancer_id: string
  provider: string
  linked_account_id?: string | null
  account_label?: string | null
  kyc_status: 'NOT_CONFIGURED' | 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED'
  updated_at?: string | null
}

export function listProjectProgress(params?: {
  status?: string
  search?: string
  page?: number
  page_size?: number
}): Promise<ProjectProgressListResponse> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.search?.trim()) qs.set('search', params.search.trim())
  if (params?.page) qs.set('page', String(params.page))
  if (params?.page_size) qs.set('page_size', String(params.page_size))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return request<ProjectProgressListResponse>(`/project-progress${suffix}`)
}

export function getProjectProgressDetail(sessionId: string): Promise<ProjectExecutionDetail> {
  return request<ProjectExecutionDetail>(`/project-progress/${encodeURIComponent(sessionId)}`)
}

function requestProjectActivation<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'POST' }).catch((error: unknown) => {
    if (error instanceof ApiRequestError && error.status === 404 && error.message === 'Not Found') {
      throw new ApiRequestError(
        'Project activation is unavailable on this server. Update the backend to the same release as the frontend.',
        error.status,
        error.code,
        error.details,
        error.requestId,
      )
    }
    throw error
  })
}

export function startWorkingOnProject(sessionId: string): Promise<ProjectExecutionSummary> {
  return requestProjectActivation<ProjectExecutionSummary>(
    `/project-progress/${encodeURIComponent(sessionId)}/start-working`,
  )
}

export function submitPhaseDeliverables(
  sessionId: string,
  phaseId: string,
  payload: {
    description: string
    links?: string[]
    file_references?: DeliverableFileRef[]
    expected_plan_version?: number
  },
): Promise<DeliverableSubmissionItem> {
  return request<DeliverableSubmissionItem>(
    `/project-progress/${encodeURIComponent(sessionId)}/phases/${encodeURIComponent(phaseId)}/submissions`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function reviewDeliverableSubmission(
  sessionId: string,
  submissionId: string,
  payload: { decision: 'APPROVED' | 'REVISION_REQUIRED'; feedback?: string },
): Promise<DeliverableSubmissionItem> {
  return request<DeliverableSubmissionItem>(
    `/project-progress/${encodeURIComponent(sessionId)}/submissions/${encodeURIComponent(submissionId)}/review`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function createProjectChangeRequest(
  sessionId: string,
  payload: {
    title: string
    change_type: 'SCOPE' | 'TIMELINE' | 'MILESTONE' | 'COMMERCIAL'
    description: string
    proposed_impact?: string
  },
): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(
    `/project-progress/${encodeURIComponent(sessionId)}/change-requests`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function getProjectPayments(sessionId: string): Promise<ProjectPaymentsOverview> {
  return request<ProjectPaymentsOverview>(
    `/project-progress/${encodeURIComponent(sessionId)}/payments`,
  )
}

export function createMilestoneCheckout(
  sessionId: string,
  milestoneId: string,
): Promise<CheckoutSessionResponse> {
  return request<CheckoutSessionResponse>(
    `/project-progress/${encodeURIComponent(sessionId)}/milestones/${encodeURIComponent(milestoneId)}/checkout`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export function verifyMilestonePayment(payload: {
  internal_transaction_id: string
  gateway_order_id: string
  gateway_payment_id: string
  gateway_signature: string
}): Promise<PaymentTransactionItem> {
  return request<PaymentTransactionItem>('/payments/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getPaymentStatusAndReceipt(paymentId: string): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/payments/${encodeURIComponent(paymentId)}`)
}

export function refundMilestonePayment(
  paymentId: string,
  payload: { amount?: number; reason: string },
): Promise<PaymentTransactionItem> {
  return request<PaymentTransactionItem>(`/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getFreelancerPayoutAccount(): Promise<FreelancerPayoutAccountResponse> {
  return request<FreelancerPayoutAccountResponse>('/payments/payout-account')
}

export function upsertFreelancerPayoutAccount(payload: {
  linked_account_id: string
  account_label?: string
}): Promise<FreelancerPayoutAccountResponse> {
  return request<FreelancerPayoutAccountResponse>('/payments/payout-account', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

// --- Phase 1-3 Milestone Proposals, Execution Lifecycle, Change Requests & Disputes ---

export type MilestoneProposalStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'COUNTER_PROPOSED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'SUPERSEDED'

export interface MilestoneProposalItemInput {
  milestone_id?: string
  sequence?: number
  title: string
  description: string
  deliverables: string[]
  amount: string | number
  start_date?: string | null
  due_date?: string | null
  acceptance_criteria?: string[]
  dependencies?: string[]
  revision_allowance?: number
  notes?: string | null
}

export interface MilestoneProposalItem {
  milestone_id: string
  sequence: number
  title: string
  description: string
  deliverables: string[]
  amount: string
  percentage: string
  currency: string
  start_date?: string | null
  due_date?: string | null
  acceptance_criteria: string[]
  dependencies: string[]
  revision_allowance: number
  notes?: string | null
}

export interface MilestoneProposalResponse {
  proposal_id: string
  request_id: string
  session_id: string
  version: number
  submitted_by: string
  submitted_by_name?: string | null
  submitted_by_role: string
  total_amount: string
  currency: string
  milestones: MilestoneProposalItem[]
  terms?: string | null
  change_summary?: string | null
  status: MilestoneProposalStatus
  decision_by?: string | null
  decision_comment?: string | null
  decided_at?: string | null
  created_at: string
  updated_at: string
}

export type MilestoneExecutionStatus =
  | 'UPCOMING'
  | 'READY_TO_START'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'REVISION_REQUESTED'
  | 'APPROVED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'CANCELLED'

export type MilestonePaymentState =
  | 'NOT_DUE'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_PROCESSING'
  | 'FUNDED'
  | 'RELEASE_PENDING'
  | 'RELEASED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'FAILED'
  | 'DISPUTED'

export interface MilestoneSubmissionResponse {
  submission_id: string
  milestone_id: string
  session_id: string
  submitted_by: string
  submitted_by_name?: string | null
  description: string
  files: Array<{ name: string; url: string; content_type?: string | null }>
  links: string[]
  notes?: string | null
  version: number
  review_status: 'PENDING_REVIEW' | 'APPROVED' | 'REVISION_REQUESTED'
  review_comments?: string | null
  submitted_at: string
  reviewed_at?: string | null
}

export interface MilestoneExecutionItem {
  milestone_id: string
  session_id: string
  execution_id?: string | null
  agreement_id?: string | null
  accepted_proposal_id?: string | null
  sequence: number
  title: string
  description: string
  deliverables: string[]
  acceptance_criteria: string[]
  amount: string
  currency: string
  percentage: string
  start_date?: string | null
  due_date?: string | null
  dependencies: string[]
  revision_allowance: number
  revision_count: number
  status: MilestoneExecutionStatus
  payment_status: MilestonePaymentState
  progress_percentage: number
  progress_notes?: string | null
  submissions: MilestoneSubmissionResponse[]
  created_at?: string | null
  updated_at?: string | null
}

export interface MilestoneChangeRequestResponse {
  change_request_id: string
  milestone_id: string
  session_id: string
  requested_by: string
  requested_by_role: string
  proposed_changes: Record<string, unknown>
  reason: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewed_by?: string | null
  review_comment?: string | null
  agreement_amendment_id?: string | null
  created_at: string
  updated_at: string
}

export interface MilestoneDisputeResponse {
  dispute_id: string
  milestone_id: string
  session_id: string
  opened_by: string
  opened_by_role: string
  category: string
  description: string
  evidence_links: string[]
  agreement_clause?: string | null
  status: 'OPEN' | 'UNDER_REVIEW' | 'INFORMATION_REQUESTED' | 'RESOLVED' | 'CLOSED'
  evidence_history: Array<Record<string, unknown>>
  resolution_note?: string | null
  resolved_by?: string | null
  created_at: string
  updated_at: string
}

export function createMilestoneProposal(
  requestId: string,
  payload: {
    total_amount: string | number
    currency: string
    milestones: MilestoneProposalItemInput[]
    terms?: string
    change_summary?: string
    as_draft?: boolean
  },
): Promise<MilestoneProposalResponse> {
  return request<MilestoneProposalResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/milestone-proposals`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function listMilestoneProposals(requestId: string): Promise<MilestoneProposalResponse[]> {
  return request<MilestoneProposalResponse[]>(
    `/project-requests/${encodeURIComponent(requestId)}/milestone-proposals`,
  )
}

export function decideMilestoneProposal(
  requestId: string,
  proposalId: string,
  payload: { decision: 'ACCEPT' | 'REJECT' | 'REQUEST_CHANGES'; comment?: string },
): Promise<MilestoneProposalResponse> {
  return request<MilestoneProposalResponse>(
    `/project-requests/${encodeURIComponent(requestId)}/milestone-proposals/${encodeURIComponent(proposalId)}/decision`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function listSessionMilestones(sessionId: string): Promise<MilestoneExecutionItem[]> {
  return request<MilestoneExecutionItem[]>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/milestones`,
  )
}

export function startMilestoneWork(sessionId: string, milestoneId: string): Promise<MilestoneExecutionItem> {
  return request<MilestoneExecutionItem>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/milestones/${encodeURIComponent(milestoneId)}/start`,
    { method: 'POST', body: JSON.stringify({}) },
  )
}

export function submitMilestoneWork(
  sessionId: string,
  milestoneId: string,
  payload: { description: string; links?: string[]; notes?: string },
): Promise<MilestoneExecutionItem> {
  return request<MilestoneExecutionItem>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/milestones/${encodeURIComponent(milestoneId)}/submit`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function approveMilestoneWork(
  sessionId: string,
  milestoneId: string,
  comment?: string,
): Promise<MilestoneExecutionItem> {
  return request<MilestoneExecutionItem>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/milestones/${encodeURIComponent(milestoneId)}/approve`,
    { method: 'POST', body: JSON.stringify({ comment: comment?.trim() || null }) },
  )
}

export function requestMilestoneRevision(
  sessionId: string,
  milestoneId: string,
  reason: string,
): Promise<MilestoneExecutionItem> {
  return request<MilestoneExecutionItem>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}/milestones/${encodeURIComponent(milestoneId)}/request-revision`,
    { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) },
  )
}

export function createMilestoneChangeRequest(
  milestoneId: string,
  payload: { proposed_changes: Record<string, unknown>; reason: string },
): Promise<MilestoneChangeRequestResponse> {
  return request<MilestoneChangeRequestResponse>(
    `/milestones/${encodeURIComponent(milestoneId)}/change-requests`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function listMilestoneChangeRequests(milestoneId: string): Promise<MilestoneChangeRequestResponse[]> {
  return request<MilestoneChangeRequestResponse[]>(
    `/milestones/${encodeURIComponent(milestoneId)}/change-requests`,
  )
}

export function decideMilestoneChangeRequest(
  changeRequestId: string,
  payload: { decision: 'APPROVE' | 'REJECT'; comment?: string },
): Promise<MilestoneChangeRequestResponse> {
  return request<MilestoneChangeRequestResponse>(
    `/milestones/change-requests/${encodeURIComponent(changeRequestId)}/decision`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function openMilestoneDispute(
  milestoneId: string,
  payload: {
    category: 'DELIVERABLE_QUALITY' | 'SCOPE_MISMATCH' | 'PAYMENT_ISSUE' | 'DEADLINE_BREACH' | 'OTHER'
    description: string
    evidence_links?: string[]
    agreement_clause?: string
  },
): Promise<MilestoneDisputeResponse> {
  return request<MilestoneDisputeResponse>(
    `/milestones/${encodeURIComponent(milestoneId)}/disputes`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function listMilestoneDisputes(milestoneId: string): Promise<MilestoneDisputeResponse[]> {
  return request<MilestoneDisputeResponse[]>(
    `/milestones/${encodeURIComponent(milestoneId)}/disputes`,
  )
}

export function addDisputeEvidence(
  disputeId: string,
  payload: { note: string; evidence_links?: string[] },
): Promise<MilestoneDisputeResponse> {
  return request<MilestoneDisputeResponse>(
    `/milestones/disputes/${encodeURIComponent(disputeId)}/evidence`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export interface ProjectDeletionResponse {
  session_id: string
  job_id: string
  status: string
  deleted_counts: Record<string, number>
  deleted_files_count: number
  message: string
}

export async function deleteClarificationSession(sessionId: string): Promise<ProjectDeletionResponse> {
  const result = await request<ProjectDeletionResponse>(
    `/clarification-sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  )
  forgetClarificationSession(sessionId)
  return result
}

export type TimelineOperationStatus =
  | 'NOT_STARTED'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'

export interface ProjectActivationStatusResponse {
  operation_id?: string | null
  session_id: string
  project_activated: boolean
  execution_id?: string | null
  execution_status: string
  timeline_operation_status: TimelineOperationStatus
  plan_id?: string | null
  plan_version?: number | null
  plan_status?: string | null
  agreement_id?: string | null
  agreement_reference?: string | null
  agreement_version?: number | null
  attempt_count: number
  safe_error?: string | null
  error_code?: string | null
  request_id?: string | null
  started_at?: string | null
  updated_at?: string | null
  completed_at?: string | null
}

export function getProjectActivationStatus(sessionId: string): Promise<ProjectActivationStatusResponse> {
  return request<ProjectActivationStatusResponse>(
    `/project-progress/${encodeURIComponent(sessionId)}/activation-status`,
  )
}

export function retryProjectTimeline(sessionId: string): Promise<ProjectActivationStatusResponse> {
  return requestProjectActivation<ProjectActivationStatusResponse>(
    `/project-progress/${encodeURIComponent(sessionId)}/retry-timeline`,
  )
}
