from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from typing_extensions import Annotated

FeasibilityVerdict = Literal[
    "feasible",
    "feasible_with_risks",
    "at_risk",
    "infeasible",
    "insufficient_information",
]

DimensionStatus = Literal[
    "feasible",
    "risk_identified",
    "infeasible",
    "insufficient_information",
]

RiskSeverity = Literal["low", "medium", "high", "critical"]
FeasibilityEvidenceSource = Literal["original_request", "client_answer", "brief_scope", "none"]


class FeasibilityEvidenceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: str | None = None
    question_id: str | None = None
    information_source: FeasibilityEvidenceSource
    source_quote: str | None = None
    answer_excerpt: str | None = None
    verified: bool = False


class ConstraintExtraction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    budget_provided: bool = False
    stated_budget: str | None = None
    budget_preference_only: str | None = None
    budget_evidence: FeasibilityEvidenceRef | None = None
    deadline_provided: bool = False
    stated_deadline: str | None = None
    deadline_preference_only: str | None = None
    deadline_evidence: FeasibilityEvidenceRef | None = None


class TechnicalFeasibility(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    complexity_level: Literal["low", "medium", "high", "very_high", "insufficient_information"]
    risk_severity: RiskSeverity | None = None
    summary: str
    technical_constraints: list[str] = Field(default_factory=list)
    implementation_challenges: list[str] = Field(default_factory=list)
    evidence_refs: list[FeasibilityEvidenceRef] = Field(default_factory=list)


class BudgetFeasibility(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    budget_provided: bool
    stated_budget: str | None = None
    vague_preference_noted: str | None = None
    budget_evidence: FeasibilityEvidenceRef | None = None
    summary: str
    cost_drivers: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class TimelineFeasibility(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    deadline_provided: bool
    stated_deadline: str | None = None
    vague_preference_noted: str | None = None
    deadline_evidence: FeasibilityEvidenceRef | None = None
    summary: str
    critical_path_risks: list[str] = Field(default_factory=list)


class DependencyItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str
    category: Literal[
        "external_api",
        "third_party_service",
        "hosting_infrastructure",
        "data_compliance",
        "integration",
    ]
    necessity: Literal["required_by_scope", "conditional_on_unresolved_decision", "optional"]
    reason: str
    evidence_refs: list[FeasibilityEvidenceRef] = Field(default_factory=list)


class DependencyAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    assessment_completeness: Literal["complete", "partial"] | None = None
    risk_severity: RiskSeverity | None = None
    summary: str
    dependencies: list[DependencyItem] = Field(default_factory=list)


class RequirementConflict(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    conflict_type: Literal[
        "contradictory_requirements",
        "scope_vs_budget",
        "scope_vs_timeline",
        "incompatible_expectation",
        "scope_vs_out_of_scope",
    ]
    severity: RiskSeverity
    description: str
    plain_language_impact: str
    related_requirement_ids: list[str] = Field(min_length=1)
    evidence_refs: list[FeasibilityEvidenceRef] = Field(default_factory=list)


class ConflictDetection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    summary: str
    conflicts: list[RequirementConflict] = Field(default_factory=list)


class KnowledgeSourceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: str
    title: str
    source: str
    source_type: str | None = None


class AdvisoryRecommendation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    category: Literal[
        "simpler_alternative",
        "scope_reduction",
        "phased_delivery",
        "risk_mitigation",
        "clarification_needed",
        "scope_management",
    ]
    title: str
    recommendation: str
    plain_language_risk_addressed: str
    target_dimension: Literal[
        "technical",
        "budget",
        "timeline",
        "dependencies",
        "conflicts",
        "budget_and_timeline",
    ]
    related_requirement_ids: list[str] = Field(default_factory=list)
    source_references: list[KnowledgeSourceRef] = Field(default_factory=list)
    origin: Literal["ai_recommendation"] = "ai_recommendation"
    approved_by_client: Literal[False] = False


class FeasibilityAssessment(BaseModel):
    """Deterministically validated feasibility output without mutating confirmed requirements."""

    # extra="ignore" on the base class: FeasibilityReportResponse (which extends
    # this for DB reads) needs to tolerate unknown fields from older stored
    # documents.  The AI-output validation layer (FeasibilityDraft /
    # GeminiFeasibilityDraft) uses its own strict schemas before data ever reaches
    # this model, so relaxing here does not weaken write-path validation.
    model_config = ConfigDict(extra="ignore")
    overall_verdict: FeasibilityVerdict
    verdict_summary: str
    information_gaps: list[str] = Field(default_factory=list)
    technical_feasibility: TechnicalFeasibility
    budget_feasibility: BudgetFeasibility
    timeline_feasibility: TimelineFeasibility
    dependency_analysis: DependencyAnalysis
    conflict_detection: ConflictDetection
    recommendations: list[AdvisoryRecommendation] = Field(default_factory=list)
    knowledge_retrieval_status: str | None = None
    knowledge_references_used: list[KnowledgeSourceRef] = Field(default_factory=list)
    disclaimer: str = (
        "Advisory feasibility assessment only. Recommendations do not alter confirmed client requirements."
    )


IntelligenceStatus = Literal[
    "FEASIBLE",
    "FEASIBLE_WITH_MODIFICATIONS",
    "REQUIRES_CLARIFICATION",
    "NOT_FEASIBLE",
]


class EstimationRatesConfig(BaseModel):
    """Client-provided rate card; the service does not assume market prices."""

    model_config = ConfigDict(extra="forbid")
    currency: Literal["INR", "USD", "EUR", "GBP", "CAD", "AUD"]
    rate_source: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)] = "legacy_unverified"
    ui_ux_hourly_rate: float = Field(ge=1.0, le=10000.0)
    frontend_hourly_rate: float = Field(ge=1.0, le=10000.0)
    backend_hourly_rate: float = Field(ge=1.0, le=10000.0)
    database_hourly_rate: float = Field(ge=1.0, le=10000.0)
    security_hourly_rate: float = Field(ge=1.0, le=10000.0)
    ai_hourly_rate: float = Field(ge=1.0, le=10000.0)
    integration_hourly_rate: float = Field(ge=1.0, le=10000.0)
    infra_hourly_rate: float = Field(ge=1.0, le=10000.0)
    qa_devops_hourly_rate: float = Field(ge=1.0, le=10000.0)
    maintenance_monthly_rate: float | None = Field(default=None, ge=0.0, le=100000.0)
    complexity_multiplier: float | None = Field(default=None, ge=0.5, le=3.0)


class CostLineItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Literal[
        "ui_ux_design",
        "frontend_development",
        "backend_development",
        "database_implementation",
        "authentication_and_security",
        "ai_integration",
        "third_party_integrations",
        "cloud_infrastructure",
        "testing_and_deployment",
        "optional_maintenance",
    ]
    label: str
    description: str
    necessity: Literal["required", "optional", "recurring"]
    is_recurring: bool = False
    effort_hours_min: int = Field(ge=0)
    effort_hours_max: int = Field(ge=0)
    hourly_rate: float | None = Field(default=None, ge=0.0)
    cost_min: float | None = Field(default=None, ge=0.0)
    cost_max: float | None = Field(default=None, ge=0.0)
    currency: str | None = None
    calculation_basis: str
    dependencies: list[str] = Field(default_factory=list)


class RecurringCostItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    name: str
    category: Literal["cloud_infrastructure", "third_party_service", "ai_usage", "maintenance"]
    monthly_cost_min: float | None = Field(default=None, ge=0.0)
    monthly_cost_max: float | None = Field(default=None, ge=0.0)
    currency: str | None = None
    reason: str
    is_optional: bool = False
    pricing_status: Literal["configured", "quote_required"] = "configured"


class CostEstimateSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    effort_estimate_available: bool = True
    provisional: bool = False
    pricing_status: Literal["configured", "rate_configuration_missing"] = "configured"
    currency: str | None = None
    total_effort_hours_min: int = Field(ge=0)
    total_effort_hours_max: int = Field(ge=0)
    build_cost_min: float | None = Field(default=None, ge=0.0)
    build_cost_max: float | None = Field(default=None, ge=0.0)
    optional_maintenance_monthly_min: float | None = Field(default=None, ge=0.0)
    optional_maintenance_monthly_max: float | None = Field(default=None, ge=0.0)
    recurring_monthly_min: float | None = Field(default=None, ge=0.0)
    recurring_monthly_max: float | None = Field(default=None, ge=0.0)
    line_items: list[CostLineItem] = Field(default_factory=list)
    recurring_expenses: list[RecurringCostItem] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)
    rate_card_used: EstimationRatesConfig | None = None
    disclaimer: str = (
        "Effort and cost are planning estimates, not a fixed quote or binding invoice."
    )


class ProjectMilestone(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    order: int = Field(ge=1)
    name: str
    description: str
    tasks: list[str] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
    duration_weeks_min: float = Field(ge=0.5)
    duration_weeks_max: float = Field(ge=0.5)
    dependencies: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    suggested_payment_percentage: float = Field(ge=0.0, le=100.0)
    related_requirement_ids: list[str] = Field(default_factory=list)


class TimelinePlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_available: bool = True
    provisional: bool = False
    total_duration_weeks_min: float = Field(ge=0.0)
    total_duration_weeks_max: float = Field(ge=0.0)
    milestones: list[ProjectMilestone] = Field(default_factory=list)
    critical_path: list[str] = Field(default_factory=list)
    deliverables_summary: list[str] = Field(default_factory=list)
    acceptance_criteria_summary: list[str] = Field(default_factory=list)
    payment_disclaimer: str = (
        "Suggested milestone payment allocations are planning proposals only and require explicit "
        "approval from both the client and freelancer. BriefReady does not process payments."
    )


class RecommendationDecisionRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")
    recommendation_id: str
    decision: Literal["pending", "accepted", "deferred", "ignored"] = "pending"
    decided_by_user_id: str | None = None
    decided_at: datetime | None = None
    note: str | None = None


class PlanApprovalRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal[
        "draft",
        "client_approved",
        "freelancer_approved",
        "mutually_approved",
        "superseded",
    ] = "draft"
    client_approved: bool = False
    client_approved_by: str | None = None
    client_approved_at: datetime | None = None
    freelancer_approved: bool = False
    freelancer_approved_by: str | None = None
    freelancer_approved_at: datetime | None = None
    notes: str | None = None


class FeasibilityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stated_budget: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    stated_deadline: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    force_refresh: bool = False
    rate_config: EstimationRatesConfig | None = None
    hourly_rate_override: float | None = Field(default=None, ge=1.0, le=10000.0)
    hourly_rate_currency: Literal["INR", "USD", "EUR", "GBP", "CAD", "AUD"] = "USD"

    @model_validator(mode="after")
    def require_rate_source(self):
        if self.rate_config is not None and self.rate_config.rate_source == "legacy_unverified":
            raise ValueError("A client-provided rate card must identify its source")
        return self


class FeasibilityApprovalUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    report_id: str | None = None
    recommendation_decisions: (
        dict[str, Literal["pending", "accepted", "deferred", "ignored"]] | None
    ) = None
    recommendation_notes: dict[str, str] | None = None
    approve_plan: bool | None = None
    approval_notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


RevisionTargetArea = Literal[
    "effort_estimate",
    "budget",
    "timeline",
    "dependencies",
    "risks",
    "milestones",
    "recommendations",
    "scope_requirements",
]


class FeasibilityRevisionRequestEntry(BaseModel):
    """Collaborative revision request raised by an assigned freelancer (never alters confirmed scope)."""

    model_config = ConfigDict(extra="forbid")
    id: str
    report_id: str
    report_version: int = Field(ge=1)
    requested_by_user_id: str
    requested_by_name: str
    requested_by_role: Literal["CLIENT", "FREELANCER", "ADMIN"]
    target_area: RevisionTargetArea
    reason: str
    suggested_correction: str
    status: Literal["open", "addressed", "dismissed"] = "open"
    client_response_note: str | None = None
    resolved_by_user_id: str | None = None
    resolved_at: datetime | None = None
    created_at: datetime


class FeasibilityRevisionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    report_id: str | None = None
    target_area: RevisionTargetArea = "effort_estimate"
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1500)]
    suggested_correction: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)
    ]


class FeasibilityRevisionResolveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    report_id: str | None = None
    status: Literal["addressed", "dismissed"]
    client_response_note: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=1000)
    ] | None = None


class FeasibilityReportResponse(FeasibilityAssessment):
    """Persisted feasibility and Project Intelligence report anchored to a clarification revision."""

    # extra="ignore" so that documents stored under an older schema version
    # (which may contain fields that were later removed or renamed) can still be
    # read back without raising a 503 validation error.  Writes go through the
    # stricter AI-output schemas before reaching this model, so relaxing the read
    # path is safe.
    model_config = ConfigDict(extra="ignore")
    report_id: str
    report_version: int = Field(ge=1)
    session_id: str
    session_revision: int = Field(ge=0)
    generated_brief_id: str | None = None
    stated_budget_override: str | None = None
    stated_deadline_override: str | None = None
    context_hash: str
    context_hash_version: int = Field(default=2, ge=1)
    is_stale: bool = False
    stale_reason: str | None = None
    created_at: datetime
    updated_at: datetime
    project_status: IntelligenceStatus = "REQUIRES_CLARIFICATION"
    estimates_provisional: bool = False
    items_to_clarify: list[str] = Field(default_factory=list)
    requirements_contract_version: str | None = None
    cost_estimate: CostEstimateSummary | None = None
    timeline_plan: TimelinePlan | None = None
    recommendation_decisions: dict[str, RecommendationDecisionRecord] = Field(default_factory=dict)
    plan_approval: PlanApprovalRecord = Field(default_factory=PlanApprovalRecord)
    revision_requests: list[FeasibilityRevisionRequestEntry] = Field(default_factory=list)
    is_approved: bool = False
    concurrency_version: int = Field(default=0, ge=0)
