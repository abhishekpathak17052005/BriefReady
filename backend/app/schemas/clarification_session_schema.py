from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from typing_extensions import Annotated

from app.schemas.brief_schema import ProjectDescription
from app.schemas.project_input_schema import StructuredProjectInputs, WebsiteReferenceSummary
from app.schemas.clarification_brief_schema import BriefUserRole, validate_unique_user_roles

SessionStatus = Literal["in_progress", "complete"]
SessionRequirementStatus = Literal["confirmed", "unclear", "missing"]
InformationSource = Literal["original_request", "client_answer", "none"]
ClarificationPriority = Literal["required", "important", "optional"]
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


class CreateClarificationSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_description: ProjectDescription
    structured_inputs: StructuredProjectInputs | None = None
    voice_transcript: str | None = Field(default=None, max_length=10000)
    website_references: list[WebsiteReferenceSummary] = Field(default_factory=list, max_length=5)
    attachment_file_ids: list[str] = Field(default_factory=list, max_length=12)


class SubmitClarificationAnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: Annotated[str, StringConstraints(max_length=4000)] | None = None
    selected_options: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]] | None = Field(
        default=None, max_length=12
    )
    skipped: bool = False
    recommendation_accepted: bool = False
    additional_context: Annotated[str, StringConstraints(max_length=1000)] | None = None

    @model_validator(mode="after")
    def validate_answer_or_skip(self):
        if self.skipped:
            if self.answer is not None or self.selected_options:
                raise ValueError("A skipped question cannot also have an answer")
            return self
        if self.selected_options:
            cleaned = list(dict.fromkeys(opt.strip() for opt in self.selected_options if opt.strip()))
            self.selected_options = cleaned or None
            if (self.answer is None or not self.answer.strip()) and cleaned:
                self.answer = ", ".join(cleaned)
        if self.answer is None or not self.answer.strip():
            raise ValueError("An answer must contain non-whitespace text")
        return self


SpecStringList = list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]]


class UpdateClarificationBriefRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    overview: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    scope: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    deliverables: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]] = Field(max_length=30)
    acceptance_criteria: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]] = Field(max_length=40)
    out_of_scope: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]] = Field(max_length=30)
    problem_statement: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    objectives: SpecStringList | None = Field(default=None, max_length=20)
    target_users: SpecStringList | None = Field(default=None, max_length=20)
    user_roles_and_permissions: SpecStringList | None = Field(default=None, max_length=20)
    user_roles: list[BriefUserRole] | None = Field(default=None, max_length=12)
    features_and_modules: SpecStringList | None = Field(default=None, max_length=30)
    non_functional_requirements: SpecStringList | None = Field(default=None, max_length=20)
    technical_requirements: SpecStringList | None = Field(default=None, max_length=20)
    dependencies: SpecStringList | None = Field(default=None, max_length=20)
    assumptions: SpecStringList | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def validate_user_roles(self):
        if self.user_roles is not None:
            validate_unique_user_roles(self.user_roles)
        return self


class ExplainClarificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    term: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]
    question_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None
    requirement_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None

    @model_validator(mode="after")
    def require_session_context(self):
        if self.question_id is None and self.requirement_id is None:
            raise ValueError("A question_id or requirement_id is required")
        return self


class PlainLanguageExplanation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    meaning: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
    example: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
    why_it_matters: Annotated[str, StringConstraints(strip_whitespace=True, max_length=400)] = ""

    @model_validator(mode="after")
    def limit_total_output(self):
        if sum(map(len, (self.meaning, self.example, self.why_it_matters))) > 1000:
            raise ValueError("Explanation must not exceed 1,000 characters")
        return self


class AnswerRevision(BaseModel):
    previous_answer: str | None
    previous_skipped: bool
    answer: str | None
    skipped: bool
    changed_at: datetime


class SessionRequirement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    requirement: str
    status: SessionRequirementStatus
    reason: str
    priority: ClarificationPriority = "important"
    source_quote: str | None = None
    evidence: dict[str, Any] | None = None
    client_answer: str | None = None
    information_source: InformationSource = "none"
    active: bool = True
    based_on_requirement_id: str | None = None
    parent_decision_id: str | None = None

    @model_validator(mode="after")
    def validate_information_source(self):
        if self.status == "missing" and self.source_quote is not None:
            raise ValueError("Missing session requirements must not have a source quote")
        if self.information_source == "client_answer":
            if self.status != "confirmed" or self.client_answer is None or not self.client_answer.strip():
                raise ValueError("A client-answer requirement must be explicitly answered and confirmed")
        elif self.client_answer is not None:
            raise ValueError("Client answers must be stored separately with client_answer as their source")
        if self.status == "confirmed" and self.information_source == "none":
            raise ValueError("Unanswered decisions cannot be confirmed")
        if self.status == "confirmed" and self.information_source == "original_request":
            if not self.source_quote or not (self.evidence or {}).get("verified", False):
                raise ValueError("Confirmed source requirements need verified original-request evidence")
        return self


class SessionQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    requirement_id: str
    category: str = "Core Functionality"
    input_type: ClarificationInputType = "single_choice"
    question: str
    why_needed: str
    helper_text: str | None = None
    placeholder: str | None = None
    suggested_options: list[str] = Field(default_factory=list, max_length=9)
    allow_multiple: bool = False
    allow_custom_answer: bool = True
    structured_fields: list[dict[str, Any]] = Field(default_factory=list)
    validation_rules: dict[str, Any] = Field(default_factory=dict)
    priority: ClarificationPriority = "optional"
    required: bool
    answer: str | None = None
    selected_options: list[str] = Field(default_factory=list)
    skipped: bool = False
    deferred: bool = False
    ai_recommendation: dict[str, Any] | None = None
    recommendation_status: Literal["none", "pending_review", "accepted", "rejected"] = "none"
    additional_context: str | None = None
    parent_question_id: str | None = None
    active: bool = True
    history: list[AnswerRevision] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def derive_legacy_priority(cls, value):
        if isinstance(value, dict):
            value = dict(value)
            if "priority" not in value:
                value["priority"] = "required" if value.get("required") is True else "optional"
            if value.get("allow_multiple") is True and "input_type" not in value:
                value["input_type"] = "multiple_choice"
        return value

    @model_validator(mode="after")
    def validate_answer_state(self):
        if self.required != (self.priority == "required"):
            raise ValueError("Only required-priority questions may block brief generation")
        if self.skipped and (self.answer is not None or self.required):
            raise ValueError("Only unanswered optional questions may be skipped")
        if self.answer is not None and not self.answer.strip():
            raise ValueError("Stored answers must contain non-whitespace text")
        if self.input_type in {"single_choice", "multiple_choice"} and not self.suggested_options:
            raise ValueError("Choice questions must include at least one suggested option")
        return self


class SessionProgress(BaseModel):
    total_questions: int
    answered_questions: int
    skipped_questions: int
    remaining_questions: int
    completion_status: SessionStatus
    required_total: int = 0
    required_answered: int = 0
    required_remaining: int = 0
    important_total: int = 0
    important_answered: int = 0
    important_remaining: int = 0
    optional_total: int = 0
    optional_answered: int = 0
    resolved_decisions: int = 0


class ClarificationSessionResponse(BaseModel):
    session_id: str
    generated_brief_id: str | None = None
    generated_brief_history: list[str] = Field(default_factory=list)
    original_request: str
    requirements: list[SessionRequirement]
    questions: list[SessionQuestion]
    current_question: SessionQuestion | None
    progress: SessionProgress
    status: SessionStatus
    created_at: datetime
    updated_at: datetime
    revision: int = 0

    @model_validator(mode="after")
    def validate_session_links_and_progress(self):
        requirement_by_id = {item.id: item for item in self.requirements}
        question_by_id = {item.id: item for item in self.questions}
        if len(requirement_by_id) != len(self.requirements):
            raise ValueError("Clarification session requirement IDs must be unique")
        if len(question_by_id) != len(self.questions):
            raise ValueError("Clarification session question IDs must be unique")
        for question in self.questions:
            requirement = requirement_by_id.get(question.requirement_id)
            if requirement is None:
                raise ValueError("Clarification question references an unknown decision")
            if question.active and not requirement.active:
                raise ValueError("Active clarification questions must link to active decisions")
            if question.parent_question_id is not None and question.parent_question_id not in question_by_id:
                raise ValueError("Follow-up question references an unknown parent question")
        expected = SessionProgress.model_validate(_expected_progress(self.questions))
        core_matches = (
            self.progress.total_questions == expected.total_questions
            and self.progress.answered_questions == expected.answered_questions
            and self.progress.skipped_questions == expected.skipped_questions
            and self.progress.remaining_questions == expected.remaining_questions
            and self.progress.completion_status == expected.completion_status
        )
        if not core_matches or self.status != expected.completion_status:
            raise ValueError("Clarification session progress is inconsistent")
        self.progress = expected
        expected_current = next(
            (
                question for question in self.questions
                if question.active and question.answer is None and not question.skipped
            ),
            None,
        )
        if self.current_question != expected_current:
            raise ValueError("Clarification session current question is inconsistent")
        return self


