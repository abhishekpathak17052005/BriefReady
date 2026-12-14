"""Contracts for AI-proposed, freelancer-reviewed implementation plans."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from typing_extensions import Annotated


TimelineLifecycleStatus = Literal[
    "AWAITING_FREELANCER_PLAN",
    "GENERATING",
    "DRAFT",
    "SUBMITTED_FOR_CLIENT_REVIEW",
    "CLIENT_FEEDBACK_RECEIVED",
    "REVISION_IN_PROGRESS",
    "APPROVED",
    "FAILED",
]

TimelineCommentType = Literal["COMMENT", "CHANGE_REQUEST", "FREELANCER_REPLY"]


class TimelinePhaseComment(BaseModel):
    comment_id: str
    plan_version: int = Field(ge=1)
    phase_id: str
    author_id: str
    author_name: str
    author_role: Literal["CLIENT", "FREELANCER", "ADMIN"]
    comment_type: TimelineCommentType = "COMMENT"
    body: str
    status: Literal["OPEN", "RESOLVED"] = "OPEN"
    created_at: datetime


class TimelinePhaseCommentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    phase_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=40)]
    comment_type: TimelineCommentType = "COMMENT"
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)]


class TimelinePhaseEditItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Annotated[str, StringConstraints(pattern=r"^PHASE-[0-9]{2}$")] | None = None
    order: int = Field(ge=1, le=12)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    objective: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=800)]
    tasks: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=16)
    deliverables: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=12)
    acceptance_criteria: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=16)
    depends_on: list[Annotated[str, StringConstraints(pattern=r"^PHASE-[0-9]{2}$")]] = Field(default_factory=list, max_length=12)
    related_requirement_ids: list[Annotated[str, StringConstraints(pattern=r"^(?:REQ|DEC)-[0-9]{3,}$")]] = Field(default_factory=list, max_length=30)
    duration_value: int | None = Field(default=None, ge=1, le=365)
    duration_unit: Literal["days", "weeks", "months"] = "days"
    start_date: str | None = None
    end_date: str | None = None


class ImplementationPlanDraftUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=1600)] | None = None
    phases: list[TimelinePhaseEditItem] = Field(min_length=1, max_length=12)
    submit_to_client: bool = False
    submission_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class GeminiImplementationPhaseDraft(BaseModel):
    """Simplified schema for Gemini structured output to avoid FSM serving state limits."""

    id: str = ""
    order: int = 1
    name: str
    objective: str
    tasks: list[str] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    depends_on: list[str] = Field(default_factory=list)
    related_requirement_ids: list[str] = Field(default_factory=list)

    @field_validator("tasks", "deliverables", "acceptance_criteria", mode="before")
    @classmethod
    def _coerce_str_to_list(cls, v: object) -> object:
        if isinstance(v, str):
            return [v] if v.strip() else []
        return v


class GeminiImplementationPlanDraft(BaseModel):
    """Gemini-safe structured output container converted to strict ImplementationPlanDraft."""

    summary: str
    phases: list[GeminiImplementationPhaseDraft] = Field(default_factory=list)
    scope_change_requests: list[str] = Field(default_factory=list)


class ImplementationPhaseDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Annotated[str, StringConstraints(pattern=r"^PHASE-[0-9]{2}$")]
    order: int = Field(ge=1, le=12)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    objective: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=800)]
    tasks: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=16)
    deliverables: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=12)
    acceptance_criteria: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]] = Field(min_length=1, max_length=16)
    depends_on: list[Annotated[str, StringConstraints(pattern=r"^PHASE-[0-9]{2}$")]] = Field(default_factory=list, max_length=12)
    related_requirement_ids: list[Annotated[str, StringConstraints(pattern=r"^(?:REQ|DEC)-[0-9]{3,}$")]] = Field(min_length=1, max_length=30)


PhaseExecutionStatus = Literal[
    "UPCOMING",
    "IN_PROGRESS",
    "SUBMITTED_FOR_REVIEW",
    "REVISION_REQUIRED",
    "COMPLETED",
    "BLOCKED",
]


class ImplementationPhase(ImplementationPhaseDraft):
    completed_at: datetime | None = None
    completed_by: str | None = None
    phase_id: str | None = None
    phase_number: int | None = None
    status: PhaseExecutionStatus = "UPCOMING"
    duration_value: int | None = None
    duration_unit: Literal["days", "weeks", "months"] = "days"
    start_date: str | None = None
    end_date: str | None = None
    progress_percentage: int = Field(default=0, ge=0, le=100)
    submitted_at: datetime | None = None
    submitted_by: str | None = None
    submission_note: str | None = None
    approved_by: str | None = None
    approved_at: datetime | None = None
    revision_reason: str | None = None
    updated_at: datetime | None = None


class ImplementationPlanDraft(BaseModel):
    """Strict Gemini output; project and approval metadata are added server-side."""

    model_config = ConfigDict(extra="forbid")

    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=1600)]
    phases: list[ImplementationPhaseDraft] = Field(min_length=2, max_length=12)
    scope_change_requests: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def validate_phase_order_and_dependencies(self):
        ids = [phase.id for phase in self.phases]
        if len(ids) != len(set(ids)):
            raise ValueError("Implementation phase IDs must be unique")
        if ids != [f"PHASE-{index:02d}" for index in range(1, len(ids) + 1)]:
            raise ValueError("Implementation phases must use sequential IDs and ordering")

        seen: set[str] = set()
        for phase in self.phases:
            if phase.order != len(seen) + 1:
                raise ValueError("Implementation phases must be ordered sequentially")
            if len(phase.depends_on) != len(set(phase.depends_on)):
                raise ValueError("A phase cannot list the same dependency more than once")
            if any(dependency not in seen for dependency in phase.depends_on):
                raise ValueError("A phase can depend only on an earlier phase")
            if len(phase.related_requirement_ids) != len(set(phase.related_requirement_ids)):
                raise ValueError("A phase cannot repeat a related requirement")
            seen.add(phase.id)
        return self


class ImplementationPlanFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    feedback: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2000)]


class ImplementationPlanApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class ImplementationPhaseCompletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)


class PhaseTransitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class PhaseRevisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_version: int = Field(ge=1)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]


class ProjectReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int = Field(ge=1, le=5)
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None


class ProjectReviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    review_id: str
    session_id: str
    plan_id: str
    plan_version: int = Field(ge=1)
    freelancer_id: str
    freelancer_name: str
    rating: int = Field(ge=1, le=5)
    comment: str | None = None
    created_at: datetime


class ImplementationPlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_id: str
    session_id: str
    version: int = Field(ge=1)
    status: Literal["freelancer_review", "client_review", "approved"]
    timeline_lifecycle_status: TimelineLifecycleStatus = "DRAFT"
    author_id: str | None = None
    author_name: str | None = None
    client_feedback_received: bool = False
    phase_comments: list[TimelinePhaseComment] = Field(default_factory=list)
    summary: str
    phases: list[ImplementationPhase] = Field(default_factory=list)
    scope_change_requests: list[str] = Field(default_factory=list)
    requirements_contract_version: str
    source_session_revision: int = Field(ge=0)
    source_brief_version: int | None = Field(default=None, ge=1)
    source_feasibility_report_id: str | None = None
    provisional: bool = False
    provisional_reasons: list[str] = Field(default_factory=list)
    is_stale: bool = False
    stale_reason: str | None = None
    visible_to_client: bool = True
    review_message: str | None = None
    revision_feedback: str | None = None
    freelancer_approved_at: datetime | None = None
    client_approved_at: datetime | None = None
    agreement_id: str | None = None
    agreement_version: int | None = None
    total_duration: str | None = None
    planned_start_date: str | None = None
    planned_completion_date: str | None = None
    schedule_is_draft: bool = False
    schedule_conflict_warning: str | None = None
    auto_generated_from_agreement: bool = False
    created_at: datetime
    updated_at: datetime
