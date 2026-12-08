"""Service for AI-generated serial execution phases, sequential progress, and freelancer completion emails."""

from datetime import datetime, timezone
import hashlib
import html
import json
import logging
from typing import Any

from app.core.config import get_settings
from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    project_execution_phases_collection,
    users_collection,
)
from app.integrations.ai_integration import generate_execution_phases as _generate_ai_execution_phases
from app.integrations.email_integration import queue_transactional_email
from app.schemas.auth_schema import AuthUser
from app.schemas.execution_phase_schema import (
    CompleteExecutionPhaseRequest,
    ExecutionPhaseItem,
    ExecutionPlanResponse,
    GenerateExecutionPlanRequest,
)
from app.security.resource_access import SessionIdentifier, find_project_session_document
from app.services.clarification_session_service import (
    SessionConflictError,
    session_response_from_document,
)
from app.services.notification_service import notify_project_participants
from app.utils.exceptions import DatabaseError, ForbiddenError, NotFoundError

logger = logging.getLogger("briefready")


def _build_phase_context(raw_session: dict[str, Any], session_model) -> dict[str, Any]:
    """Assemble grounded project context for AI serial phase planning."""
    confirmed = [
        {"id": req.id, "requirement": req.requirement}
        for req in session_model.requirements
        if req.active and req.status == "confirmed"
    ]
    client_decisions = [
        {
            "question_id": q.id,
            "question": q.question,
            "client_answer": q.answer,
            "skipped": q.skipped,
        }
        for q in session_model.questions
        if q.active and (q.answer is not None or q.skipped)
    ]
    project_title = str(
        raw_session.get("prd_title")
        or session_model.original_request[:90]
        or "Assigned Project"
    )
    deliverables: list[str] = []
    project_brief: dict[str, Any] = {}
    if session_model.generated_brief_id:
        briefs = briefs_collection()
        if briefs is not None:
            brief_doc = briefs.find_one({"brief_id": session_model.generated_brief_id})
            if isinstance(brief_doc, dict):
                brief_body = brief_doc.get("brief") if isinstance(brief_doc.get("brief"), dict) else {}
                if brief_body.get("title"):
                    project_title = str(brief_body["title"])
                deliverables = [
                    str(item)
                    for item in list(brief_doc.get("deliverables") or [])
                    if isinstance(item, str) and item.strip()
                ]
                brief_requirements = [
                    {
                        "requirement": str(item.get("requirement", "")).strip(),
                        "status": str(item.get("status", "")),
                    }
                    for item in list(brief_doc.get("requirements") or [])
                    if isinstance(item, dict) and str(item.get("requirement", "")).strip()
                ]

                def brief_strings(key: str) -> list[str]:
                    return [
                        item.strip()
                        for item in list(brief_doc.get(key) or [])
                        if isinstance(item, str) and item.strip()
                    ]

                project_brief = {
                    "brief_id": str(brief_doc.get("brief_id") or session_model.generated_brief_id),
                    "brief_version": brief_doc.get("brief_version"),
                    "title": project_title,
                    "overview": str(brief_body.get("overview") or ""),
                    "scope": str(brief_body.get("scope") or ""),
                    "requirements": brief_requirements,
                    "deliverables": deliverables,
                    "acceptance_criteria": [
                        item.strip()
                        for item in list(brief_body.get("acceptance_criteria") or [])
                        if isinstance(item, str) and item.strip()
                    ],
                    "out_of_scope": brief_strings("out_of_scope"),
                    "objectives": brief_strings("objectives"),
                    "features_and_modules": brief_strings("features_and_modules"),
                    "technical_requirements": brief_strings("technical_requirements"),
                    "non_functional_requirements": brief_strings("non_functional_requirements"),
                    "dependencies": brief_strings("dependencies"),
                    "assumptions": brief_strings("assumptions"),
                }
    return {
        "session_id": session_model.session_id,
        "project_title": project_title,
        "original_request": session_model.original_request,
        "confirmed_requirements": confirmed,
        "client_decisions": client_decisions,
        "deliverables": deliverables,
        "project_brief": project_brief,
    }


