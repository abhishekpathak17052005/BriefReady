"""Phase 3 project invitations and freelancer acceptance workflow service."""

from datetime import datetime, timezone
import logging
from typing import Any
from uuid import UUID, uuid4

from pymongo.errors import DuplicateKeyError

from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
    freelancer_profiles_collection,
    project_invitations_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.feasibility_schema import FeasibilityReportResponse
from app.schemas.invitation_schema import (
    InvitationBriefReview,
    InvitationListResponse,
    InvitationProjectReviewResponse,
    InvitationResponse,
    InvitationStatus,
)
from app.security.resource_access import find_project_session_document, project_session_query
from app.services.clarification_session_service import (
    SessionConflictError,
    assign_freelancer_from_invitation,
    session_response_from_document,
)
from app.services.notification_service import create_notification
from app.utils.exceptions import (
    ConflictError,
    DatabaseError,
    InvalidInputError,
    NotFoundError,
)

logger = logging.getLogger("briefready")


def _truncate_text(text: str, limit: int) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= limit:
        return cleaned
    return f"{cleaned[: limit - 1].rstrip()}…"


def _extract_project_context(session_doc: dict) -> tuple[str, str]:
    session_id = str(session_doc.get("session_id") or session_doc["_id"])
    brief_id = session_doc.get("generated_brief_id")
    briefs = briefs_collection()
    if briefs is not None and isinstance(brief_id, str) and brief_id:
        brief_doc = briefs.find_one({"clarification_session_id": session_id, "brief_id": brief_id})
        if brief_doc and isinstance(brief_doc.get("brief"), dict):
            title = str(brief_doc["brief"].get("title", "")).strip()
            overview = str(brief_doc["brief"].get("overview", "")).strip()
            if title:
                return _truncate_text(title, 140), _truncate_text(
                    overview or str(session_doc.get("original_request", "")),
                    500,
                )

    original = str(session_doc.get("original_request", "")).strip() or "BriefReady Project"
    first_sentence = original.split(".")[0].strip() or original
    return _truncate_text(first_sentence, 90), _truncate_text(original, 500)


def _to_invitation_response(doc: dict) -> InvitationResponse:
    raw_status = doc.get("status", "PENDING")
    status_value: InvitationStatus = "PENDING" if raw_status == "ACCEPTING" else raw_status
    return InvitationResponse(
        id=str(doc["_id"]),
        session_id=str(doc["session_id"]),
        freelancer_id=str(doc["freelancer_id"]),
        freelancer_name=str(doc.get("freelancer_name") or "Freelancer"),
        client_id=str(doc["client_id"]),
        client_name=str(doc.get("client_name") or "Client"),
        message=str(doc.get("message", "")),
        project_title=str(doc.get("project_title") or "BriefReady Project"),
        project_summary=str(doc.get("project_summary") or ""),
        status=status_value,
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
        responded_at=doc.get("responded_at"),
        cancelled_at=doc.get("cancelled_at"),
    )


