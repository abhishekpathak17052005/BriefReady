"""Persistent in-app notifications API routes."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser, MessageResponse
from app.schemas.notification_schema import NotificationListResponse, NotificationResponse
from app.security.authentication import current_user
from app.services.notification_service import (
    list_my_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationListResponse)
def list_notifications(
    unread_only: bool = Query(default=False),
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    actor: AuthUser = Depends(current_user),
) -> NotificationListResponse:
    return list_my_notifications(actor, offset=offset, limit=limit, unread_only=unread_only)


@router.patch("/{notification_id}/read", response_model=NotificationResponse)
def read_single_notification(
    notification_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> NotificationResponse:
    return mark_notification_read(str(notification_id), actor)


@router.post("/read-all", response_model=MessageResponse)
def read_all_notifications(
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MessageResponse:
    count = mark_all_notifications_read(actor)
    return MessageResponse(message=f"Marked {count} notification(s) as read")
