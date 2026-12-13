"""Versioned AI implementation plans with a freelancer-first approval workflow."""

from datetime import datetime, timezone
import hashlib
import json
import logging
from uuid import uuid4

from pymongo import ReturnDocument

from app.core.encryption import decrypt_brief_document
from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
    implementation_plans_collection,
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
    ImplementationPlanFeedbackRequest,
    ImplementationPlanResponse,
    ProjectReviewRequest,
    ProjectReviewResponse,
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
    summary = plan.get("summary", "")
    if not visible_to_client:
        summary = "The assigned freelancer is reviewing the AI-generated implementation phases. The phase details will appear here after freelancer approval."
    return ImplementationPlanResponse(
        plan_id=str(plan["plan_id"]),
        session_id=str(plan["session_id"]),
        version=int(plan["version"]),
        status=plan["status"],
        summary=summary,
        phases=phases,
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
    is_owner, _, _ = _actor_flags(project, actor)
    if not is_owner:
        raise ForbiddenError("Only the project owner can start the implementation plan.")
    freelancers = _active_assigned_freelancers(project)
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
            raise ConflictError("An implementation plan is already in review. Continue that review or request an adjustment.")

    draft = await _generate_draft(material)
    # Re-read after the model call; do not save a plan based on scope that changed while Gemini ran.
    latest_project, latest_session = _load_project(session_id, actor)
    latest_material = _current_material(latest_session)
    if material["source_fingerprint"] != latest_material["source_fingerprint"]:
        raise ConflictError("Project scope changed while the plan was being generated. Retry with the latest scope.")
    current = _latest_plan(collection, session.session_id)
    version = int(current.get("version", 0)) + 1 if current else 1
    current_freelancers = _active_assigned_freelancers(latest_project)
    document = _build_plan_document(session.session_id, version, material, draft)
    _insert_plan(collection, document)
    _notify(
        current_freelancers,
        actor=actor,
        notification_type="IMPLEMENTATION_PLAN_READY_FOR_REVIEW",
        title="Implementation phases need your review",
        message=f"The AI drafted implementation phases for {session.original_request[:100]}. Review them before they are shared with the client.",
        session_id=session.session_id,
    )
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
        raise ConflictError("A newer implementation plan exists. Reload and review that version.")
    material = _current_material(session)
    stale, _ = _staleness(latest, material)
    if stale:
        raise ConflictError("Project scope changed. Generate a new implementation plan before requesting adjustments.")
    allowed_stage = (
        is_assigned_freelancer and latest.get("status") == "freelancer_review"
    ) or (
        is_owner and latest.get("status") == "client_review"
    )
    if not allowed_stage:
        raise ConflictError("The implementation plan is not awaiting your review at this stage.")

    draft = await _generate_draft(material, prior_plan=latest, feedback=request.feedback)
    current_project, current_session = _load_project(session_id, actor)
    current_material = _current_material(current_session)
    current = _latest_plan(collection, session.session_id)
    if (
        current is None
        or int(current.get("version", 0)) != request.expected_version
        or current_material["source_fingerprint"] != material["source_fingerprint"]
    ):
        raise ConflictError("The plan or project scope changed while adjustments were generated. Reload and retry.")
    recipients = (
        _active_assigned_freelancers(current_project)
        if is_owner
        else []
    )

    document = _build_plan_document(
        session.session_id,
        request.expected_version + 1,
        material,
        draft,
        feedback=request.feedback,
    )
    _insert_plan(collection, document)
    if is_owner:
        _notify(
            recipients,
            actor=actor,
            notification_type="IMPLEMENTATION_PLAN_ADJUSTMENT_REQUESTED",
            title="The client requested phase changes",
            message="The implementation plan was revised with the client's feedback and needs your review again.",
            session_id=session.session_id,
        )
    return _response(document, actor, is_stale=False, stale_reason=None)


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
    freelancer_id = str(final_phase.get("completed_by") or "")
    assigned_ids = {str(value) for value in project.get("assigned_freelancer_ids", []) if value}
    if not freelancer_id or freelancer_id not in assigned_ids:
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