def create_invitation(
    *,
    session_id: UUID | str,
    freelancer_id: str,
    message: str,
    actor: AuthUser,
) -> InvitationResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Project was not found")

    sessions = clarification_sessions_collection()
    users = users_collection()
    invitations = project_invitations_collection()
    if sessions is None or users is None or invitations is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    project = sessions.find_one(project_session_query(session_id, actor, "owner"))
    if project is None:
        raise NotFoundError("Project was not found")

    project_id = str(project.get("session_id") or project["_id"])
    assigned_ids = set(project.get("assigned_freelancer_ids", []))
    if freelancer_id in assigned_ids:
        raise ConflictError("Freelancer is already assigned to this project")

    freelancer = users.find_one(
        {"_id": freelancer_id, "role": "FREELANCER"},
        {"_id": 1, "full_name": 1, "status": 1},
    )
    if freelancer is None:
        raise NotFoundError("Freelancer was not found")
    if freelancer.get("status") != "ACTIVE":
        raise InvalidInputError("Inactive freelancer accounts cannot receive new project invitations")

    profiles = freelancer_profiles_collection()
    if profiles is not None:
        profile_doc = profiles.find_one({"user_id": freelancer_id}, {"availability_status": 1})
        if profile_doc is not None and profile_doc.get("availability_status") == "INACTIVE":
            raise InvalidInputError("Inactive freelancers cannot receive new project invitations")

    existing_pending = invitations.find_one(
        {
            "session_id": project_id,
            "freelancer_id": freelancer_id,
            "status": {"$in": ["PENDING", "ACCEPTING"]},
        }
    )
    if existing_pending is not None:
        raise ConflictError("A pending invitation already exists for this freelancer and project")

    owner_id = project.get("owner_id")
    client_id = str(owner_id) if isinstance(owner_id, str) and owner_id.strip() else actor.id
    client_doc = users.find_one({"_id": client_id}, {"_id": 1, "full_name": 1})
    client_name = str(client_doc.get("full_name")) if client_doc else actor.full_name
    freelancer_name = str(freelancer.get("full_name") or "Freelancer")

    project_title, project_summary = _extract_project_context(project)
    now = datetime.now(timezone.utc)
    invitation_id = str(uuid4())
    document = {
        "_id": invitation_id,
        "session_id": project_id,
        "freelancer_id": freelancer_id,
        "freelancer_name": freelancer_name,
        "client_id": client_id,
        "client_name": client_name,
        "created_by_id": actor.id,
        "created_by_role": actor.role,
        "message": message.strip(),
        "project_title": project_title,
        "project_summary": project_summary,
        "status": "PENDING",
        "decision_token": None,
        "created_at": now,
        "updated_at": now,
        "responded_at": None,
        "cancelled_at": None,
    }
    try:
        invitations.insert_one(document)
    except DuplicateKeyError as exc:
        raise ConflictError("A pending invitation already exists for this freelancer and project") from exc
    except Exception as exc:
        raise DatabaseError("Invitation could not be created") from exc

    try:
        notification = create_notification(
            recipient_id=freelancer_id,
            notification_type="INVITATION_RECEIVED",
            title=f"New invitation: {project_title}",
            message=(
                f"{client_name} invited you to review the project clarification, any saved BriefReady brief, "
                f"and the latest feasibility report if available for \"{project_title}\". Review the details, then accept "
                "if you want to take on the project or decline."
            ),
            related_session_id=project_id,
            related_invitation_id=invitation_id,
            link=f"/dashboard/invitations/{invitation_id}",
            required=True,
        )
        if notification is None:
            raise DatabaseError("Invitation notification could not be saved")
    except Exception as exc:
        try:
            invitations.delete_one({"_id": invitation_id, "status": "PENDING"})
        except Exception:
            logger.exception("Failed to roll back invitation without persisted notification invitation_id=%s", invitation_id)
        if isinstance(exc, DatabaseError):
            raise
        raise DatabaseError("Invitation notification could not be saved") from exc
    logger.info(
        "Project invitation created invitation_id=%s session_id=%s client_id=%s freelancer_id=%s actor_id=%s",
        invitation_id,
        project_id,
        client_id,
        freelancer_id,
        actor.id,
    )
    return _to_invitation_response(document)


def list_invitations(
    actor: AuthUser,
    *,
    status_filter: InvitationStatus | None = None,
    session_id: UUID | None = None,
    offset: int = 0,
    limit: int = 20,
) -> InvitationListResponse:
    invitations = project_invitations_collection()
    if invitations is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    query: dict = {}
    if actor.role == "FREELANCER":
        query["freelancer_id"] = actor.id
        if session_id is not None:
            query["session_id"] = str(session_id)
    elif actor.role == "CLIENT":
        if session_id is not None:
            sessions = clarification_sessions_collection()
            if sessions is None:
                raise DatabaseError("Project storage is unavailable")
            project = sessions.find_one(project_session_query(session_id, actor, "owner"))
            if project is None:
                raise NotFoundError("Project was not found")
            query["session_id"] = str(session_id)
        else:
            query["client_id"] = actor.id
    elif actor.role == "ADMIN":
        if session_id is not None:
            query["session_id"] = str(session_id)
    else:
        return InvitationListResponse(items=[], total=0, offset=offset, limit=limit)

    if status_filter is not None:
        query["status"] = status_filter

    try:
        total = invitations.count_documents(query)
        docs = list(
            invitations.find(query)
            .sort([("created_at", -1)])
            .skip(offset)
            .limit(limit)
        )
    except Exception as exc:
        raise DatabaseError("Invitations could not be retrieved") from exc

    return InvitationListResponse(
        items=[_to_invitation_response(doc) for doc in docs],
        total=total,
        offset=offset,
        limit=limit,
    )


