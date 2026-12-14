"""Create a private sample project and two roles for a judge's browser."""

import re
from datetime import datetime, timezone
from uuid import NAMESPACE_URL, uuid5

from fastapi import HTTPException

from app.core.security import create_session_token
from app.database import mongodb
from app.schemas.clarification_session_schema import SessionQuestion, SessionRequirement
from app.services.profile_service import ensure_default_freelancer_profile

PUBLIC_DEMO_COOKIE = "__Host-briefready_demo"
PUBLIC_DEMO_TTL_SECONDS = 12 * 3600


def provision_public_demo(browser_token: str | None, role: str) -> tuple[dict, str]:
    if not browser_token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", browser_token):
        browser_token = create_session_token()

    users = mongodb.users_collection()
    projects = mongodb.clarification_sessions_collection()
    if users is None or projects is None:
        raise HTTPException(status_code=503, detail="The demo workspace is temporarily unavailable.")

    def demo_id(purpose: str) -> str:
        return str(uuid5(NAMESPACE_URL, f"briefready-public-demo:{browser_token}:{purpose}"))

    now = datetime.now(timezone.utc)
    client_id = demo_id("client")
    freelancer_id = demo_id("freelancer")
    user_id = client_id if role == "client" else freelancer_id
    for demo_role, account_id in (("client", client_id), ("freelancer", freelancer_id)):
        users.update_one(
            {"_id": account_id},
            {"$setOnInsert": {
                "full_name": f"Demo {demo_role.title()}",
                "email": f"{demo_role}-{account_id}@demo.briefready.ai",
                "password_hash": "",
                "role": demo_role.upper(),
                "status": "ACTIVE",
                "is_public_demo": True,
                "created_at": now,
                "updated_at": now,
            }},
            upsert=True,
        )

    user = users.find_one({"_id": user_id, "is_public_demo": True, "status": "ACTIVE", "role": role.upper()})
    if user is None or user.get("mfa_enabled"):
        raise HTTPException(status_code=403, detail="This sample account is unavailable.")

    ensure_default_freelancer_profile(freelancer_id)
    project_id = demo_id("sample-project")
    source = "Residents must be able to report maintenance issues and see the status of their own reports."
    question = SessionQuestion(
        id="Q-001",
        requirement_id="DEC-001",
        question="Which details should a resident include when reporting an issue?",
        why_needed="The answer determines which fields appear on the report form.",
        required=False,
        suggested_options=["Title and description", "Title, description and photo"],
        answer="Title and description",
        selected_options=["Title and description"],
    )
    requirements = [
        SessionRequirement(
            id="REQ-001",
            requirement=source,
            status="confirmed",
            reason="Included in the original request.",
            source_quote=source,
            evidence={"verified": True, "method": "exact_substring"},
            information_source="original_request",
        ),
        SessionRequirement(
            id="DEC-001",
            requirement="Details to collect in an issue report",
            status="confirmed",
            reason="Confirmed in clarification.",
            client_answer=question.answer,
            information_source="client_answer",
        ),
    ]
    projects.update_one(
        {"_id": project_id},
        {"$setOnInsert": {
            "session_id": project_id,
            "owner_id": client_id,
            "assigned_freelancer_ids": [freelancer_id],
            "authorization_revision": 0,
            "original_request": f"Create a building maintenance portal. {source}",
            "requirements": [item.model_dump() for item in requirements],
            "_source_evidence_support": {"REQ-001": "supports_entire_requirement"},
            "questions": [question.model_dump()],
            "status": "complete",
            "revision": 0,
            "created_at": now,
            "updated_at": now,
        }},
        upsert=True,
    )
    return user, browser_token
