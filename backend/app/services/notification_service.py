"""Persistent in-app notifications service and permission-scoped transactional emails."""

from collections.abc import Callable
from datetime import datetime, timezone
import logging
from uuid import uuid4

from app.database.mongodb import notifications_collection, users_collection
from app.integrations.email_integration import (
    build_safe_action_url,
    email_delivery_configured,
    queue_transactional_email,
)
from app.integrations.email_templates import RenderedEmail, render_email_layout
from app.schemas.auth_schema import AuthUser
from app.schemas.notification_schema import (
    NotificationListResponse,
    NotificationResponse,
    NotificationType,
)
from app.utils.exceptions import DatabaseError, NotFoundError

logger = logging.getLogger("briefready")

# Chat messages, request negotiation chatter, and routine brief edits stay in-app only.
_NON_EMAIL_NOTIFICATION_TYPES: frozenset[str] = frozenset({
    "PROJECT_BRIEF_UPDATED",
    "PROJECT_MESSAGE_RECEIVED",
    "PROJECT_REQUEST_NEGOTIATION",
})


def _recipient_authorized_for_project(
    recipient_doc: dict,
    *,
    session_document: dict | None = None,
    allowed_recipient_id: str | None = None,
) -> bool:
    """Enforce account active status and project authorization before dispatching email."""
    if recipient_doc.get("status", "ACTIVE") != "ACTIVE":
        return False
    email = str(recipient_doc.get("email") or "").strip()
    if not email or "@" not in email:
        return False
    if session_document is None:
        return True

    recipient_id = str(recipient_doc.get("_id") or "")
    role = str(recipient_doc.get("role") or "").upper()
    if role == "ADMIN":
        return True
    if allowed_recipient_id and recipient_id == str(allowed_recipient_id):
        return True
    owner_id = str(session_document.get("owner_id") or "")
    if owner_id and recipient_id == owner_id and role == "CLIENT":
        return True
    assigned_ids = {str(item) for item in (session_document.get("assigned_freelancer_ids") or []) if item}
    if recipient_id in assigned_ids and role == "FREELANCER":
        return True
    return False


def _load_recipient_user(recipient_id: str) -> dict | None:
    users = users_collection()
    if users is None:
        return None
    return users.find_one(
        {"_id": str(recipient_id)},
        {"email": 1, "role": 1, "status": 1, "full_name": 1},
    )


def send_templated_notification_email(
    *,
    recipient_id: str,
    rendered_email: RenderedEmail,
    event_type: str,
    idempotency_key: str,
    session_document: dict | None = None,
    allowed_recipient_id: str | None = None,
) -> bool:
    """Queue a pre-rendered transactional email after verifying recipient authorization."""
    if not email_delivery_configured():
        return False
    recipient_doc = _load_recipient_user(recipient_id)
    if not recipient_doc or not _recipient_authorized_for_project(
        recipient_doc,
        session_document=session_document,
        allowed_recipient_id=allowed_recipient_id,
    ):
        return False
    return queue_transactional_email(
        recipient=str(recipient_doc["email"]),
        subject=rendered_email.subject,
        text=rendered_email.text,
        html=rendered_email.html,
        idempotency_key=idempotency_key,
        event_type=event_type,
    )


def _queue_notification_email(
    document: dict,
    *,
    rendered_email: RenderedEmail | None = None,
    email_idempotency_key: str | None = None,
    email_event_type: str | None = None,
    session_document: dict | None = None,
    allowed_recipient_id: str | None = None,
) -> None:
    if not email_delivery_configured():
        return
    notification_type = str(document.get("type") or "")
    if rendered_email is None and notification_type in _NON_EMAIL_NOTIFICATION_TYPES:
        return

    recipient_doc = _load_recipient_user(str(document["recipient_id"]))
    if not recipient_doc or not _recipient_authorized_for_project(
        recipient_doc,
        session_document=session_document,
        allowed_recipient_id=allowed_recipient_id,
    ):
        return

    rendered = rendered_email
    if rendered is None:
        action_url = build_safe_action_url(document.get("link"))
        title = str(document["title"])
        message = str(document["message"])
        rendered = render_email_layout(
            subject=f"BriefReady: {title}",
            preview_text=message,
            eyebrow="Project Update",
            heading=title,
            summary=message,
            cta_label="Open in BriefReady",
            cta_url=action_url,
        )

    event_label = email_event_type or notification_type.lower() or "notification"
    idem_key = email_idempotency_key or f"notification:{document['_id']}"
    queue_transactional_email(
        recipient=str(recipient_doc["email"]),
        subject=rendered.subject,
        text=rendered.text,
        html=rendered.html,
        idempotency_key=idem_key,
        event_type=event_label,
    )


def _to_notification_response(doc: dict) -> NotificationResponse:
    return NotificationResponse(
        id=str(doc["_id"]),
        recipient_id=str(doc["recipient_id"]),
        type=doc["type"],
        title=str(doc["title"]),
        message=str(doc["message"]),
        related_session_id=doc.get("related_session_id"),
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
    link: str | None = None,
    required: bool = False,
    send_email: bool = True,
    rendered_email: RenderedEmail | None = None,
    email_idempotency_key: str | None = None,
    email_event_type: str | None = None,
    session_document: dict | None = None,
    allowed_recipient_id: str | None = None,
) -> NotificationResponse | None:
    """Persist an in-app notification first, then enqueue best-effort transactional email."""
    collection = notifications_collection()
    if collection is None:
        if required:
            raise DatabaseError("Notification storage is unavailable")
        return None
    now = datetime.now(timezone.utc)
    document = {
        "_id": str(uuid4()),
        "recipient_id": recipient_id,
        "type": notification_type,
        "title": title.strip()[:160],
        "message": message.strip()[:600],
        "related_session_id": related_session_id,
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
        if required:
            raise DatabaseError("Notification could not be saved")
        return None
    if send_email:
        try:
            _queue_notification_email(
                document,
                rendered_email=rendered_email,
                email_idempotency_key=email_idempotency_key,
                email_event_type=email_event_type,
                session_document=session_document,
                allowed_recipient_id=allowed_recipient_id,
            )
        except Exception:
            # Mail is best effort; a provider failure must not undo the saved DB update or in-app activity.
            logger.exception("Could not queue transactional email for notification type=%s", notification_type)
    return _to_notification_response(document)


def notify_project_participants(
    session_document: dict,
    *,
    actor_id: str,
    notification_type: NotificationType,
    title: str,
    message: str,
    related_session_id: str,
    link: str,
    send_email: bool = True,
    email_renderer: Callable[[str], RenderedEmail] | None = None,
    email_idempotency_prefix: str | None = None,
    email_event_type: str | None = None,
) -> None:
    """Notify authorized project participants other than the actor who triggered the update."""
    recipients = {str(item) for item in session_document.get("assigned_freelancer_ids", []) if item}
    owner_id = session_document.get("owner_id")
    if owner_id:
        recipients.add(str(owner_id))
    recipients.discard(actor_id)
    for recipient_id in recipients:
        rendered = email_renderer(recipient_id) if (send_email and email_renderer is not None) else None
        idem_key = f"{email_idempotency_prefix}:{recipient_id}" if email_idempotency_prefix else None
        create_notification(
            recipient_id=recipient_id,
            notification_type=notification_type,
            title=title,
            message=message,
            related_session_id=related_session_id,
            link=link,
            send_email=send_email,
            rendered_email=rendered,
            email_idempotency_key=idem_key,
            email_event_type=email_event_type,
            session_document=session_document,
        )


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
