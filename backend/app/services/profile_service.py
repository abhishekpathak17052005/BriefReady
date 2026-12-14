"""Phase 1 two-sided Client and Freelancer profile & availability service."""

from datetime import datetime, timezone
import logging

from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from app.database.mongodb import (
    clarification_sessions_collection,
    client_profiles_collection,
    freelancer_profiles_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.profile_schema import (
    AvailabilityStatusResponse,
    AvailabilityUpdateRequest,
    ClientProfileResponse,
    ClientProfileUpdateRequest,
    FreelancerProfileResponse,
    FreelancerProfileUpdateRequest,
    MyProfileResponse,
    PortfolioProject,
)
from app.services.freelancer_directory_service import freelancer_rating_summaries
from app.utils.exceptions import DatabaseError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")


def _freelancer_completion(full_name: str, data: dict) -> tuple[int, list[str]]:
    checks = [
        ("full_name", bool(full_name.strip())),
        ("headline", bool(str(data.get("headline", "")).strip())),
        ("about_me", bool(str(data.get("about_me", "")).strip())),
        ("primary_domains", bool(data.get("primary_domains"))),
        ("skills", bool(data.get("skills"))),
        ("technologies_and_tools", bool(data.get("technologies_and_tools"))),
        ("years_of_experience", data.get("years_of_experience") is not None),
        ("preferred_project_types", bool(data.get("preferred_project_types"))),
        ("portfolio", bool(data.get("portfolio"))),
    ]
    missing = [name for name, ok in checks if not ok]
    completed_count = len(checks) - len(missing)
    percentage = int(round((completed_count / len(checks)) * 100))
    return percentage, missing


def _client_completion(full_name: str, data: dict) -> tuple[int, list[str]]:
    checks = [
        ("full_name", bool(full_name.strip())),
        ("headline", bool(str(data.get("headline", "")).strip())),
        ("about", bool(str(data.get("about", "")).strip())),
        ("preferred_project_categories", bool(data.get("preferred_project_categories"))),
    ]
    missing = [name for name, ok in checks if not ok]
    completed_count = len(checks) - len(missing)
    percentage = int(round((completed_count / len(checks)) * 100))
    return percentage, missing


def _build_freelancer_response(user_doc: dict, profile_doc: dict | None) -> FreelancerProfileResponse:
    doc = profile_doc or {}
    full_name = str(user_doc.get("full_name", "")).strip()
    availability = doc.get("availability_status")
    if availability not in {"ACTIVE", "INACTIVE"}:
        availability = "ACTIVE"
    portfolio = [
        PortfolioProject.model_validate(item)
        for item in doc.get("portfolio", [])
        if isinstance(item, dict)
    ]
    percentage, missing = _freelancer_completion(full_name, doc)

    # Check if rate card is configured
    rate_card_configured = bool(
        doc.get("hourly_rate") or
        doc.get("frontend_hourly_rate") or
        doc.get("backend_hourly_rate")
    )

    return FreelancerProfileResponse(
        user_id=str(user_doc["_id"]),
        full_name=full_name,
        photo_url=doc.get("photo_url"),
        headline=str(doc.get("headline", "")),
        about_me=str(doc.get("about_me", "")),
        location=doc.get("location"),
        primary_domains=list(doc.get("primary_domains", [])),
        secondary_domains=list(doc.get("secondary_domains", [])),
        skills=list(doc.get("skills", [])),
        technologies_and_tools=list(doc.get("technologies_and_tools", [])),
        years_of_experience=doc.get("years_of_experience"),
        preferred_project_types=list(doc.get("preferred_project_types", [])),
        portfolio=portfolio,
        availability_status=availability,
        availability_updated_at=doc.get("availability_updated_at"),
        preferred_budget_range=doc.get("preferred_budget_range"),
        preferred_project_duration=doc.get("preferred_project_duration"),
        weekly_capacity=doc.get("weekly_capacity"),
        team=doc.get("team"),
        # Pricing & Rate Card
        preferred_currency=doc.get("preferred_currency", "USD"),
        hourly_rate=doc.get("hourly_rate"),
        ui_ux_hourly_rate=doc.get("ui_ux_hourly_rate"),
        frontend_hourly_rate=doc.get("frontend_hourly_rate"),
        backend_hourly_rate=doc.get("backend_hourly_rate"),
        database_hourly_rate=doc.get("database_hourly_rate"),
        security_hourly_rate=doc.get("security_hourly_rate"),
        ai_hourly_rate=doc.get("ai_hourly_rate"),
        integration_hourly_rate=doc.get("integration_hourly_rate"),
        infra_hourly_rate=doc.get("infra_hourly_rate"),
        qa_devops_hourly_rate=doc.get("qa_devops_hourly_rate"),
        maintenance_monthly_rate=doc.get("maintenance_monthly_rate"),
        rate_card_configured=rate_card_configured,
        profile_completed=len(missing) == 0,
        completion_percentage=percentage,
        missing_required_fields=missing,
        created_at=doc.get("created_at"),
        updated_at=doc.get("updated_at"),
    )


def _build_rated_freelancer_response(user_doc: dict, profile_doc: dict | None) -> FreelancerProfileResponse:
    freelancer_id = str(user_doc["_id"])
    ratings = freelancer_rating_summaries([freelancer_id])
    return _build_freelancer_response(user_doc, profile_doc).model_copy(update=ratings.get(freelancer_id, {}))


def _build_client_response(user_doc: dict, profile_doc: dict | None) -> ClientProfileResponse:
    doc = profile_doc or {}
    full_name = str(user_doc.get("full_name", "")).strip()
    percentage, missing = _client_completion(full_name, doc)
    return ClientProfileResponse(
        user_id=str(user_doc["_id"]),
        full_name=full_name,
        photo_url=doc.get("photo_url"),
        headline=str(doc.get("headline", "")),
        about=str(doc.get("about", "")),
        organization_name=doc.get("organization_name"),
        industry=doc.get("industry"),
        location=doc.get("location"),
        website=doc.get("website"),
        preferred_project_categories=list(doc.get("preferred_project_categories", [])),
        profile_completed=len(missing) == 0,
        completion_percentage=percentage,
        missing_required_fields=missing,
        created_at=doc.get("created_at"),
        updated_at=doc.get("updated_at"),
    )


def ensure_default_freelancer_profile(user_id: str) -> None:
    """Create the default ACTIVE availability profile on freelancer signup."""
    profiles = freelancer_profiles_collection()
    if profiles is None:
        return
    now = datetime.now(timezone.utc)
    default_doc = {
        "_id": user_id,
        "user_id": user_id,
        "photo_url": None,
        "headline": "",
        "about_me": "",
        "location": None,
        "primary_domains": [],
        "secondary_domains": [],
        "skills": [],
        "technologies_and_tools": [],
        "years_of_experience": None,
        "preferred_project_types": [],
        "portfolio": [],
        "availability_status": "ACTIVE",
        "availability_updated_at": now,
        "preferred_budget_range": None,
        "preferred_project_duration": None,
        "weekly_capacity": None,
        "created_at": now,
        "updated_at": now,
    }
    try:
        existing = profiles.find_one({"user_id": user_id})
        if existing is None:
            profiles.insert_one(default_doc)
    except DuplicateKeyError:
        return
    except Exception as exc:
        logger.warning("Default freelancer profile creation skipped: %s", type(exc).__name__)


def _upsert_profile_doc(collection, user_id: str, fields: dict, now: datetime) -> dict:
    existing = collection.find_one({"user_id": user_id})
    if existing is None:
        doc = {"_id": user_id, "user_id": user_id, "created_at": now, "updated_at": now, **fields}
        try:
            collection.insert_one(doc)
            return doc
        except DuplicateKeyError:
            existing = collection.find_one({"user_id": user_id})

    if existing is None:
        raise DatabaseError("Profile storage conflict; please retry")

    update_fields = {**fields, "updated_at": now}
    if "created_at" not in existing:
        update_fields["created_at"] = now
    result = collection.update_one({"user_id": user_id}, {"$set": update_fields})
    if result.matched_count != 1:
        raise DatabaseError("Profile could not be saved")
    saved = collection.find_one({"user_id": user_id})
    return saved if saved is not None else {**existing, **update_fields}


def get_my_profile(actor: AuthUser) -> MyProfileResponse:
    users = users_collection()
    if users is None:
        raise DatabaseError("Profile retrieval requires an active MongoDB connection")
    user_doc = users.find_one({"_id": actor.id}, {"_id": 1, "full_name": 1, "role": 1, "status": 1})
    if user_doc is None:
        raise NotFoundError("Account was not found")

    if actor.role == "FREELANCER":
        profiles = freelancer_profiles_collection()
        if profiles is None:
            raise DatabaseError("Freelancer profile storage is unavailable")
        profile_doc = profiles.find_one({"user_id": actor.id})
        return MyProfileResponse(
            role=actor.role,
            full_name=str(user_doc.get("full_name", actor.full_name)),
            freelancer_profile=_build_rated_freelancer_response(user_doc, profile_doc),
        )

    if actor.role == "CLIENT":
        profiles = client_profiles_collection()
        if profiles is None:
            raise DatabaseError("Client profile storage is unavailable")
        profile_doc = profiles.find_one({"user_id": actor.id})
        return MyProfileResponse(
            role=actor.role,
            full_name=str(user_doc.get("full_name", actor.full_name)),
            client_profile=_build_client_response(user_doc, profile_doc),
        )

    return MyProfileResponse(
        role=actor.role,
        full_name=str(user_doc.get("full_name", actor.full_name)),
    )


def update_my_profile(raw_payload: dict, actor: AuthUser) -> MyProfileResponse:
    if actor.role not in {"FREELANCER", "CLIENT"}:
        raise InvalidInputError("Profile editing is available for CLIENT and FREELANCER accounts only")

    users = users_collection()
    if users is None:
        raise DatabaseError("Profile updates require an active MongoDB connection")
    user_doc = users.find_one({"_id": actor.id}, {"_id": 1, "full_name": 1, "role": 1, "status": 1})
    if user_doc is None:
        raise NotFoundError("Account was not found")

    now = datetime.now(timezone.utc)
    if actor.role == "FREELANCER":
        try:
            parsed = FreelancerProfileUpdateRequest.model_validate(raw_payload)
        except ValidationError as exc:
            first = exc.errors()[0] if exc.errors() else {}
            field = ".".join(str(part) for part in first.get("loc", ()))
            msg = str(first.get("msg", "Invalid profile fields"))
            raise InvalidInputError(f"{field}: {msg}" if field else msg) from exc
        profiles = freelancer_profiles_collection()
        if profiles is None:
            raise DatabaseError("Freelancer profile storage is unavailable")
        existing = profiles.find_one({"user_id": actor.id})
        fields = parsed.model_dump()
        if "team" not in parsed.model_fields_set:
            fields.pop("team")
        previous_avail = existing.get("availability_status", "ACTIVE") if existing else "ACTIVE"
        if existing is None or previous_avail != parsed.availability_status:
            fields["availability_updated_at"] = now
        elif existing and existing.get("availability_updated_at") is not None:
            fields["availability_updated_at"] = existing["availability_updated_at"]
        saved = _upsert_profile_doc(profiles, actor.id, fields, now)
        return MyProfileResponse(
            role=actor.role,
            full_name=str(user_doc.get("full_name", actor.full_name)),
            freelancer_profile=_build_rated_freelancer_response(user_doc, saved),
        )

    try:
        parsed = ClientProfileUpdateRequest.model_validate(raw_payload)
    except ValidationError as exc:
        first = exc.errors()[0] if exc.errors() else {}
        field = ".".join(str(part) for part in first.get("loc", ()))
        msg = str(first.get("msg", "Invalid profile fields"))
        raise InvalidInputError(f"{field}: {msg}" if field else msg) from exc
    profiles = client_profiles_collection()
    if profiles is None:
        raise DatabaseError("Client profile storage is unavailable")
    saved = _upsert_profile_doc(profiles, actor.id, parsed.model_dump(), now)
    return MyProfileResponse(
        role=actor.role,
        full_name=str(user_doc.get("full_name", actor.full_name)),
        client_profile=_build_client_response(user_doc, saved),
    )


def update_freelancer_availability(
    target_freelancer_id: str,
    payload: AvailabilityUpdateRequest,
    actor: AuthUser,
) -> AvailabilityStatusResponse:
    """Update a freelancer's discovery availability without affecting active project access."""
    if actor.role == "CLIENT":
        raise InvalidInputError("Clients cannot modify freelancer availability")
    if actor.role == "FREELANCER" and actor.id != target_freelancer_id:
        raise NotFoundError("Freelancer was not found")
    if actor.role not in {"FREELANCER", "ADMIN"}:
        raise InvalidInputError("Only the freelancer or an administrator can change availability")

    users = users_collection()
    profiles = freelancer_profiles_collection()
    if users is None or profiles is None:
        raise DatabaseError("Availability storage requires an active MongoDB connection")

    target_user = users.find_one(
        {"_id": target_freelancer_id, "role": "FREELANCER"},
        {"_id": 1, "full_name": 1, "status": 1},
    )
    if target_user is None:
        raise NotFoundError("Freelancer was not found")

    now = datetime.now(timezone.utc)
    existing = profiles.find_one({"user_id": target_freelancer_id})
    base_fields = (
        {
            "photo_url": existing.get("photo_url"),
            "headline": existing.get("headline", ""),
            "about_me": existing.get("about_me", ""),
            "location": existing.get("location"),
            "primary_domains": list(existing.get("primary_domains", [])),
            "secondary_domains": list(existing.get("secondary_domains", [])),
            "skills": list(existing.get("skills", [])),
            "technologies_and_tools": list(existing.get("technologies_and_tools", [])),
            "years_of_experience": existing.get("years_of_experience"),
            "preferred_project_types": list(existing.get("preferred_project_types", [])),
            "portfolio": list(existing.get("portfolio", [])),
            "preferred_budget_range": existing.get("preferred_budget_range"),
            "preferred_project_duration": existing.get("preferred_project_duration"),
            "weekly_capacity": existing.get("weekly_capacity"),
        }
        if existing
        else {
            "photo_url": None,
            "headline": "",
            "about_me": "",
            "location": None,
            "primary_domains": [],
            "secondary_domains": [],
            "skills": [],
            "technologies_and_tools": [],
            "years_of_experience": None,
            "preferred_project_types": [],
            "portfolio": [],
            "preferred_budget_range": None,
            "preferred_project_duration": None,
            "weekly_capacity": None,
        }
    )
    base_fields["availability_status"] = payload.availability_status
    base_fields["availability_updated_at"] = now
    saved = _upsert_profile_doc(profiles, target_freelancer_id, base_fields, now)
    logger.info(
        "Freelancer availability updated target_id=%s actor_id=%s actor_role=%s availability=%s",
        target_freelancer_id,
        actor.id,
        actor.role,
        payload.availability_status,
    )
    return AvailabilityStatusResponse(
        freelancer_id=target_freelancer_id,
        availability_status=payload.availability_status,
        availability_updated_at=saved.get("availability_updated_at", now),
    )


def get_public_freelancer_profile(freelancer_id: str, actor: AuthUser) -> FreelancerProfileResponse:
    users = users_collection()
    profiles = freelancer_profiles_collection()
    if users is None or profiles is None:
        raise DatabaseError("Profile storage requires an active MongoDB connection")

    target = users.find_one(
        {"_id": freelancer_id, "role": "FREELANCER"},
        {"_id": 1, "full_name": 1, "role": 1, "status": 1},
    )
    if target is None:
        raise NotFoundError("Freelancer profile was not found")

    profile_doc = profiles.find_one({"user_id": freelancer_id})
    allowed = actor.role == "ADMIN" or (actor.role == "FREELANCER" and actor.id == freelancer_id)
    if actor.role == "CLIENT" and target.get("status") == "ACTIVE":
        allowed = (profile_doc or {}).get("availability_status") in {None, "ACTIVE"}
        if not allowed:
            sessions = clarification_sessions_collection()
            allowed = sessions is not None and sessions.find_one(
                {"owner_id": actor.id, "assigned_freelancer_ids": freelancer_id}
            ) is not None
    if not allowed:
        raise NotFoundError("Freelancer profile was not found")
    return _build_rated_freelancer_response(target, profile_doc)


def get_public_client_profile(client_id: str, actor: AuthUser) -> ClientProfileResponse:
    users = users_collection()
    profiles = client_profiles_collection()
    if users is None or profiles is None:
        raise DatabaseError("Profile storage requires an active MongoDB connection")

    target = users.find_one(
        {"_id": client_id, "role": "CLIENT"},
        {"_id": 1, "full_name": 1, "role": 1, "status": 1},
    )
    if target is None:
        raise NotFoundError("Client profile was not found")

    if actor.role == "ADMIN":
        return _build_client_response(target, profiles.find_one({"user_id": client_id}))
    if actor.role == "CLIENT":
        if actor.id != client_id:
            raise NotFoundError("Client profile was not found")
        return _build_client_response(target, profiles.find_one({"user_id": client_id}))
    if actor.role == "FREELANCER":
        sessions = clarification_sessions_collection()
        if sessions is None:
            raise DatabaseError("Project storage is unavailable")
        assigned = sessions.find_one(
            {"owner_id": client_id, "assigned_freelancer_ids": actor.id},
            {"_id": 1},
        )
        if assigned is None:
            raise NotFoundError("Client profile was not found")
        return _build_client_response(target, profiles.find_one({"user_id": client_id}))
    raise NotFoundError("Client profile was not found")


def get_session_client_profile(session_id: str, actor: AuthUser) -> ClientProfileResponse:
    """Resolve the public client profile associated with an accessible project session."""
    from app.security.resource_access import require_project_document

    project = require_project_document(session_id, actor, "read")
    owner_id = project.get("owner_id")
    if not isinstance(owner_id, str) or not owner_id.strip():
        raise NotFoundError("Client profile is not available for this project")

    users = users_collection()
    profiles = client_profiles_collection()
    if users is None or profiles is None:
        raise DatabaseError("Profile storage requires an active MongoDB connection")
    owner = users.find_one(
        {"_id": owner_id, "role": "CLIENT"},
        {"_id": 1, "full_name": 1, "role": 1, "status": 1},
    )
    if owner is None:
        raise NotFoundError("Client profile was not found")
    return _build_client_response(owner, profiles.find_one({"user_id": owner_id}))