class ProjectListItem(BaseModel):
    session_id: str
    original_request: str
    status: SessionStatus
    created_at: datetime
    updated_at: datetime
    revision: int = 0
    has_brief: bool = False
    progress: SessionProgress


class ProjectListResponse(BaseModel):
    items: list[ProjectListItem]
    total: int
    offset: int
    limit: int


class RequirementsContractScope(BaseModel):
    brief_id: str | None = None
    brief_version: int | None = None
    draft_status: str | None = None
    title: str | None = None
    overview: str | None = None
    scope: str | None = None
    deliverables: list[str] = Field(default_factory=list)
    out_of_scope: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    non_functional_requirements: list[str] = Field(default_factory=list)
    technical_requirements: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)


class RequirementsOutputContract(BaseModel):
    """Stable versioned requirements contract consumed by Agent 2 (feasibility, pricing, milestones)."""

    contract_version: str = "1.0"
    session_id: str
    original_request: str
    session_status: SessionStatus
    session_revision: int = 0
    confirmed_requirements: list[SessionRequirement] = Field(default_factory=list)
    unclear_requirements: list[SessionRequirement] = Field(default_factory=list)
    missing_requirements: list[SessionRequirement] = Field(default_factory=list)
    client_approved_decisions: list[SessionRequirement] = Field(default_factory=list)
    explicit_constraints: list[SessionRequirement] = Field(default_factory=list)
    unresolved_questions: list[SessionQuestion] = Field(default_factory=list)
    project_scope_and_deliverables: RequirementsContractScope = Field(default_factory=RequirementsContractScope)


class DiscoveryRecommendationResponse(BaseModel):
    question_id: str
    recommended_decision: str = ""
    explanation: str = ""
    alternative_options: list[str] = Field(default_factory=list)
    recommendation: str
    advantages: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    project_impact: str = ""
    suggested_answer: str
    status: Literal["pending_review", "accepted", "rejected"] = "pending_review"


class CoverageDimensionItem(BaseModel):
    dimension: str
    status: Literal["sufficiently_specified", "partially_specified", "missing", "not_applicable"]
    evidence_note: str


class DiscoverySummaryResponse(BaseModel):
    session_id: str
    confirmed_requirements: list[SessionRequirement] = Field(default_factory=list)
    ai_suggestions_accepted: list[SessionRequirement] = Field(default_factory=list)
    important_decisions_deferred: list[SessionQuestion] = Field(default_factory=list)
    missing_information: list[SessionQuestion] = Field(default_factory=list)
    potential_scope_risks: list[str] = Field(default_factory=list)
    coverage_checklist: list[CoverageDimensionItem] = Field(default_factory=list)
    can_complete_discovery: bool = False


def _expected_progress(questions: list[SessionQuestion]) -> dict[str, Any]:
    active = [question for question in questions if question.active]
    answered = sum(question.answer is not None and not question.skipped for question in active)
    skipped = sum(question.skipped for question in active)
    total = len(active)
    remaining = total - answered - skipped
    req_q = [q for q in active if q.priority == "required"]
    imp_q = [q for q in active if q.priority == "important"]
    opt_q = [q for q in active if q.priority == "optional"]
    req_ans = sum(q.answer is not None and not q.skipped for q in req_q)
    imp_ans = sum(q.answer is not None and not q.skipped for q in imp_q)
    opt_ans = sum(q.answer is not None and not q.skipped for q in opt_q)
    return {
        "total_questions": total,
        "answered_questions": answered,
        "skipped_questions": skipped,
        "remaining_questions": remaining,
        "completion_status": "complete" if remaining == 0 else "in_progress",
        "required_total": len(req_q),
        "required_answered": req_ans,
        "required_remaining": len(req_q) - req_ans,
        "important_total": len(imp_q),
        "important_answered": imp_ans,
        "important_remaining": sum(1 for q in imp_q if q.answer is None and not q.skipped),
        "optional_total": len(opt_q),
        "optional_answered": opt_ans,
        "resolved_decisions": answered,
    }
