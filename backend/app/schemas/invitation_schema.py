"""Pydantic schemas for Phase 3 project invitations and in-app notifications."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

InvitationStatus = Literal["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"]
NotificationType = Literal[
    "INVITATION_RECEIVED",
    "INVITATION_ACCEPTED",
    "INVITATION_DECLINED",
    "INVITATION_CANCELLED",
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
