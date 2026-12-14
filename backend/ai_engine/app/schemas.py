from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

EvidenceSupport = Literal[
    "supports_entire_requirement",
    "unrelated",
    "unsupported_addition",
    "meaning_changed",
    "partial_support",
    "too_vague",
]


class ExtractedRequirement(BaseModel):
    requirement: str = Field(description="One atomic, client-stated requirement")
    source_quote: str = Field(description="Exact substring copied from the client's request")


class ExtractionResult(BaseModel):
    requirements: list[ExtractedRequirement]


class ClassifiedRequirement(BaseModel):
    id: str
    requirement: str
    status: Literal["confirmed", "unclear", "missing"]
    reason: str
    priority: Literal["required", "important", "optional"] = "important"
    source_quote: str | None
    evidence_support: EvidenceSupport | None = Field(
        description=(
            "Whether the source quote supports the entire requirement; null only for missing requirements "
            "or unclear requirements without a quote"
        )
    )

    @model_validator(mode="after")
    def validate_evidence_support(self):
        if self.status == "missing":
            if self.source_quote is not None or self.evidence_support is not None:
                raise ValueError("Missing requirements must have null source_quote and evidence_support")
        elif self.status == "confirmed" and self.evidence_support is None:
            raise ValueError("Confirmed requirements require an evidence_support assessment")
        elif self.status == "unclear" and self.source_quote is not None and self.evidence_support is None:
            raise ValueError("Unclear requirements with a source quote require an evidence_support assessment")
        return self


class ClassificationResult(BaseModel):
    requirements: list[ClassifiedRequirement]


class ClarificationQuestion(BaseModel):
    question: str
    related_requirement_id: str


class BriefDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    overview: str
    scope: str
    acceptance_criteria: list[str] = Field(default_factory=list)


class ProjectPlan(BaseModel):
    deliverables: list[str]
    clarification_questions: list[ClarificationQuestion]
    brief: BriefDraft


class ClarificationProjectPlan(BaseModel):
    """Narrative and structured specification sections generated from already validated session facts."""

    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    overview: str = Field(min_length=1, max_length=3000)
    scope: str = Field(min_length=1, max_length=8000)
    problem_statement: str = Field(default="", max_length=2000)
    objectives: list[str] = Field(default_factory=list, max_length=20)
    target_users: list[str] = Field(default_factory=list, max_length=20)
    user_roles_and_permissions: list[str] = Field(default_factory=list, max_length=20)
    features_and_modules: list[str] = Field(default_factory=list, max_length=30)
    non_functional_requirements: list[str] = Field(default_factory=list, max_length=20)
    technical_requirements: list[str] = Field(default_factory=list, max_length=20)
    technical_suggestions: list[str] = Field(default_factory=list, max_length=6)
    dependencies: list[str] = Field(default_factory=list, max_length=20)
    assumptions: list[str] = Field(default_factory=list, max_length=20)
    deliverables: list[str] = Field(default_factory=list, max_length=30)
    acceptance_criteria: list[str] = Field(default_factory=list, max_length=40)
    out_of_scope: list[str] = Field(default_factory=list, max_length=30)


class WorkflowEvidenceDraft(BaseModel):
    requirement_id: str
    excerpt: str


class WorkflowContentDraft(BaseModel):
    text: str
    evidence: list[WorkflowEvidenceDraft] = Field(default_factory=list)


class UserWorkflowStepDraft(BaseModel):
    action: WorkflowContentDraft
    system_response: WorkflowContentDraft | None = None


class UserWorkflowQuestionDraft(BaseModel):
    decision: str
    question: str
    related_requirement_id: str | None = None


class UserWorkflowDraft(BaseModel):
    title: str
    goal: WorkflowContentDraft
    steps: list[UserWorkflowStepDraft] = Field(default_factory=list)
    expected_outcome: WorkflowContentDraft
    open_questions: list[UserWorkflowQuestionDraft] = Field(default_factory=list)


class UserRoleDraft(BaseModel):
    name: str
    description: WorkflowContentDraft
    responsibilities: list[WorkflowContentDraft] = Field(default_factory=list)
    permissions: list[WorkflowContentDraft] = Field(default_factory=list)
    actions: list[WorkflowContentDraft] = Field(default_factory=list)
    relevant_features: list[WorkflowContentDraft] = Field(default_factory=list)
    evidence: list[WorkflowEvidenceDraft] = Field(default_factory=list)
    workflows: list[UserWorkflowDraft] = Field(default_factory=list)


