"""Project chat service for assigned client-freelancer collaboration."""

from datetime import datetime, timezone
import logging
from uuid import uuid4

logger = logging.getLogger("briefready")

from app.core.encryption import EncryptionError, decrypt_brief_document, decrypt_text, encrypt_text
from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    project_messages_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.notification_schema import NotificationType
from app.schemas.project_chat_schema import (
    ProjectChatParticipant,
    ProjectChatThreadListResponse,
    ProjectChatThreadSummary,
    ProjectMessageListResponse,
    ProjectMessageResponse,
)
from app.security.resource_access import SessionIdentifier, project_list_query, require_project_document
from app.services.notification_service import notify_project_participants
from app.utils.exceptions import DatabaseError, InvalidInputError


def _truncate_text(text: str, limit: int) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= limit:
        return cleaned
    return f"{cleaned[: limit - 1].rstrip()}…"


def _extract_project_context(session_doc: dict) -> tuple[str, str]:
    session_id = str(session_doc.get("session_id") or session_doc["_id"])
    brief_id = session_doc.get("generated_brief_id")
    briefs = briefs_collection()
    if briefs is not None and isinstance(brief_id, str) and brief_id:
        try:
            brief_doc = decrypt_brief_document(
                briefs.find_one({"clarification_session_id": session_id, "brief_id": brief_id})
            )
        except EncryptionError:
            logger.warning(
                "Could not decrypt brief for project chat context session_id=%s brief_id=%s; falling back to session request.",
                session_id,
                brief_id,
            )
            brief_doc = None
        if brief_doc and isinstance(brief_doc.get("brief"), dict):
            title = str(brief_doc["brief"].get("title", "")).strip()
            overview = str(brief_doc["brief"].get("overview", "")).strip()
            if title:
                return _truncate_text(title, 140), _truncate_text(
                    overview or str(session_doc.get("original_request", "")),
                    500,
                )

    original = str(session_doc.get("original_request", "")).strip() or "BriefReady Project"
    first_sentence = original.split(".")[0].strip() or original
    return _truncate_text(first_sentence, 90), _truncate_text(original, 500)


def _canonical_session_id(session_doc: dict) -> str:
    return str(session_doc.get("session_id") or session_doc["_id"])


def _load_users_map(user_ids: set[str]) -> dict[str, ProjectChatParticipant]:
    if not user_ids:
        return {}
    users = users_collection()
    if users is None:
        return {}
    docs = list(users.find({"_id": {"$in": list(user_ids)}}, {"full_name": 1, "role": 1}))
    result: dict[str, ProjectChatParticipant] = {}
    for doc in docs:
        uid = str(doc["_id"])
        role = str(doc.get("role") or "FREELANCER").upper()
        if role not in {"CLIENT", "FREELANCER", "ADMIN"}:
            role = "FREELANCER"
        result[uid] = ProjectChatParticipant(
            id=uid,
            full_name=str(doc.get("full_name") or "User"),
            role=role,  # type: ignore[arg-type]
        )
    return result


def _session_participants(
    session_doc: dict,
    users_map: dict[str, ProjectChatParticipant],
) -> tuple[ProjectChatParticipant | None, list[ProjectChatParticipant]]:
    owner_id = str(session_doc.get("owner_id") or "")
    client = users_map.get(owner_id) if owner_id else None
    if owner_id and client is None:
        client = ProjectChatParticipant(id=owner_id, full_name="Client", role="CLIENT")

    freelancers: list[ProjectChatParticipant] = []
    for raw_id in session_doc.get("assigned_freelancer_ids") or []:
        fid = str(raw_id)
        if not fid:
            continue
        freelancers.append(
            users_map.get(fid) or ProjectChatParticipant(id=fid, full_name="Freelancer", role="FREELANCER")
        )
    return client, freelancers


def _to_message_response(doc: dict, actor_id: str) -> ProjectMessageResponse:
    read_by = {str(uid) for uid in (doc.get("read_by_user_ids") or [])}
    sender_id = str(doc["sender_id"])
    canonical_id = str(doc["session_id"])
    return ProjectMessageResponse(
        id=str(doc["_id"]),
        session_id=canonical_id,
        sender_id=sender_id,
        sender_name=str(doc.get("sender_name") or "Participant"),
        sender_role=str(doc.get("sender_role") or "USER"),
        content=decrypt_text(str(doc["content"]), aad=f"chat:{canonical_id}"),
        created_at=doc["created_at"],
        is_read=sender_id == actor_id or actor_id in read_by,
    )


def _is_unread(doc: dict, actor_id: str) -> bool:
    sender_id = str(doc.get("sender_id") or "")
    if sender_id == actor_id:
        return False
    read_by = {str(uid) for uid in (doc.get("read_by_user_ids") or [])}
    return actor_id not in read_by