def _scope_fingerprint(context: dict[str, Any]) -> str:
    scope = {
        "project_title": context.get("project_title"),
        "original_request": context.get("original_request"),
        "confirmed_requirements": context.get("confirmed_requirements"),
        "client_decisions": context.get("client_decisions"),
        "project_brief": context.get("project_brief"),
    }
    encoded = json.dumps(scope, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _recompute_summary(doc: dict[str, Any]) -> ExecutionPlanResponse:
    phases_raw = sorted(list(doc.get("phases") or []), key=lambda item: int(item.get("order", 0)))
    completed_count = sum(1 for item in phases_raw if item.get("status") == "completed")
    next_pending = next((int(item["order"]) for item in phases_raw if item.get("status") != "completed"), None)
    normalized = {
        "session_id": str(doc["session_id"]),
        "project_title": str(doc.get("project_title") or "Assigned Project"),
        "generation_source": doc.get("generation_source") or "deterministic_fallback",
        "phases": phases_raw,
        "current_phase_order": next_pending,
        "completed_count": completed_count,
        "total_count": len(phases_raw),
        "created_at": doc["created_at"],
        "updated_at": doc["updated_at"],
    }
    return ExecutionPlanResponse.model_validate(normalized)


async def _create_and_save_plan(
    phases_col,
    raw_session: dict[str, Any],
    session_model,
    context: dict[str, Any] | None = None,
) -> ExecutionPlanResponse:
    context = context or _build_phase_context(raw_session, session_model)
    ai_result = await _generate_ai_execution_phases(context)
    raw_phases = sorted(
        list(ai_result.get("phases") or []),
        key=lambda item: int(item.get("order", 0)),
    )
    now = datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw_phases):
        order = idx + 1
        items.append(
            ExecutionPhaseItem(
                phase_id=f"PHASE-{order}",
                order=order,
                title=str(entry.get("title") or f"Phase {order}").strip(),
                description=str(entry.get("description") or "").strip(),
                deliverables=[
                    str(d).strip()
                    for d in list(entry.get("deliverables") or [])
                    if str(d).strip()
                ],
                estimated_duration=str(entry.get("estimated_duration") or "3–5 days").strip(),
                status="in_progress" if order == 1 else "pending",
            ).model_dump()
        )

    plan_doc = {
        "_id": session_model.session_id,
        "session_id": session_model.session_id,
        "project_title": context["project_title"],
        "generation_source": ai_result.get("generation_source") or "deterministic_fallback",
        "scope_fingerprint": _scope_fingerprint(context),
        "phases": items,
        "created_at": now,
        "updated_at": now,
    }
    try:
        phases_col.replace_one({"_id": session_model.session_id}, plan_doc, upsert=True)
    except Exception as exc:
        raise DatabaseError("Execution phases could not be saved") from exc
    return _recompute_summary(plan_doc)


def _load_authorized_session(sessions_col, session_id: SessionIdentifier, actor: AuthUser):
    try:
        raw_session = find_project_session_document(sessions_col, session_id, actor, "read")
    except Exception as exc:
        raise DatabaseError("Clarification session could not be retrieved") from exc
    if raw_session is None:
        raise NotFoundError("Clarification session was not found")
    return raw_session, session_response_from_document(raw_session)


def _send_phase_completion_email(
    *,
    recipient_email: str,
    freelancer_name: str,
    project_title: str,
    session_id: str,
    completed_phase: dict[str, Any],
    next_phase: dict[str, Any] | None,
) -> bool:
    order = int(completed_phase["order"])
    title = str(completed_phase["title"])
    next_line = (
        f"Next phase unlocked in serial order: Phase {next_phase['order']} — {next_phase['title']}."
        if next_phase is not None
        else "All execution phases for this project are now marked completed!"
    )
    url = f"{get_settings().frontend_url.rstrip('/')}/dashboard/clarification-sessions/{session_id}"
    subject = f"BriefReady: Phase {order} has been done — {title}"
    text = (
        f"Hi {freelancer_name},\n\n"
        f"Phase {order} ({title}) for '{project_title}' has been completed and marked done.\n\n"
        f"{next_line}\n\n"
        f"Open project workspace: {url}"
    )
    html_body = (
        f"<p>Hi {html.escape(freelancer_name)},</p>"
        f"<p><strong>Phase {order} ({html.escape(title)})</strong> for "
        f"<strong>{html.escape(project_title)}</strong> has been done and marked completed.</p>"
        f"<p>{html.escape(next_line)}</p>"
        f"<p><a href=\"{html.escape(url, quote=True)}\">Open project workspace</a></p>"
    )
    return queue_transactional_email(
        recipient=recipient_email,
        subject=subject,
        text=text,
        html=html_body,
        idempotency_key=f"phase-complete-{session_id}-{completed_phase['phase_id']}-{int(datetime.now(timezone.utc).timestamp())}",
    )


async def get_or_generate_execution_plan(
    session_id: SessionIdentifier,
    *,
    actor: AuthUser,
) -> ExecutionPlanResponse:
    """Return existing serial AI execution phases for a session, generating them on first access."""
    sessions = clarification_sessions_collection()
    phases_col = project_execution_phases_collection()
    if sessions is None or phases_col is None:
        raise DatabaseError("Execution phases require an active MongoDB connection")

    raw_session, session_model = _load_authorized_session(sessions, session_id, actor)
    existing = phases_col.find_one({"_id": session_model.session_id})
    context = _build_phase_context(raw_session, session_model)
    if existing is not None:
        existing_phases = list(existing.get("phases") or [])
        has_completed = any(
            item.get("status") == "completed" for item in existing_phases
        )
        if has_completed or (
            existing.get("scope_fingerprint") == _scope_fingerprint(context)
            and len(existing_phases) >= 5
        ):
            return _recompute_summary(existing)
    return await _create_and_save_plan(phases_col, raw_session, session_model, context)


