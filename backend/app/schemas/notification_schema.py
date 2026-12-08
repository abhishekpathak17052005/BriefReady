"""Schemas for persistent in-app notifications."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# Invitation values remain readable for notification records stored before that workflow was removed.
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
    "PROJECT_MESSAGE_RECEIVED",
]


class NotificationResponse(BaseModel):
    id: str
    recipient_id: str
    type: NotificationType
    title: str
    message: str
    related_session_id: str | None = None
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