def list_my_chat_threads(actor: AuthUser) -> ProjectChatThreadListResponse:
    sessions = clarification_sessions_collection()
    messages = project_messages_collection()
    if sessions is None or messages is None:
        raise DatabaseError("Project chat storage requires an active MongoDB connection")

    session_docs = [
        doc
        for doc in sessions.find(
            project_list_query(actor),
            {
                "_id": 1,
                "session_id": 1,
                "owner_id": 1,
                "assigned_freelancer_ids": 1,
                "generated_brief_id": 1,
                "original_request": 1,
                "updated_at": 1,
            },
        )
        if doc.get("assigned_freelancer_ids")
    ]
    if not session_docs:
        return ProjectChatThreadListResponse(items=[], total_unread=0)

    user_ids: set[str] = set()
    for doc in session_docs:
        if doc.get("owner_id"):
            user_ids.add(str(doc["owner_id"]))
        for fid in doc.get("assigned_freelancer_ids") or []:
            if fid:
                user_ids.add(str(fid))
    users_map = _load_users_map(user_ids)

    items: list[ProjectChatThreadSummary] = []
    total_unread = 0
    for doc in session_docs:
        canonical_id = _canonical_session_id(doc)
        project_title, _ = _extract_project_context(doc)
        client, freelancers = _session_participants(doc, users_map)

        thread_msgs = sorted(
            messages.find({"session_id": canonical_id}),
            key=lambda m: m.get("created_at") or datetime.min.replace(tzinfo=timezone.utc),
        )
        unread = sum(1 for msg in thread_msgs if _is_unread(msg, actor.id))
        total_unread += unread
        last_msg = _to_message_response(thread_msgs[-1], actor.id) if thread_msgs else None
        updated_at = (
            last_msg.created_at
            if last_msg is not None
            else (doc.get("updated_at") or doc.get("created_at") or datetime.now(timezone.utc))
        )
        items.append(
            ProjectChatThreadSummary(
                session_id=canonical_id,
                project_title=project_title,
                client=client,
                assigned_freelancers=freelancers,
                last_message=last_msg,
                unread_count=unread,
                updated_at=updated_at,
            )
        )

    items.sort(key=lambda item: item.updated_at, reverse=True)
    return ProjectChatThreadListResponse(items=items, total_unread=total_unread)


def list_project_messages(
    session_id: SessionIdentifier,
    actor: AuthUser,
    *,
    limit: int = 100,
) -> ProjectMessageListResponse:
    messages = project_messages_collection()
    if messages is None:
        raise DatabaseError("Project chat storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    canonical_id = _canonical_session_id(session_doc)
    project_title, _ = _extract_project_context(session_doc)

    user_ids: set[str] = set()
    if session_doc.get("owner_id"):
        user_ids.add(str(session_doc["owner_id"]))
    for fid in session_doc.get("assigned_freelancer_ids") or []:
        if fid:
            user_ids.add(str(fid))
    users_map = _load_users_map(user_ids)
    client, freelancers = _session_participants(session_doc, users_map)
    participants = ([client] if client else []) + freelancers

    docs = sorted(
        messages.find({"session_id": canonical_id}),
        key=lambda m: m.get("created_at") or datetime.min.replace(tzinfo=timezone.utc),
    )
    if limit > 0 and len(docs) > limit:
        docs = docs[-limit:]

    unread_count = sum(1 for msg in docs if _is_unread(msg, actor.id))
    return ProjectMessageListResponse(
        session_id=canonical_id,
        project_title=project_title,
        participants=participants,
        items=[_to_message_response(doc, actor.id) for doc in docs],
        unread_count=unread_count,
    )


def send_project_message(
    session_id: SessionIdentifier,
    content: str,
    actor: AuthUser,
    *,
    idempotency_key: str | None = None,
    notification_type: NotificationType = "PROJECT_MESSAGE_RECEIVED",
    notification_title: str | None = None,
    notification_link: str | None = None,
) -> ProjectMessageResponse:
    messages = project_messages_collection()
    if messages is None:
        raise DatabaseError("Project chat storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    assigned_ids = [str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or []) if fid]
    if not assigned_ids:
        raise InvalidInputError("Assign at least one freelancer before sending project messages")

    cleaned = content.strip()
    if not cleaned:
        raise InvalidInputError("Message content cannot be empty")

    canonical_id = _canonical_session_id(session_doc)
    if idempotency_key:
        try:
            existing = messages.find_one({"session_id": canonical_id, "idempotency_key": idempotency_key})
        except Exception as exc:
            raise DatabaseError("Project message could not be checked") from exc
        if existing:
            return _to_message_response(existing, actor.id)

    now = datetime.now(timezone.utc)
    document = {
        "_id": str(uuid4()),
        "session_id": canonical_id,
        "sender_id": actor.id,
        "sender_name": actor.full_name,
        "sender_role": actor.role,
        "content": encrypt_text(cleaned, aad=f"chat:{canonical_id}", max_length=2000),
        "read_by_user_ids": [actor.id],
        "created_at": now,
    }
    if idempotency_key:
        document["idempotency_key"] = idempotency_key
    try:
        messages.insert_one(document)
    except Exception as exc:
        if idempotency_key and type(exc).__name__ == "DuplicateKeyError":
            existing = messages.find_one({"session_id": canonical_id, "idempotency_key": idempotency_key})
            if existing:
                return _to_message_response(existing, actor.id)
        raise DatabaseError("Project message could not be saved") from exc

    project_title, _ = _extract_project_context(session_doc)
    preview = cleaned if len(cleaned) <= 120 else f"{cleaned[:117].rstrip()}..."
    notify_project_participants(
        session_doc,
        actor_id=actor.id,
        notification_type=notification_type,
        title=notification_title or f"New message: {project_title}",
        message=f"{actor.full_name}: {preview}",
        related_session_id=canonical_id,
        link=notification_link or f"/dashboard/clarification-sessions/{canonical_id}",
    )
    return _to_message_response(document, actor.id)


def mark_project_messages_read(session_id: SessionIdentifier, actor: AuthUser) -> int:
    messages = project_messages_collection()
    if messages is None:
        raise DatabaseError("Project chat storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    canonical_id = _canonical_session_id(session_doc)
    result = messages.update_many(
        {
            "session_id": canonical_id,
            "sender_id": {"$ne": actor.id},
            "read_by_user_ids": {"$ne": actor.id},
        },
        {"$addToSet": {"read_by_user_ids": actor.id}},
    )
    return int(getattr(result, "modified_count", 0))
