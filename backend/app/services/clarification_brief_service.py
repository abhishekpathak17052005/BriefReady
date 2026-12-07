from copy import deepcopy
from datetime import datetime, timezone
import logging
from typing import Any
from uuid import UUID

from pydantic import ValidationError

from app.database.mongodb import briefs_collection, clarification_sessions_collection
from ai_engine.app.schemas import ClarificationProjectPlan
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    generate_clarification_project_brief,
)
from app.integrations.evidence_integration import validate_requirements
from app.schemas.brief_schema import GeneratedBrief, Requirement
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import project_session_query
from app.schemas.clarification_brief_schema import (
    BriefUnresolvedDecision,
    ClarificationBriefResponse,
)
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    UpdateClarificationBriefRequest,
)
from app.services.clarification_session_service import (
    SessionConflictError,
    session_response_from_document,
)
from app.utils.exceptions import AIProcessingError, DatabaseError, EvidenceValidationError, InvalidInputError, NotFoundError


logger = logging.getLogger("briefready")


def _without_mongo_id(document: dict[str, Any]) -> dict[str, Any]:
    internal_fields = {
        "_id", "owner_id", "assigned_freelancer_ids", "authorization_revision",
    }
    return {key: value for key, value in document.items() if key not in internal_fields}


def _response_payload(session: ClarificationSessionResponse) -> dict[str, Any]:
    return {
        "original_request": session.original_request,
        "requirements": [item.model_dump() for item in session.requirements if item.active],
        "questions": [
            {
                "id": item.id,
                "requirement_id": item.requirement_id,
                "question": item.question,
                "why_needed": item.why_needed,
                "required": item.required,
                "answer": item.answer,
                "skipped": item.skipped,
            }
            for item in session.questions if item.active
        ],
    }


def _unresolved_decisions(
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
) -> list[BriefUnresolvedDecision]:
    question_by_decision = {
        item["requirement_id"]: item
        for item in questions
        if item.get("active", True)
    }
    unresolved = []
    for requirement in requirements:
        if not requirement.get("active", True) or requirement["status"] not in {"unclear", "missing"}:
            continue
        question = question_by_decision.get(requirement["id"])
        unresolved.append(
            BriefUnresolvedDecision(
                requirement_id=requirement["id"],
                description=requirement["requirement"],
                status=requirement["status"],
                reason=requirement["reason"],
                skipped=question.get("skipped", False) if question else False,
                question_id=question["id"] if question else None,
            )
        )
    return unresolved


async def _existing_brief(
    collection, brief_id: str, session_id: str
) -> ClarificationBriefResponse | None:
    try:
        existing = collection.find_one({"brief_id": brief_id, "clarification_session_id": session_id})
        if existing is None:
            return None
        return ClarificationBriefResponse.model_validate(_without_mongo_id(existing))
    except Exception as exc:
        raise DatabaseError("Generated brief could not be retrieved") from exc


