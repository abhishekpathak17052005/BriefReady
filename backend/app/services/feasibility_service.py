from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
import logging
from typing import Any
from uuid import UUID

from pydantic import ValidationError

from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
)
from app.integrations.ai_integration import IntegrationUnavailable, assess_project_feasibility
from app.integrations.feasibility_validator import (
    extract_measurable_constraints,
    validate_feasibility_report,
)
from app.schemas.clarification_session_schema import ClarificationSessionResponse
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import project_session_query
from app.schemas.feasibility_schema import FeasibilityReportResponse, FeasibilityRequest
from app.services.clarification_session_service import (
    SessionConflictError,
    session_response_from_document,
)
from app.services.knowledge_retrieval_service import retrieve_knowledge
from app.utils.exceptions import AIProcessingError, DatabaseError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")

STALE_REPORT_REASON = (
    "Clarification session answers or brief scope changed since this feasibility report was generated."
)


def _assessment_failure_details(stage: str, exc: Exception) -> dict[str, Any]:
    """Describe failure location without including report values or provider secrets."""
    fields: list[str] = []
    if isinstance(exc, ValidationError):
        fields = [
            ".".join(str(part) for part in error.get("loc", ()))
            for error in exc.errors(include_input=False, include_context=False)
        ]
    details: dict[str, Any] = {
        "stage": stage,
        "exception_type": type(exc).__name__,
        "validation_fields": fields,
    }
    logger.error(
        "Feasibility pipeline failed stage=%s error_type=%s validation_fields=%s",
        stage,
        type(exc).__name__,
        ",".join(fields),
    )
    return details


def _without_internal_fields(document: dict[str, Any]) -> dict[str, Any]:
    return {
        key: value
        for key, value in document.items()
        if key not in {
            "_id", "_source_evidence_support", "owner_id",
            "assigned_freelancer_ids", "authorization_revision",
        }
    }


def _load_session(
    collection, session_id: UUID, actor: AuthUser, access: str = "read"
) -> tuple[dict[str, Any], ClarificationSessionResponse]:
    try:
        raw_session = collection.find_one(project_session_query(session_id, actor, access))
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")
    try:
        session = session_response_from_document(raw_session)
    except Exception as exc:
        raise InvalidInputError("Clarification session data is invalid") from exc
    return raw_session, session


def _load_linked_brief(brief_id: str | None, session_id: str) -> dict[str, Any] | None:
    if not brief_id:
        return None
    briefs = briefs_collection()
    if briefs is None:
        return None
    try:
        document = briefs.find_one({"brief_id": brief_id, "clarification_session_id": session_id})
    except Exception as exc:
        raise DatabaseError("Generated brief could not be retrieved") from exc
    if document is None:
        return None
    clean = _without_internal_fields(document)
    brief_body = clean.get("brief") if isinstance(clean.get("brief"), dict) else {}
    return {
        "brief_id": clean.get("brief_id"),
        "title": brief_body.get("title"),
        "overview": brief_body.get("overview"),
        "scope": brief_body.get("scope"),
        "acceptance_criteria": brief_body.get("acceptance_criteria", []),
        "deliverables": clean.get("deliverables", []),
        "out_of_scope": clean.get("out_of_scope", []),
    }


def _feasibility_retrieval_query(session: ClarificationSessionResponse) -> str:
    confirmed_summary = " ".join(
        item.requirement
        for item in session.requirements
        if item.active and item.status == "confirmed"
    )
    return f"{session.original_request} {confirmed_summary}".strip()


