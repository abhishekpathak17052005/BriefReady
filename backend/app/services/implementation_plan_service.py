"""Versioned AI implementation plans with a freelancer-first approval workflow."""

import asyncio
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import logging
import re
from time import perf_counter
from typing import Any
from uuid import uuid4

from app.core.request_context import current_request_id

from pymongo import ReturnDocument

from app.core.encryption import decrypt_brief_document
from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
    implementation_plans_collection,
    project_agreements_collection,
    project_reviews_collection,
    users_collection,
)
from app.integrations.ai_integration import IntegrationUnavailable, generate_implementation_plan
from app.schemas.auth_schema import AuthUser
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    RequirementsOutputContract,
)
from app.schemas.implementation_plan_schema import (
    ImplementationPhaseCompletionRequest,
    ImplementationPlanApprovalRequest,
    ImplementationPlanDraft,
    ImplementationPlanDraftUpdateRequest,
    ImplementationPlanFeedbackRequest,
    ImplementationPlanResponse,
    PhaseRevisionRequest,
    PhaseTransitionRequest,
    ProjectReviewRequest,
    ProjectReviewResponse,
    TimelinePhaseCommentRequest,
)
from app.schemas.notification_schema import NotificationType
from app.security.resource_access import SessionIdentifier, find_project_session_document
from app.services.clarification_session_service import session_response_from_document
from app.services.notification_service import create_notification
from app.services.project_chat_service import send_project_message
from app.utils.exceptions import (
    AIProcessingError,
    ConflictError,
    DatabaseError,
    ForbiddenError,
    InvalidInputError,
    NotFoundError,
)

logger = logging.getLogger("briefready")