async def get_generated_clarification_brief(
    session_id: UUID,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    """Return an existing generated brief for any authorized project reader (owner, assigned freelancer, or admin)."""
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        raw_session = sessions.find_one(project_session_query(session_id, actor, "read"))
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")
    brief_id = raw_session.get("generated_brief_id")
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")
    existing = await _existing_brief(briefs, brief_id, str(session_id))
    if existing is None:
        raise NotFoundError("Generated brief was not found")
    return existing


async def generate_brief_from_clarification_session(
    session_id: UUID,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        raw_session = sessions.find_one(project_session_query(session_id, actor, "owner"))
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")

    try:
        session = session_response_from_document(raw_session)
    except ValidationError as exc:
        field_paths = [
            ".".join(str(part) for part in err.get("loc", ()))
            for err in exc.errors()
        ]
        logger.warning(
            "Invalid persisted clarification session %s (%s)",
            session_id,
            field_paths,
        )
        raise InvalidInputError("Clarification session data is invalid") from exc
    except Exception as exc:
        logger.warning("Invalid persisted clarification session %s (%s)", session_id, type(exc).__name__)
        raise InvalidInputError("Clarification session data is invalid") from exc

    if session.generated_brief_id:
        existing = await _existing_brief(briefs, session.generated_brief_id, session.session_id)
        if existing is not None:
            return existing

    if session.status != "complete" or session.progress.remaining_questions != 0:
        raise InvalidInputError("Answer or skip all required clarification questions before generating a brief")

    version = len(session.generated_brief_history) + 1
    stable_brief_id = f"BR-CS-{session.session_id.replace('-', '').upper()}-V{version:03d}"
    context = _response_payload(session)
    try:
        raw_plan = await generate_clarification_project_brief(context)
        if hasattr(raw_plan, "model_dump"):
            raw_plan = raw_plan.model_dump()
        raw_plan = ClarificationProjectPlan.model_validate(raw_plan).model_dump()
        generated = GeneratedBrief.model_validate(
            {
                "requirements": context["requirements"],
                "deliverables": raw_plan["deliverables"],
                "clarification_questions": [
                    {
                        "question": item["question"],
                        "related_requirement_id": item["requirement_id"],
                        "why_needed": item["why_needed"],
                        "answer": item["answer"],
                        "skipped": item["skipped"],
                        "required": item["required"],
                    }
                    for item in context["questions"]
                ],
                "brief": {
                    "title": raw_plan["title"],
                    "overview": raw_plan["overview"],
                    "scope": raw_plan["scope"],
                    "acceptance_criteria": raw_plan["acceptance_criteria"],
                },
            }
        )
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        raise AIProcessingError("Clarification brief generation returned invalid output") from exc

    source_requirements = [
        item for item in context["requirements"]
        if item.get("information_source") == "original_request"
    ]
    # Restore the private semantic assessments captured during initial
    # classification. They are intentionally absent from the public session
    # schema, but the deterministic evidence validator needs them to retain a
    # confirmed status after rechecking the exact source quote.
    evidence_support_by_id = raw_session.get("_source_evidence_support", {})
    for item in source_requirements:
        assessment = evidence_support_by_id.get(item["id"])
        if assessment is not None:
            item["evidence_support"] = assessment
    try:
        verified_source = await validate_requirements(session.original_request, source_requirements)
    except Exception as exc:
        raise EvidenceValidationError("Clarification brief evidence validation failed") from exc

    verified_by_id = {item["id"]: item for item in verified_source}
    final_requirements: list[dict[str, Any]] = []
    for item in context["requirements"]:
        final_item = deepcopy(item)
        verified = verified_by_id.get(item["id"])
        if verified is not None:
            for key in ("status", "reason", "source_quote", "evidence"):
                final_item[key] = verified.get(key)
        final_requirements.append(Requirement.model_validate(final_item).model_dump())

    active_questions = [item.model_dump() for item in session.questions if item.active]
    unresolved = _unresolved_decisions(final_requirements, active_questions)
    questions = [
        {
            "question": item.question,
            "related_requirement_id": item.requirement_id,
            "why_needed": item.why_needed,
            "answer": item.answer,
            "skipped": item.skipped,
            "required": item.required,
        }
        for item in session.questions if item.active
    ]
    now = datetime.now(timezone.utc)
    payload = generated.model_dump()
    payload.update(
        {
            "brief_id": stable_brief_id,
            "clarification_session_id": session.session_id,
            "brief_version": version,
            "original_request": session.original_request,
            "requirements": final_requirements,
            "clarification_questions": questions,
            "out_of_scope": raw_plan["out_of_scope"],
            "unresolved_decisions": [item.model_dump() for item in unresolved],
            "missing_information": [
                item.model_dump() for item in unresolved if item.status == "missing"
            ],
            "technical_suggestions": [],
            "draft_status": "draft_awaiting_client_review",
            "created_at": now,
            "updated_at": now,
        }
    )
    try:
        result = ClarificationBriefResponse.model_validate(payload)
    except Exception as exc:
        raise AIProcessingError("Clarification brief failed response validation") from exc

    storage_id = f"clarification-session:{session.session_id}:brief:v{version}"
    brief_document = result.model_dump()
    brief_document["_id"] = storage_id
    try:
        briefs.replace_one({"_id": storage_id}, brief_document, upsert=True)
    except Exception as exc:
        raise DatabaseError("Generated brief could not be saved") from exc

    updated_session = deepcopy(raw_session)
    updated_session["generated_brief_id"] = result.brief_id
    updated_session["revision"] = session.revision + 1
    updated_session["updated_at"] = now
    try:
        linked = sessions.replace_one(
            {
                **project_session_query(session_id, actor, "owner"),
                "revision": session.revision,
            },
            updated_session,
            upsert=False,
        )
    except Exception as exc:
        try:
            latest = sessions.find_one(project_session_query(session_id, actor, "owner"))
            if latest and latest.get("generated_brief_id") == result.brief_id:
                return result
            briefs.delete_one({"_id": storage_id})
        except Exception:
            pass
        raise DatabaseError("Generated brief was saved but could not be linked to its session") from exc
    if linked.matched_count != 1:
        latest = sessions.find_one(project_session_query(session_id, actor, "owner"))
        if latest and latest.get("generated_brief_id") == result.brief_id:
            return result
        try:
            briefs.delete_one({"_id": storage_id})
        except Exception:
            pass
        raise SessionConflictError("Clarification session changed while its brief was being generated")
    return result


async def update_generated_clarification_brief(
    session_id: UUID,
    changes: UpdateClarificationBriefRequest,
    actor: AuthUser,
) -> ClarificationBriefResponse:
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    if sessions is None or briefs is None:
        raise DatabaseError("Clarification sessions and briefs require an active MongoDB connection")
    try:
        session = sessions.find_one(project_session_query(session_id, actor, "owner"))
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if session is None:
        raise NotFoundError("Clarification session was not found")
    brief_id = session.get("generated_brief_id")
    if not brief_id:
        raise NotFoundError("No generated brief is linked to this clarification session")
    try:
        existing = briefs.find_one({"brief_id": brief_id, "clarification_session_id": str(session_id)})
        if existing is None:
            raise NotFoundError("Generated brief was not found")
        updated = _without_mongo_id(existing)
        updated["brief"] = {
            **updated["brief"],
            "title": changes.title,
            "overview": changes.overview,
            "scope": changes.scope,
            "acceptance_criteria": changes.acceptance_criteria,
        }
        updated["deliverables"] = changes.deliverables
        updated["out_of_scope"] = changes.out_of_scope
        updated["updated_at"] = datetime.now(timezone.utc)
        result = ClarificationBriefResponse.model_validate(updated)
        stored = result.model_dump()
        stored["_id"] = existing.get("_id", f"clarification-session:{session_id}")
        saved = briefs.replace_one(
            {"_id": stored["_id"], "brief_id": brief_id, "clarification_session_id": str(session_id)},
            stored,
            upsert=False,
        )
        if saved.matched_count != 1:
            raise DatabaseError("Generated brief could not be updated")
        return result
    except (NotFoundError, DatabaseError):
        raise
    except Exception as exc:
        raise DatabaseError("Generated brief could not be updated") from exc
