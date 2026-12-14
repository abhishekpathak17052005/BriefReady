from typing import Literal

from app.database.mongodb import freelancer_profiles_collection, project_reviews_collection, users_collection
from app.schemas.auth_schema import FreelancerDirectoryResponse, FreelancerDiscoveryProfile
from app.utils.exceptions import DatabaseError


def _terms(value: str | None) -> list[str]:
    return list(dict.fromkeys(part.strip().casefold() for part in (value or "").split(",") if part.strip()))


def _contains_all(values: list[str], terms: list[str]) -> bool:
    normalized = {item.casefold() for item in values}
    return all(term in normalized for term in terms)


def _profiles_by_id(profiles) -> dict[str, dict]:
    if profiles is None:
        return {}
    return {
        str(doc.get("user_id")): doc
        for doc in profiles.find({})
        if doc.get("user_id") is not None
    }


def freelancer_rating_summaries(freelancer_ids: list[str]) -> dict[str, dict]:
    reviews = project_reviews_collection()
    if reviews is None or not freelancer_ids:
        return {}
    return {
        row["_id"]: {"rating_average": row["rating_average"], "rating_count": row["rating_count"]}
        for row in reviews.aggregate([
            {"$match": {"freelancer_id": {"$in": freelancer_ids}, "rating": {"$in": [1, 2, 3, 4, 5]}}},
            {"$group": {"_id": "$freelancer_id", "rating_average": {"$avg": "$rating"}, "rating_count": {"$sum": 1}}},
        ])
    }


def _directory_item(user: dict, profile: dict | None, *, portfolio_limit: int | None = 3) -> FreelancerDiscoveryProfile:
    doc = profile or {}
    portfolio = []
    portfolio_items = doc.get("portfolio", [])
    if portfolio_limit is not None:
        portfolio_items = portfolio_items[:portfolio_limit]
    for item in portfolio_items:
        if not isinstance(item, dict):
            continue
        portfolio.append({
            "title": str(item.get("title", "")),
            "description": str(item.get("description", "")),
            "domain": str(item.get("domain", "")),
            "technologies": list(item.get("technologies", [])),
            "project_url": item.get("project_url"),
            "role_and_contribution": str(item.get("role_and_contribution", "")),
        })
    data = {
        "id": str(user["_id"]),
        "full_name": str(user.get("full_name", "")),
    }
    if user.get("created_at") is not None:
        data["joined_at"] = user["created_at"]
    for field in ("primary_domains", "secondary_domains", "skills", "technologies_and_tools", "preferred_project_types"):
        values = list(doc.get(field, []))
        if values:
            data[field] = values
    for field in ("photo_url", "headline", "years_of_experience", "team"):
        value = doc.get(field)
        if value is not None and value != "":
            data[field] = value
    if portfolio:
        data["portfolio_preview"] = portfolio
    return FreelancerDiscoveryProfile(**data)


def list_active_freelancers(
    *,
    offset: int = 0,
    limit: int = 20,
    search: str | None = None,
    domain: str | None = None,
    skills: str | None = None,
    technologies: str | None = None,
    min_experience: int | None = None,
    max_experience: int | None = None,
    min_rating: float | None = None,
    provider_type: Literal["individual", "team"] | None = None,
    sort_by: Literal["name", "rating", "experience"] = "name",
) -> FreelancerDirectoryResponse:
    """Return only active accounts with ACTIVE availability and safe professional fields."""
    users = users_collection()
    profiles = freelancer_profiles_collection()
    if users is None:
        raise DatabaseError("Freelancer directory is unavailable because MongoDB is disconnected")
    user_query = {"role": "FREELANCER", "status": "ACTIVE"}
    try:
        profile_by_id = _profiles_by_id(profiles)
        search_term = (search or "").strip().casefold()
        domain_term = (domain or "").strip().casefold()
        skill_terms = _terms(skills)
        tech_terms = _terms(technologies)
        matching = []
        for user in users.find(user_query, {"_id": 1, "full_name": 1, "created_at": 1}):
            profile = profile_by_id.get(str(user["_id"]), {})
            if profile.get("availability_status") not in {None, "ACTIVE"}:
                continue
            team = profile.get("team")
            if provider_type and provider_type != ("team" if team else "individual"):
                continue
            names = [str(user.get("full_name", "")), str((team or {}).get("name", ""))]
            if search_term and not any(search_term in name.casefold() for name in names):
                continue
            domains = list(profile.get("primary_domains", [])) + list(profile.get("secondary_domains", []))
            if domain_term and domain_term not in {item.casefold() for item in domains}:
                continue
            if not _contains_all(list(profile.get("skills", [])), skill_terms):
                continue
            if not _contains_all(list(profile.get("technologies_and_tools", [])), tech_terms):
                continue
            experience = profile.get("years_of_experience")
            if min_experience is not None and (experience is None or experience < min_experience):
                continue
            if max_experience is not None and (experience is None or experience > max_experience):
                continue
            matching.append((user, profile))
        ratings = {}
        if min_rating is not None or sort_by == "rating":
            ratings = freelancer_rating_summaries([str(user["_id"]) for user, _ in matching])
        if min_rating is not None:
            matching = [
                (user, profile) for user, profile in matching
                if ratings.get(str(user["_id"]), {}).get("rating_average", 0) >= min_rating
            ]

        def sort_key(pair):
            user, profile = pair
            user_id = str(user["_id"])
            team = profile.get("team") or {}
            name = str(team.get("name") or user.get("full_name", "")).casefold()
            if sort_by == "rating":
                rating = ratings.get(user_id, {})
                return (-rating.get("rating_average", 0), -rating.get("rating_count", 0), name, user_id)
            if sort_by == "experience":
                years = profile.get("years_of_experience")
                return (-(years if years is not None else -1), name, user_id)
            return (name, user_id)

        matching.sort(key=sort_key)
        page = matching[offset : offset + limit]
        if min_rating is None and sort_by != "rating":
            ratings = freelancer_rating_summaries([str(user["_id"]) for user, _ in page])
        return FreelancerDirectoryResponse(
            items=[
                _directory_item(user, profile).model_copy(update=ratings.get(str(user["_id"]), {}))
                for user, profile in page
            ],
            total=len(matching),
            offset=offset,
            limit=limit,
        )
    except Exception as exc:
        if isinstance(exc, DatabaseError):
            raise
        raise DatabaseError("Freelancer directory could not be retrieved") from exc


def active_freelancer_candidates() -> list[FreelancerDiscoveryProfile]:
    """Internal safe candidate view used by deterministic recommendation matching."""
    users = users_collection()
    profiles = freelancer_profiles_collection()
    if users is None:
        raise DatabaseError("Freelancer directory is unavailable because MongoDB is disconnected")
    profile_by_id = _profiles_by_id(profiles)
    return [
        _directory_item(user, profile_by_id.get(str(user["_id"])), portfolio_limit=None)
        for user in users.find(
            {"role": "FREELANCER", "status": "ACTIVE"},
            {"_id": 1, "full_name": 1, "created_at": 1},
        )
        if profile_by_id.get(str(user["_id"]), {}).get("availability_status") in {None, "ACTIVE"}
    ]
