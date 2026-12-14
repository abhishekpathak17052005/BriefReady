"""Project Progress Management service: execution lifecycle, phase delivery, milestones & deliverables."""

from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone
import logging
from time import perf_counter
from typing import Any
from uuid import uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.config import get_settings
from app.core.request_context import current_request_id
from app.database.mongodb import (
    clarification_sessions_collection,
    feasibility_reports_collection,
    implementation_plans_collection,
    project_agreements_collection,
    project_deliverable_submissions_collection,
    project_execution_operations_collection,
    project_execution_records_collection,
    project_messages_collection,
    project_milestones_collection,
    project_payment_obligations_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.implementation_plan_schema import (
    ImplementationPlanResponse,
    PhaseRevisionRequest,
    PhaseTransitionRequest,
)
from app.schemas.project_progress_schema import (
    DeliverableSubmissionItem,
    DeliverableSubmissionRequest,
    DeliverableReviewRequest,
    ProjectActivationStatusResponse,
    ProjectChangeRequestPayload,
    ProjectExecutionDetail,
    ProjectExecutionSummary,
    ProjectMilestoneItem,
    ProjectProgressListResponse,
)
from app.security.resource_access import SessionIdentifier, require_project_document
from app.services.implementation_plan_service import (
    _current_material,
    _enrich_phase_schedule,
    approve_phase_deliverables,
    generate_timeline_from_executed_agreement,
    request_phase_revision,
    submit_phase_for_review,
)
from app.services.clarification_session_service import session_response_from_document
from app.services.notification_service import create_notification
from app.utils.exceptions import ConflictError, DatabaseError, ForbiddenError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        return float(val) if val is not None else default
    except (TypeError, ValueError):
        return default


def _parse_schedule_milestones(agreement_doc: dict, phases: list[dict]) -> tuple[list[dict], float, str]:
    """Derive exact milestone schedule & amounts from the executed agreement's Schedule B."""
    schedule_b = agreement_doc.get("schedule_b") or {}
    total_fee = round(_safe_float(schedule_b.get("total_fee"), 0.0), 2)
    currency = str(schedule_b.get("currency") or "INR").upper()
    raw_milestones = list(schedule_b.get("milestones") or [])
    advance_pct = _safe_float(schedule_b.get("advance_percentage"), 0.0)
    proposed_start = schedule_b.get("proposed_start_date") or agreement_doc.get("effective_date")
    proposed_end = schedule_b.get("proposed_completion_date")

    parsed: list[dict] = []
    if raw_milestones:
        total_pct = sum(_safe_float(m.get("percentage"), 0.0) for m in raw_milestones)
        running_amt = 0.0
        for idx, item in enumerate(raw_milestones, start=1):
            title = str(item.get("title") or f"Milestone {idx}").strip()
            explicit_amt = _safe_float(item.get("amount"), -1.0)
            pct = _safe_float(item.get("percentage"), 0.0)
            if explicit_amt >= 0:
                amt = round(explicit_amt, 2)
            elif total_fee > 0 and total_pct > 0:
                if idx == len(raw_milestones):
                    amt = round(max(0.0, total_fee - running_amt), 2)
                else:
                    amt = round((pct / total_pct) * total_fee, 2)
            elif total_fee > 0:
                amt = round(total_fee / len(raw_milestones), 2)
            else:
                amt = 0.0
            running_amt += amt

            lower_title = title.lower()
            due_cond = str(item.get("due_condition") or "").strip()
            if idx == 1 and ("advance" in lower_title or "initiation" in lower_title or advance_pct > 0):
                trigger = "AGREEMENT_EXECUTED"
                due_cond = due_cond or "Due upon agreement execution"
                linked_phase = phases[0]["id"] if phases else None
                due_date = proposed_start[:10] if isinstance(proposed_start, str) and len(proposed_start) >= 10 else None
            elif idx == len(raw_milestones):
                trigger = "FINAL_HANDOVER"
                due_cond = due_cond or "Due upon final phase delivery acceptance"
                linked_phase = phases[-1]["id"] if phases else None
                due_date = proposed_end[:10] if isinstance(proposed_end, str) and len(proposed_end) >= 10 else None
            else:
                trigger = "PHASE_APPROVED"
                phase_idx = min(idx - 1, max(len(phases) - 1, 0))
                linked_phase = phases[phase_idx]["id"] if phases else None
                due_cond = due_cond or f"Due upon approval of {linked_phase or title}"
                due_date = phases[phase_idx].get("end_date") if phases else None

            parsed.append(
                {
                    "milestone_id": f"MS-{idx:02d}",
                    "order": idx,
                    "phase_id": linked_phase,
                    "title": title,
                    "description": str(item.get("deliverables") or due_cond or title).strip(),
                    "agreed_amount": amt,
                    "currency": currency,
                    "payment_trigger": trigger,
                    "due_condition": due_cond,
                    "due_date": due_date,
                }
            )
    else:
        # Fallback to advance / delivery / final split if milestones array wasn't populated
        adv_amt = round((advance_pct / 100.0) * total_fee, 2) if (total_fee > 0 and advance_pct > 0) else 0.0
        rem_amt = round(max(0.0, total_fee - adv_amt), 2)
        if adv_amt > 0:
            parsed.append(
                {
                    "milestone_id": "MS-01",
                    "order": 1,
                    "phase_id": phases[0]["id"] if phases else None,
                    "title": "Initial Project Advance",
                    "description": "Agreed advance payable after agreement execution",
                    "agreed_amount": adv_amt,
                    "currency": currency,
                    "payment_trigger": "AGREEMENT_EXECUTED",
                    "due_condition": "Due upon agreement execution",
                    "due_date": proposed_start[:10] if isinstance(proposed_start, str) and len(proposed_start) >= 10 else None,
                }
            )
        parsed.append(
            {
                "milestone_id": f"MS-{len(parsed) + 1:02d}",
                "order": len(parsed) + 1,
                "phase_id": phases[-1]["id"] if phases else None,
                "title": "Final Delivery & Handover",
                "description": "Final payment upon client acceptance of final deliverables",
                "agreed_amount": rem_amt,
                "currency": currency,
                "payment_trigger": "FINAL_HANDOVER",
                "due_condition": "Due upon final delivery acceptance",
                "due_date": proposed_end[:10] if isinstance(proposed_end, str) and len(proposed_end) >= 10 else None,
            }
        )

    # Reconcile total_agreed_amount strictly
    sum_milestones = round(sum(m["agreed_amount"] for m in parsed), 2)
    agreed_total = total_fee if total_fee > 0 else sum_milestones
    return parsed, agreed_total, currency


def initialize_project_execution_from_agreement(
    agreement_doc: dict,
    session_doc: dict,
    actor: AuthUser,
    *,
    plan_doc: dict | None = None,
) -> ProjectExecutionSummary:
    """Idempotently initialize execution record, milestones, and payment obligations after EXECUTED signature."""
    if str(agreement_doc.get("workflow_state") or "") != "EXECUTED":
        raise ConflictError("Project execution can only start from an EXECUTED agreement.")

    exec_col = project_execution_records_collection()
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()
    plans_col = implementation_plans_collection()
    if exec_col is None or ms_col is None or obl_col is None:
        raise DatabaseError("Project execution storage is unavailable")

    session_id = str(session_doc["_id"])
    agreement_id = str(agreement_doc["_id"])
    agreement_version = int(agreement_doc.get("version") or 1)

    existing = exec_col.find_one({"session_id": session_id})
    if existing is not None:
        if plans_col is not None:
            latest_plans = list(plans_col.find({"session_id": session_id}).sort([("version", -1)]).limit(1))
            active_plan = latest_plans[0] if latest_plans else None
            if active_plan is not None and len(active_plan.get("phases") or []) >= 1:
                _record_completed_operation(
                    sid=session_id,
                    agreement_id=agreement_id,
                    agreement_version=agreement_version,
                    plan_id=active_plan.get("plan_id"),
                    plan_version=active_plan.get("version"),
                    actor_id=actor.id,
                    now=_now(),
                )
        return _build_summary(existing, actor)

    if plan_doc is None and plans_col is not None:
        latest_plans = list(plans_col.find({"session_id": session_id}).sort([("version", -1)]).limit(1))
        plan_doc = latest_plans[0] if latest_plans else None

    phases = list((plan_doc or {}).get("phases") or [])
    milestones_spec, agreed_total, currency = _parse_schedule_milestones(agreement_doc, phases)

    now = _now()
    execution_id = f"EXE-{uuid4().hex[:10].upper()}"
    client_id = str(agreement_doc.get("client_id") or session_doc.get("owner_id") or "")
    freelancer_id = str(agreement_doc.get("freelancer_id") or "")
    schedule_a = agreement_doc.get("schedule_a") or {}
    project_title = str(
        schedule_a.get("project_title")
        or session_doc.get("original_request")
        or "BriefReady Project"
    ).strip()[:160]

    planned_start = (plan_doc or {}).get("planned_start_date") or (agreement_doc.get("schedule_b") or {}).get("proposed_start_date")
    planned_end = (plan_doc or {}).get("planned_completion_date") or (agreement_doc.get("schedule_b") or {}).get("proposed_completion_date")

    exec_doc = {
        "_id": execution_id,
        "execution_id": execution_id,
        "session_id": session_id,
        "agreement_id": agreement_id,
        "agreement_reference": agreement_doc.get("agreement_reference"),
        "agreement_version": agreement_version,
        "project_title": project_title,
        "client_id": client_id,
        "freelancer_id": freelancer_id,
        "status": "IN_PROGRESS" if phases else "ACTIVE",
        "planned_start_date": planned_start,
        "planned_completion_date": planned_end,
        "total_agreed_amount": agreed_total,
        "currency": currency,
        "total_progress": 0,
        "change_requests": [],
        "activated_at": now,
        "completed_at": None,
        "last_activity_at": now,
        "updated_at": now,
    }
    try:
        exec_col.insert_one(exec_doc)
    except DuplicateKeyError:
        existing = exec_col.find_one({"session_id": session_id})
        if existing is not None:
            return _build_summary(existing, actor)

    fee_pct = _safe_float(get_settings().platform_fee_percent, 0.0)
    due_notifications: list[str] = []

    for ms in milestones_spec:
        obligation_id = f"OBL-{uuid4().hex[:10].upper()}"
        is_due_now = ms["payment_trigger"] == "AGREEMENT_EXECUTED" and ms["agreed_amount"] > 0
        init_status = "DUE" if is_due_now else "NOT_DUE"

        ms_doc = {
            "_id": f"{execution_id}:{ms['milestone_id']}",
            "milestone_id": ms["milestone_id"],
            "execution_id": execution_id,
            "session_id": session_id,
            "order": ms["order"],
            "phase_id": ms["phase_id"],
            "title": ms["title"],
            "description": ms["description"],
            "agreed_amount": ms["agreed_amount"],
            "currency": currency,
            "payment_trigger": ms["payment_trigger"],
            "due_condition": ms["due_condition"],
            "due_date": ms["due_date"],
            "status": init_status,
            "agreement_version": agreement_version,
            "payment_obligation_id": obligation_id,
            "created_at": now,
            "updated_at": now,
        }
        try:
            ms_col.insert_one(ms_doc)
        except DuplicateKeyError:
            pass

        platform_fee = round((ms["agreed_amount"] * fee_pct) / 100.0, 2)
        net_amount = round(max(0.0, ms["agreed_amount"] - platform_fee), 2)
        obl_doc = {
            "_id": obligation_id,
            "payment_obligation_id": obligation_id,
            "execution_id": execution_id,
            "session_id": session_id,
            "milestone_id": ms["milestone_id"],
            "milestone_title": ms["title"],
            "linked_phase_id": ms["phase_id"],
            "due_condition": ms["due_condition"],
            "due_date": ms["due_date"],
            "payer_id": client_id,
            "payee_id": freelancer_id,
            "gross_amount": ms["agreed_amount"],
            "currency": currency,
            "platform_fee": platform_fee,
            "net_amount": net_amount,
            "status": init_status,
            "transfer_status": "NOT_ELIGIBLE",
            "agreement_reference": agreement_doc.get("agreement_reference"),
            "due_at": now if is_due_now else None,
            "created_at": now,
            "updated_at": now,
        }
        try:
            obl_col.insert_one(obl_doc)
        except DuplicateKeyError:
            pass

        if is_due_now:
            due_notifications.append(ms["title"])

    if due_notifications and client_id:
        create_notification(
            recipient_id=client_id,
            notification_type="MILESTONE_PAYMENT_DUE",
            title=f"Advance milestone payment due: {due_notifications[0]}",
            message=f"Agreement executed for \"{project_title}\". Your initial milestone payment is now due in Project Progress.",
            related_session_id=session_id,
            link=f"/dashboard/project-progress/{session_id}?tab=payments",
        )

    if phases:
        _record_completed_operation(
            sid=session_id,
            agreement_id=agreement_id,
            agreement_version=agreement_version,
            plan_id=(plan_doc or {}).get("plan_id"),
            plan_version=(plan_doc or {}).get("version"),
            actor_id=actor.id,
            now=now,
        )
    logger.info(
        "project_execution stage=agreement_activation status=COMPLETED session_id=%s execution_id=%s agreement_id=%s actor_id=%s request_id=%s",
        session_id,
        execution_id,
        agreement_id,
        actor.id,
        current_request_id(),
    )
    return _build_summary(exec_doc, actor)


def _record_operation_status(
    *,
    sid: str,
    status_value: str,
    agreement_id: str | None,
    agreement_version: int | None,
    plan_id: str | None,
    plan_version: int | None,
    actor_id: str,
    now: datetime,
    safe_error: str | None = None,
    error_code: str | None = None,
    increment_attempt: bool = True,
) -> str:
    ops_col = project_execution_operations_collection()
    op_id = f"OP-{uuid4().hex[:10].upper()}"
    if ops_col is None:
        return op_id
    is_terminal_done = status_value == "COMPLETED"
    try:
        existing = ops_col.find_one({"session_id": sid})
        if existing is not None:
            op_id = str(existing.get("operation_id") or op_id)
            update_doc: dict[str, Any] = {
                "$set": {
                    "agreement_id": agreement_id,
                    "agreement_version": agreement_version,
                    "actor_id": actor_id,
                    "status": status_value,
                    "plan_id": plan_id,
                    "plan_version": plan_version,
                    "safe_error": safe_error if status_value == "FAILED" else None,
                    "error_code": error_code if status_value == "FAILED" else None,
                    "request_id": current_request_id(),
                    "updated_at": now,
                    "completed_at": now if is_terminal_done else None,
                },
            }
            if increment_attempt:
                update_doc["$inc"] = {"attempt_count": 1}
            ops_col.update_one({"session_id": sid}, update_doc)
        else:
            ops_col.insert_one(
                {
                    "_id": op_id,
                    "operation_id": op_id,
                    "session_id": sid,
                    "agreement_id": agreement_id,
                    "agreement_version": agreement_version,
                    "actor_id": actor_id,
                    "status": status_value,
                    "plan_id": plan_id,
                    "plan_version": plan_version,
                    "attempt_count": 1 if (increment_attempt or is_terminal_done) else 0,
                    "safe_error": safe_error if status_value == "FAILED" else None,
                    "error_code": error_code if status_value == "FAILED" else None,
                    "request_id": current_request_id(),
                    "started_at": now,
                    "updated_at": now,
                    "completed_at": now if is_terminal_done else None,
                }
            )
    except Exception:
        logger.warning("Could not persist execution operation status session_id=%s status=%s", sid, status_value)
    return op_id


def _record_completed_operation(
    *,
    sid: str,
    agreement_id: str | None,
    agreement_version: int | None,
    plan_id: str | None,
    plan_version: int | None,
    actor_id: str,
    now: datetime,
) -> str:
    return _record_operation_status(
        sid=sid,
        status_value="COMPLETED",
        agreement_id=agreement_id,
        agreement_version=agreement_version,
        plan_id=plan_id,
        plan_version=plan_version,
        actor_id=actor_id,
        now=now,
        increment_attempt=False,
    )


async def activate_executed_agreement_resilient(
    agreement_doc: dict,
    session_doc: dict,
    actor: AuthUser,
) -> ProjectExecutionSummary:
    """Activate an executed agreement cleanly; preserve activation if timeline AI fails."""
    sid = str(session_doc["_id"])
    agreement_id = str(agreement_doc["_id"])
    agreement_version = int(agreement_doc.get("version") or 1)
    started = perf_counter()
    now = _now()

    _record_operation_status(
        sid=sid,
        status_value="PROCESSING",
        agreement_id=agreement_id,
        agreement_version=agreement_version,
        plan_id=None,
        plan_version=None,
        actor_id=actor.id,
        now=now,
        increment_attempt=True,
    )

    try:
        timeline_res = await generate_timeline_from_executed_agreement(agreement_doc, session_doc, actor)
        return initialize_project_execution_from_agreement(
            agreement_doc,
            session_doc,
            actor,
            plan_doc={
                "plan_id": timeline_res.plan_id,
                "version": timeline_res.version,
                "phases": [p.model_dump() for p in timeline_res.phases],
                "planned_start_date": timeline_res.planned_start_date,
                "planned_completion_date": timeline_res.planned_completion_date,
            },
        )
    except Exception as exc:
        err_code = type(exc).__name__
        logger.warning(
            "project_execution stage=timeline_generation status=FAILED session_id=%s agreement_id=%s request_id=%s duration_ms=%.2f error_code=%s",
            sid,
            agreement_id,
            current_request_id(),
            (perf_counter() - started) * 1000.0,
            err_code,
            exc_info=True,
        )
        # Preserve critical project activation and financial milestones even when AI timeline generation fails.
        summary = initialize_project_execution_from_agreement(
            agreement_doc,
            session_doc,
            actor,
            plan_doc=None,
        )
        _record_operation_status(
            sid=sid,
            status_value="FAILED",
            agreement_id=agreement_id,
            agreement_version=agreement_version,
            plan_id=None,
            plan_version=None,
            actor_id=actor.id,
            now=_now(),
            safe_error="Timeline generation could not complete right now. Your project is active — retry timeline generation safely.",
            error_code=err_code,
            increment_attempt=False,
        )
        return summary


def _user_names_map(user_ids: list[str]) -> dict[str, str]:
    users = users_collection()
    if users is None or not user_ids:
        return {}
    rows = list(users.find({"_id": {"$in": list(set(user_ids))}}, {"full_name": 1}))
    return {str(r["_id"]): str(r.get("full_name") or "") for r in rows}


def _unread_chat_count(session_id: str, actor_id: str) -> int:
    msgs = project_messages_collection()
    if msgs is None:
        return 0
    try:
        return int(
            msgs.count_documents(
                {
                    "session_id": session_id,
                    "sender_id": {"$ne": actor_id},
                    "read_by": {"$ne": actor_id},
                }
            )
        )
    except Exception:
        return 0


def _load_authorized_execution(session_id: SessionIdentifier, actor: AuthUser) -> tuple[dict, dict]:
    session_doc = require_project_document(session_id, actor, access="read")

    exec_col = project_execution_records_collection()
    if exec_col is None:
        raise DatabaseError("Project execution storage is unavailable")
    exec_doc = exec_col.find_one({"session_id": str(session_doc["_id"])})
    if exec_doc is None:
        raise NotFoundError("This project has not entered active execution yet.")

    if actor.role == "ADMIN":
        return exec_doc, session_doc
    if actor.id not in {str(exec_doc.get("client_id")), str(exec_doc.get("freelancer_id"))}:
        raise ForbiddenError("You do not have access to this project workspace.")
    return exec_doc, session_doc


def _build_summary(exec_doc: dict, actor: AuthUser, names_map: dict[str, str] | None = None) -> ProjectExecutionSummary:
    session_id = str(exec_doc["session_id"])
    plans_col = implementation_plans_collection()
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()

    phases: list[dict] = []
    if plans_col is not None:
        latest_plans = list(plans_col.find({"session_id": session_id}).sort([("version", -1)]).limit(1))
        if latest_plans:
            phases = list(latest_plans[0].get("phases") or [])

    completed_phases = sum(
        1 for p in phases if p.get("status") == "COMPLETED" or bool(p.get("completed_at"))
    )
    total_phases = len(phases)
    progress = int(round((completed_phases / total_phases) * 100)) if total_phases else int(exec_doc.get("total_progress") or 0)

    active_phase_obj = next(
        (p for p in phases if p.get("status") in {"IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "REVISION_REQUIRED"}),
        None,
    ) or next((p for p in phases if p.get("status") != "COMPLETED" and not p.get("completed_at")), None)

    milestones = list(ms_col.find({"session_id": session_id}).sort("order", 1)) if ms_col is not None else []
    obligations = list(obl_col.find({"session_id": session_id})) if obl_col is not None else []
    obl_by_ms = {str(o.get("milestone_id")): o for o in obligations}

    upcoming_ms = next((m for m in milestones if (obl_by_ms.get(str(m["milestone_id"])) or {}).get("status") != "PAID"), None)
    due_obl = next((o for o in obligations if o.get("status") == "DUE"), None)
    next_pay_obl = due_obl or next((o for o in obligations if o.get("status") not in {"PAID", "REFUNDED", "CANCELLED"}), None)

    overall_pay_status = "NOT_DUE"
    if obligations:
        if all(o.get("status") == "PAID" for o in obligations):
            overall_pay_status = "PAID"
        elif any(o.get("status") == "DUE" for o in obligations):
            overall_pay_status = "DUE"
        elif any(o.get("status") == "FAILED" for o in obligations):
            overall_pay_status = "FAILED"
        elif any(o.get("status") == "PAID" for o in obligations):
            overall_pay_status = "PARTIALLY_PAID"

    if names_map is None:
        names_map = _user_names_map([str(exec_doc.get("client_id") or ""), str(exec_doc.get("freelancer_id") or "")])

    return ProjectExecutionSummary(
        execution_id=str(exec_doc["execution_id"]),
        session_id=session_id,
        agreement_id=str(exec_doc["agreement_id"]),
        agreement_reference=exec_doc.get("agreement_reference"),
        agreement_version=int(exec_doc.get("agreement_version") or 1),
        project_title=str(exec_doc.get("project_title") or "BriefReady Project"),
        status=exec_doc.get("status") or "ACTIVE",
        client_id=str(exec_doc.get("client_id") or ""),
        client_name=names_map.get(str(exec_doc.get("client_id") or "")),
        freelancer_id=str(exec_doc.get("freelancer_id") or ""),
        freelancer_name=names_map.get(str(exec_doc.get("freelancer_id") or "")),
        planned_start_date=exec_doc.get("planned_start_date"),
        planned_completion_date=exec_doc.get("planned_completion_date"),
        total_progress=progress,
        total_phases=total_phases,
        completed_phases=completed_phases,
        current_active_phase=active_phase_obj.get("name") if active_phase_obj else None,
        upcoming_milestone=upcoming_ms.get("title") if upcoming_ms else None,
        next_deadline=(active_phase_obj.get("end_date") if active_phase_obj else None) or exec_doc.get("planned_completion_date"),
        next_payment_milestone=next_pay_obl.get("milestone_title") if next_pay_obl else None,
        next_payment_amount=_safe_float(next_pay_obl.get("gross_amount")) if next_pay_obl else None,
        next_payment_currency=next_pay_obl.get("currency") if next_pay_obl else None,
        payment_status=overall_pay_status,
        unread_chat_count=_unread_chat_count(session_id, actor.id),
        last_activity_at=exec_doc.get("last_activity_at") or exec_doc["updated_at"],
        activated_at=exec_doc["activated_at"],
        completed_at=exec_doc.get("completed_at"),
    )


def _backfill_executed_agreements_for_actor(actor: AuthUser) -> None:
    """Ensure any previously executed agreements appear in Project Progress automatically."""
    agreements_col = project_agreements_collection()
    exec_col = project_execution_records_collection()
    sessions_col = clarification_sessions_collection()
    if agreements_col is None or exec_col is None or sessions_col is None:
        return
    agr_query: dict[str, Any] = {"workflow_state": "EXECUTED"}
    if actor.role == "CLIENT":
        agr_query["client_id"] = actor.id
    elif actor.role == "FREELANCER":
        agr_query["freelancer_id"] = actor.id
    try:
        executed_docs = list(agreements_col.find(agr_query))
    except Exception:
        return
    for agr in executed_docs:
        sid = str(agr.get("session_id") or "")
        if not sid or exec_col.find_one({"session_id": sid}) is not None:
            continue
        session_doc = sessions_col.find_one({"_id": sid})
        if session_doc is None:
            continue
        try:
            # Safe only because list_project_progress is a synchronous def called from a
            # FastAPI thread executor — there is no running event loop in this thread.
            # If list_project_progress is ever converted to async def, this asyncio.run()
            # will raise RuntimeError("This event loop is already running") and must be
            # replaced with: await activate_executed_agreement_resilient(agr, session_doc, actor)
            asyncio.run(activate_executed_agreement_resilient(agr, session_doc, actor))
        except Exception:
            logger.warning("Lazy backfill skipped for session_id=%s", sid)


def list_project_progress(
    actor: AuthUser,
    *,
    status_filter: str = "ALL",
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> ProjectProgressListResponse:
    exec_col = project_execution_records_collection()
    if exec_col is None:
        return ProjectProgressListResponse(items=[], total=0, page=page, page_size=page_size)

    _backfill_executed_agreements_for_actor(actor)

    query: dict[str, Any] = {}
    if actor.role == "CLIENT":
        query["client_id"] = actor.id
    elif actor.role == "FREELANCER":
        query["freelancer_id"] = actor.id

    docs = list(exec_col.find(query).sort("last_activity_at", -1))
    user_ids: list[str] = []
    for d in docs:
        user_ids.extend([str(d.get("client_id") or ""), str(d.get("freelancer_id") or "")])
    names_map = _user_names_map(user_ids)

    summaries = [_build_summary(d, actor, names_map=names_map) for d in docs]

    if search and search.strip():
        needle = search.strip().casefold()
        summaries = [
            s
            for s in summaries
            if needle in s.project_title.casefold()
            or needle in (s.client_name or "").casefold()
            or needle in (s.freelancer_name or "").casefold()
        ]

    filter_norm = (status_filter or "ALL").upper()
    today = date.today()
    if filter_norm == "IN_PROGRESS":
        summaries = [s for s in summaries if s.status in {"ACTIVE", "IN_PROGRESS"}]
    elif filter_norm == "UNDER_REVIEW":
        summaries = [s for s in summaries if s.status == "UNDER_REVIEW"]
    elif filter_norm == "BLOCKED":
        summaries = [s for s in summaries if s.status == "BLOCKED"]
    elif filter_norm == "COMPLETED":
        summaries = [s for s in summaries if s.status == "COMPLETED"]
    elif filter_norm == "NEARING_DEADLINE":
        nearing: list[ProjectExecutionSummary] = []
        for s in summaries:
            if s.status == "COMPLETED" or not s.next_deadline:
                continue
            try:
                dl = date.fromisoformat(s.next_deadline[:10])
                if dl <= today + timedelta(days=7):
                    nearing.append(s)
            except ValueError:
                continue
        summaries = nearing
    elif filter_norm == "ACTIVE":
        summaries = [s for s in summaries if s.status != "COMPLETED"]

    total = len(summaries)
    start = max(0, (page - 1) * page_size)
    sliced = summaries[start : start + page_size]
    return ProjectProgressListResponse(items=sliced, total=total, page=page, page_size=page_size)


def get_project_progress_detail(session_id: SessionIdentifier, actor: AuthUser) -> ProjectExecutionDetail:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    summary = _build_summary(exec_doc, actor)
    sid = summary.session_id

    plans_col = implementation_plans_collection()
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()
    sub_col = project_deliverable_submissions_collection()

    plan_doc = None
    if plans_col is not None:
        rows = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
        plan_doc = rows[0] if rows else None

    phases = list((plan_doc or {}).get("phases") or [])
    milestones_raw = list(ms_col.find({"session_id": sid}).sort("order", 1)) if ms_col is not None else []
    obligations = list(obl_col.find({"session_id": sid})) if obl_col is not None else []
    obl_by_ms = {str(o["milestone_id"]): o for o in obligations}

    milestones = []
    for m in milestones_raw:
        obl = obl_by_ms.get(str(m["milestone_id"]))
        milestones.append(
            ProjectMilestoneItem(
                milestone_id=str(m["milestone_id"]),
                execution_id=str(m["execution_id"]),
                session_id=sid,
                order=int(m.get("order") or 1),
                phase_id=m.get("phase_id"),
                title=str(m.get("title") or ""),
                description=str(m.get("description") or ""),
                agreed_amount=_safe_float(m.get("agreed_amount")),
                currency=str(m.get("currency") or summary.next_payment_currency or "INR"),
                payment_trigger=m.get("payment_trigger") or "PHASE_APPROVED",
                due_condition=str(m.get("due_condition") or ""),
                due_date=m.get("due_date"),
                status=(obl or {}).get("status") or m.get("status") or "NOT_DUE",
                agreement_version=int(m.get("agreement_version") or 1),
                payment_obligation_id=m.get("payment_obligation_id"),
                created_at=m.get("created_at"),
                updated_at=m.get("updated_at"),
            )
        )

    submissions_raw = list(sub_col.find({"session_id": sid}).sort("submitted_at", -1)) if sub_col is not None else []
    names = _user_names_map([str(s.get("freelancer_id") or "") for s in submissions_raw])
    submissions = [
        DeliverableSubmissionItem(
            submission_id=str(s["submission_id"]),
            execution_id=str(s["execution_id"]),
            session_id=sid,
            phase_id=str(s["phase_id"]),
            freelancer_id=str(s["freelancer_id"]),
            freelancer_name=names.get(str(s["freelancer_id"])),
            description=str(s["description"]),
            links=list(s.get("links") or []),
            file_references=list(s.get("file_references") or []),
            version=int(s.get("version") or 1),
            review_status=s.get("review_status") or "PENDING_REVIEW",
            client_feedback=s.get("client_feedback"),
            submitted_at=s["submitted_at"],
            reviewed_at=s.get("reviewed_at"),
            reviewed_by=s.get("reviewed_by"),
        )
        for s in submissions_raw
    ]

    amount_paid = round(sum(_safe_float(o.get("gross_amount")) for o in obligations if o.get("status") == "PAID"), 2)
    total_agreed = round(_safe_float(exec_doc.get("total_agreed_amount")), 2) or round(
        sum(_safe_float(o.get("gross_amount")) for o in obligations), 2
    )
    amount_pending = round(max(0.0, total_agreed - amount_paid), 2)

    timeline_summary = {
        "planned_start_date": (plan_doc or {}).get("planned_start_date") or summary.planned_start_date,
        "planned_completion_date": (plan_doc or {}).get("planned_completion_date") or summary.planned_completion_date,
        "total_duration": (plan_doc or {}).get("total_duration"),
        "schedule_is_draft": bool((plan_doc or {}).get("schedule_is_draft", False)),
        "schedule_conflict_warning": (plan_doc or {}).get("schedule_conflict_warning"),
        "plan_version": int((plan_doc or {}).get("version") or 1),
    }

    return ProjectExecutionDetail(
        **summary.model_dump(),
        total_agreed_amount=total_agreed,
        currency=str(exec_doc.get("currency") or "INR"),
        amount_paid=amount_paid,
        amount_pending=amount_pending,
        phases=phases,
        milestones=milestones,
        submissions=submissions,
        change_requests=list(exec_doc.get("change_requests") or []),
        timeline_summary=timeline_summary,
    )


def _trigger_milestones_for_phase(
    session_id: str,
    phase_id: str,
    *,
    trigger_types: tuple[str, ...],
    all_phases_complete: bool = False,
) -> None:
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()
    if ms_col is None or obl_col is None:
        return
    now = _now()
    milestones = list(ms_col.find({"session_id": session_id}))
    for ms in milestones:
        trig = ms.get("payment_trigger")
        matches_phase = ms.get("phase_id") == phase_id and trig in trigger_types
        matches_final = all_phases_complete and trig == "FINAL_HANDOVER"
        if not (matches_phase or matches_final):
            continue
        obl_id = ms.get("payment_obligation_id")
        if not obl_id:
            continue
        updated = obl_col.find_one_and_update(
            {"payment_obligation_id": obl_id, "status": "NOT_DUE"},
            {"$set": {"status": "DUE", "due_at": now, "updated_at": now}},
            return_document=ReturnDocument.AFTER,
        )
        if updated is not None:
            ms_col.update_one(
                {"_id": ms["_id"]},
                {"$set": {"status": "DUE", "updated_at": now}},
            )
            create_notification(
                recipient_id=str(updated["payer_id"]),
                notification_type="MILESTONE_PAYMENT_DUE",
                title=f"Milestone payment due: {updated['milestone_title']}",
                message=f"{updated['milestone_title']} ({updated['currency']} {updated['gross_amount']:,.2f}) is now eligible for payment.",
                related_session_id=session_id,
                link=f"/dashboard/project-progress/{session_id}?tab=payments",
            )


def submit_phase_deliverables(
    session_id: SessionIdentifier,
    phase_id: str,
    payload: DeliverableSubmissionRequest,
    actor: AuthUser,
) -> DeliverableSubmissionItem:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    _, submission = _submit_phase_delivery(exec_doc, phase_id, payload, actor)
    return submission


def _submit_phase_delivery(
    exec_doc: dict,
    phase_id: str,
    payload: DeliverableSubmissionRequest | PhaseTransitionRequest,
    actor: AuthUser,
) -> tuple[ImplementationPlanResponse, DeliverableSubmissionItem]:
    if actor.role != "FREELANCER" or str(exec_doc.get("freelancer_id")) != actor.id:
        raise ForbiddenError("Only the assigned freelancer can submit phase deliverables.")

    sub_col = project_deliverable_submissions_collection()
    plans_col = implementation_plans_collection()
    exec_col = project_execution_records_collection()
    if sub_col is None or plans_col is None or exec_col is None:
        raise DatabaseError("Deliverable submission storage is unavailable")

    sid = str(exec_doc["session_id"])
    latest_plans = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
    if not latest_plans:
        raise NotFoundError("Implementation timeline was not found")
    plan_doc = latest_plans[0]
    if isinstance(payload, PhaseTransitionRequest):
        request = payload
        description = request.note or "Phase deliverables are ready for client review."
        links = []
        file_references = []
    else:
        request = PhaseTransitionRequest(
            expected_version=payload.expected_plan_version or int(plan_doc.get("version") or 1),
            note=payload.description[:500],
        )
        description = payload.description
        links = list(payload.links)
        file_references = [file.model_dump() for file in payload.file_references]

    updated_plan = submit_phase_for_review(
        sid,
        phase_id,
        request,
        actor,
    )

    prior_subs = list(sub_col.find({"session_id": sid, "phase_id": phase_id}))
    next_ver = max((int(s.get("version") or 0) for s in prior_subs), default=0) + 1
    now = _now()
    sub_id = f"SUB-{uuid4().hex[:10].upper()}"
    sub_doc = {
        "_id": sub_id,
        "submission_id": sub_id,
        "execution_id": exec_doc["execution_id"],
        "session_id": sid,
        "phase_id": phase_id,
        "freelancer_id": actor.id,
        "description": description,
        "links": links,
        "file_references": file_references,
        "version": next_ver,
        "review_status": "PENDING_REVIEW",
        "client_feedback": None,
        "submitted_at": now,
        "reviewed_at": None,
        "reviewed_by": None,
    }
    sub_col.insert_one(sub_doc)

    exec_col.update_one(
        {"execution_id": exec_doc["execution_id"]},
        {"$set": {"status": "UNDER_REVIEW", "last_activity_at": now, "updated_at": now}},
    )

    _trigger_milestones_for_phase(sid, phase_id, trigger_types=("PHASE_SUBMITTED",))

    # A timeline action already notified the client through the phase transition.
    if isinstance(payload, DeliverableSubmissionRequest):
        create_notification(
            recipient_id=str(exec_doc["client_id"]),
            notification_type="PROJECT_DELIVERABLE_SUBMITTED",
            title=f"Deliverables submitted for {phase_id}",
            message=f"The freelancer submitted deliverables (v{next_ver}) for {phase_id}. Review and approve or request revisions.",
            related_session_id=sid,
            link=f"/dashboard/project-progress/{sid}?tab=deliverables",
        )

    return updated_plan, DeliverableSubmissionItem(
        **{k: v for k, v in sub_doc.items() if k != "_id"},
        freelancer_name=actor.full_name,
    )


def review_deliverable_submission(
    session_id: SessionIdentifier,
    submission_id: str,
    payload: DeliverableReviewRequest,
    actor: AuthUser,
) -> DeliverableSubmissionItem:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    _require_delivery_reviewer(exec_doc, actor)
    sub_col = project_deliverable_submissions_collection()
    plans_col = implementation_plans_collection()
    if sub_col is None or plans_col is None:
        raise DatabaseError("Deliverable storage is unavailable")

    sid = str(exec_doc["session_id"])
    sub_doc = sub_col.find_one({"session_id": sid, "submission_id": submission_id})
    if sub_doc is None:
        raise NotFoundError("Deliverable submission was not found")

    latest_plans = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
    if not latest_plans:
        raise NotFoundError("Implementation timeline was not found")
    plan_version = int(latest_plans[0].get("version") or 1)
    _, reviewed = _review_phase_delivery(
        exec_doc, str(sub_doc["phase_id"]), plan_version, payload, actor, submission=sub_doc,
    )
    assert reviewed is not None
    return reviewed


def _require_delivery_reviewer(exec_doc: dict, actor: AuthUser) -> None:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise ForbiddenError("Only the client can review and approve phase deliverables.")
    if actor.role == "CLIENT" and str(exec_doc.get("client_id")) != actor.id:
        raise ForbiddenError("Only the project client can review deliverables.")


def _review_phase_delivery(
    exec_doc: dict,
    phase_id: str,
    expected_version: int,
    payload: DeliverableReviewRequest,
    actor: AuthUser,
    *,
    submission: dict | None,
) -> tuple[ImplementationPlanResponse, DeliverableSubmissionItem | None]:
    if submission is not None and submission.get("review_status") != "PENDING_REVIEW":
        raise ConflictError("This submission has already been reviewed. Reload to review the latest delivery.")
    sub_col = project_deliverable_submissions_collection()
    exec_col = project_execution_records_collection()
    if sub_col is None or exec_col is None:
        raise DatabaseError("Deliverable storage is unavailable")

    sid = str(exec_doc["session_id"])
    if payload.decision == "APPROVED":
        updated_plan = approve_phase_deliverables(
            sid,
            phase_id,
            PhaseTransitionRequest(expected_version=expected_version, note=payload.feedback),
            actor,
        )
        all_done = all(
            p.status == "COMPLETED" or bool(p.completed_at)
            for p in updated_plan.phases
        )
        _trigger_milestones_for_phase(
            sid,
            phase_id,
            trigger_types=("PHASE_APPROVED",),
            all_phases_complete=all_done,
        )
        now = _now()
        exec_status = "COMPLETED" if all_done else "IN_PROGRESS"
        exec_updates: dict[str, Any] = {
            "status": exec_status,
            "last_activity_at": now,
            "updated_at": now,
        }
        if all_done:
            exec_updates["completed_at"] = now
            exec_updates["total_progress"] = 100
        exec_col.update_one({"execution_id": exec_doc["execution_id"]}, {"$set": exec_updates})
    else:
        reason = (payload.feedback or "").strip()
        if len(reason) < 5:
            raise InvalidInputError("Provide revision feedback (at least 5 characters) when requesting revisions.")
        updated_plan = request_phase_revision(
            sid,
            phase_id,
            PhaseRevisionRequest(expected_version=expected_version, reason=reason),
            actor,
        )
        now = _now()
        exec_col.update_one(
            {"execution_id": exec_doc["execution_id"]},
            {"$set": {"status": "IN_PROGRESS", "last_activity_at": now, "updated_at": now}},
        )

    if submission is None:
        return updated_plan, None

    updated_sub = sub_col.find_one_and_update(
        {"submission_id": submission["submission_id"], "session_id": sid, "review_status": "PENDING_REVIEW"},
        {
            "$set": {
                "review_status": payload.decision,
                "client_feedback": payload.feedback,
                "reviewed_at": now,
                "reviewed_by": actor.id,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    return updated_plan, DeliverableSubmissionItem(
        **{k: v for k, v in (updated_sub or submission).items() if k != "_id"}
    )


def _timeline_execution(session_id: SessionIdentifier, actor: AuthUser) -> dict | None:
    project = require_project_document(session_id, actor, access="read")
    collection = project_execution_records_collection()
    if collection is None:
        raise DatabaseError("Project execution storage is unavailable")
    return collection.find_one({"session_id": str(project["_id"])})


def submit_timeline_phase(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    execution = _timeline_execution(session_id, actor)
    if execution is None:
        return submit_phase_for_review(session_id, phase_id, request, actor)
    plan, _ = _submit_phase_delivery(execution, phase_id, request, actor)
    return plan


def review_timeline_phase(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest | PhaseRevisionRequest,
    actor: AuthUser,
) -> ImplementationPlanResponse:
    execution = _timeline_execution(session_id, actor)
    if execution is None:
        if isinstance(request, PhaseRevisionRequest):
            return request_phase_revision(session_id, phase_id, request, actor)
        return approve_phase_deliverables(session_id, phase_id, request, actor)

    _require_delivery_reviewer(execution, actor)
    submissions = project_deliverable_submissions_collection()
    if submissions is None:
        raise DatabaseError("Deliverable storage is unavailable")
    pending = submissions.find_one(
        {
            "session_id": execution["session_id"],
            "phase_id": phase_id,
            "review_status": "PENDING_REVIEW",
        },
        sort=[("version", -1)],
    )
    # Older timeline submissions recorded the phase transition without a deliverable row.
    payload = (
        DeliverableReviewRequest(decision="REVISION_REQUIRED", feedback=request.reason)
        if isinstance(request, PhaseRevisionRequest)
        else DeliverableReviewRequest(decision="APPROVED", feedback=request.note)
    )
    plan, _ = _review_phase_delivery(execution, phase_id, request.expected_version, payload, actor, submission=pending)
    return plan


def create_project_change_request(
    session_id: SessionIdentifier,
    payload: ProjectChangeRequestPayload,
    actor: AuthUser,
) -> dict[str, Any]:
    exec_doc, _ = _load_authorized_execution(session_id, actor)
    exec_col = project_execution_records_collection()
    if exec_col is None:
        raise DatabaseError("Project execution storage is unavailable")

    now = _now()
    cr_item = {
        "change_request_id": f"CR-{uuid4().hex[:8].upper()}",
        "title": payload.title,
        "change_type": payload.change_type,
        "description": payload.description,
        "proposed_impact": payload.proposed_impact,
        "requested_by_id": actor.id,
        "requested_by_role": actor.role,
        "status": "PENDING_REVIEW",
        "created_at": now.isoformat(),
    }
    exec_col.update_one(
        {"execution_id": exec_doc["execution_id"]},
        {
            "$push": {"change_requests": cr_item},
            "$set": {"last_activity_at": now, "updated_at": now},
        },
    )
    other_id = str(exec_doc["freelancer_id"] if actor.id == str(exec_doc["client_id"]) else exec_doc["client_id"])
    if other_id:
        create_notification(
            recipient_id=other_id,
            notification_type="PROJECT_CHANGE_REQUESTED",
            title=f"Change request: {payload.title}",
            message=f"{actor.full_name} proposed a {payload.change_type.lower()} change request.",
            related_session_id=str(exec_doc["session_id"]),
            link=f"/dashboard/project-progress/{exec_doc['session_id']}?tab=agreement",
        )
    return cr_item


async def start_working_on_assigned_project(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ProjectExecutionSummary:
    """Activate an assigned project into Project Progress and activate its timeline & Phase 1."""
    session_doc = require_project_document(session_id, actor, access="read")

    sid = str(session_doc["_id"])
    assigned_ids = [str(x) for x in (session_doc.get("assigned_freelancer_ids") or []) if x]
    if actor.role == "FREELANCER" and actor.id not in assigned_ids:
        raise ForbiddenError("Only the assigned freelancer can start working on this project.")
    if actor.role not in {"FREELANCER", "ADMIN"}:
        raise ForbiddenError("Only the assigned freelancer can start working on this project.")

    exec_col = project_execution_records_collection()
    plans_col = implementation_plans_collection()
    agreements_col = project_agreements_collection()
    feas_col = feasibility_reports_collection()
    if exec_col is None or plans_col is None:
        raise DatabaseError("Project execution storage is unavailable")

    # 1. If an EXECUTED agreement exists, use the canonical agreement activation path
    if agreements_col is not None:
        executed_agr = agreements_col.find_one({"session_id": sid, "workflow_state": "EXECUTED"})
        if executed_agr is not None:
            return await activate_executed_agreement_resilient(executed_agr, session_doc, actor)

    # 2. Already active in Project Progress with a valid plan -> ensure operation is recorded and return existing summary
    existing_exec = exec_col.find_one({"session_id": sid})
    now = _now()
    latest_plans = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
    plan_doc = latest_plans[0] if latest_plans else None
    if existing_exec is not None and plan_doc is not None and len(plan_doc.get("phases") or []) >= 1:
        _record_completed_operation(
            sid=sid,
            agreement_id=existing_exec.get("agreement_id"),
            agreement_version=existing_exec.get("agreement_version"),
            plan_id=plan_doc.get("plan_id"),
            plan_version=plan_doc.get("version"),
            actor_id=actor.id,
            now=now,
        )
        return _build_summary(existing_exec, actor)

    if plan_doc is not None and plan_doc.get("phases"):
        if plan_doc.get("status") != "approved":
            raise ConflictError("The client must approve the timeline before project work can start.")
        phases = plan_doc["phases"]
        if all((phase.get("status") or "UPCOMING") == "UPCOMING" and not phase.get("completed_at") for phase in phases):
            started_phases = [{**phases[0], "status": "IN_PROGRESS", "updated_at": now}, *phases[1:]]
            plans_col.update_one(
                {"_id": plan_doc["_id"], "status": "approved", "phases": phases},
                {"$set": {"phases": started_phases, "updated_at": now}},
            )
    else:
        try:
            session = session_response_from_document(session_doc)
            material = _current_material(session)
        except Exception:
            logger.warning("Using safe session fallback for Start Working timeline session_id=%s", sid)
            raw_reqs = [
                r for r in (session_doc.get("requirements") or [])
                if isinstance(r, dict) and r.get("status") == "confirmed"
            ]
            material = {
                "requirements_contract_version": "1.0",
                "session_revision": int(session_doc.get("revision") or 0),
                "confirmed_requirements": raw_reqs,
                "source_brief_version": None,
                "source_feasibility_report_id": None,
                "source_fingerprint": f"session-{sid}-r{int(session_doc.get('revision') or 0)}",
                "provisional_reasons": [],
            }
        confirmed = material.get("confirmed_requirements") or []
        req_ids = [str(item["id"]) for item in confirmed if isinstance(item, dict) and item.get("id")][:6] or ["REQ-001"]

        feas_milestones = []
        total_days = None
        if feas_col is not None:
            feas_rows = list(feas_col.find({"session_id": sid}).sort([("report_version", -1)]).limit(1))
            if feas_rows:
                tp = feas_rows[0].get("timeline_plan") or {}
                feas_milestones = [m for m in (tp.get("milestones") or []) if isinstance(m, dict)]
                weeks_max = tp.get("total_weeks_max") or tp.get("total_weeks_min")
                if weeks_max:
                    try:
                        total_days = max(int(float(weeks_max)) * 7, 7)
                    except (TypeError, ValueError):
                        total_days = None

        raw_phases = []
        if len(feas_milestones) >= 2:
            for idx, ms in enumerate(feas_milestones[:8], start=1):
                pid = f"PHASE-{idx:02d}"
                name = str(ms.get("name") or f"Phase {idx}").strip()[:120]
                desc = str(ms.get("description") or f"Execute {name} deliverables.").strip()
                delivs = [str(d).strip() for d in (ms.get("deliverables") or []) if str(d).strip()] or [f"{name} deliverables"]
                raw_phases.append(
                    {
                        "id": pid,
                        "order": idx,
                        "name": name,
                        "objective": desc if len(desc) >= 10 else f"Complete {name} according to approved scope.",
                        "tasks": [f"Implement and verify {name}"],
                        "deliverables": delivs,
                        "acceptance_criteria": [f"Client reviews and approves {name} deliverables"],
                        "depends_on": [f"PHASE-{idx - 1:02d}"] if idx > 1 else [],
                        "related_requirement_ids": req_ids,
                    }
                )
        else:
            for idx, (name, obj) in enumerate(
                [
                    ("Scope Setup & Architecture", "Establish technical setup, data models, and core architecture."),
                    ("Core Implementation", "Build primary project features and workflows."),
                    ("Testing & Final Handover", "Complete QA verification and deliver final assets."),
                ],
                start=1,
            ):
                raw_phases.append(
                    {
                        "id": f"PHASE-{idx:02d}",
                        "order": idx,
                        "name": name,
                        "objective": obj,
                        "tasks": [f"Execute {name.lower()} work items"],
                        "deliverables": [f"{name} deliverable package"],
                        "acceptance_criteria": [f"Client signs off on {name.lower()}"],
                        "depends_on": [f"PHASE-{idx - 1:02d}"] if idx > 1 else [],
                        "related_requirement_ids": req_ids,
                    }
                )

        enriched_phases, schedule_meta = _enrich_phase_schedule(
            raw_phases,
            total_days=total_days,
            start_date_obj=now.date(),
            target_end_obj=None,
            now=now,
        )
        next_ver = (int(plan_doc.get("version") or 0) + 1) if plan_doc else 1
        plan_doc = {
            "_id": str(uuid4()),
            "plan_id": str(uuid4()),
            "session_id": sid,
            "version": next_ver,
            "status": "approved",
            "summary": f"Execution timeline activated when {actor.full_name} started working on the project.",
            "phases": enriched_phases,
            "scope_change_requests": [],
            "requirements_contract_version": str(material["requirements_contract_version"]),
            "source_session_revision": int(material["session_revision"]),
            "source_brief_version": material["source_brief_version"],
            "source_feasibility_report_id": material["source_feasibility_report_id"],
            "source_fingerprint": material["source_fingerprint"],
            "provisional": bool(material["provisional_reasons"]),
            "provisional_reasons": list(material["provisional_reasons"]),
            "review_message": None,
            "revision_feedback": None,
            "freelancer_approved_by": actor.id,
            "freelancer_approved_at": now,
            "freelancer_approval_note": "Activated on Start Working",
            "client_approved_by": None,
            "client_approved_at": now,
            "client_approval_note": None,
            "auto_generated_from_agreement": False,
            **schedule_meta,
            "created_at": now,
            "updated_at": now,
        }
        try:
            plans_col.insert_one(plan_doc)
        except DuplicateKeyError:
            latest_plans = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
            plan_doc = latest_plans[0] if latest_plans else plan_doc

    # 4. Create project_execution_records entry if not already present (preserving retry idempotency)
    if existing_exec is not None:
        op_id = _record_completed_operation(
            sid=sid,
            agreement_id=existing_exec.get("agreement_id"),
            agreement_version=existing_exec.get("agreement_version"),
            plan_id=plan_doc.get("plan_id"),
            plan_version=plan_doc.get("version"),
            actor_id=actor.id,
            now=now,
        )
        return _build_summary(existing_exec, actor)

    execution_id = f"EXE-{uuid4().hex[:10].upper()}"
    client_id = str(session_doc.get("owner_id") or "")
    freelancer_id = actor.id if actor.role == "FREELANCER" else (assigned_ids[0] if assigned_ids else "")
    project_title = str(session_doc.get("original_request") or "BriefReady Project").strip()[:160]

    exec_doc = {
        "_id": execution_id,
        "execution_id": execution_id,
        "session_id": sid,
        "agreement_id": f"ASSIGNED-{sid[:8].upper()}",
        "agreement_reference": None,
        "agreement_version": 1,
        "project_title": project_title,
        "client_id": client_id,
        "freelancer_id": freelancer_id,
        "status": "IN_PROGRESS",
        "planned_start_date": plan_doc.get("planned_start_date"),
        "planned_completion_date": plan_doc.get("planned_completion_date"),
        "total_agreed_amount": 0.0,
        "currency": "INR",
        "total_progress": 0,
        "change_requests": [],
        "activated_at": now,
        "completed_at": None,
        "last_activity_at": now,
        "updated_at": now,
    }
    try:
        exec_col.insert_one(exec_doc)
    except DuplicateKeyError:
        existing_exec = exec_col.find_one({"session_id": sid})
        if existing_exec is not None:
            return _build_summary(existing_exec, actor)

    if client_id:
        try:
            create_notification(
                recipient_id=client_id,
                notification_type="PROJECT_PHASE_STARTED",
                title=f"{actor.full_name} started working on your project",
                message="The project has moved to Project Progress and Phase 1 is now active.",
                related_session_id=sid,
                link=f"/dashboard/project-progress/{sid}?tab=timeline",
            )
        except Exception:
            logger.warning("Failed to send Start Working notification for session_id=%s", sid)

    op_id = _record_completed_operation(
        sid=sid,
        agreement_id=exec_doc.get("agreement_id"),
        agreement_version=exec_doc.get("agreement_version"),
        plan_id=plan_doc.get("plan_id"),
        plan_version=plan_doc.get("version"),
        actor_id=actor.id,
        now=now,
    )

    logger.info(
        "project_execution stage=start_working status=COMPLETED session_id=%s execution_id=%s operation_id=%s actor_id=%s request_id=%s",
        sid,
        exec_doc["execution_id"],
        op_id,
        actor.id,
        current_request_id(),
    )
    return _build_summary(exec_doc, actor)


def get_project_activation_status(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ProjectActivationStatusResponse:
    """Return durable execution + timeline generation operation status for safe UI recovery."""
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])

    exec_col = project_execution_records_collection()
    plans_col = implementation_plans_collection()
    agreements_col = project_agreements_collection()
    ops_col = project_execution_operations_collection()

    exec_doc = exec_col.find_one({"session_id": sid}) if exec_col is not None else None
    plan_doc = None
    if plans_col is not None:
        rows = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
        plan_doc = rows[0] if rows else None

    executed_agr = (
        agreements_col.find_one({"session_id": sid, "workflow_state": "EXECUTED"})
        if agreements_col is not None
        else None
    )
    op_doc = ops_col.find_one({"session_id": sid}) if ops_col is not None else None

    now = _now()
    timeline_status = "NOT_STARTED"
    if op_doc is not None:
        raw_op = str(op_doc.get("status") or "NOT_STARTED")
        if raw_op in {"QUEUED", "PROCESSING"}:
            if plan_doc is not None and len(plan_doc.get("phases") or []) >= 1:
                timeline_status = "COMPLETED"
                recovered_fields = {
                    "status": "COMPLETED",
                    "plan_id": plan_doc.get("plan_id"),
                    "safe_error": None,
                    "error_code": None,
                    "completed_at": now,
                    "updated_at": now,
                }
                op_doc.update(recovered_fields)
                if ops_col is not None:
                    ops_col.update_one({"session_id": sid}, {"$set": recovered_fields})
            else:
                updated_at = op_doc.get("updated_at") or op_doc.get("started_at") or now
                if isinstance(updated_at, datetime) and updated_at.tzinfo is None:
                    updated_at = updated_at.replace(tzinfo=timezone.utc)
                if isinstance(updated_at, datetime) and (now - updated_at).total_seconds() > 90:
                    timeline_status = "FAILED"
                    timeout_fields = {
                        "status": "FAILED",
                        "safe_error": "Timeline generation exceeded time limit before completing. Retry safely.",
                        "error_code": "TIMELINE_TIMEOUT",
                        "updated_at": now,
                    }
                    op_doc.update(timeout_fields)
                    if ops_col is not None:
                        ops_col.update_one({"session_id": sid}, {"$set": timeout_fields})
                else:
                    timeline_status = raw_op
        else:
            timeline_status = raw_op
    elif plan_doc is not None and len(plan_doc.get("phases") or []) >= 1:
        timeline_status = "COMPLETED"

    phases = list((plan_doc or {}).get("phases") or [])
    if exec_doc is not None and exec_doc.get("status") == "COMPLETED":
        exec_lifecycle = "COMPLETED"
    elif phases and any(p.get("status") in {"IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "REVISION_REQUIRED"} for p in phases):
        exec_lifecycle = "IN_PROGRESS"
    elif plan_doc is not None and plan_doc.get("status") == "approved":
        exec_lifecycle = "PLAN_APPROVED"
    elif plan_doc is not None and plan_doc.get("status") in {"freelancer_review", "client_review"}:
        exec_lifecycle = "TIMELINE_READY_FOR_REVIEW"
    elif timeline_status in {"QUEUED", "PROCESSING"}:
        exec_lifecycle = "TIMELINE_GENERATION"
    elif exec_doc is not None:
        exec_lifecycle = "PROJECT_ACTIVE"
    elif executed_agr is not None:
        exec_lifecycle = "AGREEMENT_EXECUTED"
    else:
        exec_lifecycle = "NOT_STARTED"

    return ProjectActivationStatusResponse(
        operation_id=op_doc.get("operation_id") if op_doc else None,
        session_id=sid,
        project_activated=exec_doc is not None,
        execution_id=exec_doc.get("execution_id") if exec_doc else None,
        execution_status=exec_lifecycle,
        timeline_operation_status=timeline_status,  # type: ignore[arg-type]
        plan_id=plan_doc.get("plan_id") if plan_doc else (op_doc.get("plan_id") if op_doc else None),
        plan_version=int(plan_doc["version"]) if plan_doc and plan_doc.get("version") else None,
        plan_status=plan_doc.get("status") if plan_doc else None,
        agreement_id=(
            str(executed_agr["_id"])
            if executed_agr
            else (exec_doc.get("agreement_id") if exec_doc else None)
        ),
        agreement_reference=(
            executed_agr.get("agreement_reference")
            if executed_agr
            else (exec_doc.get("agreement_reference") if exec_doc else None)
        ),
        agreement_version=(
            int(executed_agr.get("version") or 1)
            if executed_agr
            else (int(exec_doc["agreement_version"]) if exec_doc and exec_doc.get("agreement_version") else None)
        ),
        attempt_count=int(op_doc.get("attempt_count") or 0) if op_doc else (1 if plan_doc else 0),
        safe_error=op_doc.get("safe_error") if op_doc and timeline_status == "FAILED" else None,
        error_code=op_doc.get("error_code") if op_doc and timeline_status == "FAILED" else None,
        request_id=op_doc.get("request_id") if op_doc else None,
        started_at=op_doc.get("started_at") if op_doc else None,
        updated_at=op_doc.get("updated_at") if op_doc else (exec_doc.get("updated_at") if exec_doc else None),
        completed_at=op_doc.get("completed_at") if op_doc else None,
    )


async def retry_timeline_generation(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ProjectActivationStatusResponse:
    """Safely retry or resume timeline generation (assigned freelancer or admin only)."""
    started = perf_counter()
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    assigned_ids = [str(x) for x in (session_doc.get("assigned_freelancer_ids") or []) if x]
    if actor.role != "ADMIN" and (actor.role != "FREELANCER" or actor.id not in assigned_ids):
        raise ForbiddenError("Only the assigned freelancer can generate or retry the project timeline.")

    plans_col = implementation_plans_collection()
    if plans_col is not None:
        existing_plans = list(plans_col.find({"session_id": sid}).sort([("version", -1)]).limit(1))
        if existing_plans and existing_plans[0].get("phases"):
            snapshot = get_project_activation_status(session_id, actor)
            if existing_plans[0].get("status") != "approved" or (
                snapshot.project_activated and snapshot.timeline_operation_status == "COMPLETED"
            ):
                logger.info(
                    "project_execution stage=retry_timeline status=REUSED_EXISTING session_id=%s request_id=%s duration_ms=%.2f",
                    sid,
                    current_request_id(),
                    (perf_counter() - started) * 1000.0,
                )
                return snapshot

    await start_working_on_assigned_project(session_id, actor)
    return get_project_activation_status(session_id, actor)
