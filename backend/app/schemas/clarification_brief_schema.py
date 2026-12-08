from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

from app.schemas.brief_schema import BriefResponse

ApprovalState = Literal["draft", "approved", "needs_revision"]
ALLOWED_APPROVAL_SECTIONS = frozenset({
    "overview",
    "scope",
    "requirements",
    "deliverables",
    "acceptance_criteria",
    "technical_spec",
})


class BriefUnresolvedDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: str
    description: str
    status: Literal["unclear", "missing"]
    reason: str
    skipped: bool = False
    question_id: str | None = None


class BriefSectionApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: ApprovalState = "draft"
    updated_by_id: str | None = None
    updated_by_name: str | None = None
    updated_by_role: str | None = None
    note: str | None = None
    updated_at: datetime | None = None


class BriefChangeEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = 1
    actor_id: str
    actor_name: str
    actor_role: str
    action: Literal["generated", "updated", "section_approval_updated"]
    sections_changed: list[str] = Field(default_factory=list)
    summary: str
    changed_at: datetime


class UpdateBriefSectionApprovalsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_approvals: dict[str, ApprovalState] = Field(min_length=1, max_length=12)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class DesignParameterSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: Literal["theme_colors", "font_style", "animation_3d"]
    label: str
    status: Literal["confirmed", "missing_rollback_to_client", "not_specified"]
    selected_value: str | None = None
    question_id: str | None = None
    note: str


class ClarificationBriefResponse(BriefResponse):
    """Session-generated brief with explicit review, spec sections, approvals, and change history."""

    clarification_session_id: str
    brief_version: int = 1
    draft_status: Literal["draft_awaiting_client_review", "approved"] = "draft_awaiting_client_review"
    out_of_scope: list[str] = Field(default_factory=list)
    problem_statement: str = ""
    objectives: list[str] = Field(default_factory=list)
    target_users: list[str] = Field(default_factory=list)
    user_roles_and_permissions: list[str] = Field(default_factory=list)
    features_and_modules: list[str] = Field(default_factory=list)
    non_functional_requirements: list[str] = Field(default_factory=list)
    technical_requirements: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    proceeded_with_unresolved: bool = False
    design_parameters: list[DesignParameterSpec] = Field(default_factory=list)
    section_approvals: dict[str, BriefSectionApproval] = Field(default_factory=dict)
    change_history: list[BriefChangeEntry] = Field(default_factory=list)
    unresolved_decisions: list[BriefUnresolvedDecision] = Field(default_factory=list)
    missing_information: list[BriefUnresolvedDecision] = Field(default_factory=list)
    technical_suggestions: list[str] = Field(default_factory=list)
