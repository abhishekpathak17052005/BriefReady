from typing import Literal
from uuid import UUID

from fastapi import HTTPException

from app.schemas.auth_schema import AuthUser

ProjectAccess = Literal["read", "owner"]


def project_list_query(actor: AuthUser, scope: Literal["all", "legacy", "owned"] = "all") -> dict:
    """Scope project listings to the authenticated user's role."""
    if actor.role == "ADMIN":
        if scope == "legacy":
            return {"$or": [{"owner_id": {"$exists": False}}, {"owner_id": None}]}
        if scope == "owned":
            return {"owner_id": {"$exists": True, "$ne": None}}
        return {}
    if scope != "all":
        return {"owner_id": f"__denied__:{actor.id}"}
    if actor.role == "CLIENT":
        return {"owner_id": actor.id}
    if actor.role == "FREELANCER":
        return {"assigned_freelancer_ids": actor.id}
    return {"owner_id": f"__denied__:{actor.id}"}


def project_session_query(
    session_id: UUID | str,
    actor: AuthUser,
    access: ProjectAccess = "read",
) -> dict:
    """Return an authorization-scoped Mongo query for a project root session."""
    query: dict = {"_id": str(session_id)}
    if actor.role == "ADMIN":
        return query
    if actor.role == "CLIENT":
        query["owner_id"] = actor.id
        return query
    if actor.role == "FREELANCER" and access == "read":
        query["assigned_freelancer_ids"] = actor.id
        return query
    # Never fall back to an unscoped lookup for an unsupported role/access pair.
    query["owner_id"] = f"__denied__:{actor.id}"
    return query


def require_project_document(session_id: UUID | str, actor: AuthUser, access: ProjectAccess = "read") -> dict:
    from app.database.mongodb import clarification_sessions_collection

    collection = clarification_sessions_collection()
    if collection is None:
        raise HTTPException(status_code=503, detail="Project storage is unavailable")
    document = collection.find_one(project_session_query(session_id, actor, access))
    if document is None:
        raise HTTPException(status_code=404, detail="Project was not found")
    return document