class ClarificationUserRolesDraft(BaseModel):
    """Compact provider output for grounded user roles and workflow steps."""

    user_roles: list[UserRoleDraft] = Field(default_factory=list)


class TechnologySuggestionResult(BaseModel):
    """Optional implementation technology candidates, kept outside confirmed requirements."""

    model_config = ConfigDict(extra="forbid")
    suggestions: list[str] = Field(default_factory=list, max_length=6)


class PlainLanguageExplanationDraft(BaseModel):
    """Short educational explanation that cannot mutate project/session facts."""

    model_config = ConfigDict(extra="forbid")
    meaning: str = Field(min_length=1, max_length=400)
    example: str = Field(min_length=1, max_length=400)
    why_it_matters: str = Field(default="", max_length=400)


ClarificationInputType = Literal[
    "single_choice",
    "multiple_choice",
    "short_text",
    "long_text",
    "number",
    "date_time",
    "yes_no_followup",
    "structured_group",
]

MAX_DISCOVERY_QUESTIONS = 12


class StructuredFieldSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=120)
    field_type: Literal["text", "number", "time", "select"] = "text"
    placeholder: str | None = Field(default=None, max_length=160)
    options: list[str] = Field(default_factory=list, max_length=10)
    required: bool = False


class DiscoveryRecommendationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    recommended_decision: str = Field(default="", max_length=1000)
    explanation: str = Field(default="", max_length=1200)
    alternative_options: list[str] = Field(default_factory=list, max_length=6)
    recommendation: str = Field(min_length=5, max_length=1000)
    advantages: list[str] = Field(default_factory=list, max_length=5)
    limitations: list[str] = Field(default_factory=list, max_length=5)
    project_impact: str = Field(default="", max_length=1000)
    suggested_answer: str = Field(min_length=1, max_length=1000)


class ClarificationDecisionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: str = Field(min_length=3, max_length=240)
    reason: str = Field(min_length=3, max_length=500)
    category: str = Field(default="Core Functionality", min_length=2, max_length=80)
    input_type: ClarificationInputType = "single_choice"
    question: str = Field(min_length=5, max_length=500)
    why_needed: str = Field(min_length=3, max_length=500)
    helper_text: str | None = Field(default=None, max_length=400)
    placeholder: str | None = Field(default=None, max_length=240)
    suggested_options: list[str] = Field(default_factory=list, max_length=8)
    allow_multiple: bool = False
    allow_custom_answer: bool = True
    structured_fields: list[StructuredFieldSpec] = Field(default_factory=list, max_length=8)
    validation_rules: dict[str, Any] = Field(default_factory=dict)
    priority: Literal["required", "important", "optional"] = "important"
    # Kept as a compatibility field for callers that still consume a required flag.
    required: bool | None = None
    related_requirement_id: str | None = None

    @model_validator(mode="before")
    @classmethod
    def derive_priority_for_legacy_output(cls, value):
        if isinstance(value, dict):
            value = dict(value)
            if "priority" not in value and isinstance(value.get("required"), bool):
                value["priority"] = "required" if value["required"] else "optional"
            if value.get("allow_multiple") is True and "input_type" not in value:
                value["input_type"] = "multiple_choice"
            if value.get("input_type") == "multiple_choice":
                value["allow_multiple"] = True
        return value

    @model_validator(mode="after")
    def validate_required_matches_priority(self):
        expected_required = self.priority == "required"
        if self.required is not None and self.required != expected_required:
            raise ValueError("required must be true only when priority is required")
        self.required = expected_required
        if self.input_type == "multiple_choice":
            self.allow_multiple = True
        if self.input_type in {"single_choice", "multiple_choice"} and not self.suggested_options:
            raise ValueError("choice questions must provide at least one suggested option")
        if self.input_type == "yes_no_followup" and not self.suggested_options:
            self.suggested_options = ["Yes", "No", "Not sure yet"]
        return self


class ClarificationDecisionResult(BaseModel):
    # Adaptive discovery capacity; simple requests have 2-4, complex up to 12 across batches.
    decisions: list[ClarificationDecisionDraft] = Field(max_length=MAX_DISCOVERY_QUESTIONS)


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


class FeasibilityEvidenceRefDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: str | None = None
    question_id: str | None = None
    information_source: FeasibilityEvidenceSource
    source_quote: str | None = None
    answer_excerpt: str | None = None


class TechnicalFeasibilityDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    complexity_level: Literal["low", "medium", "high", "very_high", "insufficient_information"]
    risk_severity: RiskSeverity | None = None
    summary: str = Field(min_length=5, max_length=1200)
    technical_constraints: list[str] = Field(default_factory=list, max_length=15)
    implementation_challenges: list[str] = Field(default_factory=list, max_length=15)
    evidence_refs: list[FeasibilityEvidenceRefDraft] = Field(default_factory=list, max_length=20)


class BudgetFeasibilityDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    budget_provided: bool
    stated_budget: str | None = Field(default=None, max_length=200)
    vague_preference_noted: str | None = Field(default=None, max_length=240)
    budget_evidence: FeasibilityEvidenceRefDraft | None = None
    summary: str = Field(min_length=5, max_length=1200)
    cost_drivers: list[str] = Field(default_factory=list, max_length=15)
    risks: list[str] = Field(default_factory=list, max_length=15)


class TimelineFeasibilityDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    deadline_provided: bool
    stated_deadline: str | None = Field(default=None, max_length=200)
    vague_preference_noted: str | None = Field(default=None, max_length=240)
    deadline_evidence: FeasibilityEvidenceRefDraft | None = None
    summary: str = Field(min_length=5, max_length=1200)
    critical_path_risks: list[str] = Field(default_factory=list, max_length=15)


class DependencyItemDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=160)
    category: Literal[
        "external_api",
        "third_party_service",
        "hosting_infrastructure",
        "data_compliance",
        "integration",
    ]
    necessity: Literal["required_by_scope", "conditional_on_unresolved_decision", "optional"]
    reason: str = Field(min_length=5, max_length=600)
    evidence_refs: list[FeasibilityEvidenceRefDraft] = Field(default_factory=list, max_length=10)


class DependencyAnalysisDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    assessment_completeness: Literal["complete", "partial"] | None = None
    risk_severity: RiskSeverity | None = None
    summary: str = Field(min_length=5, max_length=1200)
    dependencies: list[DependencyItemDraft] = Field(default_factory=list, max_length=20)


class RequirementConflictDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conflict_type: Literal[
        "contradictory_requirements",
        "scope_vs_budget",
        "scope_vs_timeline",
        "incompatible_expectation",
        "scope_vs_out_of_scope",
    ]
    severity: RiskSeverity
    description: str = Field(min_length=5, max_length=800)
    plain_language_impact: str = Field(min_length=5, max_length=800)
    related_requirement_ids: list[str] = Field(min_length=1, max_length=10)
    evidence_refs: list[FeasibilityEvidenceRefDraft] = Field(default_factory=list, max_length=10)


class ConflictDetectionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DimensionStatus
    summary: str = Field(min_length=5, max_length=1200)
    conflicts: list[RequirementConflictDraft] = Field(default_factory=list, max_length=15)


class KnowledgeSourceRefDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=200)
    source: str = Field(min_length=1, max_length=240)
    source_type: str | None = Field(default=None, max_length=80)


class AdvisoryRecommendationDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Literal[
        "simpler_alternative",
        "scope_reduction",
        "phased_delivery",
        "risk_mitigation",
        "clarification_needed",
        "scope_management",
    ]
    title: str = Field(min_length=3, max_length=160)
    recommendation: str = Field(min_length=5, max_length=1000)
    plain_language_risk_addressed: str = Field(min_length=5, max_length=800)
    target_dimension: Literal[
        "technical",
        "budget",
        "timeline",
        "dependencies",
        "conflicts",
        "budget_and_timeline",
    ]
    related_requirement_ids: list[str] = Field(default_factory=list, max_length=10)
    source_references: list[KnowledgeSourceRefDraft] = Field(default_factory=list, max_length=5)


class FeasibilityDraft(BaseModel):
    """Structured LLM feasibility draft validated deterministically before returning."""

    model_config = ConfigDict(extra="forbid")
    overall_verdict: FeasibilityVerdict
    verdict_summary: str = Field(min_length=5, max_length=1200)
    information_gaps: list[str] = Field(default_factory=list, max_length=20)
    technical_feasibility: TechnicalFeasibilityDraft
    budget_feasibility: BudgetFeasibilityDraft
    timeline_feasibility: TimelineFeasibilityDraft
    dependency_analysis: DependencyAnalysisDraft
    conflict_detection: ConflictDetectionDraft
    recommendations: list[AdvisoryRecommendationDraft] = Field(default_factory=list, max_length=12)


