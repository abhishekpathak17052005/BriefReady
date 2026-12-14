from typing import Annotated, Any, Literal
from uuid import UUID

from bson import ObjectId
from fastapi import HTTPException
from pydantic import StringConstraints

from app.schemas.auth_schema import AuthUser

ProjectAccess = Literal["read", "owner"]
ObjectIdHexStr = Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F]{24}$")]
SessionIdentifier = UUID | ObjectIdHexStr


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
    session_id: SessionIdentifier,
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


def find_project_session_document(
    collection: Any,
    session_id: SessionIdentifier,
    actor: AuthUser,
    access: ProjectAccess = "read",
) -> dict | None:
    """Resolve an authorized session document stored by UUID string, session_id field, or legacy BSON ObjectId."""
    base_query = project_session_query(session_id, actor, access)
    document = collection.find_one(base_query)
    if document is not None:
        return document
    if isinstance(session_id, str):
        auth_filter = {key: value for key, value in base_query.items() if key != "_id"}
        document = collection.find_one({"session_id": session_id, **auth_filter})
        if document is not None:
            return document
        if ObjectId.is_valid(session_id):
            document = collection.find_one({"_id": ObjectId(session_id), **auth_filter})
            if document is not None:
                return document
    return None


def require_project_document(
    session_id: SessionIdentifier,
    actor: AuthUser,
    access: ProjectAccess = "read",
    *,
    allow_deleting: bool = False,
) -> dict:
    from app.database.mongodb import clarification_sessions_collection

    collection = clarification_sessions_collection()
    if collection is None:
        raise HTTPException(status_code=503, detail="Project storage is unavailable")
    document = find_project_session_document(collection, session_id, actor, access)
    if document is None:
        raise HTTPException(status_code=404, detail="Project was not found")
    if not allow_deleting and document.get("deletion_status") == "DELETION_PENDING":
        raise HTTPException(status_code=404, detail="Project is being deleted and is no longer available")
    return document
