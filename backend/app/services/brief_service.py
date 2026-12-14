from datetime import datetime, timezone
from uuid import uuid4

from app.core.encryption import encrypt_brief_document
from app.database.mongodb import briefs_collection
from app.integrations.ai_integration import generate_brief
from app.integrations.evidence_integration import validate_requirements
from app.schemas.brief_schema import BriefResponse, GeneratedBrief
from app.schemas.auth_schema import AuthUser


class BriefPersistenceError(RuntimeError):
    pass


async def create_brief(project_description: str, actor: AuthUser) -> BriefResponse:
    generated = await generate_brief(project_description)
    if hasattr(generated, "model_dump"):
        generated = generated.model_dump()
    generated = GeneratedBrief.model_validate(generated)
    payload = generated.model_dump()
    payload["requirements"] = await validate_requirements(project_description, payload["requirements"])
    now = datetime.now(timezone.utc)
    payload.update(
        {
            "brief_id": f"BR-{uuid4().hex[:12].upper()}",
            "original_request": project_description,
            "created_at": now,
            "updated_at": now,
        }
    )
    response = BriefResponse.model_validate(payload)
    collection = briefs_collection()
    if collection is not None:
        try:
            stored = encrypt_brief_document(response.model_dump())
            stored["owner_id"] = actor.id
            collection.insert_one(stored)
        except Exception as exc:
            raise BriefPersistenceError("Generated brief could not be saved") from exc
    return response