def _require_visible_invitation(invitation_id: str, actor: AuthUser) -> dict:
    invitations = project_invitations_collection()
    if invitations is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    doc = invitations.find_one({"_id": invitation_id})
    if doc is None:
        raise NotFoundError("Invitation was not found")

    if actor.role == "ADMIN":
        return doc
    if actor.role == "FREELANCER" and doc.get("freelancer_id") == actor.id:
        return doc
    if actor.role == "CLIENT":
        if doc.get("client_id") == actor.id:
            return doc
        sessions = clarification_sessions_collection()
        if sessions is not None and sessions.find_one(
            project_session_query(str(doc["session_id"]), actor, "owner")
        ) is not None:
            return doc
    raise NotFoundError("Invitation was not found")


def get_invitation_detail(invitation_id: str, actor: AuthUser) -> InvitationResponse:
    return _to_invitation_response(_require_visible_invitation(invitation_id, actor))


def _invitation_brief_review(brief_doc: dict, session) -> InvitationBriefReview:
    body = brief_doc.get("brief") if isinstance(brief_doc.get("brief"), dict) else {}
    raw_approvals = brief_doc.get("section_approvals") or {}
    approvals = {
        str(section): str(value.get("status"))
        for section, value in raw_approvals.items()
        if isinstance(value, dict) and value.get("status") in {"draft", "approved", "needs_revision"}
    }
    questions = []
    for item in brief_doc.get("clarification_questions") or []:
        if not isinstance(item, dict):
            continue
        questions.append({
            key: item[key]
            for key in (
                "question", "related_requirement_id", "answer", "skipped", "priority",
                "required", "why_needed",
            )
            if key in item
        })

    def safe_gaps(key: str) -> list[dict[str, Any]]:
        result = []
        for item in brief_doc.get(key) or []:
            if not isinstance(item, dict):
                continue
            result.append({
                field: item[field]
                for field in ("requirement_id", "description", "status", "reason", "skipped", "question_id")
                if field in item
            })
        return result

    return InvitationBriefReview(
        brief_id=str(brief_doc.get("brief_id") or session.generated_brief_id),
        brief_version=int(brief_doc.get("brief_version") or 1),
        draft_status=str(brief_doc.get("draft_status") or "draft_awaiting_client_review"),
        title=body.get("title"),
        overview=body.get("overview"),
        scope=body.get("scope"),
        acceptance_criteria=list(body.get("acceptance_criteria") or []),
        requirements=session.requirements,
        deliverables=list(brief_doc.get("deliverables") or []),
        out_of_scope=list(brief_doc.get("out_of_scope") or []),
        problem_statement=str(brief_doc.get("problem_statement") or ""),
        objectives=list(brief_doc.get("objectives") or []),
        target_users=list(brief_doc.get("target_users") or []),
        user_roles_and_permissions=list(brief_doc.get("user_roles_and_permissions") or []),
        features_and_modules=list(brief_doc.get("features_and_modules") or []),
        non_functional_requirements=list(brief_doc.get("non_functional_requirements") or []),
        technical_requirements=list(brief_doc.get("technical_requirements") or []),
        dependencies=list(brief_doc.get("dependencies") or []),
        assumptions=list(brief_doc.get("assumptions") or []),
        clarification_questions=questions,
        unresolved_decisions=safe_gaps("unresolved_decisions"),
        missing_information=safe_gaps("missing_information"),
        section_approvals=approvals,
    )


