from copy import deepcopy
import asyncio
from datetime import datetime, timezone
import hashlib
import json
import logging
from typing import Any
from uuid import UUID

from pydantic import ValidationError

from ai_engine.app.nodes.feasibility import FEASIBILITY_PROMPT_VERSION
from app.core.encryption import EncryptionError, decrypt_brief_document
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
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    RequirementsContractScope,
    RequirementsOutputContract,
)
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import (
    SessionIdentifier,
    find_project_session_document,
)
from app.schemas.feasibility_schema import (
    FeasibilityApprovalUpdateRequest,
    FeasibilityReportResponse,
    FeasibilityRequest,
    FeasibilityRevisionCreateRequest,
    FeasibilityRevisionRequestEntry,
    FeasibilityRevisionResolveRequest,
    PlanApprovalRecord,
    RecommendationDecisionRecord,
)
from app.services.clarification_session_service import (
    SessionConflictError,
    get_requirements_output_contract,
    session_response_from_document,
)
from app.services.knowledge_retrieval_service import retrieve_knowledge
from app.core.config import get_settings
from app.services.project_intelligence_service import (
    COST_ESTIMATE_LOGIC_VERSION,
    build_cost_estimate,
    build_timeline_plan,
    map_intelligence_status,
    resolve_estimation_rates,
    suppress_unverified_legacy_prices,
)
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import (
    render_approval_or_revision_email,
    render_feasibility_report_email,
)
from app.services.notification_service import notify_project_participants
from app.utils.exceptions import AIProcessingError, DatabaseError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")
FEASIBILITY_RETRIEVAL_TIMEOUT_SECONDS = 2.0


class FeasibilityForbiddenError(Exception):
    """Raised when the authenticated actor lacks permission for a feasibility action."""

STALE_REPORT_REASON = (
    "Project scope, feasibility inputs, or estimation rules changed since this report was generated."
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
            "assigned_freelancer_ids", "authorization_revision", "_ai_metadata",
        }
    }