async def generate_execution_plan(
    session_id: SessionIdentifier,
    request: GenerateExecutionPlanRequest,
    *,
    actor: AuthUser,
) -> ExecutionPlanResponse:
    """Generate or regenerate serial execution phases; blocks wipe of started progress unless owner/admin forces."""
    sessions = clarification_sessions_collection()
    phases_col = project_execution_phases_collection()
    if sessions is None or phases_col is None:
        raise DatabaseError("Execution phases require an active MongoDB connection")

    raw_session, session_model = _load_authorized_session(sessions, session_id, actor)
    existing = phases_col.find_one({"_id": session_model.session_id})
    context = _build_phase_context(raw_session, session_model)
    if existing is not None:
        any_completed = any(
            item.get("status") == "completed" for item in list(existing.get("phases") or [])
        )
        if not request.force_regenerate:
            if any_completed or existing.get("scope_fingerprint") == _scope_fingerprint(context):
                return _recompute_summary(existing)
        is_owner_or_admin = actor.role == "ADMIN" or (
            actor.role == "CLIENT" and str(raw_session.get("owner_id") or "") == actor.id
        )
        if any_completed and not is_owner_or_admin:
            raise ForbiddenError(
                "Only the project owner or an admin can regenerate phases after work has started"
            )
    return await _create_and_save_plan(phases_col, raw_session, session_model, context)


async def complete_execution_phase(
    session_id: SessionIdentifier,
    phase_id: str,
    request: CompleteExecutionPhaseRequest,
    *,
    actor: AuthUser,
) -> ExecutionPlanResponse:
    """Mark one phase completed in strict serial order, unlock next phase, and email the freelancer."""
    sessions = clarification_sessions_collection()
    phases_col = project_execution_phases_collection()
    if sessions is None or phases_col is None:
        raise DatabaseError("Execution phases require an active MongoDB connection")

    raw_session, session_model = _load_authorized_session(sessions, session_id, actor)
    is_assigned_freelancer = (
        actor.role == "FREELANCER"
        and actor.id in list(raw_session.get("assigned_freelancer_ids") or [])
    )
    if not (is_assigned_freelancer or actor.role == "ADMIN"):
        raise ForbiddenError(
            "Only an assigned freelancer can mark execution phases as completed"
        )

    plan_doc = phases_col.find_one({"_id": session_model.session_id})
    if plan_doc is None:
        await _create_and_save_plan(phases_col, raw_session, session_model)
        plan_doc = phases_col.find_one({"_id": session_model.session_id})
    if plan_doc is None:
        raise NotFoundError("Execution plan was not found for this project")

    phases = sorted(list(plan_doc.get("phases") or []), key=lambda item: int(item.get("order", 0)))
    target_idx = next(
        (idx for idx, item in enumerate(phases) if str(item.get("phase_id")) == phase_id),
        None,
    )
    if target_idx is None:
        raise NotFoundError("Execution phase was not found")

    target_phase = dict(phases[target_idx])
    if target_phase.get("status") == "completed":
        raise SessionConflictError(f"Phase {target_phase['order']} is already completed.")

    for prev in phases[:target_idx]:
        if prev.get("status") != "completed":
            raise SessionConflictError(
                f"Complete Phase {prev['order']} ({prev['title']}) before completing Phase {target_phase['order']}."
            )

    now = datetime.now(timezone.utc)
    recipient_email = str(actor.email or "").strip()
    if not recipient_email:
        users = users_collection()
        user_doc = users.find_one({"_id": actor.id}, {"email": 1}) if users is not None else None
        if user_doc and user_doc.get("email"):
            recipient_email = str(user_doc["email"]).strip()

    next_phase = dict(phases[target_idx + 1]) if target_idx + 1 < len(phases) else None
    email_sent = False
    if recipient_email:
        email_sent = _send_phase_completion_email(
            recipient_email=recipient_email,
            freelancer_name=actor.full_name,
            project_title=str(plan_doc.get("project_title") or "Assigned Project"),
            session_id=session_model.session_id,
            completed_phase=target_phase,
            next_phase=next_phase,
        )

    target_phase["status"] = "completed"
    target_phase["completed_at"] = now
    target_phase["completed_by_user_id"] = actor.id
    target_phase["completed_by_name"] = actor.full_name
    target_phase["completion_note"] = request.completion_note
    target_phase["email_sent"] = bool(email_sent)
    target_phase["email_recipient"] = recipient_email or None
    target_phase["email_sent_at"] = now if email_sent else None
    phases[target_idx] = target_phase

    if next_phase is not None and next_phase.get("status") == "pending":
        next_phase["status"] = "in_progress"
        phases[target_idx + 1] = next_phase

    updated_doc = {
        **plan_doc,
        "phases": phases,
        "updated_at": now,
    }
    try:
        phases_col.replace_one({"_id": session_model.session_id}, updated_doc, upsert=False)
    except Exception as exc:
        raise DatabaseError("Execution phase progress could not be saved") from exc

    notify_project_participants(
        raw_session,
        actor_id=actor.id,
        notification_type="EXECUTION_PHASE_COMPLETED",
        title=f"Phase {target_phase['order']} completed",
        message=f"Phase {target_phase['order']} ({target_phase['title']}) has been marked done by {actor.full_name}.",
        related_session_id=session_model.session_id,
        link=f"/dashboard/clarification-sessions/{session_model.session_id}",
    )

    return _recompute_summary(updated_doc)