def get_invitation_project_review(invitation_id: str, actor: AuthUser) -> InvitationProjectReviewResponse:
    invitation = _require_visible_invitation(invitation_id, actor)
    if actor.role == "FREELANCER" and invitation.get("status") not in {"PENDING", "ACCEPTED"}:
        raise NotFoundError("Invitation was not found")

    session_id = str(invitation.get("session_id") or "")
    sessions = clarification_sessions_collection()
    briefs = briefs_collection()
    reports = feasibility_reports_collection()
    if not session_id or sessions is None:
        raise DatabaseError("Invited project data is unavailable")

    if actor.role == "FREELANCER" and invitation.get("status") == "PENDING":
        project = sessions.find_one({"_id": session_id}) or sessions.find_one({"session_id": session_id})
    else:
        project = find_project_session_document(sessions, session_id, actor, "read")
    if project is None:
        raise NotFoundError("Invitation was not found")
    if actor.role == "FREELANCER" and invitation.get("status") == "ACCEPTED":
        if actor.id not in list(project.get("assigned_freelancer_ids") or []):
            raise NotFoundError("Invitation was not found")

    try:
        session = session_response_from_document(project)
        brief_view = None
        if briefs is not None and session.generated_brief_id:
            brief_doc = briefs.find_one({
                "brief_id": session.generated_brief_id,
                "clarification_session_id": session.session_id,
            })
            if brief_doc is not None:
                brief_view = _invitation_brief_review(brief_doc, session)

        report_view = None
        if reports is not None:
            report_docs = list(
                reports.find({"session_id": session.session_id})
                .sort([("report_version", -1), ("created_at", -1)])
                .limit(1)
            )
            if report_docs:
                report_doc = dict(report_docs[0])
                report_doc.pop("_id", None)
                report_doc.pop("_ai_metadata", None)
                report_doc["plan_approval"] = {
                    **(report_doc.get("plan_approval") or {}),
                    "client_approved_by": None,
                    "freelancer_approved_by": None,
                }
                report_doc["recommendation_decisions"] = {
                    key: {**value, "decided_by_user_id": None}
                    for key, value in (report_doc.get("recommendation_decisions") or {}).items()
                    if isinstance(value, dict)
                }
                report_doc["revision_requests"] = []
                stale = bool(report_doc.get("is_stale")) or int(report_doc.get("session_revision", -1)) != session.revision
                report_doc["is_stale"] = stale
                if stale and not report_doc.get("stale_reason"):
                    report_doc["stale_reason"] = "Project requirements changed after this feasibility report was generated."
                report_view = FeasibilityReportResponse.model_validate(report_doc)
        return InvitationProjectReviewResponse(
            project_title=str(invitation.get("project_title") or "BriefReady Project"),
            session=session,
            brief=brief_view,
            feasibility_report=report_view,
        )
    except DatabaseError:
        raise
    except Exception as exc:
        raise DatabaseError("Invitation project review could not be loaded") from exc


def accept_invitation(invitation_id: str, actor: AuthUser) -> InvitationResponse:
    if actor.role != "FREELANCER":
        raise NotFoundError("Invitation was not found")

    invitations = project_invitations_collection()
    users = users_collection()
    if invitations is None or users is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    existing = invitations.find_one({"_id": invitation_id, "freelancer_id": actor.id})
    if existing is None:
        raise NotFoundError("Invitation was not found")
    if existing.get("status") != "PENDING":
        label = "already being processed" if existing.get("status") == "ACCEPTING" else f"already {str(existing.get('status')).lower()}"
        raise ConflictError(f"Invitation cannot be accepted because it is {label}")

    user_doc = users.find_one({"_id": actor.id, "role": "FREELANCER", "status": "ACTIVE"}, {"_id": 1})
    if user_doc is None:
        raise InvalidInputError("Your freelancer account must be active to accept invitations")
    profiles = freelancer_profiles_collection()
    if profiles is not None:
        profile_doc = profiles.find_one({"user_id": actor.id}, {"availability_status": 1})
        if profile_doc is not None and profile_doc.get("availability_status") == "INACTIVE":
            raise InvalidInputError(
                "Switch your availability back to Active before accepting new project invitations"
            )

    now = datetime.now(timezone.utc)
    decision_token = str(uuid4())
    claimed = invitations.find_one_and_update(
        {"_id": invitation_id, "freelancer_id": actor.id, "status": "PENDING"},
        {"$set": {"status": "ACCEPTING", "decision_token": decision_token, "updated_at": now}},
    )
    if claimed is None:
        raise ConflictError("Invitation is no longer pending and cannot be accepted")

    session_id = str(claimed["session_id"])
    try:
        assign_freelancer_from_invitation(
            session_id=session_id,
            freelancer_id=actor.id,
            invitation_id=invitation_id,
            actor=actor,
        )
    except SessionConflictError as exc:
        invitations.update_one(
            {"_id": invitation_id, "status": "ACCEPTING", "decision_token": decision_token},
            {"$set": {"status": "PENDING", "decision_token": None, "updated_at": datetime.now(timezone.utc)}},
        )
        raise ConflictError("Project assignments changed concurrently; please retry") from exc
    except Exception:
        invitations.update_one(
            {"_id": invitation_id, "status": "ACCEPTING", "decision_token": decision_token},
            {"$set": {"status": "PENDING", "decision_token": None, "updated_at": datetime.now(timezone.utc)}},
        )
        raise

    responded_at = datetime.now(timezone.utc)
    finalized = invitations.find_one_and_update(
        {"_id": invitation_id, "status": "ACCEPTING", "decision_token": decision_token},
        {
            "$set": {
                "status": "ACCEPTED",
                "decision_token": None,
                "responded_at": responded_at,
                "updated_at": responded_at,
            }
        },
    )
    if finalized is None:
        raise DatabaseError("Assignment succeeded, but invitation status could not be finalized")

    finalized_doc = {
        **finalized,
        "status": "ACCEPTED",
        "decision_token": None,
        "responded_at": responded_at,
        "updated_at": responded_at,
    }
    project_title = str(finalized_doc.get("project_title") or "your project")
    freelancer_name = str(finalized_doc.get("freelancer_name") or actor.full_name)
    create_notification(
        recipient_id=str(finalized_doc["client_id"]),
        notification_type="INVITATION_ACCEPTED",
        title=f"Invitation accepted: {project_title}",
        message=f"{freelancer_name} accepted your invitation for \"{project_title}\" and has been assigned.",
        related_session_id=session_id,
        related_invitation_id=invitation_id,
        link=f"/dashboard/clarification-sessions/{session_id}",
    )
    logger.info(
        "Project invitation accepted invitation_id=%s session_id=%s freelancer_id=%s",
        invitation_id,
        session_id,
        actor.id,
    )
    return _to_invitation_response(finalized_doc)


