from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from typing_extensions import Annotated

from app.schemas.brief_schema import ProjectDescription

SessionStatus = Literal["in_progress", "complete"]
SessionRequirementStatus = Literal["confirmed", "unclear", "missing"]
InformationSource = Literal["original_request", "client_answer", "none"]
ClarificationPriority = Literal["required", "important", "optional"]


class CreateClarificationSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_description: ProjectDescription


class SubmitClarificationAnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: Annotated[str, StringConstraints(max_length=4000)] | None = None
    selected_options: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]] | None = Field(
        default=None, max_length=12
    )
    skipped: bool = False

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
    features_and_modules: SpecStringList | None = Field(default=None, max_length=30)
    non_functional_requirements: SpecStringList | None = Field(default=None, max_length=20)
    technical_requirements: SpecStringList | None = Field(default=None, max_length=20)
    dependencies: SpecStringList | None = Field(default=None, max_length=20)
    assumptions: SpecStringList | None = Field(default=None, max_length=20)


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
    question: str
    why_needed: str
    suggested_options: list[str] = Field(min_length=1, max_length=9)
    allow_multiple: bool = False
    priority: ClarificationPriority = "optional"
    required: bool
    answer: str | None = None
    selected_options: list[str] = Field(default_factory=list)
    skipped: bool = False
    parent_question_id: str | None = None
    active: bool = True
    history: list[AnswerRevision] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def derive_legacy_priority(cls, value):
        if isinstance(value, dict) and "priority" not in value:
            value = dict(value)
            value["priority"] = "required" if value.get("required") is True else "optional"
        return value

    @model_validator(mode="after")
    def validate_answer_state(self):
        if self.required != (self.priority == "required"):
            raise ValueError("Only required-priority questions may block brief generation")
        if self.skipped and (self.answer is not None or self.required):
            raise ValueError("Only unanswered optional questions may be skipped")
        if self.answer is not None and not self.answer.strip():
            raise ValueError("Stored answers must contain non-whitespace text")
        return self


class SessionProgress(BaseModel):
    total_questions: int
    answered_questions: int
    skipped_questions: int
    remaining_questions: int
    completion_status: SessionStatus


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
        if self.progress != expected or self.status != expected.completion_status:
            raise ValueError("Clarification session progress is inconsistent")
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


def _expected_progress(questions: list[SessionQuestion]) -> dict[str, Any]:
    active = [question for question in questions if question.active]
    answered = sum(question.answer is not None and not question.skipped for question in active)
    skipped = sum(question.skipped for question in active)
    total = len(active)
    remaining = total - answered - skipped
    return {
        "total_questions": total,
        "answered_questions": answered,
        "skipped_questions": skipped,
        "remaining_questions": remaining,
        "completion_status": "complete" if remaining == 0 else "in_progress",
    }
