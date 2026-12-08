"""Persistent in-app notifications service for invitations and collaboration updates."""

from datetime import datetime, timezone
import logging
from uuid import uuid4

from app.database.mongodb import notifications_collection
from app.schemas.auth_schema import AuthUser
from app.schemas.invitation_schema import (
    NotificationListResponse,
    NotificationResponse,
    NotificationType,
)
from app.utils.exceptions import DatabaseError, NotFoundError

logger = logging.getLogger("briefready")


def _to_notification_response(doc: dict) -> NotificationResponse:
    return NotificationResponse(
        id=str(doc["_id"]),
        recipient_id=str(doc["recipient_id"]),
        type=doc["type"],
        title=str(doc["title"]),
        message=str(doc["message"]),
        related_session_id=doc.get("related_session_id"),
        related_invitation_id=doc.get("related_invitation_id"),
        link=doc.get("link"),
        is_read=bool(doc.get("is_read", False)),
        created_at=doc["created_at"],
        read_at=doc.get("read_at"),
    )


def create_notification(
    *,
    recipient_id: str,
    notification_type: NotificationType,
    title: str,
    message: str,
    related_session_id: str | None = None,
    related_invitation_id: str | None = None,
    link: str | None = None,
) -> NotificationResponse | None:
    """Persist an in-app notification for an authorized recipient user."""
    collection = notifications_collection()
    if collection is None:
        return None
    now = datetime.now(timezone.utc)
    document = {
        "_id": str(uuid4()),
        "recipient_id": recipient_id,
        "type": notification_type,
        "title": title.strip()[:160],
        "message": message.strip()[:600],
        "related_session_id": related_session_id,
        "related_invitation_id": related_invitation_id,
        "link": link,
        "is_read": False,
        "created_at": now,
        "read_at": None,
    }
    try:
        collection.insert_one(document)
    except Exception:
        logger.exception(
            "Failed to persist notification type=%s recipient_id=%s",
            notification_type,
            recipient_id,
        )
        return None
    return _to_notification_response(document)


def list_my_notifications(
    actor: AuthUser,
    *,
    offset: int = 0,
    limit: int = 20,
    unread_only: bool = False,
) -> NotificationListResponse:
    collection = notifications_collection()
    if collection is None:
        raise DatabaseError("Notification storage requires an active MongoDB connection")
    base_query: dict = {"recipient_id": actor.id}
    query = {**base_query, "is_read": False} if unread_only else base_query
    try:
        total = collection.count_documents(query)
        unread_count = collection.count_documents({**base_query, "is_read": False})
        docs = list(
            collection.find(query)
            .sort([("created_at", -1)])
            .skip(offset)
            .limit(limit)
        )
    except Exception as exc:
        raise DatabaseError("Notifications could not be retrieved") from exc
    return NotificationListResponse(
        items=[_to_notification_response(doc) for doc in docs],
        total=total,
        unread_count=unread_count,
        offset=offset,
        limit=limit,
    )


def mark_notification_read(notification_id: str, actor: AuthUser) -> NotificationResponse:
    collection = notifications_collection()
    if collection is None:
        raise DatabaseError("Notification storage requires an active MongoDB connection")
    now = datetime.now(timezone.utc)
    updated = collection.find_one_and_update(
        {"_id": notification_id, "recipient_id": actor.id},
        {"$set": {"is_read": True, "read_at": now}},
    )
    if updated is None:
        raise NotFoundError("Notification was not found")
    # Ensure read_at/is_read reflect the update even if a test mock returns the pre-update doc.
    updated = {**updated, "is_read": True, "read_at": updated.get("read_at") or now}
    return _to_notification_response(updated)


def mark_all_notifications_read(actor: AuthUser) -> int:
    collection = notifications_collection()
    if collection is None:
        raise DatabaseError("Notification storage requires an active MongoDB connection")
    now = datetime.now(timezone.utc)
    result = collection.update_many(
        {"recipient_id": actor.id, "is_read": False},
        {"$set": {"is_read": True, "read_at": now}},
    )
    return int(getattr(result, "modified_count", 0))