def _load_project(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> tuple[dict, ClarificationSessionResponse]:
    sessions = clarification_sessions_collection()
    if sessions is None:
        raise DatabaseError("Project storage is unavailable")
    try:
        document = find_project_session_document(sessions, session_id, actor, "read")
    except Exception as exc:
        raise DatabaseError("Project could not be retrieved") from exc
    if document is None:
        raise NotFoundError("Project was not found")
    try:
        session = session_response_from_document(document)
    except Exception as exc:
        raise InvalidInputError("Project data is invalid") from exc
    return document, session


def _actor_flags(project: dict, actor: AuthUser) -> tuple[bool, bool, bool]:
    is_owner = actor.role == "CLIENT" and str(project.get("owner_id") or "") == actor.id
    is_assigned_freelancer = (
        actor.role == "FREELANCER"
        and actor.id in {str(value) for value in project.get("assigned_freelancer_ids", [])}
    )
    return is_owner, is_assigned_freelancer, actor.role == "ADMIN"


def _latest_plan(collection, session_id: str) -> dict | None:
    try:
        docs = list(
            collection.find({"session_id": session_id})
            .sort([("version", -1)])
            .limit(1)
        )
    except Exception as exc:
        raise DatabaseError("Implementation plan could not be retrieved") from exc
    return docs[0] if docs else None


def _current_material(session: ClarificationSessionResponse) -> dict:
    """Create a bounded, approved-scope-only context and fingerprint for planning."""
    confirmed = [
        {
            "id": item.id,
            "requirement": item.requirement,
            "source_quote": item.source_quote,
            "information_source": item.information_source,
        }
        for item in session.requirements
        if item.active and item.status == "confirmed"
    ]
    unresolved_requirements = [
        {"id": item.id, "status": item.status, "requirement": item.requirement}
        for item in session.requirements
        if item.active and item.status in {"unclear", "missing"}
    ]
    unresolved_questions = [
        {"id": item.id, "question": item.question, "required": item.required}
        for item in session.questions
        if item.active and item.answer is None and not item.skipped
    ]

    if len(confirmed) > 40:
        logger.warning(
            "_current_material: truncating confirmed requirements from %d to 40 for session_id=%s",
            len(confirmed),
            session.session_id,
        )
        confirmed = confirmed[:40]
    if len(unresolved_requirements) > 20:
        logger.warning(
            "_current_material: truncating unresolved_requirements from %d to 20 for session_id=%s",
            len(unresolved_requirements),
            session.session_id,
        )
        unresolved_requirements = unresolved_requirements[:20]
    if len(unresolved_questions) > 15:
        logger.warning(
            "_current_material: truncating unresolved_questions from %d to 15 for session_id=%s",
            len(unresolved_questions),
            session.session_id,
        )
        unresolved_questions = unresolved_questions[:15]

    approved_brief = None
    brief_version = None
    briefs = briefs_collection()
    if briefs is not None and session.generated_brief_id:
        try:
            brief_doc = decrypt_brief_document(
                briefs.find_one(
                    {
                        "brief_id": session.generated_brief_id,
                        "clarification_session_id": session.session_id,
                    }
                )
            )
        except Exception as exc:
            raise DatabaseError("Approved project brief could not be retrieved") from exc
        if brief_doc and brief_doc.get("draft_status") == "approved":
            brief = brief_doc.get("brief") if isinstance(brief_doc.get("brief"), dict) else {}
            brief_version = int(brief_doc.get("brief_version") or 1)
            approved_brief = {
                "brief_id": str(brief_doc.get("brief_id")),
                "brief_version": brief_version,
                "title": brief.get("title"),
                "overview": brief.get("overview"),
                "scope": brief.get("scope"),
                "deliverables": list(brief_doc.get("deliverables") or []),
                "acceptance_criteria": list(brief.get("acceptance_criteria") or []),
                "out_of_scope": list(brief_doc.get("out_of_scope") or []),
            }

    current_feasibility = None
    reports = feasibility_reports_collection()
    if reports is not None:
        try:
            report_docs = list(
                reports.find({"session_id": session.session_id})
                .sort([("report_version", -1)])
                .limit(1)
            )
        except Exception as exc:
            raise DatabaseError("Feasibility report could not be retrieved") from exc
        if report_docs:
            report = report_docs[0]
            report_id = str(report.get("report_id") or "")
            if (
                report_id
                and not report.get("is_stale", False)
                and report.get("session_revision") == session.revision
                and report.get("generated_brief_id") == session.generated_brief_id
            ):
                current_feasibility = {
                    "report_id": report_id,
                    "report_version": int(report.get("report_version") or 1),
                    "overall_verdict": report.get("overall_verdict"),
                    "verdict_summary": report.get("verdict_summary"),
                    "technical_summary": (report.get("technical_feasibility") or {}).get("summary"),
                    "timeline_summary": (report.get("timeline_feasibility") or {}).get("summary"),
                    "estimated_duration_weeks": {
                        "minimum": (report.get("timeline_plan") or {}).get("total_duration_weeks_min"),
                        "maximum": (report.get("timeline_plan") or {}).get("total_duration_weeks_max"),
                    },
                }

    provisional_reasons = []
    if unresolved_requirements or unresolved_questions:
        provisional_reasons.append(
            "Open clarification decisions remain; revisit the plan when the client resolves them."
        )
    if approved_brief is None:
        provisional_reasons.append(
            "No client-approved brief is available; this plan uses confirmed requirements only."
        )

    material = {
        "requirements_contract_version": RequirementsOutputContract.model_fields[
            "contract_version"
        ].default,
        "session_revision": session.revision,
        "confirmed_requirements": confirmed,
        "unresolved_requirements": unresolved_requirements,
        "unresolved_questions": unresolved_questions,
        "approved_brief": approved_brief,
        "current_feasibility": current_feasibility,
        "provisional_reasons": provisional_reasons,
    }
    fingerprint_input = {
        key: material[key]
        for key in (
            "requirements_contract_version",
            "session_revision",
            "confirmed_requirements",
            "approved_brief",
            "current_feasibility",
        )
    }
    material["source_fingerprint"] = hashlib.sha256(
        json.dumps(fingerprint_input, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    ).hexdigest()
    material["source_brief_version"] = brief_version
    material["source_feasibility_report_id"] = (
        current_feasibility["report_id"] if current_feasibility else None
    )
    return material


def _staleness(plan: dict, material: dict) -> tuple[bool, str | None]:
    stale = plan.get("source_fingerprint") != material["source_fingerprint"]
    return (
        stale,
        "Confirmed requirements, the approved brief, or the feasibility report changed after this plan was generated. Generate a new plan before approval."
        if stale
        else None,
    )


def _response(plan: dict, actor: AuthUser, *, is_stale: bool, stale_reason: str | None) -> ImplementationPlanResponse:
    visible_to_client = not (
        actor.role == "CLIENT" and plan.get("status") == "freelancer_review"
    )
    phases = plan.get("phases", []) if visible_to_client else []
    normalized_phases = []
    for phase in phases:
        item = dict(phase)
        item.setdefault("phase_id", item.get("id"))
        item.setdefault("phase_number", item.get("order"))
        if "status" not in item or not item.get("status"):
            item["status"] = "COMPLETED" if item.get("completed_at") else "UPCOMING"
        if item.get("completed_at") and item.get("status") != "COMPLETED":
            item["status"] = "COMPLETED"
        if item.get("status") == "COMPLETED":
            item["progress_percentage"] = 100
        normalized_phases.append(item)
    summary = plan.get("summary", "")
    if not visible_to_client:
        summary = "The assigned freelancer is preparing the project delivery timeline."
    raw_status = str(plan.get("status") or "freelancer_review")
    client_feedback = bool(plan.get("client_feedback_received", False))
    if raw_status == "approved":
        lifecycle_status = "APPROVED"
    elif raw_status == "client_review":
        lifecycle_status = "CLIENT_FEEDBACK_RECEIVED" if client_feedback else "SUBMITTED_FOR_CLIENT_REVIEW"
    elif int(plan.get("version") or 1) > 1:
        lifecycle_status = "REVISION_IN_PROGRESS"
    else:
        lifecycle_status = "DRAFT"

    raw_comments = list(plan.get("phase_comments") or []) if visible_to_client else []

    return ImplementationPlanResponse(
        plan_id=str(plan["plan_id"]),
        session_id=str(plan["session_id"]),
        version=int(plan["version"]),
        status=plan["status"],
        timeline_lifecycle_status=lifecycle_status,  # type: ignore[arg-type]
        author_id=plan.get("author_id"),
        author_name=plan.get("author_name"),
        client_feedback_received=client_feedback if visible_to_client else False,
        phase_comments=raw_comments,
        summary=summary,
        phases=normalized_phases,
        scope_change_requests=(plan.get("scope_change_requests", []) if visible_to_client else []),
        requirements_contract_version=str(plan.get("requirements_contract_version") or "1.0"),
        source_session_revision=int(plan.get("source_session_revision") or 0),
        source_brief_version=plan.get("source_brief_version"),
        source_feasibility_report_id=plan.get("source_feasibility_report_id"),
        provisional=bool(plan.get("provisional", False)),
        provisional_reasons=list(plan.get("provisional_reasons") or []),
        is_stale=is_stale,
        stale_reason=stale_reason,
        visible_to_client=visible_to_client,
        review_message=plan.get("review_message") if visible_to_client else None,
        revision_feedback=plan.get("revision_feedback") if visible_to_client else None,
        freelancer_approved_at=plan.get("freelancer_approved_at"),
        client_approved_at=plan.get("client_approved_at"),
        agreement_id=plan.get("agreement_id"),
        agreement_version=plan.get("agreement_version"),
        total_duration=plan.get("total_duration"),
        planned_start_date=plan.get("planned_start_date"),
        planned_completion_date=plan.get("planned_completion_date"),
        schedule_is_draft=bool(plan.get("schedule_is_draft", False)),
        schedule_conflict_warning=plan.get("schedule_conflict_warning"),
        auto_generated_from_agreement=bool(plan.get("auto_generated_from_agreement", False)),
        created_at=plan["created_at"],
        updated_at=plan["updated_at"],
    )


def _insert_plan(collection, document: dict) -> None:
    try:
        collection.insert_one(document)
    except Exception as exc:
        # A unique (session_id, version) index prevents concurrent writers from replacing a version.
        if type(exc).__name__ == "DuplicateKeyError":
            raise ConflictError("The implementation plan changed while being generated. Reload and retry.") from exc
        raise DatabaseError("Implementation plan could not be saved") from exc


async def _generate_draft(material: dict, *, prior_plan: dict | None = None, feedback: str | None = None) -> ImplementationPlanDraft:
    context = {
        "confirmed_requirements": material["confirmed_requirements"],
        "approved_brief": material["approved_brief"],
        "unresolved_requirements": material["unresolved_requirements"],
        "unresolved_questions": material["unresolved_questions"],
        "current_feasibility": material["current_feasibility"],
        "prior_plan": (
            {
                "summary": prior_plan.get("summary"),
                "phases": prior_plan.get("phases", []),
            }
            if prior_plan
            else None
        ),
        "reviewer_feedback": feedback,
    }
    try:
        raw_result = await generate_implementation_plan(context)
        draft = ImplementationPlanDraft.model_validate(raw_result)
        known_requirement_ids = {
            item["id"] for item in material["confirmed_requirements"]
        }
        unknown_ids = {
            requirement_id
            for phase in draft.phases
            for requirement_id in phase.related_requirement_ids
            if requirement_id not in known_requirement_ids
        }
        if unknown_ids:
            raise ValueError("AI plan referenced a requirement outside confirmed project scope")
        return draft
    except IntegrationUnavailable:
        raise
    except AIProcessingError:
        raise
    except Exception as exc:
        logger.exception("Implementation plan generation/validation failed error_type=%s", type(exc).__name__)
        raise AIProcessingError(
            "The AI implementation plan could not be generated safely. Please retry."
        ) from exc


def _build_plan_document(session_id: str, version: int, material: dict, draft: ImplementationPlanDraft, *, feedback: str | None = None) -> dict:
    now = datetime.now(timezone.utc)
    return {
        "_id": str(uuid4()),
        "plan_id": str(uuid4()),
        "session_id": session_id,
        "version": version,
        "status": "freelancer_review",
        "summary": draft.summary,
        "phases": [
            {**phase.model_dump(), "completed_at": None, "completed_by": None}
            for phase in draft.phases
        ],
        "scope_change_requests": list(draft.scope_change_requests),
        "requirements_contract_version": str(material["requirements_contract_version"]),
        "source_session_revision": int(material["session_revision"]),
        "source_brief_version": material["source_brief_version"],
        "source_feasibility_report_id": material["source_feasibility_report_id"],
        "source_fingerprint": material["source_fingerprint"],
        "provisional": bool(material["provisional_reasons"]),
        "provisional_reasons": list(material["provisional_reasons"]),
        "review_message": None,
        "revision_feedback": feedback,
        "freelancer_approved_by": None,
        "freelancer_approved_at": None,
        "freelancer_approval_note": None,
        "client_approved_by": None,
        "client_approved_at": None,
        "client_approval_note": None,
        "created_at": now,
        "updated_at": now,
    }


def _active_assigned_freelancers(project: dict, *, allow_empty: bool = False) -> list[str]:
    ids = list(dict.fromkeys(str(value) for value in project.get("assigned_freelancer_ids", [])))
    if not ids:
        if allow_empty:
            return []
        raise ConflictError("Assign at least one freelancer before generating implementation phases.")
    users = users_collection()
    if users is None:
        if allow_empty:
            return []
        raise DatabaseError("Freelancer account data is unavailable")
    try:
        active_ids = {
            str(user["_id"])
            for user in users.find(
                {"_id": {"$in": ids}, "role": "FREELANCER", "status": "ACTIVE"},
                {"_id": 1},
            )
        }
    except Exception as exc:
        raise DatabaseError("Assigned freelancer accounts could not be verified") from exc
    eligible = [item for item in ids if item in active_ids]
    if not eligible:
        if allow_empty:
            return []
        raise ConflictError("An active assigned freelancer is required to review implementation phases.")
    return eligible


def _notify(
    recipients: list[str],
    *,
    actor: AuthUser,
    notification_type: NotificationType,
    title: str,
    message: str,
    session_id: str,
) -> None:
    for recipient in set(recipients) - {actor.id}:
        create_notification(
            recipient_id=recipient,
            notification_type=notification_type,
            title=title,
            message=message,
            related_session_id=session_id,
            link=f"/dashboard/clarification-sessions/{session_id}/implementation-plan",
        )


async def generate_initial_implementation_plan(session_id: SessionIdentifier, actor: AuthUser) -> ImplementationPlanResponse:
    project, session = _load_project(session_id, actor)
    _, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if not (is_assigned_freelancer or is_admin):
        raise ForbiddenError("Only the assigned freelancer can generate the project timeline.")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    material = _current_material(session)
    if not material["confirmed_requirements"]:
        raise ConflictError("Confirm project requirements before generating implementation phases.")

    latest = _latest_plan(collection, session.session_id)
    if latest:
        stale, _ = _staleness(latest, material)
        if not stale:
            if latest.get("status") == "approved":
                raise ConflictError("This plan is already approved and current.")
            if latest.get("status") == "freelancer_review":
                return _response(latest, actor, is_stale=False, stale_reason=None)
            raise ConflictError("An implementation plan is already submitted for client review.")

    draft = await _generate_draft(material)
    # Re-read after the model call; do not save a plan based on scope that changed while Gemini ran.
    _, latest_session = _load_project(session_id, actor)
    latest_material = _current_material(latest_session)
    if material["source_fingerprint"] != latest_material["source_fingerprint"]:
        raise ConflictError("Project scope changed while the plan was being generated. Retry with the latest scope.")
    current = _latest_plan(collection, session.session_id)
    version = int(current.get("version", 0)) + 1 if current else 1
    document = _build_plan_document(session.session_id, version, material, draft)
    document["author_id"] = actor.id
    document["author_name"] = actor.full_name
    document["phase_comments"] = list((current or {}).get("phase_comments") or [])
    document["client_feedback_received"] = False
    _insert_plan(collection, document)
    return _response(document, actor, is_stale=False, stale_reason=None)


def get_current_implementation_plan(session_id: SessionIdentifier, actor: AuthUser) -> ImplementationPlanResponse | None:
    _, session = _load_project(session_id, actor)
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    plan = _latest_plan(collection, session.session_id)
    if plan is None:
        return None
    material = _current_material(session)
    stale, reason = _staleness(plan, material)
    return _response(plan, actor, is_stale=stale, stale_reason=reason)


async def request_implementation_plan_adjustment(
    session_id: SessionIdentifier,
    request: ImplementationPlanFeedbackRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    project, session = _load_project(session_id, actor)
    is_owner, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if not (is_owner or is_assigned_freelancer or is_admin):
        raise NotFoundError("Project was not found")
    if is_owner and not is_admin:
        raise ForbiddenError("Only the assigned freelancer can regenerate or edit timeline phases. Add a phase comment or request changes instead.")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != request.expected_version:
        raise ConflictError("A newer implementation plan exists. Reload and review that version.")
    material = _current_material(session)
    stale, _ = _staleness(latest, material)
    if stale:
        raise ConflictError("Project scope changed. Generate a new implementation plan before requesting adjustments.")
    if latest.get("status") not in ("freelancer_review", "client_review"):
        raise ConflictError("Approved timelines cannot be regenerated without a formal change request.")

    draft = await _generate_draft(material, prior_plan=latest, feedback=request.feedback)
    _, current_session = _load_project(session_id, actor)
    current_material = _current_material(current_session)
    current = _latest_plan(collection, session.session_id)
    if (
        current is None
        or int(current.get("version", 0)) != request.expected_version
        or current_material["source_fingerprint"] != material["source_fingerprint"]
    ):
        raise ConflictError("The plan or project scope changed while adjustments were generated. Reload and retry.")

    document = _build_plan_document(
        session.session_id,
        request.expected_version + 1,
        material,
        draft,
        feedback=request.feedback,
    )
    document["author_id"] = actor.id
    document["author_name"] = actor.full_name
    document["phase_comments"] = list(current.get("phase_comments") or [])
    document["client_feedback_received"] = False
    _insert_plan(collection, document)
    return _response(document, actor, is_stale=False, stale_reason=None)


def update_freelancer_timeline_draft(
    session_id: SessionIdentifier,
    request: ImplementationPlanDraftUpdateRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    """Allow the assigned freelancer to edit draft phases, durations, dates, and optionally submit to client."""
    project, session = _load_project(session_id, actor)
    _, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if not (is_assigned_freelancer or is_admin):
        raise ForbiddenError("Only the assigned freelancer can edit timeline phases.")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != request.expected_version:
        raise ConflictError("A newer implementation plan version exists. Reload before saving.")
    if latest.get("status") == "approved":
        raise ConflictError("Approved timelines are locked. Raise a formal change request to alter committed scope or dates.")

    material = _current_material(session)
    confirmed_ids = [str(r.get("id") or "") for r in material.get("confirmed_requirements") or [] if r.get("id")]
    default_req = confirmed_ids[0] if confirmed_ids else "REQ-001"

    sorted_items = sorted(request.phases, key=lambda p: p.order)
    normalized_phases: list[dict] = []
    seen_ids: set[str] = set()
    for idx, item in enumerate(sorted_items, start=1):
        pid = f"PHASE-{idx:02d}"
        deps = [d for d in item.depends_on if d in seen_ids]
        req_ids = [rid for rid in item.related_requirement_ids if (not confirmed_ids or rid in confirmed_ids)] or [default_req]
        normalized_phases.append(
            {
                "id": pid,
                "phase_id": pid,
                "order": idx,
                "phase_number": idx,
                "name": item.name,
                "objective": item.objective,
                "tasks": list(item.tasks),
                "deliverables": list(item.deliverables),
                "acceptance_criteria": list(item.acceptance_criteria),
                "depends_on": deps,
                "related_requirement_ids": req_ids,
                "duration_value": item.duration_value,
                "duration_unit": item.duration_unit,
                "start_date": item.start_date,
                "end_date": item.end_date,
                "status": "UPCOMING",
                "progress_percentage": 0,
                "completed_at": None,
                "completed_by": None,
            }
        )
        seen_ids.add(pid)

    # Validate against executed agreement completion deadline if an explicit calendar date exists
    agreements_col = project_agreements_collection()
    agreed_end_date = None
    if agreements_col is not None:
        executed_agr = agreements_col.find_one({"session_id": session.session_id, "workflow_state": "EXECUTED"})
        if executed_agr is not None:
            sb = executed_agr.get("schedule_b") or {}
            agreed_end_date = _parse_iso_date(sb.get("proposed_completion_date"))
    if agreed_end_date is not None:
        for p in normalized_phases:
            p_end = _parse_iso_date(p.get("end_date"))
            if p_end is not None and p_end > agreed_end_date:
                raise ConflictError(
                    f"Phase {p['id']} completion date ({p_end.isoformat()}) exceeds the executed agreement deadline ({agreed_end_date.isoformat()}). Adjust the schedule or submit a formal change request."
                )

    now = datetime.now(timezone.utc)
    next_summary = request.summary or latest.get("summary") or "Project delivery timeline"
    next_status = "client_review" if request.submit_to_client else "freelancer_review"

    if latest.get("status") == "freelancer_review":
        update_fields: dict[str, Any] = {
            "summary": next_summary,
            "phases": normalized_phases,
            "status": next_status,
            "author_id": latest.get("author_id") or actor.id,
            "author_name": latest.get("author_name") or actor.full_name,
            "updated_at": now,
        }
        if request.submit_to_client:
            update_fields["freelancer_approved_by"] = actor.id
            update_fields["freelancer_approved_at"] = now
            update_fields["freelancer_approval_note"] = request.submission_note
        updated = collection.find_one_and_update(
            {"_id": latest["_id"], "session_id": session.session_id, "version": request.expected_version},
            {"$set": update_fields},
            return_document=ReturnDocument.AFTER,
        )
        if updated is None:
            raise ConflictError("The timeline changed concurrently. Reload and try again.")
        result_doc = updated
    else:
        # Preserve submitted client-reviewed version as immutable; create version + 1 for revision
        new_doc = {
            **{k: v for k, v in latest.items() if k != "_id"},
            "_id": str(uuid4()),
            "plan_id": str(uuid4()),
            "version": request.expected_version + 1,
            "status": next_status,
            "summary": next_summary,
            "phases": normalized_phases,
            "author_id": actor.id,
            "author_name": actor.full_name,
            "client_feedback_received": False,
            "phase_comments": list(latest.get("phase_comments") or []),
            "freelancer_approved_by": actor.id if request.submit_to_client else None,
            "freelancer_approved_at": now if request.submit_to_client else None,
            "freelancer_approval_note": request.submission_note if request.submit_to_client else None,
            "client_approved_by": None,
            "client_approved_at": None,
            "client_approval_note": None,
            "created_at": now,
            "updated_at": now,
        }
        _insert_plan(collection, new_doc)
        result_doc = new_doc

    if request.submit_to_client:
        owner_id = str(project.get("owner_id") or "")
        _notify(
            [owner_id] if owner_id else [],
            actor=actor,
            notification_type="IMPLEMENTATION_PLAN_READY_FOR_CLIENT",
            title="Freelancer submitted project timeline for review",
            message=f"{actor.full_name} submitted version {result_doc['version']} of the project delivery timeline for your review.",
            session_id=session.session_id,
        )
    return _response(result_doc, actor, is_stale=False, stale_reason=None)


def add_timeline_phase_comment(
    session_id: SessionIdentifier,
    request: TimelinePhaseCommentRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    """Allow project participants to add phase comments or request timeline changes without mutating phases."""
    project, session = _load_project(session_id, actor)
    is_owner, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if not (is_owner or is_assigned_freelancer or is_admin):
        raise NotFoundError("Project was not found")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != request.expected_version:
        raise ConflictError("A newer timeline version exists. Reload before commenting.")
    if latest.get("status") == "freelancer_review" and not (is_assigned_freelancer or is_admin):
        raise ConflictError("The freelancer has not submitted this timeline for review yet.")
    if request.comment_type == "CHANGE_REQUEST" and not (is_owner or is_admin):
        raise ForbiddenError("Only the client can submit timeline change requests.")
    if request.comment_type == "FREELANCER_REPLY" and not (is_assigned_freelancer or is_admin):
        raise ForbiddenError("Only the assigned freelancer can submit freelancer replies.")

    phases = list(latest.get("phases") or [])
    if not any(str(p.get("id") or "") == request.phase_id for p in phases):
        raise NotFoundError("Selected timeline phase was not found")

    now = datetime.now(timezone.utc)
    comment_entry = {
        "comment_id": f"CMT-{uuid4().hex[:10].upper()}",
        "plan_version": int(latest.get("version") or 1),
        "phase_id": request.phase_id,
        "author_id": actor.id,
        "author_name": actor.full_name,
        "author_role": actor.role,
        "comment_type": request.comment_type,
        "body": request.body,
        "status": "OPEN",
        "created_at": now,
    }
    set_fields: dict[str, Any] = {"updated_at": now}
    if request.comment_type == "CHANGE_REQUEST":
        set_fields["client_feedback_received"] = True

    updated = collection.find_one_and_update(
        {"_id": latest["_id"], "session_id": session.session_id, "version": request.expected_version},
        {"$push": {"phase_comments": comment_entry}, "$set": set_fields},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("The timeline changed concurrently. Reload and retry.")

    recipients = (
        _active_assigned_freelancers(project, allow_empty=True)
        if is_owner
        else ([str(project.get("owner_id") or "")] if project.get("owner_id") else [])
    )
    _notify(
        [uid for uid in recipients if uid],
        actor=actor,
        notification_type="IMPLEMENTATION_PLAN_ADJUSTMENT_REQUESTED"
        if request.comment_type == "CHANGE_REQUEST"
        else "IMPLEMENTATION_PLAN_COMMENT",
        title="Client requested timeline changes"
        if request.comment_type == "CHANGE_REQUEST"
        else f"New timeline comment on {request.phase_id}",
        message=request.body[:180],
        session_id=session.session_id,
    )
    return _response(updated, actor, is_stale=False, stale_reason=None)


def list_implementation_plan_versions(session_id: SessionIdentifier, actor: AuthUser) -> list[ImplementationPlanResponse]:
    """Return immutable timeline versions visible to the authenticated project participant."""
    _, session = _load_project(session_id, actor)
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    material = _current_material(session)
    rows = list(collection.find({"session_id": session.session_id}).sort([("version", -1)]).limit(20))
    results: list[ImplementationPlanResponse] = []
    for row in rows:
        if actor.role == "CLIENT" and row.get("status") == "freelancer_review":
            continue
        stale, reason = _staleness(row, material)
        results.append(_response(row, actor, is_stale=stale, stale_reason=reason))
    return results


def approve_implementation_plan(
    session_id: SessionIdentifier,
    request: ImplementationPlanApprovalRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    project, session = _load_project(session_id, actor)
    is_owner, is_assigned_freelancer, _ = _actor_flags(project, actor)
    if not (is_owner or is_assigned_freelancer):
        raise NotFoundError("Project was not found")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != request.expected_version:
        raise ConflictError("A newer implementation plan exists. Reload before approving.")
    material = _current_material(session)
    stale, _ = _staleness(latest, material)
    if stale:
        raise ConflictError("This implementation plan is out of date. Generate a new version before approval.")

    now = datetime.now(timezone.utc)
    notification_recipients: list[str] = []
    if is_owner:
        notification_recipients = _active_assigned_freelancers(project, allow_empty=True)

    if is_assigned_freelancer and latest.get("status") == "freelancer_review":
        next_status = "client_review"
        update = {
            "$set": {
                "status": next_status,
                "freelancer_approved_by": actor.id,
                "freelancer_approved_at": now,
                "freelancer_approval_note": request.note,
                "updated_at": now,
            }
        }
    elif is_owner and latest.get("status") == "client_review":
        next_status = "approved"
        update = {
            "$set": {
                "status": next_status,
                "client_approved_by": actor.id,
                "client_approved_at": now,
                "client_approval_note": request.note,
                "updated_at": now,
            }
        }
    else:
        raise ConflictError("The implementation plan is not awaiting your approval at this stage.")

    try:
        updated = collection.find_one_and_update(
            {
                "_id": latest["_id"],
                "session_id": session.session_id,
                "version": request.expected_version,
                "status": latest["status"],
            },
            update,
            return_document=ReturnDocument.AFTER,
        )
    except Exception as exc:
        raise DatabaseError("Implementation plan approval could not be saved") from exc
    if updated is None:
        raise ConflictError("The implementation plan changed while approval was being recorded. Reload and retry.")

    if next_status == "client_review":
        owner_id = str(project.get("owner_id") or "")
        _notify(
            [owner_id] if owner_id else [],
            actor=actor,
            notification_type="IMPLEMENTATION_PLAN_READY_FOR_CLIENT",
            title="Implementation phases are ready for you",
            message="The assigned freelancer approved the current phase plan. Review the same version and approve it or request changes.",
            session_id=session.session_id,
        )
    else:
        _notify(
            notification_recipients,
            actor=actor,
            notification_type="IMPLEMENTATION_PLAN_APPROVED",
            title="The client approved the implementation phases",
            message="The client approved the freelancer-reviewed phase plan. The approved version is ready for delivery planning.",
            session_id=session.session_id,
        )
    return _response(updated, actor, is_stale=False, stale_reason=None)


def complete_implementation_phase(
    session_id: SessionIdentifier,
    phase_id: str,
    request: ImplementationPhaseCompletionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    project, session = _load_project(session_id, actor)
    _, is_assigned_freelancer, _ = _actor_flags(project, actor)
    if not is_assigned_freelancer or actor.id not in _active_assigned_freelancers(project):
        raise ForbiddenError("Only an active assigned freelancer can complete project phases.")

    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != request.expected_version:
        raise ConflictError("A newer implementation plan exists. Reload before completing a phase.")
    material = _current_material(session)
    stale, _ = _staleness(latest, material)
    if stale or latest.get("status") != "approved":
        raise ConflictError("Only the current, client-approved implementation plan can be completed.")

    phases = list(latest.get("phases") or [])
    phase = next((item for item in phases if item.get("id") == phase_id), None)
    if phase is None:
        raise NotFoundError("Implementation phase was not found")
    if phase.get("completed_at") and str(phase.get("completed_by") or "") != actor.id:
        raise ConflictError("This phase has already been completed by another assigned freelancer.")
    earlier_phases = [item for item in phases if int(item.get("order") or 0) < int(phase.get("order") or 0)]
    if any(not item.get("completed_at") for item in earlier_phases):
        raise ConflictError("Complete earlier phases before marking this phase complete.")

    completed_at = phase.get("completed_at") or datetime.now(timezone.utc)
    if not phase.get("completed_at"):
        try:
            updated_result = collection.update_one(
                {
                    "_id": latest["_id"],
                    "session_id": session.session_id,
                    "version": request.expected_version,
                    "status": "approved",
                    "phases": {"$elemMatch": {"id": phase_id, "completed_at": None}},
                },
                {
                    "$set": {
                        "phases.$.completed_at": completed_at,
                        "phases.$.completed_by": actor.id,
                        "phases.$.status": "COMPLETED",
                        "phases.$.progress_percentage": 100,
                        "phases.$.updated_at": completed_at,
                        "updated_at": completed_at,
                    }
                },
            )
        except Exception as exc:
            raise DatabaseError("Phase completion could not be saved") from exc
        if not getattr(updated_result, "modified_count", 0):
            latest = _latest_plan(collection, session.session_id)
            phase = next((item for item in (latest or {}).get("phases", []) if item.get("id") == phase_id), None)
            if not phase or not phase.get("completed_at") or str(phase.get("completed_by") or "") != actor.id:
                raise ConflictError("The implementation plan changed while phase completion was being saved.")
            completed_at = phase["completed_at"]
        latest = _latest_plan(collection, session.session_id)

    # The deterministic message key makes a retry safe if chat/email delivery was interrupted.
    if latest is None:
        raise DatabaseError("Implementation plan could not be retrieved after phase completion")
    send_project_message(
        session.session_id,
        f"Phase {phase.get('order')}: {phase.get('name')} is complete. The client can review its deliverables and acceptance checks in the implementation plan.",
        actor,
        idempotency_key=f"phase-completed:{latest['plan_id']}:v{request.expected_version}:{phase_id}",
        notification_type="IMPLEMENTATION_PHASE_COMPLETED",
        notification_title=f"Phase {phase.get('order')} is complete",
        notification_link=f"/dashboard/clarification-sessions/{session.session_id}/implementation-plan",
    )
    return _response(latest, actor, is_stale=False, stale_reason=None)


def _project_review_response(document: dict) -> ProjectReviewResponse:
    return ProjectReviewResponse(
        review_id=str(document["_id"]),
        session_id=str(document["session_id"]),
        plan_id=str(document["plan_id"]),
        plan_version=int(document["plan_version"]),
        freelancer_id=str(document["freelancer_id"]),
        freelancer_name=str(document.get("freelancer_name") or "Freelancer"),
        rating=int(document["rating"]),
        comment=document.get("comment"),
        created_at=document["created_at"],
    )


def get_project_review(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ProjectReviewResponse | None:
    project, session = _load_project(session_id, actor)
    is_owner, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if not (is_owner or is_assigned_freelancer or is_admin):
        raise NotFoundError("Project was not found")
    collection = project_reviews_collection()
    if collection is None:
        raise DatabaseError("Project review storage is unavailable")
    try:
        document = collection.find_one({"session_id": session.session_id})
    except Exception as exc:
        raise DatabaseError("Project review could not be retrieved") from exc
    return _project_review_response(document) if document else None


def submit_project_review(
    session_id: SessionIdentifier,
    request: ProjectReviewRequest,
    actor: AuthUser,
) -> ProjectReviewResponse:
    project, session = _load_project(session_id, actor)
    is_owner, _, _ = _actor_flags(project, actor)
    if not is_owner:
        raise ForbiddenError("Only the project owner can rate the completed work.")
    plans = implementation_plans_collection()
    reviews = project_reviews_collection()
    if plans is None or reviews is None:
        raise DatabaseError("Project review storage is unavailable")
    latest = _latest_plan(plans, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if latest.get("status") != "approved":
        raise ConflictError("Approve the implementation plan before rating project delivery.")
    stale, _ = _staleness(latest, _current_material(session))
    if stale:
        raise ConflictError("The implementation plan is out of date. Review a current plan before rating delivery.")
    phases = list(latest.get("phases") or [])
    if not phases or any(not phase.get("completed_at") for phase in phases):
        raise ConflictError("Complete every implementation phase before submitting a rating.")
    final_phase = max(phases, key=lambda phase: int(phase.get("order") or 0))
    assigned_ids = {str(value) for value in project.get("assigned_freelancer_ids", []) if value}
    # Client approval records the approver as the completer. The submission identifies the freelancer.
    freelancer_id = str(final_phase.get("completed_by") or "")
    if freelancer_id not in assigned_ids:
        freelancer_id = str(final_phase.get("submitted_by") or "")
    if freelancer_id not in assigned_ids:
        raise ConflictError("The completed plan does not identify an assigned freelancer to rate.")

    try:
        existing = reviews.find_one({"session_id": session.session_id, "client_id": actor.id})
        if existing:
            return _project_review_response(existing)
        users = users_collection()
        freelancer = users.find_one({"_id": freelancer_id, "role": "FREELANCER"}, {"full_name": 1}) if users is not None else None
        document = {
            "_id": str(uuid4()),
            "session_id": session.session_id,
            "plan_id": str(latest["plan_id"]),
            "plan_version": int(latest["version"]),
            "client_id": actor.id,
            "freelancer_id": freelancer_id,
            "freelancer_name": str((freelancer or {}).get("full_name") or "Freelancer"),
            "rating": request.rating,
            "comment": request.comment or None,
            "created_at": datetime.now(timezone.utc),
        }
        reviews.insert_one(document)
    except Exception as exc:
        if type(exc).__name__ == "DuplicateKeyError":
            existing = reviews.find_one({"session_id": session.session_id, "client_id": actor.id})
            if existing:
                return _project_review_response(existing)
        raise DatabaseError("Project rating could not be saved") from exc

    create_notification(
        recipient_id=freelancer_id,
        notification_type="PROJECT_FREELANCER_RATED",
        title="The client rated your completed project",
        message=f"The client rated your work {request.rating} out of 5 stars.",
        related_session_id=session.session_id,
        link=f"/dashboard/clarification-sessions/{session.session_id}/implementation-plan",
    )
    return _project_review_response(document)


def _parse_iso_date(value: object) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def _duration_to_days(value: object, unit: object) -> int | None:
    try:
        num = int(value) if value is not None else 0
    except (TypeError, ValueError):
        return None
    if num <= 0:
        return None
    unit_norm = str(unit or "days").strip().lower()
    if unit_norm.startswith("week"):
        return num * 7
    if unit_norm.startswith("month"):
        return num * 30
    return num


def _enrich_phase_schedule(
    raw_phases: list[dict],
    *,
    total_days: int | None,
    start_date_obj: date | None,
    target_end_obj: date | None,
    now: datetime,
) -> tuple[list[dict], dict]:
    count = max(len(raw_phases), 1)
    effective_start = start_date_obj or now.date()
    schedule_is_draft = total_days is None and target_end_obj is None
    if total_days is None and target_end_obj is not None and target_end_obj >= effective_start:
        total_days = max((target_end_obj - effective_start).days + 1, count * 2)
    allocated_total = max(total_days or (count * 7), count)

    weights = [
        max(1, len(p.get("tasks") or []) + len(p.get("deliverables") or []))
        for p in raw_phases
    ]
    weight_sum = max(sum(weights), 1)

    phase_days_list: list[int] = []
    remaining = allocated_total
    for idx, w in enumerate(weights):
        if idx == len(weights) - 1:
            days = max(1, remaining)
        else:
            min_left = len(weights) - idx - 1
            days = max(1, round((w / weight_sum) * allocated_total))
            days = min(days, max(1, remaining - min_left))
        phase_days_list.append(days)
        remaining -= days

    enriched: list[dict] = []
    cursor = effective_start
    for idx, raw in enumerate(raw_phases):
        days = phase_days_list[idx]
        p_start = cursor
        p_end = cursor + timedelta(days=max(days - 1, 0))
        cursor = p_end + timedelta(days=1)

        if days >= 14 and days % 7 == 0:
            dur_val, dur_unit = days // 7, "weeks"
        else:
            dur_val, dur_unit = days, "days"

        enriched.append(
            {
                **raw,
                "phase_id": raw.get("id"),
                "phase_number": raw.get("order"),
                "status": "IN_PROGRESS" if idx == 0 else "UPCOMING",
                "duration_value": dur_val,
                "duration_unit": dur_unit,
                "start_date": p_start.isoformat(),
                "end_date": p_end.isoformat(),
                "progress_percentage": 0,
                "submitted_at": None,
                "submitted_by": None,
                "submission_note": None,
                "approved_by": None,
                "approved_at": None,
                "revision_reason": None,
                "completed_at": None,
                "completed_by": None,
                "updated_at": now,
            }
        )

    final_end = _parse_iso_date(enriched[-1]["end_date"]) if enriched else effective_start
    warning: str | None = None
    if target_end_obj is not None and final_end is not None and final_end > target_end_obj:
        warning = (
            f"Estimated phase schedule ends on {final_end.isoformat()}, which exceeds the agreed "
            f"target completion date ({target_end_obj.isoformat()})."
        )

    meta = {
        "total_duration": f"{allocated_total} days",
        "planned_start_date": effective_start.isoformat(),
        "planned_completion_date": (target_end_obj or final_end or effective_start).isoformat(),
        "schedule_is_draft": schedule_is_draft,
        "schedule_conflict_warning": warning,
    }
    return enriched, meta


def _strip_bullet_prefix(text: str) -> str:
    cleaned = text.strip()
    while cleaned and cleaned[0] in ("•", "-", "*", "–", "—", "·"):
        cleaned = cleaned[1:].strip()
    return re.sub(r"^\d+[\.\)]\s*", "", cleaned).strip()


def _normalize_deliverables(raw_value: Any, *, fallback: list[str]) -> list[str]:
    """Normalize string, list, dict, or null deliverable inputs without character-by-character iteration."""
    items: list[str] = []

    def _add_candidate(text: str) -> None:
        cleaned = _strip_bullet_prefix(text)
        if len(cleaned) < 3:
            return
        cleaned = cleaned[:400]
        if cleaned not in items:
            items.append(cleaned)

    def _consume(val: Any) -> None:
        if val is None:
            return
        if isinstance(val, str):
            raw_str = val.strip()
            if not raw_str:
                return
            # Split only on multi-line/semicolon/bullet structure; never iterate character-by-character
            if any(sep in raw_str for sep in ("\n", ";", "•")):
                parts = re.split(r"[\n;•]+", raw_str)
            else:
                parts = [raw_str]
            for part in parts:
                _add_candidate(part)
            return
        if isinstance(val, dict):
            for key in ("deliverables", "items", "title", "name", "deliverable", "description"):
                if key in val and val[key] is not None:
                    _consume(val[key])
            return
        if isinstance(val, (list, tuple, set)):
            for entry in val:
                _consume(entry)
            return
        _add_candidate(str(val))

    _consume(raw_value)
    if items:
        return items[:12]
    safe_fallback = [_strip_bullet_prefix(str(f))[:400] for f in fallback if len(_strip_bullet_prefix(str(f))) >= 3]
    return safe_fallback[:12] or ["Signed scope deliverable package"]


def _build_agreement_fallback_draft(agreement_doc: dict, material: dict) -> ImplementationPlanDraft:
    schedule_a = agreement_doc.get("schedule_a") or {}
    schedule_b = agreement_doc.get("schedule_b") or {}
    confirmed = material.get("confirmed_requirements") or []
    req_ids = [str(item["id"]) for item in confirmed if isinstance(item, dict) and item.get("id")][:6]
    if not req_ids:
        req_ids = ["REQ-001"]

    milestones = list(schedule_b.get("milestones") or [])
    deliverables = _normalize_deliverables(schedule_a.get("deliverables"), fallback=[])
    phases: list[dict] = []

    if len(milestones) >= 2:
        for idx, ms in enumerate(milestones[:8], start=1):
            pid = f"PHASE-{idx:02d}"
            title = str(ms.get("title") or f"Delivery Stage {idx}").strip()
            fallback_item = (
                [deliverables[idx - 1]]
                if idx - 1 < len(deliverables)
                else [f"Completed deliverables for {title}"]
            )
            phase_deliverables = _normalize_deliverables(ms.get("deliverables"), fallback=fallback_item)
            phases.append(
                {
                    "id": pid,
                    "order": idx,
                    "name": title[:120] if len(title) >= 3 else f"Delivery Stage {idx}",
                    "objective": f"Execute and verify {title} in accordance with the signed Project Services Agreement.",
                    "tasks": [
                        f"Plan and implement scope items for {title}",
                        f"Verify deliverables and prepare review submission for {title}",
                    ],
                    "deliverables": phase_deliverables,
                    "acceptance_criteria": [
                        f"Client reviews and approves all deliverables listed under {title}",
                    ],
                    "depends_on": [f"PHASE-{idx - 1:02d}"] if idx > 1 else [],
                    "related_requirement_ids": req_ids,
                }
            )
    else:
        stage_specs = [
            ("Discovery, Setup & Architecture", "Establish project setup, technical architecture, and core data models."),
            ("Core Feature Implementation", "Build primary application workflows, integrations, and user interfaces."),
            ("Quality Assurance & Handover", "Complete testing, client acceptance review, and final production handover."),
        ]
        for idx, (name, objective) in enumerate(stage_specs, start=1):
            pid = f"PHASE-{idx:02d}"
            phases.append(
                {
                    "id": pid,
                    "order": idx,
                    "name": name,
                    "objective": objective,
                    "tasks": [
                        f"Execute {name.lower()} work items",
                        f"Validate outputs for {name.lower()}",
                    ],
                    "deliverables": [
                        deliverables[idx - 1] if idx - 1 < len(deliverables) else f"{name} deliverable package"
                    ],
                    "acceptance_criteria": [f"Client signs off on {name.lower()} deliverables"],
                    "depends_on": [f"PHASE-{idx - 1:02d}"] if idx > 1 else [],
                    "related_requirement_ids": req_ids,
                }
            )

    project_title = str(schedule_a.get("project_title") or "Project").strip()
    return ImplementationPlanDraft.model_validate(
        {
            "summary": f"Execution timeline generated from executed agreement {agreement_doc.get('agreement_reference') or agreement_doc.get('_id')} for {project_title}.",
            "phases": phases,
            "scope_change_requests": [],
        }
    )


async def generate_timeline_from_executed_agreement(
    agreement_doc: dict,
    session_doc: dict,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    """Idempotently generate an execution timeline right after dual agreement signature."""
    if str(agreement_doc.get("workflow_state") or "") != "EXECUTED":
        raise ConflictError("Implementation timeline can only be generated from an EXECUTED agreement.")
    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")

    session_id = str(session_doc["_id"])
    agreement_id = str(agreement_doc["_id"])
    agreement_version = int(agreement_doc.get("version") or 1)

    existing = collection.find_one(
        {
            "session_id": session_id,
            "agreement_id": agreement_id,
            "agreement_version": agreement_version,
        }
    )
    if existing is not None:
        return _response(existing, actor, is_stale=False, stale_reason=None)

    try:
        session = session_response_from_document(session_doc)
        material = _current_material(session)
    except Exception:
        logger.warning("Using safe session fallback for agreement timeline session_id=%s", session_id)
        raw_reqs = [
            r for r in (session_doc.get("requirements") or [])
            if isinstance(r, dict) and r.get("status") == "confirmed"
        ]
        material = {
            "requirements_contract_version": "1.0",
            "session_revision": int(session_doc.get("revision") or 0),
            "confirmed_requirements": raw_reqs,
            "approved_brief": None,
            "unresolved_requirements": [],
            "unresolved_questions": [],
            "current_feasibility": None,
            "source_brief_version": None,
            "source_feasibility_report_id": None,
            "source_fingerprint": f"session-{session_id}-r{int(session_doc.get('revision') or 0)}",
            "provisional_reasons": [],
        }

    draft: ImplementationPlanDraft | None = None
    ai_started = perf_counter()
    schedule_b = agreement_doc.get("schedule_b") or {}
    signed_milestones = list(schedule_b.get("milestones") or [])
    if len(signed_milestones) >= 2:
        logger.info(
            "timeline_generation stage=signed_milestones_synthesis status=STARTED session_id=%s agreement_id=%s request_id=%s",
            session_id,
            agreement_id,
            current_request_id(),
        )
        draft = _build_agreement_fallback_draft(agreement_doc, material)
    else:
        try:
            draft = await asyncio.wait_for(_generate_draft(material), timeout=20.0)
        except Exception as exc:
            logger.warning(
                "timeline_generation stage=ai_generation status=FALLBACK session_id=%s agreement_id=%s request_id=%s duration_ms=%.2f error_code=%s",
                session_id,
                agreement_id,
                current_request_id(),
                (perf_counter() - ai_started) * 1000.0,
                type(exc).__name__,
            )
            draft = None

    if draft is None:
        draft = _build_agreement_fallback_draft(agreement_doc, material)

    now = datetime.now(timezone.utc)
    schedule_b = agreement_doc.get("schedule_b") or {}
    total_days = _duration_to_days(
        schedule_b.get("estimated_duration"),
        schedule_b.get("duration_unit") or "days",
    )
    start_date_obj = _parse_iso_date(schedule_b.get("proposed_start_date")) or _parse_iso_date(
        agreement_doc.get("effective_date")
    )
    target_end_obj = _parse_iso_date(schedule_b.get("proposed_completion_date"))

    enriched_phases, schedule_meta = _enrich_phase_schedule(
        [phase.model_dump() for phase in draft.phases],
        total_days=total_days,
        start_date_obj=start_date_obj,
        target_end_obj=target_end_obj,
        now=now,
    )

    latest = _latest_plan(collection, session_id)
    next_version = (int(latest.get("version", 0)) + 1) if latest else 1
    doc = {
        "_id": str(uuid4()),
        "plan_id": str(uuid4()),
        "session_id": session_id,
        "version": next_version,
        "status": "approved",
        "summary": draft.summary,
        "phases": enriched_phases,
        "scope_change_requests": list(draft.scope_change_requests),
        "requirements_contract_version": str(material["requirements_contract_version"]),
        "source_session_revision": int(material["session_revision"]),
        "source_brief_version": material["source_brief_version"],
        "source_feasibility_report_id": material["source_feasibility_report_id"],
        "source_fingerprint": material["source_fingerprint"],
        "provisional": False,
        "provisional_reasons": [],
        "review_message": None,
        "revision_feedback": None,
        "freelancer_approved_by": agreement_doc.get("freelancer_id"),
        "freelancer_approved_at": now,
        "freelancer_approval_note": "Approved via executed Project Services Agreement",
        "client_approved_by": agreement_doc.get("client_id"),
        "client_approved_at": now,
        "client_approval_note": "Approved via executed Project Services Agreement",
        "agreement_id": agreement_id,
        "agreement_version": agreement_version,
        "auto_generated_from_agreement": True,
        **schedule_meta,
        "created_at": now,
        "updated_at": now,
    }
    _insert_plan(collection, doc)

    client_id = str(agreement_doc.get("client_id") or session_doc.get("owner_id") or "")
    freelancer_id = str(agreement_doc.get("freelancer_id") or "")
    _notify(
        [uid for uid in (client_id, freelancer_id) if uid],
        actor=actor,
        notification_type="IMPLEMENTATION_TIMELINE_GENERATED",
        title="Project Execution Timeline generated",
        message="Your phase-wise execution timeline has been created from the signed Project Services Agreement.",
        session_id=session_id,
    )
    return _response(doc, actor, is_stale=False, stale_reason=None)


def _update_phase_lifecycle(
    session_id: SessionIdentifier,
    phase_id: str,
    expected_version: int,
    actor: AuthUser,
    *,
    require_role: str,
    allowed_statuses: tuple[str, ...],
    next_status: str,
    updates_fn,
    unlock_next: bool = False,
    notification_type: NotificationType,
    notification_title: str,
    notification_message: str,
) -> ImplementationPlanResponse:
    project, session = _load_project(session_id, actor)
    is_owner, is_assigned_freelancer, is_admin = _actor_flags(project, actor)
    if require_role == "FREELANCER":
        if not is_assigned_freelancer or actor.id not in _active_assigned_freelancers(project):
            raise ForbiddenError("Only the active assigned freelancer can perform this phase action.")
    elif require_role == "CLIENT":
        if not (is_owner or is_admin):
            raise ForbiddenError("Only the project owner can review or approve phase deliverables.")

    collection = implementation_plans_collection()
    if collection is None:
        raise DatabaseError("Implementation plan storage is unavailable")
    latest = _latest_plan(collection, session.session_id)
    if latest is None:
        raise NotFoundError("No implementation plan exists for this project")
    if int(latest.get("version", 0)) != expected_version:
        raise ConflictError("A newer implementation timeline exists. Reload before updating.")
    if latest.get("status") != "approved":
        raise ConflictError("Only an approved implementation timeline can be updated.")

    phases = [dict(item) for item in (latest.get("phases") or [])]
    idx = next((i for i, item in enumerate(phases) if item.get("id") == phase_id), None)
    if idx is None:
        raise NotFoundError("Implementation phase was not found")

    phase = phases[idx]
    current_status = phase.get("status") or ("COMPLETED" if phase.get("completed_at") else "UPCOMING")
    if current_status not in allowed_statuses:
        raise ConflictError(
            f"Phase {phase.get('order')} is currently {current_status} and cannot transition to {next_status}."
        )

    if next_status in ("IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "COMPLETED"):
        earlier = [item for item in phases if int(item.get("order") or 0) < int(phase.get("order") or 0)]
        if any(
            (item.get("status") != "COMPLETED" and not item.get("completed_at"))
            for item in earlier
        ):
            raise ConflictError("Complete earlier phases before advancing this phase.")

    now = datetime.now(timezone.utc)
    phase.update(updates_fn(now))
    phase["status"] = next_status
    phase["updated_at"] = now
    phases[idx] = phase

    if unlock_next and idx + 1 < len(phases):
        nxt = dict(phases[idx + 1])
        nxt_status = nxt.get("status") or ("COMPLETED" if nxt.get("completed_at") else "UPCOMING")
        if nxt_status in ("UPCOMING", "BLOCKED"):
            nxt["status"] = "IN_PROGRESS"
            nxt["updated_at"] = now
            phases[idx + 1] = nxt

    updated = collection.find_one_and_update(
        {
            "_id": latest["_id"],
            "session_id": session.session_id,
            "version": expected_version,
            "phases": latest.get("phases", []),
        },
        {"$set": {"phases": phases, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("The implementation timeline changed concurrently. Reload and retry.")

    recipients = (
        [str(project.get("owner_id") or "")]
        if require_role == "FREELANCER"
        else _active_assigned_freelancers(project, allow_empty=True)
    )
    _notify(
        [uid for uid in recipients if uid],
        actor=actor,
        notification_type=notification_type,
        title=notification_title,
        message=notification_message,
        session_id=session.session_id,
    )
    return _response(updated, actor, is_stale=False, stale_reason=None)


def start_implementation_phase(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    return _update_phase_lifecycle(
        session_id,
        phase_id,
        request.expected_version,
        actor,
        require_role="FREELANCER",
        allowed_statuses=("UPCOMING", "REVISION_REQUIRED"),
        next_status="IN_PROGRESS",
        updates_fn=lambda now: {"progress_percentage": 15},
        notification_type="IMPLEMENTATION_PHASE_STARTED",
        notification_title=f"Phase {phase_id} started",
        notification_message=f"The assigned freelancer started work on {phase_id}.",
    )


def submit_phase_for_review(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    return _update_phase_lifecycle(
        session_id,
        phase_id,
        request.expected_version,
        actor,
        require_role="FREELANCER",
        allowed_statuses=("IN_PROGRESS", "REVISION_REQUIRED"),
        next_status="SUBMITTED_FOR_REVIEW",
        updates_fn=lambda now: {
            "submitted_at": now,
            "submitted_by": actor.id,
            "submission_note": request.note,
            "progress_percentage": 90,
        },
        notification_type="IMPLEMENTATION_PHASE_SUBMITTED",
        notification_title=f"Phase {phase_id} submitted for review",
        notification_message=f"Deliverables for {phase_id} have been submitted for your approval.",
    )


def approve_phase_deliverables(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    return _update_phase_lifecycle(
        session_id,
        phase_id,
        request.expected_version,
        actor,
        require_role="CLIENT",
        allowed_statuses=("SUBMITTED_FOR_REVIEW",),
        next_status="COMPLETED",
        updates_fn=lambda now: {
            "approved_by": actor.id,
            "approved_at": now,
            "completed_at": now,
            "completed_by": actor.id,
            "progress_percentage": 100,
        },
        unlock_next=True,
        notification_type="IMPLEMENTATION_PHASE_APPROVED",
        notification_title=f"Phase {phase_id} approved",
        notification_message=f"The client approved deliverables for {phase_id}.",
    )


def request_phase_revision(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseRevisionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    return _update_phase_lifecycle(
        session_id,
        phase_id,
        request.expected_version,
        actor,
        require_role="CLIENT",
        allowed_statuses=("SUBMITTED_FOR_REVIEW",),
        next_status="REVISION_REQUIRED",
        updates_fn=lambda now: {
            "revision_reason": request.reason,
            "progress_percentage": 60,
        },
        notification_type="IMPLEMENTATION_PHASE_REVISION_REQUESTED",
        notification_title=f"Revision requested for {phase_id}",
        notification_message=f"The client requested revisions for {phase_id}: {request.reason}",
    )