def _load_session(
    collection, session_id: SessionIdentifier, actor: AuthUser, access: str = "read"
) -> tuple[dict[str, Any], ClarificationSessionResponse]:
    try:
        raw_session = find_project_session_document(collection, session_id, actor, access)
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
        document = decrypt_brief_document(
            briefs.find_one({"brief_id": brief_id, "clarification_session_id": session_id})
        )
    except EncryptionError as exc:
        logger.warning("Brief decryption failed session_id=%s brief_id=%s", session_id, brief_id)
        raise DatabaseError(
            "Stored brief could not be decrypted with the current encryption key. Regenerate the brief and try again."
        ) from exc
    except Exception as exc:
        logger.error("Brief retrieval failed unexpectedly session_id=%s brief_id=%s error=%s", session_id, brief_id, type(exc).__name__)
        raise DatabaseError("Generated brief could not be retrieved") from exc
    if document is None:
        return None
    clean = _without_internal_fields(document)
    brief_body = clean.get("brief") if isinstance(clean.get("brief"), dict) else {}
    return {
        "brief_id": clean.get("brief_id"),
        "brief_version": clean.get("brief_version"),
        "draft_status": clean.get("draft_status"),
        "title": brief_body.get("title"),
        "overview": brief_body.get("overview"),
        "scope": brief_body.get("scope"),
        "acceptance_criteria": brief_body.get("acceptance_criteria", []),
        "deliverables": clean.get("deliverables", []),
        "out_of_scope": clean.get("out_of_scope", []),
        # Used only to migrate legacy report freshness checks. Keep it out of
        # validation context and the deterministic content hash.
        "_source_updated_at": clean.get("updated_at"),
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
            "priority": item.priority,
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
    # A generated brief is a draft until the client has approved every section.
    # Keep draft text available in Agent 1's contract, but don't let it become
    # feasibility evidence or project scope before client approval.
    approved_brief = (
        {key: value for key, value in linked_brief.items() if key != "_source_updated_at"}
        if linked_brief is not None and linked_brief.get("draft_status") == "approved"
        else None
    )
    if approved_brief is not None:
        validation_context["brief"] = approved_brief

    ai_context = deepcopy(validation_context)
    ai_context["constraint_facts"] = constraints.model_dump()

    hash_payload = {
        "cost_estimate_logic_version": COST_ESTIMATE_LOGIC_VERSION,
        "original_request": session.original_request,
        "requirements": active_requirements,
        "questions": active_questions,
        "brief": approved_brief,
        "stated_budget": stated_budget.strip() if isinstance(stated_budget, str) and stated_budget.strip() else None,
        "stated_deadline": (
            stated_deadline.strip() if isinstance(stated_deadline, str) and stated_deadline.strip() else None
        ),
        # Qdrant retrieval is optional advisory context. Its availability and
        # retrieved chunks can change independently of project scope, so they
        # must not make an otherwise current feasibility report stale.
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


def _report_pricing_matches_request(
    report: dict[str, Any], request: FeasibilityRequest
) -> bool:
    """Compare a cached report's explicit rate card without folding pricing into scope staleness."""
    estimate = report.get("cost_estimate")
    saved_card = estimate.get("rate_card_used") if isinstance(estimate, dict) else None
    requested_card, _ = resolve_estimation_rates(request, "medium")
    requested_dump = requested_card.model_dump() if requested_card is not None else None
    return saved_card == requested_dump


def _staleness_status(
    report: dict[str, Any],
    session: ClarificationSessionResponse,
    current_hash: str,
    linked_brief: dict[str, Any] | None = None,
) -> tuple[bool, str | None]:
    if (
        report.get("session_revision") != session.revision
        or report.get("generated_brief_id") != session.generated_brief_id
    ):
        return True, STALE_REPORT_REASON

    if report.get("context_hash") == current_hash:
        return False, None

    # Reports created before context_hash_version was introduced used a hash
    # that included optional, changing Qdrant retrieval data. Preserve them
    # when the project revision and linked brief have not changed since the
    # report was saved. Brief edits update updated_at, so scope edits remain
    # stale even though the brief keeps the same ID.
    if "context_hash_version" not in report:
        report_created_at = report.get("created_at") or report.get("updated_at")
        if isinstance(report_created_at, datetime) and report_created_at.tzinfo is None:
            report_created_at = report_created_at.replace(tzinfo=timezone.utc)
        brief_updated_at = linked_brief.get("_source_updated_at") if linked_brief else None
        if isinstance(brief_updated_at, datetime) and brief_updated_at.tzinfo is None:
            brief_updated_at = brief_updated_at.replace(tzinfo=timezone.utc)
        if (
            isinstance(report_created_at, datetime)
            and (
                (linked_brief is None and session.generated_brief_id is None)
                or (
                    isinstance(brief_updated_at, datetime)
                    and brief_updated_at <= report_created_at
                )
            )
        ):
            return False, None

    return True, STALE_REPORT_REASON


async def _resolve_requirements_contract(
    session_id: UUID,
    actor: AuthUser,
    session: ClarificationSessionResponse,
    linked_brief: dict[str, Any] | None,
) -> RequirementsOutputContract:
    """Consume Agent 1's RequirementsOutputContract service, falling back only in isolated tests."""
    try:
        return await get_requirements_output_contract(session_id, actor)
    except (DatabaseError, NotFoundError):
        active_reqs = [item for item in session.requirements if item.active]
        confirmed = [item for item in active_reqs if item.status == "confirmed"]
        unclear = [item for item in active_reqs if item.status == "unclear"]
        missing = [item for item in active_reqs if item.status == "missing"]
        client_approved = [item for item in confirmed if item.information_source == "client_answer"]
        explicit_constraints = [
            item
            for item in confirmed
            if item.information_source == "client_answer"
            or (item.information_source == "original_request" and (item.evidence or {}).get("verified", False))
        ]
        unresolved_questions = [
            q for q in session.questions if q.active and q.answer is None
        ]
        scope_data = RequirementsContractScope()
        if linked_brief:
            scope_data = RequirementsContractScope(
                brief_id=linked_brief.get("brief_id"),
            brief_version=linked_brief.get("brief_version"),
            draft_status=linked_brief.get("draft_status"),
                title=linked_brief.get("title"),
                overview=linked_brief.get("overview"),
                scope=linked_brief.get("scope"),
                deliverables=list(linked_brief.get("deliverables") or []),
                out_of_scope=list(linked_brief.get("out_of_scope") or []),
                acceptance_criteria=list(linked_brief.get("acceptance_criteria") or []),
                non_functional_requirements=list(linked_brief.get("non_functional_requirements") or []),
                technical_requirements=list(linked_brief.get("technical_requirements") or []),
                dependencies=list(linked_brief.get("dependencies") or []),
                assumptions=list(linked_brief.get("assumptions") or []),
            )
        return RequirementsOutputContract(
            session_id=session.session_id,
            original_request=session.original_request,
            session_status=session.status,
            session_revision=session.revision,
            confirmed_requirements=confirmed,
            unclear_requirements=unclear,
            missing_requirements=missing,
            client_approved_decisions=client_approved,
            explicit_constraints=explicit_constraints,
            unresolved_questions=unresolved_questions,
            project_scope_and_deliverables=scope_data,
        )


def _is_provider_unavailable_error(exc: Exception) -> bool:
    name = type(exc).__name__
    msg = str(exc).upper()
    if name in {
        "ServiceUnavailable",
        "ResourceExhausted",
        "TooManyRequests",
        "DeadlineExceeded",
        "TimeoutError",
        "APIConnectionError",
    }:
        return True
    if name == "GoogleAPIError" and any(
        token in msg for token in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "DEADLINE_EXCEEDED", "TIMEOUT")
    ):
        return True
    return False


async def assess_clarification_session_feasibility(
    session_id: UUID,
    request: FeasibilityRequest | None = None,
    *,
    actor: AuthUser,
) -> FeasibilityReportResponse:
    """Assess feasibility and Project Intelligence for a clarification session and persist."""
    req = request or FeasibilityRequest()
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility assessment requires an active MongoDB connection")
    session_document, session = _load_session(sessions, session_id, actor, access="owner")
    linked_brief = _load_linked_brief(session.generated_brief_id, session.session_id)
    contract = await _resolve_requirements_contract(session_id, actor, session, linked_brief)
    try:
        retrieval_status, reference_knowledge, reference_fingerprint = await asyncio.wait_for(
            asyncio.to_thread(
                _retrieve_reference_knowledge,
                _feasibility_retrieval_query(session),
            ),
            timeout=min(
                FEASIBILITY_RETRIEVAL_TIMEOUT_SECONDS,
                get_settings().knowledge_retrieval_timeout_seconds,
            ),
        )
    except asyncio.TimeoutError:
        logger.warning("Optional feasibility knowledge retrieval timed out; continuing without context")
        retrieval_status, reference_knowledge, reference_fingerprint = "timeout", [], []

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
    ai_context["requirements_contract_summary"] = {
        "contract_version": contract.contract_version,
        "confirmed_count": len(contract.confirmed_requirements),
        "unclear_count": len(contract.unclear_requirements),
        "missing_count": len(contract.missing_requirements),
        "unresolved_question_count": len(contract.unresolved_questions),
    }

    existing_reports = _list_session_reports(reports, session.session_id)
    latest = existing_reports[0] if existing_reports else None

    latest_is_current = (
        latest is not None
        and not _staleness_status(latest, session, context_hash, linked_brief)[0]
    )
    if (
        latest is not None
        and not req.force_refresh
        and latest_is_current
        and latest.get("stated_budget_override") == budget_override
        and latest.get("stated_deadline_override") == deadline_override
        and _report_pricing_matches_request(latest, req)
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
        if _is_provider_unavailable_error(exc):
            logger.warning("AI feasibility provider unavailable: %s", type(exc).__name__)
            raise IntegrationUnavailable("AI feasibility service is temporarily unavailable") from exc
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

    project_status, estimates_provisional, items_to_clarify = map_intelligence_status(
        validated, contract
    )
    cost_estimate = build_cost_estimate(
        contract,
        validated,
        req,
        provisional=estimates_provisional,
    )
    timeline_plan = build_timeline_plan(
        contract,
        validated,
        cost_estimate,
        provisional=estimates_provisional,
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
            "context_hash_version": 2,
            "is_stale": False,
            "stale_reason": None,
            "created_at": now,
            "updated_at": now,
            "project_status": project_status,
            "estimates_provisional": estimates_provisional,
            "items_to_clarify": items_to_clarify,
            "requirements_contract_version": contract.contract_version,
            "cost_estimate": cost_estimate.model_dump(),
            "timeline_plan": timeline_plan.model_dump(),
            "recommendation_decisions": {},
            "plan_approval": PlanApprovalRecord().model_dump(),
            "revision_requests": [],
            "is_approved": False,
        }
    )

    try:
        report = FeasibilityReportResponse.model_validate(payload)
    except Exception as exc:
        details = _assessment_failure_details("response_validation", exc)
        raise AIProcessingError("Feasibility report failed response validation", details=details) from exc

    document = report.model_dump()
    document["_id"] = storage_id
    document["_ai_metadata"] = {"feasibility_prompt_version": FEASIBILITY_PROMPT_VERSION}
    try:
        reports.replace_one({"_id": storage_id}, document, upsert=True)
    except Exception as exc:
        raise DatabaseError("Feasibility report could not be saved") from exc

    feas_link = f"/dashboard/clarification-sessions/{session.session_id}/feasibility"
    feas_url = build_safe_action_url(feas_link)
    feas_project_title = str(
        (linked_brief or {}).get("title") or session.original_request[:100] or "BriefReady project"
    )
    verdict_label = str(report.overall_verdict).replace("_", " ").capitalize()
    notify_project_participants(
        session_document,
        actor_id=actor.id,
        notification_type="FEASIBILITY_REPORT_READY",
        title="Feasibility report is ready",
        message=f"A new feasibility report is available for {report.report_id}.",
        related_session_id=session.session_id,
        link=feas_link,
        email_renderer=lambda _rid: render_feasibility_report_email(
            project_title=feas_project_title,
            report_version=report.report_version,
            status_label=verdict_label,
            action_url=feas_url,
            revised=report.report_version > 1,
        ),
        email_idempotency_prefix=f"feasibility-ready:{session.session_id}:v{report.report_version}",
        email_event_type="feasibility_report",
    )

    return report


def _hydrated_report_model(
    report_doc: dict[str, Any],
    *,
    is_stale: bool,
    stale_reason: str | None,
) -> FeasibilityReportResponse:
    cleaned = suppress_unverified_legacy_prices(report_doc)
    return FeasibilityReportResponse.model_validate(
        {**cleaned, "is_stale": is_stale, "stale_reason": stale_reason}
    )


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
    _, _, current_hash = _build_contexts(
        session,
        linked_brief,
        stated_budget=latest.get("stated_budget_override"),
        stated_deadline=latest.get("stated_deadline_override"),
        knowledge_retrieval_status="not_retrieved_for_freshness",
        reference_fingerprint=[],
    )
    is_stale, stale_reason = _staleness_status(latest, session, current_hash, linked_brief)

    try:
        return _hydrated_report_model(latest, is_stale=is_stale, stale_reason=stale_reason)
    except Exception as exc:
        raise DatabaseError("Saved feasibility report is invalid") from exc


async def list_clarification_session_feasibility_history(
    session_id: UUID,
    actor: AuthUser,
) -> list[FeasibilityReportResponse]:
    """List all persisted feasibility & Project Intelligence versions for a session."""
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility reports require an active MongoDB connection")

    _, session = _load_session(sessions, session_id, actor, access="read")
    existing_reports = _list_session_reports(reports, session.session_id)
    if not existing_reports:
        return []

    linked_brief = _load_linked_brief(session.generated_brief_id, session.session_id)
    results: list[FeasibilityReportResponse] = []
    for item in existing_reports:
        _, _, current_hash = _build_contexts(
            session,
            linked_brief,
            stated_budget=item.get("stated_budget_override"),
            stated_deadline=item.get("stated_deadline_override"),
            knowledge_retrieval_status="not_retrieved_for_freshness",
            reference_fingerprint=[],
        )
        is_stale, stale_reason = _staleness_status(item, session, current_hash, linked_brief)
        try:
            results.append(
                _hydrated_report_model(item, is_stale=is_stale, stale_reason=stale_reason)
            )
        except Exception:
            continue
    return results


def _actor_permissions(
    raw_session: dict[str, Any],
    actor: AuthUser,
) -> tuple[bool, bool, bool]:
    """Return (is_client_owner, is_owner_or_admin, is_assigned_freelancer) for a session."""
    is_client_owner = actor.role == "CLIENT" and str(raw_session.get("owner_id") or "") == actor.id
    is_owner_or_admin = actor.role == "ADMIN" or is_client_owner
    is_assigned_freelancer = (
        actor.role == "FREELANCER"
        and actor.id in list(raw_session.get("assigned_freelancer_ids") or [])
    )
    return is_client_owner, is_owner_or_admin, is_assigned_freelancer


def _resolve_target_report_with_staleness(
    existing_reports: list[dict[str, Any]],
    report_id: str | None,
    session: ClarificationSessionResponse,
) -> tuple[dict[str, Any], bool, str | None]:
    """Select the target report version (or latest) and compute current staleness status."""
    target_doc = existing_reports[0]
    if report_id:
        matched = next(
            (doc for doc in existing_reports if doc.get("report_id") == report_id),
            None,
        )
        if matched is None:
            raise NotFoundError("Specified feasibility report version was not found")
        target_doc = matched

    linked_brief = _load_linked_brief(session.generated_brief_id, session.session_id)
    _, _, current_hash = _build_contexts(
        session,
        linked_brief,
        stated_budget=target_doc.get("stated_budget_override"),
        stated_deadline=target_doc.get("stated_deadline_override"),
        knowledge_retrieval_status="not_retrieved_for_freshness",
        reference_fingerprint=[],
    )
    report_is_stale, stale_reason = _staleness_status(target_doc, session, current_hash, linked_brief)
    return target_doc, report_is_stale, stale_reason


def _persist_updated_report(
    reports: Any,
    session_id: UUID,
    next_doc: dict[str, Any],
    *,
    expected_concurrency_version: int | None,
    error_message: str,
) -> tuple[FeasibilityReportResponse, Any]:
    """Update a report only if nobody changed it after this request read it."""
    cleaned = suppress_unverified_legacy_prices(next_doc)
    next_concurrency_version = (expected_concurrency_version or 0) + 1
    cleaned["concurrency_version"] = next_concurrency_version
    validated_response = FeasibilityReportResponse.model_validate(cleaned)
    version = int(validated_response.report_version)
    storage_id = f"feasibility-session:{session_id}:v{version:03d}"
    persisted_doc = validated_response.model_dump()
    persisted_doc["_id"] = storage_id
    expected_version_filter = (
        {"concurrency_version": expected_concurrency_version}
        if expected_concurrency_version is not None
        else {"concurrency_version": {"$exists": False}}
    )
    try:
        saved = reports.replace_one(
            {"_id": storage_id, **expected_version_filter},
            persisted_doc,
            upsert=False,
        )
    except Exception as exc:
        raise DatabaseError(error_message) from exc
    if saved.matched_count != 1:
        raise SessionConflictError(
            "This feasibility report changed while you were reviewing it. Refresh the report and try again."
        )
    return validated_response, saved


async def update_clarification_session_feasibility_approvals(
    session_id: UUID,
    request: FeasibilityApprovalUpdateRequest,
    *,
    actor: AuthUser,
) -> FeasibilityReportResponse:
    """Record recommendation decisions and explicit client/freelancer plan approvals."""
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility approvals require an active MongoDB connection")

    raw_session, session = _load_session(sessions, session_id, actor, access="read")
    existing_reports = _list_session_reports(reports, session.session_id)
    if not existing_reports:
        raise NotFoundError("No feasibility report exists for this clarification session")

    target_doc, report_is_stale, stale_reason = _resolve_target_report_with_staleness(
        existing_reports, request.report_id, session
    )
    if request.approve_plan is True and report_is_stale:
        raise SessionConflictError(
            "Feasibility report is stale; reassess it before approving the plan."
        )

    is_client_owner, is_owner_or_admin, is_assigned_freelancer = _actor_permissions(
        raw_session, actor
    )

    if request.recommendation_decisions is not None and not is_owner_or_admin:
        raise FeasibilityForbiddenError(
            "Only the project owner or an admin can record recommendation decisions"
        )
    if request.approve_plan is not None and not (is_client_owner or is_assigned_freelancer):
        raise FeasibilityForbiddenError(
            "Only the project owner or an assigned freelancer can approve this plan"
        )

    valid_rec_ids = {
        str(rec.get("id"))
        for rec in list(target_doc.get("recommendations") or [])
        if isinstance(rec, dict) and rec.get("id")
    }
    now = datetime.now(timezone.utc)
    updated_decisions = dict(target_doc.get("recommendation_decisions") or {})
    if request.recommendation_decisions is not None:
        notes_map = request.recommendation_notes or {}
        for rec_id, decision in request.recommendation_decisions.items():
            if rec_id not in valid_rec_ids:
                raise InvalidInputError(f"Unknown recommendation id: {rec_id}")
            updated_decisions[rec_id] = RecommendationDecisionRecord(
                recommendation_id=rec_id,
                decision=decision,
                decided_by_user_id=actor.id,
                decided_at=now,
                note=notes_map.get(rec_id),
            ).model_dump()

    plan_approval = PlanApprovalRecord.model_validate(target_doc.get("plan_approval") or {})
    previous_client_approval = plan_approval.client_approved
    previous_freelancer_approval = plan_approval.freelancer_approved
    if request.approve_plan is not None:
        if actor.role == "FREELANCER":
            plan_approval.freelancer_approved = bool(request.approve_plan)
            plan_approval.freelancer_approved_by = actor.id if request.approve_plan else None
            plan_approval.freelancer_approved_at = now if request.approve_plan else None
        elif actor.role == "CLIENT":
            plan_approval.client_approved = bool(request.approve_plan)
            plan_approval.client_approved_by = actor.id if request.approve_plan else None
            plan_approval.client_approved_at = now if request.approve_plan else None

        if request.approval_notes is not None:
            plan_approval.notes = request.approval_notes

        if plan_approval.client_approved and plan_approval.freelancer_approved:
            plan_approval.status = "mutually_approved"
        elif plan_approval.client_approved:
            plan_approval.status = "client_approved"
        elif plan_approval.freelancer_approved:
            plan_approval.status = "freelancer_approved"
        else:
            plan_approval.status = "draft"

    is_approved = plan_approval.client_approved and plan_approval.freelancer_approved
    next_doc = {
        **target_doc,
        "recommendation_decisions": updated_decisions,
        "plan_approval": plan_approval.model_dump(),
        "is_approved": is_approved,
        "is_stale": report_is_stale,
        "stale_reason": stale_reason,
        "updated_at": now,
    }
    validated_response, saved = _persist_updated_report(
        reports,
        session.session_id,
        next_doc,
        expected_concurrency_version=target_doc.get("concurrency_version"),
        error_message="Feasibility approval state could not be saved",
    )

    approval_changed = (
        previous_client_approval != plan_approval.client_approved
        or previous_freelancer_approval != plan_approval.freelancer_approved
    )
    if saved.matched_count == 1 and approval_changed:
        approval_status = plan_approval.status.replace("_", " ")
        feas_link = f"/dashboard/clarification-sessions/{session.session_id}/feasibility"
        feas_url = build_safe_action_url(feas_link)
        proj_title = str(raw_session.get("original_request") or "BriefReady project")[:100]
        if plan_approval.status == "mutually_approved":
            accurate_state = "Mutually approved by client and freelancer"
            who_acts = "No pending sign-off"
        elif plan_approval.client_approved and not plan_approval.freelancer_approved:
            accurate_state = "Client approved — pending freelancer approval"
            who_acts = "Assigned freelancer"
        elif plan_approval.freelancer_approved and not plan_approval.client_approved:
            accurate_state = "Freelancer approved — pending client approval"
            who_acts = "Project owner (client)"
        else:
            accurate_state = "Pending client and freelancer approval"
            who_acts = "Project owner and assigned freelancer"
        notify_project_participants(
            raw_session,
            actor_id=actor.id,
            notification_type="FEASIBILITY_PLAN_APPROVAL_UPDATED",
            title="Feasibility plan approval updated",
            message=f"The feasibility plan for report {validated_response.report_id} is now {approval_status}.",
            related_session_id=session.session_id,
            link=feas_link,
            email_renderer=lambda _rid: render_approval_or_revision_email(
                subject=f"Feasibility approval update (v{validated_response.report_version}): {proj_title}",
                heading="Feasibility plan approval status updated",
                summary=f"{actor.full_name} updated feasibility plan approval for report v{validated_response.report_version}.",
                project_title=proj_title,
                who_needs_to_act=who_acts,
                approval_state=accurate_state,
                version_label=f"v{validated_response.report_version}",
                action_url=feas_url,
                cta_label="Review feasibility approval",
            ),
            email_idempotency_prefix=(
                f"feasibility-approval:{session.session_id}:v{validated_response.report_version}:"
                f"c{int(plan_approval.client_approved)}f{int(plan_approval.freelancer_approved)}"
            ),
            email_event_type="feasibility_approval_updated",
        )

    return validated_response


async def request_feasibility_revision(
    session_id: UUID,
    request: FeasibilityRevisionCreateRequest,
    *,
    actor: AuthUser,
) -> FeasibilityReportResponse:
    """Record a collaborative feasibility revision request from an assigned freelancer without altering confirmed scope."""
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility revision requests require an active MongoDB connection")

    raw_session, session = _load_session(sessions, session_id, actor, access="read")
    is_client_owner, is_owner_or_admin, is_assigned_freelancer = _actor_permissions(
        raw_session, actor
    )
    if not (is_assigned_freelancer or is_owner_or_admin or is_client_owner):
        raise FeasibilityForbiddenError(
            "Only project collaborators can request a feasibility revision"
        )

    existing_reports = _list_session_reports(reports, session.session_id)
    if not existing_reports:
        raise NotFoundError("No feasibility report exists for this clarification session")

    target_doc, report_is_stale, stale_reason = _resolve_target_report_with_staleness(
        existing_reports, request.report_id, session
    )
    now = datetime.now(timezone.utc)
    existing_revisions = [
        dict(entry)
        for entry in list(target_doc.get("revision_requests") or [])
        if isinstance(entry, dict)
    ]
    used_ids = {str(entry.get("id") or "") for entry in existing_revisions}
    counter = len(existing_revisions) + 1
    revision_id = f"REV-{counter:03d}"
    while revision_id in used_ids:
        counter += 1
        revision_id = f"REV-{counter:03d}"

    new_entry = FeasibilityRevisionRequestEntry(
        id=revision_id,
        report_id=str(target_doc.get("report_id") or ""),
        report_version=int(target_doc.get("report_version") or 1),
        requested_by_user_id=actor.id,
        requested_by_name=actor.full_name,
        requested_by_role=actor.role,
        target_area=request.target_area,
        reason=request.reason,
        suggested_correction=request.suggested_correction,
        status="open",
        created_at=now,
    ).model_dump()

    next_doc = {
        **target_doc,
        "revision_requests": [*existing_revisions, new_entry],
        "is_stale": report_is_stale,
        "stale_reason": stale_reason,
        "updated_at": now,
    }
    validated_response, saved = _persist_updated_report(
        reports,
        session.session_id,
        next_doc,
        expected_concurrency_version=target_doc.get("concurrency_version"),
        error_message="Feasibility revision request could not be saved",
    )
    if saved.matched_count == 1:
        area_label = request.target_area.replace("_", " ")
        feas_link = f"/dashboard/clarification-sessions/{session.session_id}/feasibility"
        feas_url = build_safe_action_url(feas_link)
        proj_title = str(raw_session.get("original_request") or "BriefReady project")[:100]
        report_ver = int(target_doc.get("report_version") or 1)
        notify_project_participants(
            raw_session,
            actor_id=actor.id,
            notification_type="FEASIBILITY_PLAN_APPROVAL_UPDATED",
            title="Feasibility revision requested",
            message=f"{actor.full_name} requested a feasibility revision ({revision_id}) on {area_label}.",
            related_session_id=session.session_id,
            link=feas_link,
            email_renderer=lambda _rid: render_approval_or_revision_email(
                subject=f"Feasibility revision requested (v{report_ver}): {proj_title}",
                heading="A feasibility revision was requested",
                summary=f"{actor.full_name} requested a revision ({revision_id}) for the {area_label} section.",
                project_title=proj_title,
                who_needs_to_act="Project owner (client)",
                approval_state="Revision requested",
                version_label=f"v{report_ver}",
                action_url=feas_url,
                cta_label="Review revision request",
            ),
            email_idempotency_prefix=f"feasibility-revision-open:{session.session_id}:{revision_id}",
            email_event_type="feasibility_revision_requested",
        )
    return validated_response


async def resolve_feasibility_revision(
    session_id: UUID,
    revision_id: str,
    request: FeasibilityRevisionResolveRequest,
    *,
    actor: AuthUser,
) -> FeasibilityReportResponse:
    """Allow the project owner or an admin to mark a feasibility revision request as addressed or dismissed."""
    sessions = clarification_sessions_collection()
    reports = feasibility_reports_collection()
    if sessions is None or reports is None:
        raise DatabaseError("Feasibility revision resolution requires an active MongoDB connection")

    raw_session, session = _load_session(sessions, session_id, actor, access="read")
    _, is_owner_or_admin, _ = _actor_permissions(raw_session, actor)
    if not is_owner_or_admin:
        raise FeasibilityForbiddenError(
            "Only the project owner or an admin can resolve feasibility revision requests"
        )

    existing_reports = _list_session_reports(reports, session.session_id)
    if not existing_reports:
        raise NotFoundError("No feasibility report exists for this clarification session")

    target_doc, report_is_stale, stale_reason = _resolve_target_report_with_staleness(
        existing_reports, request.report_id, session
    )
    now = datetime.now(timezone.utc)
    updated_revisions: list[dict[str, Any]] = []
    matched = False
    for entry in list(target_doc.get("revision_requests") or []):
        if not isinstance(entry, dict):
            continue
        item = dict(entry)
        if item.get("id") == revision_id:
            item["status"] = request.status
            item["client_response_note"] = request.client_response_note
            item["resolved_by_user_id"] = actor.id
            item["resolved_at"] = now
            matched = True
        updated_revisions.append(item)

    if not matched:
        raise NotFoundError("Feasibility revision request was not found")

    next_doc = {
        **target_doc,
        "revision_requests": updated_revisions,
        "is_stale": report_is_stale,
        "stale_reason": stale_reason,
        "updated_at": now,
    }
    validated_response, saved = _persist_updated_report(
        reports,
        session.session_id,
        next_doc,
        expected_concurrency_version=target_doc.get("concurrency_version"),
        error_message="Feasibility revision update could not be saved",
    )
    if saved.matched_count == 1:
        feas_link = f"/dashboard/clarification-sessions/{session.session_id}/feasibility"
        feas_url = build_safe_action_url(feas_link)
        proj_title = str(raw_session.get("original_request") or "BriefReady project")[:100]
        report_ver = int(target_doc.get("report_version") or 1)
        notify_project_participants(
            raw_session,
            actor_id=actor.id,
            notification_type="FEASIBILITY_PLAN_APPROVAL_UPDATED",
            title="Feasibility revision updated",
            message=f"{actor.full_name} marked feasibility revision {revision_id} as {request.status}.",
            related_session_id=session.session_id,
            link=feas_link,
            email_renderer=lambda _rid: render_approval_or_revision_email(
                subject=f"Feasibility revision {request.status} (v{report_ver}): {proj_title}",
                heading=f"Feasibility revision {revision_id} {request.status}",
                summary=f"{actor.full_name} updated revision request {revision_id} to {request.status}.",
                project_title=proj_title,
                who_needs_to_act="Assigned collaborators",
                approval_state=f"Revision {request.status}",
                version_label=f"v{report_ver}",
                action_url=feas_url,
                cta_label="View updated status",
            ),
            email_idempotency_prefix=f"feasibility-revision-{request.status}:{session.session_id}:{revision_id}",
            email_event_type="feasibility_revision_resolved",
        )
    return validated_response