def _retrieve_reference_knowledge(
    query: str,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    try:
        retrieval = retrieve_knowledge(query)
        hits = retrieval.hits if retrieval.status == "ok" else []
        reference_knowledge = (
            [
                {
                    "doc_id": hit.doc_id,
                    "title": hit.title,
                    "source": hit.source,
                    "source_type": hit.source_type,
                    "category": hit.category,
                    "score": hit.score,
                    "excerpt": hit.text,
                }
                for hit in hits
            ]
            if hits
            else []
        )
        reference_fingerprint = sorted(
            (
                {
                    "doc_id": hit.doc_id,
                    "version": getattr(hit, "version", 1),
                    "chunk_index": getattr(hit, "chunk_index", 0),
                    "content_hash": getattr(hit, "content_hash", None)
                    or hashlib.sha256(hit.text.encode("utf-8")).hexdigest(),
                }
                for hit in hits
            ),
            key=lambda item: (
                item["doc_id"],
                item["version"],
                item["chunk_index"],
                item["content_hash"],
            ),
        )
        return retrieval.status, reference_knowledge, reference_fingerprint
    except Exception as exc:
        logger.warning("Feasibility knowledge retrieval failed cleanly: %s", type(exc).__name__)
        return "error", [], []


def _build_contexts(
    session: ClarificationSessionResponse,
    linked_brief: dict[str, Any] | None,
    *,
    stated_budget: str | None,
    stated_deadline: str | None,
    knowledge_retrieval_status: str,
    reference_fingerprint: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any], str]:
    active_requirements = [
        item.model_dump() for item in session.requirements if item.active
    ]
    active_questions = [
        {
            "id": item.id,
            "requirement_id": item.requirement_id,
            "question": item.question,
            "why_needed": item.why_needed,
            "required": item.required,
            "answer": item.answer,
            "skipped": item.skipped,
            "active": item.active,
        }
        for item in session.questions
        if item.active
    ]

    constraints = extract_measurable_constraints(
        session.original_request,
        active_requirements,
        active_questions,
        stated_budget=stated_budget,
        stated_deadline=stated_deadline,
    )

    validation_context: dict[str, Any] = {
        "original_request": session.original_request,
        "requirements": active_requirements,
        "questions": active_questions,
    }
    if linked_brief is not None:
        validation_context["brief"] = linked_brief

    ai_context = deepcopy(validation_context)
    ai_context["constraint_facts"] = constraints.model_dump()

    hash_payload = {
        "original_request": session.original_request,
        "requirements": active_requirements,
        "questions": active_questions,
        "brief": linked_brief,
        "stated_budget": stated_budget.strip() if isinstance(stated_budget, str) and stated_budget.strip() else None,
        "stated_deadline": (
            stated_deadline.strip() if isinstance(stated_deadline, str) and stated_deadline.strip() else None
        ),
        "knowledge_retrieval_status": knowledge_retrieval_status,
        "reference_fingerprint": reference_fingerprint,
    }
    serialized = json.dumps(hash_payload, sort_keys=True, ensure_ascii=False, default=str)
    context_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
    return validation_context, ai_context, context_hash


def _list_session_reports(collection, session_id: str) -> list[dict[str, Any]]:
    try:
        docs = list(collection.find({"session_id": session_id}))
    except Exception as exc:
        raise DatabaseError("Feasibility reports could not be retrieved") from exc
    cleaned = [_without_internal_fields(doc) for doc in docs if isinstance(doc, dict)]
    cleaned.sort(
        key=lambda item: (
            int(item.get("report_version", 0)),
            str(item.get("created_at", "")),
        ),
        reverse=True,
    )
    return cleaned


def _staleness_status(
    report: dict[str, Any],
    session: ClarificationSessionResponse,
    current_hash: str,
) -> tuple[bool, str | None]:
    if (
        report.get("session_revision") != session.revision
        or report.get("context_hash") != current_hash
        or report.get("generated_brief_id") != session.generated_brief_id
    ):
        return True, STALE_REPORT_REASON
    return False, None


