"""Phase 6 administrative user directory, account lifecycle, legacy adoption, and security audit service."""

from datetime import datetime, timezone
import logging
import re
from uuid import UUID, uuid4

from app.database.mongodb import (
    admin_audit_logs_collection,
    assignment_audit_logs_collection,
    auth_sessions_collection,
    clarification_sessions_collection,
    users_collection,
)
from app.schemas.auth_schema import (
    AccountStatusUpdateRequest,
    AdminUserDirectoryResponse,
    AdminUserItem,
    AuthUser,
    LegacyOwnerAdoptionRequest,
    SecurityAuditEvent,
    SecurityAuditResponse,
    UserAccountStatus,
    UserRole,
)
from app.services.clarification_session_service import SessionConflictError
from app.utils.exceptions import DatabaseError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")


def _safe_admin_user(
    document: dict,
    *,
    assigned_project_count: int = 0,
    owned_project_count: int = 0,
) -> AdminUserItem:
    return AdminUserItem(
        id=str(document["_id"]),
        full_name=str(document.get("full_name", "")),
        email=document["email"],
        role=document["role"],
        status=document["status"],
        created_at=document.get("created_at"),
        updated_at=document.get("updated_at"),
        assigned_project_count=assigned_project_count,
        owned_project_count=owned_project_count,
    )


def _count_user_projects(sessions_col, user_id: str) -> tuple[int, int]:
    if sessions_col is None:
        return 0, 0
    assigned = int(sessions_col.count_documents({"assigned_freelancer_ids": user_id}))
    owned = int(sessions_col.count_documents({"owner_id": user_id}))
    return assigned, owned


def list_admin_users(
    *,
    offset: int = 0,
    limit: int = 20,
    search: str | None = None,
    role: UserRole | None = None,
    status_filter: UserAccountStatus | None = None,
) -> AdminUserDirectoryResponse:
    """List accounts for ADMIN review without ever exposing credentials or tokens."""
    users = users_collection()
    if users is None:
        raise DatabaseError("User directory requires an active MongoDB connection")
    sessions = clarification_sessions_collection()

    query: dict = {}
    if role is not None:
        query["role"] = role
    if status_filter is not None:
        query["status"] = status_filter
    cleaned = search.strip() if isinstance(search, str) else ""
    if cleaned:
        escaped = re.escape(cleaned)
        query["$or"] = [
            {"full_name": {"$regex": escaped, "$options": "i"}},
            {"email": {"$regex": escaped, "$options": "i"}},
        ]

    try:
        total = int(users.count_documents(query))
        docs = list(
            users.find(
                query,
                {
                    "_id": 1,
                    "full_name": 1,
                    "email": 1,
                    "role": 1,
                    "status": 1,
                    "created_at": 1,
                    "updated_at": 1,
                },
            )
            .sort([("created_at", -1), ("_id", 1)])
            .skip(offset)
            .limit(limit)
        )
        items: list[AdminUserItem] = []
        for doc in docs:
            uid = str(doc["_id"])
            assigned_count, owned_count = _count_user_projects(sessions, uid)
            items.append(
                _safe_admin_user(
                    doc,
                    assigned_project_count=assigned_count,
                    owned_project_count=owned_count,
                )
            )
        return AdminUserDirectoryResponse(items=items, total=total, offset=offset, limit=limit)
    except Exception as exc:
        raise DatabaseError("User directory could not be retrieved") from exc


def update_user_account_status(
    target_user_id: str,
    payload: AccountStatusUpdateRequest,
    actor: AuthUser,
) -> AdminUserItem:
    """Activate or deactivate a user account; deactivating revokes active server sessions immediately."""
    if actor.role != "ADMIN":
        raise NotFoundError("Account was not found")
    if target_user_id == actor.id and payload.status == "INACTIVE":
        raise InvalidInputError("Administrators cannot deactivate their own active account")

    users = users_collection()
    sessions_auth = auth_sessions_collection()
    audit_logs = admin_audit_logs_collection()
    if users is None or sessions_auth is None or audit_logs is None:
        raise DatabaseError("Account management requires active MongoDB collections")

    target = users.find_one({"_id": target_user_id})
    if target is None:
        raise NotFoundError("User account was not found")

    previous_status = str(target.get("status", "ACTIVE"))
    now = datetime.now(timezone.utc)
    try:
        updated_result = users.update_one(
            {"_id": target_user_id},
            {"$set": {"status": payload.status, "updated_at": now}},
        )
        if updated_result.matched_count != 1:
            raise DatabaseError("User account status could not be updated")
        if payload.status == "INACTIVE":
            sessions_auth.update_many(
                {"user_id": target_user_id, "revoked_at": None},
                {"$set": {"revoked_at": now}},
            )
        audit_logs.insert_one(
            {
                "_id": str(uuid4()),
                "event": "admin_user_status_updated",
                "outcome": "committed",
                "actor_id": actor.id,
                "actor_role": actor.role,
                "target_user_id": target_user_id,
                "previous_status": previous_status,
                "new_status": payload.status,
                "reason": payload.reason or "Updated by administrator",
                "timestamp": now,
            }
        )
    except (NotFoundError, InvalidInputError, DatabaseError):
        raise
    except Exception as exc:
        raise DatabaseError("User account status could not be updated") from exc

    logger.info(
        "Admin updated account status actor_id=%s target_user_id=%s previous=%s new=%s",
        actor.id,
        target_user_id,
        previous_status,
        payload.status,
    )
    target["status"] = payload.status
    target["updated_at"] = now
    assigned_count, owned_count = _count_user_projects(clarification_sessions_collection(), target_user_id)
    return _safe_admin_user(
        target,
        assigned_project_count=assigned_count,
        owned_project_count=owned_count,
    )


