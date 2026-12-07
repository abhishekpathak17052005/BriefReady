import re

from app.database.mongodb import users_collection
from app.schemas.auth_schema import FreelancerDirectoryResponse, FreelancerPublicProfile
from app.utils.exceptions import DatabaseError


def list_active_freelancers(
    *,
    offset: int = 0,
    limit: int = 20,
    search: str | None = None,
) -> FreelancerDirectoryResponse:
    """Return active FREELANCER public profiles matching optional name search."""
    users = users_collection()
    if users is None:
        raise DatabaseError("Freelancer directory is unavailable because MongoDB is disconnected")
    query: dict = {"role": "FREELANCER", "status": "ACTIVE"}
    cleaned_search = search.strip() if isinstance(search, str) else ""
    if cleaned_search:
        query["full_name"] = {"$regex": re.escape(cleaned_search), "$options": "i"}
    try:
        total = users.count_documents(query)
        documents = list(
            users.find(query, {"_id": 1, "full_name": 1})
            .sort([("full_name", 1), ("_id", 1)])
            .skip(offset)
            .limit(limit)
        )
        profiles = [
            FreelancerPublicProfile(id=str(document["_id"]), full_name=str(document["full_name"]))
            for document in documents
        ]
        return FreelancerDirectoryResponse(items=profiles, total=total, offset=offset, limit=limit)
    except Exception as exc:
        raise DatabaseError("Freelancer directory could not be retrieved") from exc