async def assess_clarification_session_feasibility(
    session_id: UUID,
    request: FeasibilityRequest | None = None,
    *,
    actor: AuthUser,
) -> FeasibilityReportResponse:
    """Assess feasibility for a clarification session, validate deterministically, and persist."""
    req = request or FeasibilityRequest()
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility assessment requires an active MongoDB connection")
    _, session = _load_session(sessions, session_id, actor, access="owner")
    linked_brief = _load_linked_brief(session.generated_brief_id, session.session_id)
    retrieval_status, reference_knowledge, reference_fingerprint = (
        _retrieve_reference_knowledge(_feasibility_retrieval_query(session))
    )

    budget_override = req.stated_budget
    deadline_override = req.stated_deadline
    validation_context, ai_context, context_hash = _build_contexts(
        session,
        linked_brief,
        stated_budget=budget_override,
        stated_deadline=deadline_override,
        knowledge_retrieval_status=retrieval_status,
        reference_fingerprint=reference_fingerprint,
    )

    validation_context["knowledge_retrieval_status"] = retrieval_status
    validation_context["reference_knowledge"] = reference_knowledge
    if reference_knowledge:
        ai_context["reference_knowledge"] = reference_knowledge

    existing_reports = _list_session_reports(reports, session.session_id)
    latest = existing_reports[0] if existing_reports else None

    if (
        latest is not None
        and not req.force_refresh
        and latest.get("session_revision") == session.revision
        and latest.get("context_hash") == context_hash
        and latest.get("generated_brief_id") == session.generated_brief_id
    ):
        try:
            return FeasibilityReportResponse.model_validate(
                {**latest, "is_stale": False, "stale_reason": None}
            )
        except Exception:
            # Recompute if a legacy/corrupted cached document fails validation.
            pass

    try:
        raw_report = await assess_project_feasibility(ai_context)
    except IntegrationUnavailable:
        raise
    except Exception as exc:
        details = _assessment_failure_details("ai_generation", exc)
        raise AIProcessingError("Feasibility assessment failed or returned invalid output", details=details) from exc

    try:
        validated = validate_feasibility_report(
            validation_context,
            raw_report,
            stated_budget=budget_override,
            stated_deadline=deadline_override,
        )
    except Exception as exc:
        details = _assessment_failure_details("deterministic_validation", exc)
        raise AIProcessingError("Feasibility assessment returned invalid output", details=details) from exc

    # Re-check session revision so a mid-flight answer edit is not stored against stale state.
    _, latest_session = _load_session(sessions, session_id, actor)
    if latest_session.revision != session.revision:
        raise SessionConflictError(
            "Clarification session changed while feasibility was being assessed; retry"
        )

    next_version = (int(latest.get("report_version", 0)) + 1) if latest is not None else 1
    compact_session = session.session_id.replace("-", "").upper()
    report_id = f"FEAS-{compact_session}-V{next_version:03d}"
    storage_id = f"feasibility-session:{session.session_id}:v{next_version:03d}"
    now = datetime.now(timezone.utc)

    payload = validated.model_dump()
    payload.update(
        {
            "report_id": report_id,
            "report_version": next_version,
            "session_id": session.session_id,
            "session_revision": session.revision,
            "generated_brief_id": session.generated_brief_id,
            "stated_budget_override": budget_override,
            "stated_deadline_override": deadline_override,
            "context_hash": context_hash,
            "is_stale": False,
            "stale_reason": None,
            "created_at": now,
            "updated_at": now,
        }
    )

    try:
        report = FeasibilityReportResponse.model_validate(payload)
    except Exception as exc:
        details = _assessment_failure_details("response_validation", exc)
        raise AIProcessingError("Feasibility report failed response validation", details=details) from exc

    document = report.model_dump()
    document["_id"] = storage_id
    try:
        reports.insert_one(document)
    except Exception as exc:
        raise DatabaseError("Feasibility report could not be saved") from exc

    return report


async def get_clarification_session_feasibility(
    session_id: UUID, actor: AuthUser
) -> FeasibilityReportResponse:
    """Retrieve the latest saved feasibility report for a session and flag staleness."""
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility reports require an active MongoDB connection")

    _, session = _load_session(sessions, session_id, actor, access="read")
    existing_reports = _list_session_reports(reports, session.session_id)
    if not existing_reports:
        raise NotFoundError("No feasibility report exists for this clarification session")

    latest = existing_reports[0]
    linked_brief = _load_linked_brief(session.generated_brief_id, session.session_id)
    retrieval_status, _, reference_fingerprint = _retrieve_reference_knowledge(
        _feasibility_retrieval_query(session)
    )
    _, _, current_hash = _build_contexts(
        session,
        linked_brief,
        stated_budget=latest.get("stated_budget_override"),
        stated_deadline=latest.get("stated_deadline_override"),
        knowledge_retrieval_status=retrieval_status,
        reference_fingerprint=reference_fingerprint,
    )
    is_stale, stale_reason = _staleness_status(latest, session, current_hash)

    try:
        return FeasibilityReportResponse.model_validate(
            {**latest, "is_stale": is_stale, "stale_reason": stale_reason}
        )
    except Exception as exc:
        raise DatabaseError("Saved feasibility report is invalid") from exc