# Keep this provider-facing schema deliberately simple. Gemini's constrained
# decoder can reject the strict model above because its many bounded arrays
# and strings multiply into a very large constraint space. The node validates
# its result with FeasibilityDraft immediately after generation, and the
# deterministic report validator continues to use FeasibilityDraft too.
class GeminiEvidenceRefDraft(BaseModel):
    requirement_id: str | None = None
    question_id: str | None = None
    information_source: str
    source_quote: str | None = None
    answer_excerpt: str | None = None


class GeminiTechnicalFeasibilityDraft(BaseModel):
    status: str
    complexity_level: str
    risk_severity: str | None = None
    summary: str
    technical_constraints: list[str] = Field(default_factory=list)
    implementation_challenges: list[str] = Field(default_factory=list)
    evidence_refs: list[GeminiEvidenceRefDraft] = Field(default_factory=list)


class GeminiBudgetFeasibilityDraft(BaseModel):
    status: str
    budget_provided: bool
    stated_budget: str | None = None
    vague_preference_noted: str | None = None
    budget_evidence: GeminiEvidenceRefDraft | None = None
    summary: str
    cost_drivers: list[str] = Field(default_factory=list)
    risks: list[str] = Field(default_factory=list)


class GeminiTimelineFeasibilityDraft(BaseModel):
    status: str
    deadline_provided: bool
    stated_deadline: str | None = None
    vague_preference_noted: str | None = None
    deadline_evidence: GeminiEvidenceRefDraft | None = None
    summary: str
    critical_path_risks: list[str] = Field(default_factory=list)


class GeminiDependencyItemDraft(BaseModel):
    name: str
    category: str
    necessity: str
    reason: str
    evidence_refs: list[GeminiEvidenceRefDraft] = Field(default_factory=list)


class GeminiDependencyAnalysisDraft(BaseModel):
    status: str
    assessment_completeness: str | None = None
    risk_severity: str | None = None
    summary: str
    dependencies: list[GeminiDependencyItemDraft] = Field(default_factory=list)


class GeminiRequirementConflictDraft(BaseModel):
    conflict_type: str
    severity: str
    description: str
    plain_language_impact: str
    related_requirement_ids: list[str]
    evidence_refs: list[GeminiEvidenceRefDraft] = Field(default_factory=list)


class GeminiConflictDetectionDraft(BaseModel):
    status: str
    summary: str
    conflicts: list[GeminiRequirementConflictDraft] = Field(default_factory=list)


class GeminiAdvisoryRecommendationDraft(BaseModel):
    category: str
    title: str
    recommendation: str
    plain_language_risk_addressed: str
    target_dimension: str
    related_requirement_ids: list[str] = Field(default_factory=list)


class GeminiFeasibilityDraft(BaseModel):
    """Unconstrained provider schema; output is parsed again with FeasibilityDraft."""

    overall_verdict: str
    verdict_summary: str
    information_gaps: list[str] = Field(default_factory=list)
    technical_feasibility: GeminiTechnicalFeasibilityDraft
    budget_feasibility: GeminiBudgetFeasibilityDraft
    timeline_feasibility: GeminiTimelineFeasibilityDraft
    dependency_analysis: GeminiDependencyAnalysisDraft
    conflict_detection: GeminiConflictDetectionDraft
    recommendations: list[GeminiAdvisoryRecommendationDraft] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Gemini-facing clarification decision schema
#
# ClarificationDecisionDraft has many bounded fields, nested models, Literal
# enums, and min/max constraints.  Gemini's constrained decoder multiplies all
# these states together and can exceed its serving limit.  This simpler schema
# is passed to Gemini; the output is re-parsed with ClarificationDecisionResult
# to enforce all business rules deterministically.
# ---------------------------------------------------------------------------

class GeminiClarificationDecisionDraft(BaseModel):
    """Unconstrained provider schema for one clarification decision."""
    decision: str
    reason: str
    category: str = "Core Functionality"
    input_type: str = "single_choice"
    question: str
    why_needed: str
    helper_text: str | None = None
    placeholder: str | None = None
    suggested_options: list[str] = Field(default_factory=list)
    allow_multiple: bool = False
    allow_custom_answer: bool = True
    priority: str = "important"
    related_requirement_id: str | None = None


class GeminiClarificationDecisionResult(BaseModel):
    """Unconstrained provider schema; output is re-parsed with ClarificationDecisionResult."""
    decisions: list[GeminiClarificationDecisionDraft] = Field(default_factory=list)
