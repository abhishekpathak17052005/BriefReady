"""Pydantic schemas for Phase 3 project invitations and in-app notifications."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated
from typing import Any

from app.schemas.clarification_session_schema import ClarificationSessionResponse, SessionRequirement
from app.schemas.feasibility_schema import FeasibilityReportResponse

InvitationStatus = Literal["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"]
NotificationType = Literal[
    "INVITATION_RECEIVED",
    "INVITATION_ACCEPTED",
    "INVITATION_DECLINED",
    "INVITATION_CANCELLED",
    "PROJECT_ASSIGNED",
    "PROJECT_ASSIGNMENT_REVOKED",
    "REQUIREMENTS_PHASE_COMPLETED",
    "PROJECT_BRIEF_READY",
    "PROJECT_BRIEF_UPDATED",
    "PROJECT_BRIEF_APPROVED",
    "FEASIBILITY_REPORT_READY",
    "FEASIBILITY_PLAN_APPROVAL_UPDATED",
    "EXECUTION_PHASE_COMPLETED",
    "PROJECT_MESSAGE_RECEIVED",
]

SafeIdStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
InvitationMessageStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class CreateSessionInvitationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    freelancer_id: SafeIdStr
    message: InvitationMessageStr


class CreateInvitationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session_id: UUID
    freelancer_id: SafeIdStr
    message: InvitationMessageStr


class InvitationResponse(BaseModel):
    id: str
    session_id: str
    freelancer_id: str
    freelancer_name: str
    client_id: str
    client_name: str
    message: str
    project_title: str
    project_summary: str
    status: InvitationStatus
    created_at: datetime
    updated_at: datetime
    responded_at: datetime | None = None
    cancelled_at: datetime | None = None


class InvitationBriefReview(BaseModel):
    """Project brief data shared only with an invited project collaborator."""

    model_config = ConfigDict(extra="forbid")
    brief_id: str
    brief_version: int = 1
    draft_status: str
    title: str | None = None
    overview: str | None = None
    scope: str | None = None
    acceptance_criteria: list[str] = Field(default_factory=list)
    requirements: list[SessionRequirement] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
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
    clarification_questions: list[dict[str, Any]] = Field(default_factory=list)
    unresolved_decisions: list[dict[str, Any]] = Field(default_factory=list)
    missing_information: list[dict[str, Any]] = Field(default_factory=list)
    section_approvals: dict[str, str] = Field(default_factory=dict)


class InvitationProjectReviewResponse(BaseModel):
    """Sanitized project context a freelancer can review before accepting an invitation."""

    project_title: str
    session: ClarificationSessionResponse
    brief: InvitationBriefReview | None = None
    feasibility_report: FeasibilityReportResponse | None = None


class InvitationListResponse(BaseModel):
    items: list[InvitationResponse]
    total: int
    offset: int
    limit: int


class NotificationResponse(BaseModel):
    id: str
    recipient_id: str
    type: NotificationType
    title: str
    message: str
    related_session_id: str | None = None
    related_invitation_id: str | None = None
    link: str | None = None
    is_read: bool = False
    created_at: datetime
    read_at: datetime | None = None


class NotificationListResponse(BaseModel):
    items: list[NotificationResponse] = Field(default_factory=list)
    total: int
    unread_count: int
    offset: int
    limit: int