def adopt_legacy_project_owner(
    session_id: UUID,
    payload: LegacyOwnerAdoptionRequest,
    actor: AuthUser,
) -> SecurityAuditEvent:
    """Explicitly assign an active CLIENT owner to an ownerless legacy session with an immutable audit record."""
    if actor.role != "ADMIN":
        raise NotFoundError("Project was not found")

    sessions = clarification_sessions_collection()
    users = users_collection()
    audit_logs = admin_audit_logs_collection()
    if sessions is None or users is None or audit_logs is None:
        raise DatabaseError("Legacy ownership adoption requires active MongoDB collections")

    target_owner = users.find_one(
        {"_id": payload.owner_id, "role": "CLIENT", "status": "ACTIVE"}
    )
    if target_owner is None:
        raise InvalidInputError("Legacy project owner must be an active CLIENT account")

    project = sessions.find_one({"_id": str(session_id)})
    if project is None:
        raise NotFoundError("Project was not found")
    if project.get("owner_id") is not None:
        raise SessionConflictError(
            "Project already has an assigned owner; ownership adoption applies only to ownerless legacy sessions"
        )

    now = datetime.now(timezone.utc)
    audit_id = str(uuid4())
    audit_record = {
        "_id": audit_id,
        "event": "legacy_project_ownership_adopted",
        "outcome": "pending",
        "actor_id": actor.id,
        "actor_role": actor.role,
        "session_id": str(session_id),
        "previous_owner_id": None,
        "new_owner_id": payload.owner_id,
        "reason": payload.reason,
        "timestamp": now,
    }
    try:
        audit_logs.insert_one(audit_record)
    except Exception as exc:
        raise DatabaseError("Legacy ownership adoption audit record could not be saved") from exc

    ownerless_filter = {
        "_id": str(session_id),
        "$or": [{"owner_id": {"$exists": False}}, {"owner_id": None}],
    }
    result = sessions.update_one(
        ownerless_filter,
        {
            "$set": {"owner_id": payload.owner_id, "updated_at": now},
            "$inc": {"authorization_revision": 1},
        },
    )
    if result.matched_count != 1:
        audit_logs.update_one({"_id": audit_id}, {"$set": {"outcome": "aborted"}})
        raise SessionConflictError(
            "Project already has an assigned owner; ownership adoption applies only to ownerless legacy sessions"
        )

    audit_logs.update_one(
        {"_id": audit_id},
        {"$set": {"outcome": "committed", "committed_at": now}},
    )
    logger.info(
        "Admin adopted legacy project ownership actor_id=%s session_id=%s new_owner_id=%s",
        actor.id,
        session_id,
        payload.owner_id,
    )
    return SecurityAuditEvent(
        audit_id=audit_id,
        event="legacy_project_ownership_adopted",
        actor_id=actor.id,
        actor_role=actor.role,
        session_id=str(session_id),
        target_user_id=payload.owner_id,
        outcome="committed",
        reason=payload.reason,
        details={"previous_owner_id": None, "new_owner_id": payload.owner_id},
        timestamp=now,
    )


def list_security_audit_logs(*, offset: int = 0, limit: int = 30) -> SecurityAuditResponse:
    """Return paginated security-relevant assignment and admin audit events."""
    assignment_col = assignment_audit_logs_collection()
    admin_col = admin_audit_logs_collection()
    if assignment_col is None and admin_col is None:
        raise DatabaseError("Audit log storage is unavailable")

    events: list[SecurityAuditEvent] = []
    fetch_cap = offset + limit
    try:
        if assignment_col is not None:
            for doc in list(assignment_col.find({}).sort([("timestamp", -1), ("_id", 1)]).limit(fetch_cap)):
                events.append(
                    SecurityAuditEvent(
                        audit_id=str(doc["_id"]),
                        event=str(doc.get("event", "project_freelancer_assignments_updated")),
                        actor_id=str(doc.get("actor_id", "")),
                        actor_role=doc.get("actor_role"),
                        session_id=doc.get("session_id"),
                        outcome=doc.get("outcome"),
                        details={
                            "previous_assigned_freelancer_ids": list(doc.get("previous_assigned_freelancer_ids", [])),
                            "new_assigned_freelancer_ids": list(doc.get("new_assigned_freelancer_ids", [])),
                        },
                        timestamp=doc["timestamp"],
                    )
                )
        if admin_col is not None:
            for doc in list(admin_col.find({}).sort([("timestamp", -1), ("_id", 1)]).limit(fetch_cap)):
                details: dict = {}
                for field in ("previous_status", "new_status", "previous_owner_id", "new_owner_id"):
                    if field in doc:
                        details[field] = doc[field]
                events.append(
                    SecurityAuditEvent(
                        audit_id=str(doc["_id"]),
                        event=str(doc.get("event", "admin_event")),
                        actor_id=str(doc.get("actor_id", "")),
                        actor_role=doc.get("actor_role"),
                        session_id=doc.get("session_id"),
                        target_user_id=doc.get("target_user_id"),
                        outcome=doc.get("outcome"),
                        reason=doc.get("reason"),
                        details=details,
                        timestamp=doc["timestamp"],
                    )
                )
        total_count = (
            (int(assignment_col.count_documents({})) if assignment_col is not None else 0)
            + (int(admin_col.count_documents({})) if admin_col is not None else 0)
        )
        events.sort(key=lambda item: (item.timestamp, item.audit_id), reverse=True)
        return SecurityAuditResponse(
            items=events[offset : offset + limit],
            total=total_count,
            offset=offset,
            limit=limit,
        )
    except Exception as exc:
        raise DatabaseError("Audit logs could not be retrieved") from exc