def decline_invitation(invitation_id: str, actor: AuthUser) -> InvitationResponse:
    if actor.role != "FREELANCER":
        raise NotFoundError("Invitation was not found")

    invitations = project_invitations_collection()
    if invitations is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    existing = invitations.find_one({"_id": invitation_id, "freelancer_id": actor.id})
    if existing is None:
        raise NotFoundError("Invitation was not found")
    if existing.get("status") != "PENDING":
        raise ConflictError(f"Invitation cannot be declined because it is already {str(existing.get('status')).lower()}")

    now = datetime.now(timezone.utc)
    updated = invitations.find_one_and_update(
        {"_id": invitation_id, "freelancer_id": actor.id, "status": "PENDING"},
        {"$set": {"status": "DECLINED", "responded_at": now, "updated_at": now}},
    )
    if updated is None:
        raise ConflictError("Invitation is no longer pending and cannot be declined")

    updated_doc = {**updated, "status": "DECLINED", "responded_at": now, "updated_at": now}
    project_title = str(updated_doc.get("project_title") or "your project")
    freelancer_name = str(updated_doc.get("freelancer_name") or actor.full_name)
    create_notification(
        recipient_id=str(updated_doc["client_id"]),
        notification_type="INVITATION_DECLINED",
        title=f"Invitation declined: {project_title}",
        message=f"{freelancer_name} declined your invitation for \"{project_title}\".",
        related_session_id=str(updated_doc["session_id"]),
        related_invitation_id=invitation_id,
        link=f"/dashboard/clarification-sessions/{updated_doc['session_id']}",
    )
    logger.info(
        "Project invitation declined invitation_id=%s session_id=%s freelancer_id=%s",
        invitation_id,
        updated_doc["session_id"],
        actor.id,
    )
    return _to_invitation_response(updated_doc)


def cancel_invitation(invitation_id: str, actor: AuthUser) -> InvitationResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Invitation was not found")

    invitations = project_invitations_collection()
    if invitations is None:
        raise DatabaseError("Invitation storage requires an active MongoDB connection")

    existing = _require_visible_invitation(invitation_id, actor)
    if existing.get("status") != "PENDING":
        # Explicitly never silently revoke or overwrite an already accepted assignment.
        raise ConflictError(f"Only pending invitations can be cancelled (current status: {existing.get('status')})")

    now = datetime.now(timezone.utc)
    updated = invitations.find_one_and_update(
        {"_id": invitation_id, "status": "PENDING"},
        {"$set": {"status": "CANCELLED", "cancelled_at": now, "updated_at": now}},
    )
    if updated is None:
        raise ConflictError("Invitation is no longer pending and cannot be cancelled")

    updated_doc = {**updated, "status": "CANCELLED", "cancelled_at": now, "updated_at": now}
    project_title = str(updated_doc.get("project_title") or "a project")
    client_name = str(updated_doc.get("client_name") or actor.full_name)
    create_notification(
        recipient_id=str(updated_doc["freelancer_id"]),
        notification_type="INVITATION_CANCELLED",
        title=f"Invitation withdrawn: {project_title}",
        message=f"{client_name} withdrew the pending invitation for \"{project_title}\".",
        related_session_id=str(updated_doc["session_id"]),
        related_invitation_id=invitation_id,
        link="/dashboard/invitations",
    )
    logger.info(
        "Project invitation cancelled invitation_id=%s session_id=%s actor_id=%s actor_role=%s",
        invitation_id,
        updated_doc["session_id"],
        actor.id,
        actor.role,
    )
    return _to_invitation_response(updated_doc)
