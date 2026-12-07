from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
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

    model_config = ConfigDict(extra="forbid")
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


class FeasibilityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stated_budget: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    stated_deadline: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    force_refresh: bool = False


class FeasibilityReportResponse(FeasibilityAssessment):
    """Persisted feasibility report anchored to a specific clarification-session revision."""

    model_config = ConfigDict(extra="forbid")
    report_id: str
    report_version: int = Field(ge=1)
    session_id: str
    session_revision: int = Field(ge=0)
    generated_brief_id: str | None = None
    stated_budget_override: str | None = None
    stated_deadline_override: str | None = None
    context_hash: str
    is_stale: bool = False
    stale_reason: str | None = None
    created_at: datetime
    updated_at: datetime
