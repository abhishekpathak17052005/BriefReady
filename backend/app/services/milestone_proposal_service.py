"""Phase 1: Mutual Milestone Creation, Decimal-Safe Validation & Immutable Negotiation History."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any
from uuid import uuid4

from pymongo import ReturnDocument

from app.database.mongodb import (
    project_assignment_requests_collection,
    project_milestone_proposals_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.milestone_schema import (
    CreateMilestoneProposalPayload,
    MilestoneProposalDecisionPayload,
    MilestoneProposalItem,
    MilestoneProposalResponse,
)
from app.services.notification_service import create_notification
from app.utils.exceptions import ConflictError, DatabaseError, ForbiddenError, InvalidInputError, NotFoundError

TWO_PLACES = Decimal("0.01")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _to_decimal(value: str | int | float, field_name: str) -> Decimal:
    try:
        dec = Decimal(str(value)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise InvalidInputError(f"Invalid monetary value for {field_name}.") from exc
    if not dec.is_finite():
        raise InvalidInputError(f"Invalid monetary value for {field_name}.")
    return dec


def _validate_iso_dates(start_str: str | None, due_str: str | None, title: str) -> tuple[str | None, str | None]:
    s_clean = start_str.strip()[:10] if start_str and start_str.strip() else None
    d_clean = due_str.strip()[:10] if due_str and due_str.strip() else None
    s_date: date | None = None
    d_date: date | None = None
    if s_clean:
        try:
            s_date = date.fromisoformat(s_clean)
        except ValueError as exc:
            raise InvalidInputError(f"Invalid start_date for milestone '{title}'. Use YYYY-MM-DD.") from exc
    if d_clean:
        try:
            d_date = date.fromisoformat(d_clean)
        except ValueError as exc:
            raise InvalidInputError(f"Invalid due_date for milestone '{title}'. Use YYYY-MM-DD.") from exc
    if s_date and d_date and d_date < s_date:
        raise InvalidInputError(f"Milestone '{title}' due_date cannot be earlier than start_date.")
    return s_clean, d_clean


def _load_authorized_request(request_id: str, actor: AuthUser) -> dict[str, Any]:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = requests.find_one({"request_id": request_id})
    if doc is None:
        raise NotFoundError("Project request was not found")
    if actor.role != "ADMIN" and actor.id not in {str(doc["client_id"]), str(doc["freelancer_id"])}:
        raise ForbiddenError("You do not have access to this project request.")
    return doc


def _user_name(user_id: str) -> str | None:
    users = users_collection()
    if users is None or not user_id:
        return None
    u = users.find_one({"_id": user_id}, {"full_name": 1})
    return str(u.get("full_name")) if u and u.get("full_name") else None


def _to_response(doc: dict[str, Any]) -> MilestoneProposalResponse:
    return MilestoneProposalResponse(
        proposal_id=str(doc["proposal_id"]),
        request_id=str(doc["request_id"]),
        session_id=str(doc["session_id"]),
        version=int(doc["version"]),
        submitted_by=str(doc["submitted_by"]),
        submitted_by_name=doc.get("submitted_by_name") or _user_name(str(doc["submitted_by"])),
        submitted_by_role=str(doc.get("submitted_by_role") or "FREELANCER"),
        total_amount=str(doc["total_amount"]),
        currency=str(doc["currency"]),
        milestones=[MilestoneProposalItem.model_validate(m) for m in (doc.get("milestones") or [])],
        terms=doc.get("terms"),
        change_summary=doc.get("change_summary"),
        status=doc["status"],
        decision_by=doc.get("decision_by"),
        decision_comment=doc.get("decision_comment"),
        decided_at=doc.get("decided_at"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


def create_milestone_proposal(
    request_id: str,
    payload: CreateMilestoneProposalPayload,
    actor: AuthUser,
) -> MilestoneProposalResponse:
    req_doc = _load_authorized_request(request_id, actor)
    if req_doc.get("status") in {"REJECTED", "WITHDRAWN", "WITHDRAWN_BY_CLIENT", "FREELANCER_CHANGED", "EXPIRED"}:
        raise ConflictError(f"Cannot propose milestones for a request in {req_doc.get('status')} status.")

    proposals = project_milestone_proposals_collection()
    if proposals is None:
        raise DatabaseError("Milestone proposal storage is unavailable")

    if proposals.find_one({"request_id": request_id, "status": "ACCEPTED"}) is not None:
        raise ConflictError("A milestone proposal has already been accepted for this engagement.")

    total_dec = _to_decimal(payload.total_amount, "total_amount")
    if total_dec <= Decimal("0.00"):
        raise InvalidInputError("Total project amount must be greater than zero.")
    currency = payload.currency.upper().strip()

    milestone_items: list[dict[str, Any]] = []
    running_amount = Decimal("0.00")
    running_pct = Decimal("0.00")
    raw_count = len(payload.milestones)

    for idx, item in enumerate(payload.milestones, start=1):
        amt = _to_decimal(item.amount, f"milestones[{idx}].amount")
        if amt <= Decimal("0.00"):
            raise InvalidInputError(f"Milestone '{item.title}' amount must be greater than zero.")
        s_date, d_date = _validate_iso_dates(item.start_date, item.due_date, item.title)
        running_amount += amt

        if idx == raw_count:
            pct = (Decimal("100.00") - running_pct).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        else:
            pct = ((amt / total_dec) * Decimal("100.00")).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
            running_pct += pct

        ms_id = item.milestone_id.strip() if item.milestone_id and item.milestone_id.strip() else f"MS-{idx:02d}"
        milestone_items.append(
            {
                "milestone_id": ms_id,
                "sequence": item.sequence or idx,
                "title": item.title,
                "description": item.description,
                "deliverables": list(item.deliverables),
                "amount": f"{amt:.2f}",
                "percentage": f"{pct:.2f}",
                "currency": currency,
                "start_date": s_date,
                "due_date": d_date,
                "acceptance_criteria": list(item.acceptance_criteria),
                "dependencies": list(item.dependencies),
                "revision_allowance": item.revision_allowance,
                "notes": item.notes,
            }
        )

    if running_amount != total_dec:
        raise InvalidInputError(
            f"Milestone amounts sum to {currency} {running_amount:.2f}, which must equal the project total {currency} {total_dec:.2f}."
        )

    prior = list(proposals.find({"request_id": request_id}).sort("version", -1))
    next_version = (int(prior[0]["version"]) + 1) if prior else 1
    now = _now()

    if payload.as_draft:
        status = "DRAFT"
    elif prior and any(p.get("status") in {"SUBMITTED", "COUNTER_PROPOSED"} for p in prior):
        status = "COUNTER_PROPOSED"
    else:
        status = "SUBMITTED"

    if not payload.as_draft:
        proposals.update_many(
            {"request_id": request_id, "status": {"$in": ["SUBMITTED", "COUNTER_PROPOSED", "DRAFT"]}},
            {"$set": {"status": "SUPERSEDED", "updated_at": now}},
        )

    proposal_id = f"MPR-{uuid4().hex[:10].upper()}"
    doc = {
        "_id": proposal_id,
        "proposal_id": proposal_id,
        "request_id": request_id,
        "session_id": str(req_doc["session_id"]),
        "version": next_version,
        "submitted_by": actor.id,
        "submitted_by_name": actor.full_name,
        "submitted_by_role": actor.role,
        "total_amount": f"{total_dec:.2f}",
        "currency": currency,
        "milestones": milestone_items,
        "terms": payload.terms,
        "change_summary": payload.change_summary,
        "status": status,
        "decision_by": None,
        "decision_comment": None,
        "decided_at": None,
        "created_at": now,
        "updated_at": now,
    }
    proposals.insert_one(doc)

    other_id = str(req_doc["client_id"] if actor.id == str(req_doc["freelancer_id"]) else req_doc["freelancer_id"])
    if not payload.as_draft and other_id:
        create_notification(
            recipient_id=other_id,
            notification_type="PROJECT_REQUEST_OFFER_RECEIVED",
            title=f"Milestone proposal v{next_version} submitted",
            message=f"{actor.full_name} proposed {len(milestone_items)} milestones totaling {currency} {total_dec:.2f}.",
            related_session_id=str(req_doc["session_id"]),
            link=(
                f"/dashboard/clarification-sessions/{req_doc['session_id']}/proposal/{request_id}?step=negotiation"
                if other_id == str(req_doc["client_id"])
                else f"/dashboard/project-requests/{request_id}"
            ),
        )

    return _to_response(doc)


def list_milestone_proposals(request_id: str, actor: AuthUser) -> list[MilestoneProposalResponse]:
    _load_authorized_request(request_id, actor)
    proposals = project_milestone_proposals_collection()
    if proposals is None:
        return []
    rows = list(proposals.find({"request_id": request_id}).sort("version", -1))
    return [_to_response(r) for r in rows]


def get_milestone_proposal(request_id: str, proposal_id: str, actor: AuthUser) -> MilestoneProposalResponse:
    _load_authorized_request(request_id, actor)
    proposals = project_milestone_proposals_collection()
    if proposals is None:
        raise DatabaseError("Milestone proposal storage is unavailable")
    doc = proposals.find_one({"request_id": request_id, "proposal_id": proposal_id})
    if doc is None:
        raise NotFoundError("Milestone proposal was not found")
    return _to_response(doc)


def decide_milestone_proposal(
    request_id: str,
    proposal_id: str,
    payload: MilestoneProposalDecisionPayload,
    actor: AuthUser,
) -> MilestoneProposalResponse:
    req_doc = _load_authorized_request(request_id, actor)
    proposals = project_milestone_proposals_collection()
    requests = project_assignment_requests_collection()
    if proposals is None or requests is None:
        raise DatabaseError("Milestone proposal storage is unavailable")

    doc = proposals.find_one({"request_id": request_id, "proposal_id": proposal_id})
    if doc is None:
        raise NotFoundError("Milestone proposal was not found")
    if str(doc["submitted_by"]) == actor.id and actor.role != "ADMIN":
        raise ForbiddenError("You cannot decide on your own milestone proposal.")
    if doc["status"] not in {"SUBMITTED", "COUNTER_PROPOSED"}:
        raise ConflictError(f"Milestone proposal v{doc['version']} is {doc['status']} and cannot be decided.")

    now = _now()
    if payload.decision == "ACCEPT":
        if proposals.find_one({"request_id": request_id, "status": "ACCEPTED"}) is not None:
            raise ConflictError("Another milestone proposal version has already been accepted.")
        new_status = "ACCEPTED"
    elif payload.decision == "REJECT":
        new_status = "REJECTED"
    else:
        new_status = "COUNTER_PROPOSED"

    updated = proposals.find_one_and_update(
        {
            "request_id": request_id,
            "proposal_id": proposal_id,
            "status": doc["status"],
        },
        {
            "$set": {
                "status": new_status,
                "decision_by": actor.id,
                "decision_comment": payload.comment,
                "decided_at": now,
                "updated_at": now,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Milestone proposal changed concurrently; reload and retry.")

    if new_status == "ACCEPTED":
        requests.update_one(
            {"request_id": request_id},
            {
                "$set": {
                    "accepted_milestone_proposal_id": proposal_id,
                    "accepted_milestone_proposal_version": int(doc["version"]),
                    "updated_at": now,
                }
            },
        )

    create_notification(
        recipient_id=str(doc["submitted_by"]),
        notification_type="PROJECT_REQUEST_OFFER_ACCEPTED" if new_status == "ACCEPTED" else "PROJECT_REQUEST_OFFER_REJECTED",
        title=f"Milestone proposal v{doc['version']} {new_status.lower()}",
        message=payload.comment or f"{actor.full_name} marked milestone proposal v{doc['version']} as {new_status}.",
        related_session_id=str(req_doc["session_id"]),
        link=f"/dashboard/project-requests/{request_id}",
    )

    return _to_response(updated)
