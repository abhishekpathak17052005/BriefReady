"""Phase 2 & 3: Milestone Execution Lifecycle, Submissions, Change Requests & Dispute Management."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from pymongo import ReturnDocument

from app.database.mongodb import (
    milestone_change_requests_collection,
    milestone_disputes_collection,
    milestone_submissions_collection,
    project_execution_records_collection,
    project_milestones_collection,
    project_payment_obligations_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.milestone_schema import (
    AddDisputeEvidencePayload,
    ApproveMilestonePayload,
    CreateMilestoneChangeRequestPayload,
    CreateMilestoneDisputePayload,
    MilestoneChangeRequestDecisionPayload,
    MilestoneChangeRequestResponse,
    MilestoneDisputeResponse,
    MilestoneExecutionItem,
    MilestonePaymentState,
    MilestoneSubmissionResponse,
    RequestMilestoneRevisionPayload,
    ResolveDisputePayload,
    SubmitMilestoneWorkPayload,
)
from app.security.resource_access import SessionIdentifier, require_project_document
from app.services.notification_service import create_notification
from app.utils.exceptions import ConflictError, DatabaseError, ForbiddenError, InvalidInputError, NotFoundError


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _user_name(user_id: str) -> str | None:
    users = users_collection()
    if users is None or not user_id:
        return None
    u = users.find_one({"_id": user_id}, {"full_name": 1})
    return str(u.get("full_name")) if u and u.get("full_name") else None


def _map_payment_state(obl: dict[str, Any] | None, ms_doc: dict[str, Any]) -> MilestonePaymentState:
    if ms_doc.get("lifecycle_status") == "DISPUTED" or ms_doc.get("status") == "DISPUTED":
        return "DISPUTED"
    if obl is None:
        return "NOT_DUE"
    status = str(obl.get("status") or "NOT_DUE")
    trf_status = str(obl.get("transfer_status") or "NOT_ELIGIBLE")
    if status == "PAID":
        if trf_status == "TRANSFERRED":
            return "RELEASED"
        if trf_status in {"PENDING", "PROCESSING"}:
            return "RELEASE_PENDING"
        return "FUNDED"
    if status in {"DUE", "CHECKOUT_CREATED"}:
        return "PAYMENT_PENDING"
    if status == "PROCESSING":
        return "PAYMENT_PROCESSING"
    if status in {"REFUNDED", "PARTIALLY_REFUNDED"}:
        return "REFUNDED"
    if status == "FAILED":
        return "FAILED"
    return "NOT_DUE"


def _load_milestone_by_id(milestone_id: str, actor: AuthUser) -> tuple[dict[str, Any], dict[str, Any]]:
    ms_col = project_milestones_collection()
    exec_col = project_execution_records_collection()
    if ms_col is None or exec_col is None:
        raise DatabaseError("Milestone storage is unavailable")
    ms = ms_col.find_one({"milestone_id": milestone_id})
    if ms is None:
        raise NotFoundError("Milestone was not found")
    exec_doc = exec_col.find_one({"session_id": str(ms["session_id"])})
    if exec_doc is None:
        raise NotFoundError("Project execution record was not found")
    if actor.role != "ADMIN" and actor.id not in {str(exec_doc["client_id"]), str(exec_doc["freelancer_id"])}:
        raise ForbiddenError("You do not have access to this milestone.")
    return ms, exec_doc


def _to_execution_item(
    ms: dict[str, Any],
    obl: dict[str, Any] | None,
    submissions: list[dict[str, Any]],
) -> MilestoneExecutionItem:
    lifecycle = ms.get("lifecycle_status")
    if not lifecycle:
        seq = int(ms.get("order") or ms.get("sequence") or 1)
        lifecycle = "READY_TO_START" if seq == 1 else "UPCOMING"
    amt_raw = ms.get("agreed_amount") if ms.get("agreed_amount") is not None else ms.get("amount", 0)
    return MilestoneExecutionItem(
        milestone_id=str(ms["milestone_id"]),
        session_id=str(ms["session_id"]),
        execution_id=ms.get("execution_id"),
        agreement_id=ms.get("agreement_id"),
        accepted_proposal_id=ms.get("accepted_proposal_id"),
        sequence=int(ms.get("order") or ms.get("sequence") or 1),
        title=str(ms.get("title") or ""),
        description=str(ms.get("description") or ""),
        deliverables=list(ms.get("deliverables") or ([ms["description"]] if ms.get("description") else [])),
        acceptance_criteria=list(ms.get("acceptance_criteria") or []),
        amount=f"{float(amt_raw):.2f}",
        currency=str(ms.get("currency") or "INR"),
        percentage=str(ms.get("percentage") or "0.00"),
        start_date=ms.get("start_date"),
        due_date=ms.get("due_date"),
        dependencies=list(ms.get("dependencies") or []),
        revision_allowance=int(ms.get("revision_allowance") if ms.get("revision_allowance") is not None else 2),
        revision_count=int(ms.get("revision_count") or 0),
        status=lifecycle,
        payment_status=_map_payment_state(obl, ms),
        progress_percentage=int(ms.get("progress_percentage") or (100 if lifecycle in {"APPROVED", "COMPLETED"} else 0)),
        progress_notes=ms.get("progress_notes"),
        submissions=[
            MilestoneSubmissionResponse(
                submission_id=str(s["submission_id"]),
                milestone_id=str(s["milestone_id"]),
                session_id=str(s["session_id"]),
                submitted_by=str(s["submitted_by"]),
                submitted_by_name=s.get("submitted_by_name") or _user_name(str(s["submitted_by"])),
                description=str(s["description"]),
                files=list(s.get("files") or []),
                links=list(s.get("links") or []),
                notes=s.get("notes"),
                version=int(s["version"]),
                review_status=s.get("review_status") or "PENDING_REVIEW",
                review_comments=s.get("review_comments"),
                submitted_at=s["submitted_at"],
                reviewed_at=s.get("reviewed_at"),
            )
            for s in submissions
        ],
        created_at=ms.get("created_at"),
        updated_at=ms.get("updated_at"),
    )


def list_session_milestones(session_id: SessionIdentifier, actor: AuthUser) -> list[MilestoneExecutionItem]:
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()
    sub_col = milestone_submissions_collection()
    if ms_col is None:
        return []

    rows = list(ms_col.find({"session_id": sid}).sort("order", 1))
    obls = list(obl_col.find({"session_id": sid})) if obl_col is not None else []
    obl_by_ms = {str(o["milestone_id"]): o for o in obls}
    subs = list(sub_col.find({"session_id": sid}).sort("version", -1)) if sub_col is not None else []
    subs_by_ms: dict[str, list[dict[str, Any]]] = {}
    for s in subs:
        subs_by_ms.setdefault(str(s["milestone_id"]), []).append(s)

    return [_to_execution_item(m, obl_by_ms.get(str(m["milestone_id"])), subs_by_ms.get(str(m["milestone_id"]), [])) for m in rows]


def get_session_milestone(session_id: SessionIdentifier, milestone_id: str, actor: AuthUser) -> MilestoneExecutionItem:
    items = list_session_milestones(session_id, actor)
    found = next((m for m in items if m.milestone_id == milestone_id), None)
    if found is None:
        raise NotFoundError("Milestone was not found")
    return found


def _dependencies_satisfied(all_ms: list[dict[str, Any]], target: dict[str, Any]) -> bool:
    deps = list(target.get("dependencies") or [])
    if deps:
        by_id = {str(m["milestone_id"]): m for m in all_ms}
        return all((by_id.get(dep) or {}).get("lifecycle_status") in {"APPROVED", "COMPLETED"} for dep in deps)
    target_seq = int(target.get("order") or target.get("sequence") or 1)
    earlier = [m for m in all_ms if int(m.get("order") or m.get("sequence") or 1) < target_seq]
    return all(m.get("lifecycle_status") in {"APPROVED", "COMPLETED"} for m in earlier)


def start_milestone(session_id: SessionIdentifier, milestone_id: str, actor: AuthUser) -> MilestoneExecutionItem:
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    exec_col = project_execution_records_collection()
    ms_col = project_milestones_collection()
    if exec_col is None or ms_col is None:
        raise DatabaseError("Milestone storage is unavailable")

    exec_doc = exec_col.find_one({"session_id": sid})
    if exec_doc is None:
        raise ConflictError("Execution milestones are initialized only after agreement execution.")
    if actor.role != "FREELANCER" or str(exec_doc["freelancer_id"]) != actor.id:
        raise ForbiddenError("Only the assigned freelancer can start a milestone.")

    all_ms = list(ms_col.find({"session_id": sid}).sort("order", 1))
    ms = next((m for m in all_ms if str(m["milestone_id"]) == milestone_id), None)
    if ms is None:
        raise NotFoundError("Milestone was not found")

    cur_status = ms.get("lifecycle_status") or ("READY_TO_START" if int(ms.get("order") or 1) == 1 else "UPCOMING")
    if cur_status not in {"UPCOMING", "READY_TO_START", "REVISION_REQUESTED"}:
        raise ConflictError(f"Milestone is currently {cur_status} and cannot be started.")
    if not _dependencies_satisfied(all_ms, ms):
        raise ConflictError("Complete prerequisite milestones before starting this milestone.")

    now = _now()
    ms_col.update_one(
        {"_id": ms["_id"]},
        {"$set": {"lifecycle_status": "IN_PROGRESS", "progress_percentage": 15, "updated_at": now}},
    )
    return get_session_milestone(session_id, milestone_id, actor)


def submit_milestone_work(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: SubmitMilestoneWorkPayload,
    actor: AuthUser,
) -> MilestoneExecutionItem:
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    exec_col = project_execution_records_collection()
    ms_col = project_milestones_collection()
    sub_col = milestone_submissions_collection()
    if exec_col is None or ms_col is None or sub_col is None:
        raise DatabaseError("Milestone submission storage is unavailable")

    exec_doc = exec_col.find_one({"session_id": sid})
    if exec_doc is None:
        raise ConflictError("Execution milestones are initialized only after agreement execution.")
    if actor.role != "FREELANCER" or str(exec_doc["freelancer_id"]) != actor.id:
        raise ForbiddenError("Only the assigned freelancer can submit milestone deliverables.")

    all_ms = list(ms_col.find({"session_id": sid}).sort("order", 1))
    ms = next((m for m in all_ms if str(m["milestone_id"]) == milestone_id), None)
    if ms is None:
        raise NotFoundError("Milestone was not found")
    cur_status = ms.get("lifecycle_status") or ("READY_TO_START" if int(ms.get("order") or 1) == 1 else "UPCOMING")
    if cur_status not in {"IN_PROGRESS", "READY_TO_START", "REVISION_REQUESTED"}:
        raise ConflictError(f"Milestone is {cur_status} and cannot accept submissions.")
    if not _dependencies_satisfied(all_ms, ms):
        raise ConflictError("Complete prerequisite milestones before submitting this milestone.")

    prior = list(sub_col.find({"milestone_id": milestone_id, "session_id": sid}).sort("version", -1))
    next_ver = (int(prior[0]["version"]) + 1) if prior else 1
    now = _now()
    sub_id = f"MSUB-{uuid4().hex[:10].upper()}"
    sub_col.insert_one(
        {
            "_id": sub_id,
            "submission_id": sub_id,
            "milestone_id": milestone_id,
            "session_id": sid,
            "submitted_by": actor.id,
            "submitted_by_name": actor.full_name,
            "description": payload.description,
            "files": [f.model_dump() for f in payload.files],
            "links": list(payload.links),
            "notes": payload.notes,
            "version": next_ver,
            "review_status": "PENDING_REVIEW",
            "review_comments": None,
            "submitted_at": now,
            "reviewed_at": None,
        }
    )
    ms_col.update_one(
        {"_id": ms["_id"]},
        {"$set": {"lifecycle_status": "SUBMITTED", "progress_percentage": 90, "updated_at": now}},
    )
    create_notification(
        recipient_id=str(exec_doc["client_id"]),
        notification_type="PROJECT_DELIVERABLE_SUBMITTED",
        title=f"Milestone submitted: {ms['title']}",
        message=f"Deliverable submission v{next_ver} is ready for your review.",
        related_session_id=sid,
        link=f"/dashboard/clarification-sessions/{sid}/milestones",
    )
    return get_session_milestone(session_id, milestone_id, actor)


def approve_milestone_work(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: ApproveMilestonePayload,
    actor: AuthUser,
) -> MilestoneExecutionItem:
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    exec_col = project_execution_records_collection()
    ms_col = project_milestones_collection()
    sub_col = milestone_submissions_collection()
    obl_col = project_payment_obligations_collection()
    if exec_col is None or ms_col is None:
        raise DatabaseError("Milestone storage is unavailable")

    exec_doc = exec_col.find_one({"session_id": sid})
    if exec_doc is None:
        raise NotFoundError("Execution record was not found")
    if actor.role not in {"CLIENT", "ADMIN"} or (actor.role == "CLIENT" and str(exec_doc["client_id"]) != actor.id):
        raise ForbiddenError("Only the project client can approve submitted milestones.")

    all_ms = list(ms_col.find({"session_id": sid}).sort("order", 1))
    ms = next((m for m in all_ms if str(m["milestone_id"]) == milestone_id), None)
    if ms is None:
        raise NotFoundError("Milestone was not found")
    if ms.get("lifecycle_status") not in {"SUBMITTED", "UNDER_REVIEW"}:
        raise ConflictError("Only submitted milestones can be approved.")

    now = _now()
    ms_col.update_one(
        {"_id": ms["_id"]},
        {"$set": {"lifecycle_status": "COMPLETED", "progress_percentage": 100, "updated_at": now}},
    )
    if sub_col is not None:
        latest_subs = list(sub_col.find({"milestone_id": milestone_id, "session_id": sid}).sort("version", -1).limit(1))
        if latest_subs:
            sub_col.update_one(
                {"_id": latest_subs[0]["_id"]},
                {"$set": {"review_status": "APPROVED", "review_comments": payload.comment, "reviewed_at": now}},
            )

    # Unlock next dependent milestone
    updated_ms_list = list(ms_col.find({"session_id": sid}).sort("order", 1))
    for candidate in updated_ms_list:
        if candidate.get("lifecycle_status") in {None, "UPCOMING"} and _dependencies_satisfied(updated_ms_list, candidate):
            ms_col.update_one(
                {"_id": candidate["_id"]},
                {"$set": {"lifecycle_status": "READY_TO_START", "updated_at": now}},
            )

    # Mark linked payment obligation DUE if NOT_DUE
    if obl_col is not None and ms.get("payment_obligation_id"):
        obl_col.update_one(
            {"payment_obligation_id": ms["payment_obligation_id"], "status": "NOT_DUE"},
            {"$set": {"status": "DUE", "due_at": now, "updated_at": now}},
        )

    create_notification(
        recipient_id=str(exec_doc["freelancer_id"]),
        notification_type="PROJECT_PHASE_APPROVED",
        title=f"Milestone approved: {ms['title']}",
        message=payload.comment or f"Client approved deliverables for {ms['title']}.",
        related_session_id=sid,
        link=f"/dashboard/clarification-sessions/{sid}/milestones",
    )
    return get_session_milestone(session_id, milestone_id, actor)


def request_milestone_revision(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: RequestMilestoneRevisionPayload,
    actor: AuthUser,
) -> MilestoneExecutionItem:
    session_doc = require_project_document(session_id, actor, access="read")
    sid = str(session_doc["_id"])
    exec_col = project_execution_records_collection()
    ms_col = project_milestones_collection()
    sub_col = milestone_submissions_collection()
    if exec_col is None or ms_col is None:
        raise DatabaseError("Milestone storage is unavailable")

    exec_doc = exec_col.find_one({"session_id": sid})
    if exec_doc is None:
        raise NotFoundError("Execution record was not found")
    if actor.role not in {"CLIENT", "ADMIN"} or (actor.role == "CLIENT" and str(exec_doc["client_id"]) != actor.id):
        raise ForbiddenError("Only the project client can request revisions.")

    ms = ms_col.find_one({"session_id": sid, "milestone_id": milestone_id})
    if ms is None:
        raise NotFoundError("Milestone was not found")
    if ms.get("lifecycle_status") not in {"SUBMITTED", "UNDER_REVIEW"}:
        raise ConflictError("Revisions can only be requested on submitted milestones.")

    allowance = int(ms.get("revision_allowance") if ms.get("revision_allowance") is not None else 2)
    rev_count = int(ms.get("revision_count") or 0)
    if rev_count >= allowance:
        raise ConflictError(
            f"Revision allowance ({allowance}) reached for this milestone. Open a change request or dispute instead."
        )

    now = _now()
    ms_col.update_one(
        {"_id": ms["_id"]},
        {
            "$set": {"lifecycle_status": "REVISION_REQUESTED", "progress_percentage": 60, "updated_at": now},
            "$inc": {"revision_count": 1},
        },
    )
    if sub_col is not None:
        latest_subs = list(sub_col.find({"milestone_id": milestone_id, "session_id": sid}).sort("version", -1).limit(1))
        if latest_subs:
            sub_col.update_one(
                {"_id": latest_subs[0]["_id"]},
                {"$set": {"review_status": "REVISION_REQUESTED", "review_comments": payload.reason, "reviewed_at": now}},
            )

    create_notification(
        recipient_id=str(exec_doc["freelancer_id"]),
        notification_type="PROJECT_PHASE_REVISION_REQUESTED",
        title=f"Revision requested: {ms['title']}",
        message=payload.reason,
        related_session_id=sid,
        link=f"/dashboard/clarification-sessions/{sid}/milestones",
    )
    return get_session_milestone(session_id, milestone_id, actor)


# ---------------------------------------------------------------------------
# Change Requests
# ---------------------------------------------------------------------------


def _cr_to_response(doc: dict[str, Any]) -> MilestoneChangeRequestResponse:
    return MilestoneChangeRequestResponse(
        change_request_id=str(doc["change_request_id"]),
        milestone_id=str(doc["milestone_id"]),
        session_id=str(doc["session_id"]),
        requested_by=str(doc["requested_by"]),
        requested_by_role=str(doc["requested_by_role"]),
        proposed_changes=dict(doc.get("proposed_changes") or {}),
        reason=str(doc["reason"]),
        status=doc.get("status") or "PENDING",
        reviewed_by=doc.get("reviewed_by"),
        review_comment=doc.get("review_comment"),
        agreement_amendment_id=doc.get("agreement_amendment_id"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def create_milestone_change_request(
    milestone_id: str,
    payload: CreateMilestoneChangeRequestPayload,
    actor: AuthUser,
) -> MilestoneChangeRequestResponse:
    ms, exec_doc = _load_milestone_by_id(milestone_id, actor)
    cr_col = milestone_change_requests_collection()
    if cr_col is None:
        raise DatabaseError("Change request storage is unavailable")

    now = _now()
    cr_id = f"MCR-{uuid4().hex[:10].upper()}"
    doc = {
        "_id": cr_id,
        "change_request_id": cr_id,
        "milestone_id": milestone_id,
        "session_id": str(ms["session_id"]),
        "requested_by": actor.id,
        "requested_by_role": actor.role,
        "proposed_changes": payload.proposed_changes,
        "reason": payload.reason,
        "status": "PENDING",
        "reviewed_by": None,
        "review_comment": None,
        "agreement_amendment_id": None,
        "created_at": now,
        "updated_at": now,
    }
    cr_col.insert_one(doc)
    other_id = str(exec_doc["freelancer_id"] if actor.id == str(exec_doc["client_id"]) else exec_doc["client_id"])
    if other_id:
        create_notification(
            recipient_id=other_id,
            notification_type="PROJECT_CHANGE_REQUESTED",
            title=f"Milestone change request: {ms['title']}",
            message=payload.reason,
            related_session_id=str(ms["session_id"]),
            link=f"/dashboard/clarification-sessions/{ms['session_id']}/milestones",
        )
    return _cr_to_response(doc)


def list_milestone_change_requests(milestone_id: str, actor: AuthUser) -> list[MilestoneChangeRequestResponse]:
    _load_milestone_by_id(milestone_id, actor)
    cr_col = milestone_change_requests_collection()
    if cr_col is None:
        return []
    return [_cr_to_response(r) for r in cr_col.find({"milestone_id": milestone_id}).sort("created_at", -1)]


def decide_milestone_change_request(
    change_request_id: str,
    payload: MilestoneChangeRequestDecisionPayload,
    actor: AuthUser,
) -> MilestoneChangeRequestResponse:
    cr_col = milestone_change_requests_collection()
    ms_col = project_milestones_collection()
    if cr_col is None or ms_col is None:
        raise DatabaseError("Change request storage is unavailable")
    cr = cr_col.find_one({"change_request_id": change_request_id})
    if cr is None:
        raise NotFoundError("Change request was not found")
    ms, _ = _load_milestone_by_id(str(cr["milestone_id"]), actor)
    if str(cr["requested_by"]) == actor.id and actor.role != "ADMIN":
        raise ForbiddenError("You cannot approve or reject your own change request.")
    if cr.get("status") != "PENDING":
        raise ConflictError("Change request has already been decided.")

    now = _now()
    new_status = "APPROVED" if payload.decision == "APPROVE" else "REJECTED"
    updated = cr_col.find_one_and_update(
        {"change_request_id": change_request_id, "status": "PENDING"},
        {
            "$set": {
                "status": new_status,
                "reviewed_by": actor.id,
                "review_comment": payload.comment,
                "updated_at": now,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Change request changed concurrently.")

    if new_status == "APPROVED":
        allowed_fields = {"title", "description", "deliverables", "due_date", "acceptance_criteria"}
        patch_fields = {k: v for k, v in (cr.get("proposed_changes") or {}).items() if k in allowed_fields}
        if patch_fields:
            patch_fields["updated_at"] = now
            ms_col.update_one({"_id": ms["_id"]}, {"$set": patch_fields})

    return _cr_to_response(updated)


# ---------------------------------------------------------------------------
# Dispute Management
# ---------------------------------------------------------------------------


def _dispute_to_response(doc: dict[str, Any]) -> MilestoneDisputeResponse:
    return MilestoneDisputeResponse(
        dispute_id=str(doc["dispute_id"]),
        milestone_id=str(doc["milestone_id"]),
        session_id=str(doc["session_id"]),
        opened_by=str(doc["opened_by"]),
        opened_by_role=str(doc["opened_by_role"]),
        category=str(doc["category"]),
        description=str(doc["description"]),
        evidence_links=list(doc.get("evidence_links") or []),
        agreement_clause=doc.get("agreement_clause"),
        status=doc.get("status") or "OPEN",
        evidence_history=list(doc.get("evidence_history") or []),
        resolution_note=doc.get("resolution_note"),
        resolved_by=doc.get("resolved_by"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def open_milestone_dispute(
    milestone_id: str,
    payload: CreateMilestoneDisputePayload,
    actor: AuthUser,
) -> MilestoneDisputeResponse:
    ms, exec_doc = _load_milestone_by_id(milestone_id, actor)
    disputes = milestone_disputes_collection()
    ms_col = project_milestones_collection()
    obl_col = project_payment_obligations_collection()
    if disputes is None or ms_col is None:
        raise DatabaseError("Dispute storage is unavailable")

    now = _now()
    dispute_id = f"DSP-{uuid4().hex[:10].upper()}"
    doc = {
        "_id": dispute_id,
        "dispute_id": dispute_id,
        "milestone_id": milestone_id,
        "session_id": str(ms["session_id"]),
        "opened_by": actor.id,
        "opened_by_role": actor.role,
        "category": payload.category,
        "description": payload.description,
        "evidence_links": list(payload.evidence_links),
        "agreement_clause": payload.agreement_clause,
        "status": "OPEN",
        "evidence_history": [
            {
                "submitted_by": actor.id,
                "role": actor.role,
                "note": payload.description,
                "links": list(payload.evidence_links),
                "timestamp": now.isoformat(),
            }
        ],
        "resolution_note": None,
        "resolved_by": None,
        "created_at": now,
        "updated_at": now,
    }
    disputes.insert_one(doc)
    ms_col.update_one({"_id": ms["_id"]}, {"$set": {"lifecycle_status": "DISPUTED", "updated_at": now}})
    if obl_col is not None and ms.get("payment_obligation_id"):
        obl_col.update_one(
            {"payment_obligation_id": ms["payment_obligation_id"]},
            {"$set": {"transfer_status": "ON_HOLD", "updated_at": now}},
        )

    other_id = str(exec_doc["freelancer_id"] if actor.id == str(exec_doc["client_id"]) else exec_doc["client_id"])
    if other_id:
        create_notification(
            recipient_id=other_id,
            notification_type="PROJECT_BLOCKED",
            title=f"Dispute opened on {ms['title']}",
            message="A milestone dispute was opened and payment release is held pending human review.",
            related_session_id=str(ms["session_id"]),
            link=f"/dashboard/clarification-sessions/{ms['session_id']}/milestones",
        )
    return _dispute_to_response(doc)


def list_milestone_disputes(milestone_id: str, actor: AuthUser) -> list[MilestoneDisputeResponse]:
    _load_milestone_by_id(milestone_id, actor)
    disputes = milestone_disputes_collection()
    if disputes is None:
        return []
    return [_dispute_to_response(r) for r in disputes.find({"milestone_id": milestone_id}).sort("created_at", -1)]


def add_dispute_evidence(
    dispute_id: str,
    payload: AddDisputeEvidencePayload,
    actor: AuthUser,
) -> MilestoneDisputeResponse:
    disputes = milestone_disputes_collection()
    if disputes is None:
        raise DatabaseError("Dispute storage is unavailable")
    doc = disputes.find_one({"dispute_id": dispute_id})
    if doc is None:
        raise NotFoundError("Dispute was not found")
    _load_milestone_by_id(str(doc["milestone_id"]), actor)
    if doc.get("status") in {"RESOLVED", "CLOSED"}:
        raise ConflictError("Cannot add evidence to a closed dispute.")
    now = _now()
    entry = {
        "submitted_by": actor.id,
        "role": actor.role,
        "note": payload.note,
        "links": list(payload.evidence_links),
        "timestamp": now.isoformat(),
    }
    updated = disputes.find_one_and_update(
        {"dispute_id": dispute_id},
        {"$push": {"evidence_history": entry}, "$set": {"updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    return _dispute_to_response(updated or doc)


def decide_dispute(
    dispute_id: str,
    payload: ResolveDisputePayload,
    actor: AuthUser,
) -> MilestoneDisputeResponse:
    if actor.role != "ADMIN":
        raise ForbiddenError("Human administrator review is required to resolve disputes.")
    disputes = milestone_disputes_collection()
    if disputes is None:
        raise DatabaseError("Dispute storage is unavailable")
    now = _now()
    updated = disputes.find_one_and_update(
        {"dispute_id": dispute_id},
        {
            "$set": {
                "status": payload.status,
                "resolution_note": payload.resolution_note,
                "resolved_by": actor.id,
                "updated_at": now,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise NotFoundError("Dispute was not found")
    return _dispute_to_response(updated)
