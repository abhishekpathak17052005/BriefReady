"""Service layer for Client-to-Freelancer Project Requests, Negotiation Offers, and Request Chat."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import logging
from typing import Any
from uuid import UUID, uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.encryption import decrypt_brief_document
from app.database.mongodb import (
    assignment_audit_logs_collection,
    briefs_collection,
    clarification_sessions_collection,
    client_profiles_collection,
    feasibility_reports_collection,
    freelancer_profiles_collection,
    project_agreements_collection,
    project_assignment_requests_collection,
    project_request_messages_collection,
    project_request_offers_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.project_request_schema import (
    ChangeFreelancerPayload,
    ClientProjectRequestListResponse,
    ClientProposalListResponse,
    ClientProposalSummaryItem,
    CreateProjectRequestOfferPayload,
    CreateProjectRequestPayload,
    CreateProposalDraftPayload,
    FreelancerProjectRequestListResponse,
    MAX_COUNTER_OFFERS,
    OfferDecisionPayload,
    ProjectRequestClientPreview,
    ProjectRequestDetailResponse,
    ProjectRequestFeasibilitySnapshot,
    ProjectRequestMessageListResponse,
    ProjectRequestMessageResponse,
    ProjectRequestOfferListResponse,
    ProjectRequestOfferResponse,
    ProjectRequestScopeSnapshot,
    ProjectRequestSummary,
    ProposalDraftPayload,
    ProposalResumeTarget,
    ProposalWorkflowStateResponse,
    RejectProjectRequestPayload,
    SendProjectRequestMessagePayload,
    WithdrawProjectRequestPayload,
    WorkProposalConditions,
    WorkflowStateUpdatePayload,
)
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import (
    render_approval_or_revision_email,
    render_freelancer_invitation_email,
    render_invitation_response_email,
)
from app.security.resource_access import project_session_query
from app.services.feasibility_service import get_clarification_session_feasibility
from app.services.notification_service import create_notification
from app.utils.exceptions import (
    DatabaseError,
    InvalidInputError,
    NotFoundError,
    ConflictError,
)

logger = logging.getLogger("briefready")

ACTIVE_REQUEST_STATUSES = {"PENDING", "NEGOTIATING", "COUNTER_LIMIT_REACHED"}
COUNTER_ELIGIBLE_STATUSES = {"PENDING", "NEGOTIATING"}
TERMINAL_REQUEST_STATUSES = {
    "ACCEPTED",
    "REJECTED",
    "WITHDRAWN",
    "WITHDRAWN_BY_CLIENT",
    "FREELANCER_CHANGED",
    "EXPIRED",
}


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _derive_project_title(project: dict[str, Any], brief: dict[str, Any] | None) -> str:
    if brief and isinstance(brief.get("title"), str) and brief["title"].strip():
        return brief["title"].strip()[:140]
    raw = str(project.get("original_request") or "Untitled Project").strip()
    first_line = raw.splitlines()[0] if raw else "Untitled Project"
    return first_line[:140]


def _short_description(project: dict[str, Any]) -> str:
    raw = str(project.get("original_request") or "").strip()
    if len(raw) <= 240:
        return raw
    return f"{raw[:237].rstrip()}..."


def _extract_scope_snapshot(project: dict[str, Any], brief: dict[str, Any] | None) -> ProjectRequestScopeSnapshot:
    reqs = list(project.get("requirements") or [])
    confirmed = [r for r in reqs if str(r.get("status", "")).lower() == "confirmed"]
    unclear = [r for r in reqs if str(r.get("status", "")).lower() == "unclear"]
    missing = [r for r in reqs if str(r.get("status", "")).lower() == "missing"]

    deliverables: list[str] = []
    acceptance_criteria: list[str] = []
    technical_stack: list[str] = []
    scope_exclusions: list[str] = []
    dependencies: list[str] = []

    if brief:
        for item in brief.get("deliverables") or []:
            if isinstance(item, dict):
                text = str(item.get("title") or item.get("text") or "").strip()
            else:
                text = str(item).strip()
            if text:
                deliverables.append(text)
        for item in brief.get("acceptance_criteria") or []:
            text = str(item).strip()
            if text:
                acceptance_criteria.append(text)
        for item in brief.get("technical_stack") or brief.get("technologies") or []:
            text = str(item).strip()
            if text:
                technical_stack.append(text)
        for item in brief.get("exclusions") or brief.get("out_of_scope") or []:
            text = str(item).strip()
            if text:
                scope_exclusions.append(text)
        for item in brief.get("dependencies") or []:
            text = str(item).strip()
            if text:
                dependencies.append(text)

    return ProjectRequestScopeSnapshot(
        confirmed_requirements=confirmed,
        unclear_requirements=unclear,
        missing_requirements=missing,
        deliverables=deliverables,
        acceptance_criteria=acceptance_criteria,
        technical_stack=technical_stack,
        scope_exclusions=scope_exclusions,
        dependencies=dependencies,
    )


def _extract_feasibility_snapshot(report: Any) -> ProjectRequestFeasibilitySnapshot:
    if hasattr(report, "model_dump"):
        data = report.model_dump(mode="json")
    elif isinstance(report, dict):
        data = dict(report)
    else:
        data = {}

    budget_est = None
    budget_currency = None
    est_duration = None
    est_hours = None
    intel = data.get("project_intelligence") or {}
    if isinstance(intel, dict):
        cost = intel.get("cost_estimate") or {}
        if isinstance(cost, dict):
            min_v = cost.get("min_cost")
            max_v = cost.get("max_cost")
            budget_currency = cost.get("currency") or "INR"
            if min_v is not None and max_v is not None:
                budget_est = f"{budget_currency} {min_v:,.0f} - {max_v:,.0f}"
        timeline = intel.get("timeline_estimate") or {}
        if isinstance(timeline, dict):
            min_d = timeline.get("min_days")
            max_d = timeline.get("max_days")
            if min_d is not None and max_d is not None:
                est_duration = f"{min_d}-{max_d} days"
            hrs = timeline.get("estimated_hours")
            if hrs is not None:
                est_hours = f"{hrs} hrs"

    if not budget_est and isinstance(data.get("budget_assessment"), dict):
        budget_est = data["budget_assessment"].get("summary") or data["budget_assessment"].get("estimated_range")
    if not est_duration and isinstance(data.get("timeline_assessment"), dict):
        est_duration = data["timeline_assessment"].get("summary") or data["timeline_assessment"].get("estimated_duration")

    tech_status = None
    if isinstance(data.get("technical_feasibility"), dict):
        tech_status = data["technical_feasibility"].get("status") or data["technical_feasibility"].get("summary")
    elif isinstance(data.get("technical_assessment"), dict):
        tech_status = data["technical_assessment"].get("status") or data["technical_assessment"].get("summary")

    risks: list[str] = []
    for r in data.get("risks") or []:
        if isinstance(r, dict):
            msg = str(r.get("description") or r.get("title") or r.get("risk") or "").strip()
        else:
            msg = str(r).strip()
        if msg:
            risks.append(msg)

    recommendations: list[str] = []
    for rec in data.get("recommendations") or []:
        text = str(rec.get("recommendation") or rec.get("text") or rec) if isinstance(rec, dict) else str(rec)
        if text.strip():
            recommendations.append(text.strip())

    dependencies: list[str] = []
    for dep in data.get("dependencies") or []:
        text = str(dep.get("dependency") or dep.get("name") or dep) if isinstance(dep, dict) else str(dep)
        if text.strip():
            dependencies.append(text.strip())

    return ProjectRequestFeasibilitySnapshot(
        report_id=str(data.get("report_id") or data.get("_id") or "") or None,
        overall_verdict=str(data.get("overall_verdict") or "") or None,
        technical_feasibility=tech_status,
        budget_estimate=budget_est,
        budget_currency=budget_currency,
        estimated_duration=est_duration,
        estimated_hours=est_hours,
        risks=risks[:10],
        recommendations=recommendations[:10],
        dependencies=dependencies[:10],
        timeline_milestones=[str(m) for m in (data.get("timeline_milestones") or [])][:10],
        evidence=[str(e) for e in (data.get("evidence") or [])][:10],
        is_current=not bool(data.get("is_stale", False)),
        full_report=data,
    )


def _client_preview(client_id: str) -> ProjectRequestClientPreview:
    users = users_collection()
    profiles = client_profiles_collection()
    user_doc = users.find_one({"_id": client_id}, {"full_name": 1}) if users is not None else None
    profile_doc = profiles.find_one({"user_id": client_id}) if profiles is not None else None
    full_name = str((user_doc or {}).get("full_name") or (profile_doc or {}).get("full_name") or "Client")
    location_parts = [
        str((profile_doc or {}).get("city") or "").strip(),
        str((profile_doc or {}).get("country") or "").strip(),
    ]
    location = ", ".join(p for p in location_parts if p) or None
    return ProjectRequestClientPreview(
        user_id=client_id,
        full_name=full_name,
        organization_name=(profile_doc or {}).get("organization_name"),
        headline=(profile_doc or {}).get("headline"),
        location=location,
    )


def _offer_to_response(doc: dict[str, Any]) -> ProjectRequestOfferResponse:
    return ProjectRequestOfferResponse(
        offer_id=str(doc["_id"]),
        request_id=str(doc["request_id"]),
        version=int(doc["version"]),
        sender_id=str(doc["sender_id"]),
        sender_name=str(doc.get("sender_name") or "User"),
        sender_role=doc["sender_role"],
        proposed_budget=float(doc["proposed_budget"]),
        currency=str(doc["currency"]),
        proposed_duration=int(doc["proposed_duration"]),
        proposed_duration_unit=doc.get("proposed_duration_unit") or "days",
        proposed_completion_date=doc.get("proposed_completion_date"),
        milestones=list(doc.get("milestones") or []),
        scope_adjustments=doc.get("scope_adjustments"),
        assumptions=doc.get("assumptions"),
        exclusions=doc.get("exclusions"),
        conditions=doc.get("conditions"),
        message=str(doc["message"]),
        decision_status=doc.get("decision_status") or "PENDING",
        decision_by_id=doc.get("decision_by_id"),
        decision_note=doc.get("decision_note"),
        decision_at=doc.get("decision_at"),
        created_at=doc["created_at"],
    )


def _message_to_response(doc: dict[str, Any]) -> ProjectRequestMessageResponse:
    return ProjectRequestMessageResponse(
        id=str(doc["_id"]),
        request_id=str(doc["request_id"]),
        session_id=str(doc["session_id"]),
        sender_id=str(doc["sender_id"]),
        sender_name=str(doc.get("sender_name") or "User"),
        sender_role=doc["sender_role"],
        content=str(doc["content"]),
        created_at=doc["created_at"],
        read_by_user_ids=list(doc.get("read_by_user_ids") or []),
    )


def _load_authorized_request(request_id: str, actor: AuthUser) -> dict[str, Any]:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = requests.find_one({"request_id": str(request_id)})
    if doc is None:
        raise NotFoundError("Project request was not found")
    if actor.role == "ADMIN":
        return doc
    if actor.role == "CLIENT" and str(doc.get("client_id")) == actor.id:
        return doc
    if actor.role == "FREELANCER" and str(doc.get("freelancer_id")) == actor.id:
        if doc.get("status") == "DRAFT":
            raise NotFoundError("Project request was not found")
        return doc
    raise NotFoundError("Project request was not found")


def _expire_if_needed(doc: dict[str, Any]) -> dict[str, Any]:
    expires_at = doc.get("expires_at")
    if (
        doc.get("status") in ACTIVE_REQUEST_STATUSES
        and isinstance(expires_at, datetime)
    ):
        exp = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
        if exp <= _now_utc():
            requests = project_assignment_requests_collection()
            if requests is not None:
                updated = requests.find_one_and_update(
                    {"request_id": doc["request_id"], "status": doc["status"]},
                    {"$set": {"status": "EXPIRED", "updated_at": _now_utc()}, "$inc": {"version": 1}},
                    return_document=ReturnDocument.AFTER,
                )
                if updated is not None:
                    return updated
    return doc


def _find_agreement_for_request(doc: dict[str, Any]) -> dict[str, Any] | None:
    agreements_col = project_agreements_collection()
    if agreements_col is None:
        return None
    req_id = str(doc.get("request_id") or "")
    session_id = str(doc.get("session_id") or "")
    ag = agreements_col.find_one({"request_id": req_id})
    if ag is None and doc.get("agreed_offer_id"):
        ag = agreements_col.find_one({"session_id": session_id, "agreed_offer_id": doc.get("agreed_offer_id")})
    return ag


def compute_proposal_workflow_state(
    doc: dict[str, Any],
    offers: list[dict[str, Any]] | None = None,
    unread_count: int = 0,
    agreement_doc: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Backend-authoritative resolver for proposal workflow step, completion state, and resume target."""
    request_id = str(doc["request_id"])
    session_id = str(doc["session_id"])
    status = str(doc.get("status") or "PENDING")
    draft = doc.get("proposal_draft") if isinstance(doc.get("proposal_draft"), dict) else {}

    if offers is None:
        offers_col = project_request_offers_collection()
        offers = (
            list(offers_col.find({"request_id": request_id}).sort("version", -1))
            if offers_col is not None
            else []
        )
    latest_offer = offers[0] if offers else None
    latest_offer_id = str(latest_offer.get("offer_id") or latest_offer.get("_id")) if latest_offer else doc.get("initial_offer_id")
    latest_offer_version = int(latest_offer.get("version") or doc.get("current_offer_version") or 0) if latest_offer else int(doc.get("current_offer_version") or 0)

    if agreement_doc is None and status in {"READY_FOR_AGREEMENT", "ACCEPTED"}:
        agreement_doc = _find_agreement_for_request(doc)
    agreement_id = str(agreement_doc.get("agreement_id") or agreement_doc.get("_id")) if agreement_doc else None

    base_path = f"/dashboard/clarification-sessions/{session_id}/proposal/{request_id}"

    # Compute section completion for DRAFT
    scope_done = bool(draft.get("scope_reviewed")) or status != "DRAFT"
    budget_amt = draft.get("budget_amount")
    budget_done = (isinstance(budget_amt, (int, float)) and budget_amt > 0 and bool(draft.get("currency"))) or status != "DRAFT"
    timeline_done = (
        bool(draft.get("estimated_duration"))
        or bool(draft.get("target_completion_date"))
        or status != "DRAFT"
    )
    conditions_done = bool(
        draft.get("conditions_note")
        or draft.get("message")
        or draft.get("communication_expectations")
        or draft.get("meeting_expectations")
        or draft.get("revision_rounds") is not None
        or "conditions" in (draft.get("completed_sections") or [])
    ) or status != "DRAFT"

    completed_sections: list[str] = []
    if scope_done:
        completed_sections.append("scope")
    if budget_done:
        completed_sections.append("budget")
    if timeline_done:
        completed_sections.append("timeline")
    if conditions_done:
        completed_sections.append("conditions")

    first_incomplete: str | None = None
    for sec in ("scope", "budget", "timeline", "conditions"):
        if sec not in completed_sections:
            first_incomplete = sec
            break

    required_ready = scope_done and budget_done and timeline_done
    saved_active_section = doc.get("active_section") or draft.get("selected_section")

    completion_state = {
        "scope": scope_done,
        "budget": budget_done,
        "timeline": timeline_done,
        "conditions": conditions_done,
        "proposal_details": required_ready,
        "review_proposal": status != "DRAFT",
        "freelancer_response": status in {"NEGOTIATING", "READY_FOR_AGREEMENT", "ACCEPTED"},
        "negotiation": status in {"READY_FOR_AGREEMENT", "ACCEPTED"},
        "final_terms": status in {"READY_FOR_AGREEMENT", "ACCEPTED"},
    }

    client_decision = None
    freelancer_decision = None
    negotiation_status = "NOT_STARTED"
    current_step = "proposal_details"
    active_section: str | None = saved_active_section
    workflow_status = "DRAFT_IN_PROGRESS"
    next_action = "Complete proposal details"
    resume_label = "Continue Proposal"
    resume_desc = "Continue where you left off in your proposal draft."

    if status == "DRAFT":
        if required_ready and (saved_active_section == "review" or doc.get("current_step") == "review_proposal"):
            current_step = "review_proposal"
            active_section = "review"
            workflow_status = "READY_TO_SUBMIT"
            next_action = "Review and submit proposal"
            resume_label = "Review & Submit Proposal"
            resume_desc = "Your proposal draft is complete and ready to send."
        else:
            current_step = "proposal_details"
            if saved_active_section in {"scope", "budget", "timeline", "conditions"}:
                active_section = saved_active_section
            else:
                active_section = first_incomplete or "scope"
            workflow_status = "READY_TO_SUBMIT" if required_ready else "DRAFT_IN_PROGRESS"
            next_action = "Review and submit proposal" if required_ready else f"Complete {active_section} details"
            resume_label = "Continue Proposal"
            resume_desc = f"Resume at the {active_section} section."
        path = f"{base_path}?step={current_step}" + (f"&section={active_section}" if active_section else "")
    elif status == "PENDING":
        current_step = "freelancer_response"
        active_section = None
        workflow_status = "AWAITING_FREELANCER"
        negotiation_status = "AWAITING_INITIAL_RESPONSE"
        client_decision = "SUBMITTED"
        freelancer_decision = "PENDING"
        next_action = "Waiting for freelancer response"
        resume_label = "View Proposal Status"
        resume_desc = "Proposal sent. Chat or schedule a meeting while awaiting response."
        path = f"{base_path}?step=freelancer_response"
    elif status == "NEGOTIATING":
        current_step = "negotiation"
        active_section = None
        if latest_offer is not None:
            sender_role = str(latest_offer.get("sender_role") or "")
            dec = str(latest_offer.get("decision_status") or "PENDING")
            if sender_role == "FREELANCER" and dec == "PENDING":
                workflow_status = "COUNTER_OFFER_RECEIVED"
                negotiation_status = "COUNTER_OFFER_RECEIVED"
                client_decision = "PENDING"
                freelancer_decision = "COUNTER_OFFERED"
                next_action = "Review freelancer counter-offer"
                resume_label = "Review Counter-Offer"
                resume_desc = f"Freelancer sent counter-offer v{latest_offer_version}."
            elif sender_role == "CLIENT" and dec == "PENDING":
                workflow_status = "WAITING_FOR_FREELANCER"
                negotiation_status = "WAITING_FOR_FREELANCER"
                client_decision = "COUNTER_OFFERED"
                freelancer_decision = "PENDING"
                next_action = "Waiting for freelancer response"
                resume_label = "Resume Negotiation"
                resume_desc = f"Awaiting freelancer response to your offer v{latest_offer_version}."
            elif dec == "REJECTED":
                workflow_status = "NEGOTIATION_IN_PROGRESS"
                negotiation_status = "OFFER_REJECTED"
                next_action = "Send a revised counter-offer or discuss in chat"
                resume_label = "Resume Negotiation"
                resume_desc = "Previous offer was declined. Send a revised offer or chat."
            else:
                workflow_status = "NEGOTIATION_IN_PROGRESS"
                negotiation_status = "IN_PROGRESS"
                next_action = "Continue negotiation"
                resume_label = "Resume Negotiation"
                resume_desc = "Continue negotiating terms with the freelancer."
        else:
            workflow_status = "NEGOTIATION_IN_PROGRESS"
            negotiation_status = "IN_PROGRESS"
            next_action = "Continue negotiation"
            resume_label = "Resume Negotiation"
            resume_desc = "Continue negotiating terms with the freelancer."
        path = f"{base_path}?step=negotiation"
    elif status == "COUNTER_LIMIT_REACHED":
        current_step = "negotiation"
        active_section = None
        if latest_offer is not None:
            sender_role = str(latest_offer.get("sender_role") or "")
            dec = str(latest_offer.get("decision_status") or "PENDING")
            if sender_role == "FREELANCER" and dec == "PENDING":
                workflow_status = "COUNTER_OFFER_RECEIVED"
                negotiation_status = "COUNTER_LIMIT_REACHED"
                client_decision = "PENDING"
                freelancer_decision = "COUNTER_OFFERED"
                next_action = "Accept or reject final counter-offer (2 of 2)"
                resume_label = "Review Final Counter-Offer"
                resume_desc = f"Final counter-offer v{latest_offer_version} reached the 2-counter-offer limit."
            elif sender_role == "CLIENT" and dec == "PENDING":
                workflow_status = "WAITING_FOR_FREELANCER"
                negotiation_status = "COUNTER_LIMIT_REACHED"
                client_decision = "COUNTER_OFFERED"
                freelancer_decision = "PENDING"
                next_action = "Waiting for freelancer decision on final counter-offer"
                resume_label = "View Final Counter-Offer"
                resume_desc = f"Awaiting freelancer decision on final counter-offer v{latest_offer_version}."
            else:
                workflow_status = "COUNTER_LIMIT_REACHED"
                negotiation_status = "COUNTER_LIMIT_REACHED"
                next_action = "Choose another freelancer or withdraw request"
                resume_label = "Resolve Negotiation Limit"
                resume_desc = "Maximum of 2 counter-offers reached without agreement."
        else:
            workflow_status = "COUNTER_LIMIT_REACHED"
            negotiation_status = "COUNTER_LIMIT_REACHED"
            next_action = "Choose another freelancer or withdraw request"
            resume_label = "Resolve Negotiation Limit"
            resume_desc = "Maximum of 2 counter-offers reached without agreement."
        path = f"{base_path}?step=negotiation"
    elif status == "READY_FOR_AGREEMENT":
        client_decision = "ACCEPTED"
        freelancer_decision = "ACCEPTED"
        negotiation_status = "AGREED"
        workflow_status = "READY_FOR_AGREEMENT"
        if agreement_id:
            current_step = "agreement"
            next_action = "Review and sign official project agreement"
            resume_label = "Open Project Agreement"
            resume_desc = "Agreement draft is ready for review and signature."
            path = f"/dashboard/project-requests/{request_id}/agreement"
        else:
            current_step = "final_terms"
            next_action = "Generate official project agreement"
            resume_label = "Review Final Terms"
            resume_desc = "Commercial terms agreed. Proceed to Phase 3 agreement."
            path = f"{base_path}?step=final_terms"
    elif status == "ACCEPTED":
        client_decision = "ACCEPTED"
        freelancer_decision = "ACCEPTED"
        negotiation_status = "EXECUTED"
        workflow_status = "EXECUTED"
        current_step = "agreement" if agreement_id else "final_terms"
        next_action = "Project active"
        resume_label = "View Executed Agreement" if agreement_id else "View Final Terms"
        resume_desc = "Agreement executed and project is active."
        path = f"/dashboard/agreements/{agreement_id}" if agreement_id else f"{base_path}?step=final_terms"
    else:
        # REJECTED, WITHDRAWN, EXPIRED
        current_step = "summary"
        workflow_status = status
        negotiation_status = status
        next_action = f"Request {status.lower()}"
        resume_label = "View Summary"
        resume_desc = f"This project request is {status.lower()}."
        path = f"{base_path}?step=summary"

    return {
        "current_step": current_step,
        "active_section": active_section,
        "workflow_status": workflow_status,
        "completion_state": completion_state,
        "completed_sections": completed_sections,
        "first_incomplete_section": first_incomplete,
        "negotiation_status": negotiation_status,
        "client_decision": client_decision,
        "freelancer_decision": freelancer_decision,
        "next_action": next_action,
        "resume_target": ProposalResumeTarget(
            path=path,
            step=current_step,
            section=active_section if active_section in {"scope", "budget", "timeline", "conditions", "review"} else None,
            label=resume_label,
            description=resume_desc,
        ),
        "latest_offer_id": latest_offer_id,
        "latest_offer_version": latest_offer_version,
        "agreement_id": agreement_id,
    }


def _build_summary(doc: dict[str, Any], actor: AuthUser) -> ProjectRequestSummary:
    offers_col = project_request_offers_collection()
    msgs_col = project_request_messages_collection()
    latest_offer = None
    if offers_col is not None:
        offer_doc = offers_col.find_one({"request_id": doc["request_id"]}, sort=[("version", -1)])
        if offer_doc:
            latest_offer = _offer_to_response(offer_doc)
    unread_count = 0
    if msgs_col is not None:
        unread_count = msgs_col.count_documents(
            {"request_id": doc["request_id"], "read_by_user_ids": {"$ne": actor.id}}
        )
    feas = doc.get("feasibility_snapshot")
    feas_model = ProjectRequestFeasibilitySnapshot.model_validate(feas) if isinstance(feas, dict) else None
    client_data = doc.get("client_preview")
    client_model = (
        ProjectRequestClientPreview.model_validate(client_data)
        if isinstance(client_data, dict)
        else _client_preview(str(doc["client_id"]))
    )
    return ProjectRequestSummary(
        request_id=str(doc["request_id"]),
        session_id=str(doc["session_id"]),
        client_id=str(doc["client_id"]),
        freelancer_id=str(doc["freelancer_id"]),
        freelancer_name=doc.get("freelancer_name"),
        freelancer_email=doc.get("freelancer_email"),
        status=doc["status"],
        project_title=str(doc.get("project_title") or "Untitled Project"),
        short_description=str(doc.get("short_description") or ""),
        project_category=doc.get("project_category"),
        project_location=doc.get("project_location"),
        technologies=list(doc.get("technologies") or []),
        client=client_model,
        client_budget=doc.get("client_budget"),
        client_target_timeline=doc.get("client_target_timeline"),
        feasibility_summary=feas_model,
        latest_offer=latest_offer,
        unread_messages_count=unread_count,
        requested_at=doc["requested_at"],
        responded_at=doc.get("responded_at"),
        expires_at=doc.get("expires_at"),
        updated_at=doc["updated_at"],
        version=int(doc.get("version", 1)),
        counter_offer_count=int(doc.get("counter_offer_count") or 0),
        max_counter_offers=int(doc.get("max_counter_offers") or MAX_COUNTER_OFFERS),
        negotiation_limit_reached=bool(doc.get("negotiation_limit_reached", False)),
        final_decision=doc.get("final_decision"),
    )


async def _check_current_feasibility(session_id: UUID, actor: AuthUser) -> tuple[Any, bool]:
    try:
        report = await get_clarification_session_feasibility(session_id, actor)
    except NotFoundError:
        return None, False
    is_stale = bool(getattr(report, "is_stale", False))
    return report, not is_stale


async def create_project_request(
    session_id: UUID,
    payload: CreateProjectRequestPayload,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Project was not found")
    sessions = clarification_sessions_collection()
    users = users_collection()
    requests = project_assignment_requests_collection()
    briefs = briefs_collection()
    profiles = freelancer_profiles_collection()
    if sessions is None or users is None or requests is None:
        raise DatabaseError("Project request storage is unavailable")

    query = project_session_query(session_id, actor, "owner")
    project = sessions.find_one(query)
    if project is None:
        raise NotFoundError("Project was not found")

    if project.get("assigned_freelancer_ids"):
        raise ConflictError(
            "This project already has an assigned freelancer. Revoke that assignment before sending a new request."
        )

    freelancer_id = str(payload.freelancer_id)
    freelancer = users.find_one(
        {"_id": freelancer_id, "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": 1, "full_name": 1, "email": 1},
    )
    if freelancer is None:
        raise InvalidInputError("Selected user must be an active freelancer")

    if profiles is not None:
        prof = profiles.find_one({"user_id": freelancer_id}, {"availability_status": 1})
        if prof and prof.get("availability_status") == "INACTIVE":
            raise InvalidInputError("Inactive freelancers cannot receive new project requests")

    existing_active = requests.find_one(
        {
            "session_id": str(session_id),
            "freelancer_id": freelancer_id,
            "status": {"$in": list(ACTIVE_REQUEST_STATUSES)},
        }
    )
    if existing_active is not None:
        raise ConflictError("An active project request already exists for this freelancer")

    feas_report, feas_is_current = await _check_current_feasibility(session_id, actor)
    if feas_report is None:
        raise InvalidInputError(
            "Generate a project feasibility report before sending a project request."
        )
    if not feas_is_current:
        raise ConflictError(
            "The project feasibility report is outdated after scope changes. Refresh feasibility before sending a request."
        )

    if payload.client_budget and payload.milestones:
        milestone_amounts = [m.amount for m in payload.milestones if m.amount is not None]
        if milestone_amounts and len(milestone_amounts) == len(payload.milestones):
            total_ms = sum(milestone_amounts)
            if abs(total_ms - payload.client_budget.amount) > 0.01:
                raise InvalidInputError(
                    f"Milestone amounts ({total_ms:,.2f}) must reconcile with total proposed budget ({payload.client_budget.amount:,.2f})."
                )

    brief_doc = None
    brief_id = project.get("generated_brief_id")
    if briefs is not None and brief_id:
        brief_doc = decrypt_brief_document(briefs.find_one({"brief_id": str(brief_id)}))

    scope_snapshot = _extract_scope_snapshot(project, brief_doc)
    feas_snapshot = _extract_feasibility_snapshot(feas_report)
    client_prev = _client_preview(str(project.get("owner_id") or actor.id))
    project_title = _derive_project_title(project, brief_doc)
    now = _now_utc()
    expires_at = now + timedelta(days=payload.expires_in_days) if payload.expires_in_days else None
    request_id = str(uuid4())

    initial_offer_id: str | None = None
    if payload.client_budget is not None:
        initial_offer_id = str(uuid4())

    doc = {
        "_id": request_id,
        "request_id": request_id,
        "session_id": str(session_id),
        "client_id": str(project.get("owner_id") or actor.id),
        "freelancer_id": freelancer_id,
        "freelancer_name": str(freelancer.get("full_name") or "Freelancer"),
        "freelancer_email": freelancer.get("email"),
        "status": "PENDING",
        "source_brief_id": str(brief_id) if brief_id else None,
        "source_feasibility_report_id": feas_snapshot.report_id,
        "source_session_revision": int(project.get("revision", 0)),
        "initial_offer_id": initial_offer_id,
        "agreed_offer_id": None,
        "current_offer_version": 1 if initial_offer_id else 0,
        "agreed_terms_snapshot": None,
        "project_title": project_title,
        "short_description": _short_description(project),
        "project_description": str(project.get("original_request") or ""),
        "project_category": payload.project_category,
        "project_location": payload.project_location or client_prev.location,
        "technologies": scope_snapshot.technical_stack[:12],
        "client_preview": client_prev.model_dump(mode="json"),
        "client_budget": payload.client_budget.model_dump(mode="json") if payload.client_budget else None,
        "client_target_timeline": (
            payload.client_target_timeline.model_dump(mode="json")
            if payload.client_target_timeline
            else None
        ),
        "conditions": payload.conditions.model_dump(mode="json") if payload.conditions else None,
        "scope_snapshot": scope_snapshot.model_dump(mode="json"),
        "feasibility_snapshot": feas_snapshot.model_dump(mode="json"),
        "decision_reason": None,
        "requested_at": now,
        "responded_at": None,
        "expires_at": expires_at,
        "updated_at": now,
        "version": 1,
    }
    requests.insert_one(doc)

    if initial_offer_id and payload.client_budget is not None:
        offers_col = project_request_offers_collection()
        if offers_col is not None:
            tl = payload.client_target_timeline
            offers_col.insert_one(
                {
                    "_id": initial_offer_id,
                    "offer_id": initial_offer_id,
                    "request_id": request_id,
                    "version": 1,
                    "sender_id": actor.id,
                    "sender_name": actor.full_name,
                    "sender_role": actor.role,
                    "proposed_budget": float(payload.client_budget.amount),
                    "currency": payload.client_budget.currency.strip().upper(),
                    "proposed_duration": int(tl.duration) if (tl and tl.duration) else 30,
                    "proposed_duration_unit": tl.unit if tl else "days",
                    "proposed_completion_date": tl.target_date if tl else None,
                    "milestones": [m.model_dump(mode="json") for m in payload.milestones],
                    "scope_adjustments": None,
                    "assumptions": None,
                    "exclusions": None,
                    "conditions": payload.conditions.model_dump(mode="json") if payload.conditions else None,
                    "message": (payload.message or "Initial work proposal").strip(),
                    "decision_status": "PENDING",
                    "decision_by_id": None,
                    "decision_note": None,
                    "decision_at": None,
                    "created_at": now,
                }
            )

    if payload.message and payload.message.strip():
        msgs_col = project_request_messages_collection()
        if msgs_col is not None:
            msgs_col.insert_one(
                {
                    "_id": str(uuid4()),
                    "request_id": request_id,
                    "session_id": str(session_id),
                    "sender_id": actor.id,
                    "sender_name": actor.full_name,
                    "sender_role": actor.role,
                    "content": payload.message.strip(),
                    "created_at": now,
                    "read_by_user_ids": [actor.id],
                }
            )

    req_link = f"/dashboard/project-requests/{request_id}"
    create_notification(
        recipient_id=freelancer_id,
        notification_type="PROJECT_PROPOSAL_RECEIVED",
        title="New work proposal received",
        message=(
            f"New work proposal received from {client_prev.full_name}. "
            "Review the project brief, feasibility report, and commercial terms."
        ),
        related_session_id=str(session_id),
        link=req_link,
        rendered_email=render_freelancer_invitation_email(
            project_title=project_title,
            client_name=client_prev.full_name,
            invitation_message=payload.message,
            status="PENDING",
            expires_at=expires_at,
            request_url=build_safe_action_url(req_link),
        ),
        email_idempotency_key=f"invitation-received:{request_id}:{freelancer_id}:v1",
        email_event_type="freelancer_invited",
        session_document=project,
        allowed_recipient_id=freelancer_id,
    )

    return await get_project_request_detail(request_id, actor)


def list_freelancer_project_requests(
    actor: AuthUser,
    *,
    status_filter: str | None = None,
    search: str | None = None,
) -> FreelancerProjectRequestListResponse:
    if actor.role not in {"FREELANCER", "ADMIN"}:
        raise NotFoundError("Project requests are not available for this account")
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")

    base_query: dict[str, Any] = {"status": {"$ne": "DRAFT"}} if actor.role == "ADMIN" else {"freelancer_id": actor.id, "status": {"$ne": "DRAFT"}}
    docs = [_expire_if_needed(d) for d in requests.find(base_query).sort("requested_at", -1)]

    pending_count = sum(1 for d in docs if d.get("status") == "PENDING")
    negotiating_count = sum(1 for d in docs if d.get("status") == "NEGOTIATING")

    normalized_status = status_filter.strip().upper() if status_filter else None
    needle = search.strip().lower() if search else None

    filtered: list[ProjectRequestSummary] = []
    for doc in docs:
        if normalized_status and normalized_status != "ALL" and doc.get("status") != normalized_status:
            continue
        if needle:
            haystack = " ".join(
                [
                    str(doc.get("project_title") or ""),
                    str(doc.get("short_description") or ""),
                    str(doc.get("project_category") or ""),
                    str((doc.get("client_preview") or {}).get("full_name") or ""),
                    " ".join(doc.get("technologies") or []),
                ]
            ).lower()
            if needle not in haystack:
                continue
        filtered.append(_build_summary(doc, actor))

    return FreelancerProjectRequestListResponse(
        items=filtered,
        total=len(filtered),
        pending_count=pending_count,
        negotiating_count=negotiating_count,
    )


def list_client_project_requests(session_id: UUID, actor: AuthUser) -> ClientProjectRequestListResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Project was not found")
    sessions = clarification_sessions_collection()
    requests = project_assignment_requests_collection()
    if sessions is None or requests is None:
        raise DatabaseError("Project request storage is unavailable")
    project = sessions.find_one(project_session_query(session_id, actor, "owner"))
    if project is None:
        raise NotFoundError("Project was not found")

    docs = [
        _expire_if_needed(d)
        for d in requests.find({"session_id": str(session_id)}).sort("requested_at", -1)
    ]
    items = [_build_summary(doc, actor) for doc in docs]
    return ClientProjectRequestListResponse(session_id=str(session_id), items=items, total=len(items))


async def get_project_request_detail(request_id: str, actor: AuthUser) -> ProjectRequestDetailResponse:
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    summary = _build_summary(doc, actor)

    offers_col = project_request_offers_collection()
    msgs_col = project_request_messages_collection()
    offers = (
        [_offer_to_response(o) for o in offers_col.find({"request_id": doc["request_id"]}).sort("version", -1)]
        if offers_col is not None
        else []
    )
    messages_count = msgs_col.count_documents({"request_id": doc["request_id"]}) if msgs_col is not None else 0

    sessions = clarification_sessions_collection()
    feas_is_current = True
    can_full_brief = False
    if sessions is not None:
        project = sessions.find_one({"_id": doc["session_id"]})
        if project is not None:
            can_full_brief = (
                actor.role == "ADMIN"
                or str(project.get("owner_id")) == actor.id
                or actor.id in list(project.get("assigned_freelancer_ids") or [])
            )
            if int(project.get("revision", 0)) != int(doc.get("source_session_revision", 0)):
                feas_is_current = False
            elif doc.get("source_feasibility_report_id"):
                reports = feasibility_reports_collection()
                if reports is not None:
                    latest = reports.find_one({"session_id": doc["session_id"]}, sort=[("created_at", -1)])
                    if latest and str(latest.get("report_id") or latest.get("_id")) != str(doc.get("source_feasibility_report_id")):
                        feas_is_current = False

    scope_data = doc.get("scope_snapshot")
    scope_model = (
        ProjectRequestScopeSnapshot.model_validate(scope_data)
        if isinstance(scope_data, dict)
        else ProjectRequestScopeSnapshot()
    )

    unread_count = (
        msgs_col.count_documents({"request_id": doc["request_id"], "read_by_user_ids": {"$ne": actor.id}})
        if msgs_col is not None
        else 0
    )
    wf = compute_proposal_workflow_state(
        doc,
        offers=None,
        unread_count=unread_count,
    )

    return ProjectRequestDetailResponse(
        **summary.model_dump(),
        project_description=str(doc.get("project_description") or summary.short_description),
        source_brief_id=doc.get("source_brief_id"),
        source_feasibility_report_id=doc.get("source_feasibility_report_id"),
        source_session_revision=int(doc.get("source_session_revision", 0)),
        feasibility_is_current=feas_is_current,
        scope=scope_model,
        offers=offers,
        messages_count=messages_count,
        decision_reason=doc.get("decision_reason"),
        initial_offer_id=doc.get("initial_offer_id"),
        agreed_offer_id=doc.get("agreed_offer_id"),
        current_offer_version=int(doc.get("current_offer_version") or 0),
        agreed_terms_snapshot=doc.get("agreed_terms_snapshot"),
        conditions=doc.get("conditions"),
        can_freelancer_access_full_brief=can_full_brief,
        current_step=wf["current_step"],
        active_section=wf["active_section"],
        workflow_status=wf["workflow_status"],
        completion_state=wf["completion_state"],
        last_visited_at=doc.get("last_visited_at"),
        last_saved_at=doc.get("last_saved_at"),
        proposal_draft=doc.get("proposal_draft"),
        latest_offer_id=wf["latest_offer_id"],
        negotiation_status=wf["negotiation_status"],
        client_decision=wf["client_decision"],
        freelancer_decision=wf["freelancer_decision"],
        next_action=wf["next_action"],
        agreement_id=wf["agreement_id"],
    )


async def accept_project_request(request_id: str, actor: AuthUser) -> ProjectRequestDetailResponse:
    requests = project_assignment_requests_collection()
    sessions = clarification_sessions_collection()
    offers_col = project_request_offers_collection()
    if requests is None or sessions is None:
        raise DatabaseError("Project request storage is unavailable")

    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    freelancer_id = str(doc["freelancer_id"])
    client_id = str(doc["client_id"])
    session_id_str = str(doc["session_id"])

    latest_offer = (
        offers_col.find_one({"request_id": request_id}, sort=[("version", -1)])
        if offers_col is not None
        else None
    )

    if actor.role == "FREELANCER":
        if actor.id != freelancer_id:
            raise NotFoundError("Project request was not found")
        if latest_offer is not None and str(latest_offer.get("sender_id")) == actor.id and latest_offer.get("decision_status") == "PENDING":
            raise InvalidInputError("You cannot accept your own pending counter-offer; wait for the client's response.")
    elif actor.role == "CLIENT":
        if not (
            actor.id == client_id
            and latest_offer is not None
            and latest_offer.get("decision_status") == "ACCEPTED"
        ):
            raise InvalidInputError("Only the invited freelancer can accept an unagreed project proposal")
    elif actor.role != "ADMIN":
        raise NotFoundError("Project request was not found")

    if doc["status"] not in ACTIVE_REQUEST_STATUSES:
        raise ConflictError(f"Cannot accept a project request in {doc['status']} status")

    project = sessions.find_one({"_id": session_id_str})
    if project is None:
        raise NotFoundError("Underlying project was not found")

    previous_ids = list(project.get("assigned_freelancer_ids") or [])
    if previous_ids and previous_ids != [freelancer_id]:
        raise ConflictError("This project has already been assigned to another freelancer")

    now = _now_utc()
    agreed_offer_id = str(latest_offer["_id"]) if latest_offer is not None else doc.get("initial_offer_id")
    agreed_terms_snapshot = (
        {
            "offer_id": str(latest_offer["_id"]),
            "version": int(latest_offer["version"]),
            "proposed_budget": latest_offer["proposed_budget"],
            "currency": latest_offer["currency"],
            "proposed_duration": latest_offer["proposed_duration"],
            "proposed_duration_unit": latest_offer.get("proposed_duration_unit") or "days",
            "proposed_completion_date": latest_offer.get("proposed_completion_date"),
            "milestones": latest_offer.get("milestones") or [],
            "scope_adjustments": latest_offer.get("scope_adjustments"),
            "conditions": latest_offer.get("conditions") or doc.get("conditions"),
            "agreed_at": now,
        }
        if latest_offer is not None
        else {
            "client_budget": doc.get("client_budget"),
            "client_target_timeline": doc.get("client_target_timeline"),
            "conditions": doc.get("conditions"),
            "agreed_at": now,
        }
    )

    expected_version = int(doc.get("version", 1))
    updated_req = requests.find_one_and_update(
        {
            "request_id": request_id,
            "status": {"$in": list(ACTIVE_REQUEST_STATUSES)},
            "version": expected_version,
        },
        {
            "$set": {
                "status": "READY_FOR_AGREEMENT",
                "agreed_offer_id": agreed_offer_id,
                "agreed_terms_snapshot": agreed_terms_snapshot,
                "responded_at": now,
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated_req is None:
        raise ConflictError("Project request state changed concurrently; reload and retry")

    if offers_col is not None and latest_offer is not None and latest_offer.get("decision_status") == "PENDING":
        offers_col.update_one(
            {"_id": latest_offer["_id"], "decision_status": "PENDING"},
            {
                "$set": {
                    "decision_status": "ACCEPTED",
                    "decision_by_id": actor.id,
                    "decision_at": now,
                }
            },
        )

    freelancer_name = str(doc.get("freelancer_name") or "Freelancer")
    project_title = str(doc.get("project_title") or "your project")
    client_link = f"/dashboard/clarification-sessions/{session_id_str}/proposal/{request_id}"
    create_notification(
        recipient_id=client_id,
        notification_type="PROJECT_TERMS_AGREED",
        title="Proposal agreed — ready for agreement",
        message=f"{freelancer_name} accepted the proposal for \"{project_title}\". Proceed to Phase 3 official agreement.",
        related_session_id=session_id_str,
        link=client_link,
        rendered_email=render_invitation_response_email(
            project_title=project_title,
            freelancer_name=freelancer_name,
            accepted=True,
            action_url=build_safe_action_url(client_link),
            next_step="Generate or sign the Project Services Agreement",
        ),
        email_idempotency_key=f"invitation-accepted:{request_id}:{client_id}:v{updated_req.get('version')}",
        email_event_type="invitation_accepted",
        session_document=doc,
        allowed_recipient_id=client_id,
    )
    create_notification(
        recipient_id=freelancer_id,
        notification_type="PROJECT_TERMS_AGREED",
        title="Commercial terms agreed",
        message=f"Commercial terms for \"{project_title}\" are now READY_FOR_AGREEMENT. Official agreement signing will unlock Assigned Projects.",
        related_session_id=session_id_str,
        link=f"/dashboard/project-requests/{request_id}",
        send_email=False,
    )

    return await get_project_request_detail(request_id, actor)


async def reject_project_request(
    request_id: str,
    payload: RejectProjectRequestPayload,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    if actor.role == "FREELANCER" and actor.id != str(doc["freelancer_id"]):
        raise NotFoundError("Project request was not found")
    if actor.role not in {"FREELANCER", "ADMIN"}:
        raise InvalidInputError("Only the invited freelancer can reject a project request")
    if doc["status"] not in ACTIVE_REQUEST_STATUSES:
        raise ConflictError(f"Cannot reject a project request in {doc['status']} status")

    now = _now_utc()
    expected_version = int(doc.get("version", 1))
    updated = requests.find_one_and_update(
        {"request_id": request_id, "status": {"$in": list(ACTIVE_REQUEST_STATUSES)}, "version": expected_version},
        {
            "$set": {
                "status": "REJECTED",
                "decision_reason": payload.reason.strip() if payload.reason else None,
                "responded_at": now,
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Project request state changed concurrently; reload and retry")

    decline_link = f"/dashboard/clarification-sessions/{doc['session_id']}/proposal/{request_id}"
    decliner_name = str(doc.get("freelancer_name") or "Freelancer")
    declined_title = str(doc.get("project_title") or "your project")
    create_notification(
        recipient_id=str(doc["client_id"]),
        notification_type="PROJECT_REQUEST_REJECTED",
        title="Project request declined",
        message=f"{decliner_name} declined your project request.",
        related_session_id=str(doc["session_id"]),
        link=decline_link,
        rendered_email=render_invitation_response_email(
            project_title=declined_title,
            freelancer_name=decliner_name,
            accepted=False,
            action_url=build_safe_action_url(decline_link),
            next_step="Invite another collaborator from the directory",
        ),
        email_idempotency_key=f"invitation-declined:{request_id}:{doc['client_id']}:v{updated.get('version')}",
        email_event_type="invitation_declined",
        session_document=doc,
        allowed_recipient_id=str(doc["client_id"]),
    )
    return await get_project_request_detail(request_id, actor)


async def withdraw_project_request(
    request_id: str,
    payload: WithdrawProjectRequestPayload,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    if actor.role == "CLIENT" and actor.id != str(doc["client_id"]):
        raise NotFoundError("Project request was not found")
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise InvalidInputError("Only the project client can withdraw a project request")
    withdrawable = ACTIVE_REQUEST_STATUSES | {"DRAFT"}
    if doc["status"] not in withdrawable:
        raise ConflictError(f"Cannot withdraw a project request in {doc['status']} status")

    was_draft = doc["status"] == "DRAFT"
    now = _now_utc()
    expected_version = int(doc.get("version", 1))
    updated = requests.find_one_and_update(
        {"request_id": request_id, "status": {"$in": list(withdrawable)}, "version": expected_version},
        {
            "$set": {
                "status": "WITHDRAWN_BY_CLIENT",
                "final_decision": "WITHDRAWN_BY_CLIENT",
                "decision_reason": payload.reason.strip() if payload.reason else None,
                "responded_at": now,
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Project request state changed concurrently; reload and retry")

    if not was_draft:
        create_notification(
            recipient_id=str(doc["freelancer_id"]),
            notification_type="PROJECT_REQUEST_WITHDRAWN",
            title="Project request withdrawn",
            message=f"The client withdrew the project request for \"{doc.get('project_title')}\".",
            related_session_id=str(doc["session_id"]),
            link="/dashboard/project-requests",
        )
    return await get_project_request_detail(request_id, actor)


def list_project_request_offers(request_id: str, actor: AuthUser) -> ProjectRequestOfferListResponse:
    _load_authorized_request(request_id, actor)
    offers_col = project_request_offers_collection()
    if offers_col is None:
        raise DatabaseError("Offer storage is unavailable")
    items = [_offer_to_response(o) for o in offers_col.find({"request_id": request_id}).sort("version", -1)]
    return ProjectRequestOfferListResponse(request_id=request_id, items=items)


async def submit_project_request_offer(
    request_id: str,
    payload: CreateProjectRequestOfferPayload,
    actor: AuthUser,
) -> ProjectRequestOfferResponse:
    requests = project_assignment_requests_collection()
    offers_col = project_request_offers_collection()
    sessions = clarification_sessions_collection()
    if requests is None or offers_col is None or sessions is None:
        raise DatabaseError("Negotiation storage is unavailable")

    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    if doc["status"] not in COUNTER_ELIGIBLE_STATUSES:
        if doc["status"] == "COUNTER_LIMIT_REACHED" or doc.get("negotiation_limit_reached") or int(doc.get("counter_offer_count") or 0) >= MAX_COUNTER_OFFERS:
            raise ConflictError(
                "Maximum of 2 counter-offers reached for this project request. Accept or reject the final offer, choose another freelancer, or withdraw."
            )
        raise ConflictError(f"Cannot submit an offer when request is {doc['status']}")

    current_counter_count = int(doc.get("counter_offer_count") or 0)
    if current_counter_count >= MAX_COUNTER_OFFERS or doc.get("negotiation_limit_reached"):
        raise ConflictError(
            "Maximum of 2 counter-offers reached for this project request. Accept or reject the final offer, choose another freelancer, or withdraw."
        )

    project = sessions.find_one({"_id": doc["session_id"]})
    if project is None:
        raise NotFoundError("Underlying project was not found")
    if int(project.get("revision", 0)) != int(doc.get("source_session_revision", 0)):
        raise ConflictError(
            "The project scope changed after this request was sent; refresh feasibility and send an updated request."
        )

    latest_offer = offers_col.find_one({"request_id": request_id}, sort=[("version", -1)])
    next_version = int(latest_offer["version"]) + 1 if latest_offer else 1
    now = _now_utc()
    next_counter_count = current_counter_count + 1
    limit_reached = next_counter_count >= MAX_COUNTER_OFFERS
    next_status = "COUNTER_LIMIT_REACHED" if limit_reached else "NEGOTIATING"

    # Atomically claim the counter-offer slot before persisting the offer so concurrent requests cannot exceed 2.
    updated_req = requests.find_one_and_update(
        {
            "request_id": request_id,
            "status": {"$in": list(COUNTER_ELIGIBLE_STATUSES)},
            "version": int(doc.get("version", 1)),
        },
        {
            "$set": {
                "status": next_status,
                "current_offer_version": next_version,
                "max_counter_offers": MAX_COUNTER_OFFERS,
                "negotiation_limit_reached": limit_reached,
                "updated_at": now,
            },
            "$inc": {"counter_offer_count": 1, "version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated_req is None:
        raise ConflictError("Counter-offer limit reached or request state changed concurrently; reload and retry")

    offer_id = str(uuid4())
    offer_doc = {
        "_id": offer_id,
        "offer_id": offer_id,
        "request_id": request_id,
        "version": next_version,
        "sender_id": actor.id,
        "sender_name": actor.full_name,
        "sender_role": actor.role,
        "proposed_budget": float(payload.proposed_budget),
        "currency": payload.currency.strip().upper(),
        "proposed_duration": int(payload.proposed_duration),
        "proposed_duration_unit": payload.proposed_duration_unit,
        "proposed_completion_date": payload.proposed_completion_date,
        "milestones": [m.model_dump(mode="json") for m in payload.milestones],
        "scope_adjustments": payload.scope_adjustments,
        "assumptions": payload.assumptions,
        "exclusions": payload.exclusions,
        "conditions": payload.conditions.model_dump(mode="json") if payload.conditions else None,
        "message": payload.message.strip(),
        "decision_status": "PENDING",
        "decision_by_id": None,
        "decision_note": None,
        "decision_at": None,
        "created_at": now,
    }
    try:
        offers_col.insert_one(offer_doc)
    except DuplicateKeyError as exc:
        raise ConflictError("A concurrent offer was submitted; reload and retry") from exc

    # Supersede any previous open offer so only one offer is open at a time.
    offers_col.update_many(
        {"request_id": request_id, "_id": {"$ne": offer_id}, "decision_status": "PENDING"},
        {"$set": {"decision_status": "SUPERSEDED", "decision_at": now}},
    )

    recipient_id = str(doc["client_id"]) if actor.id == str(doc["freelancer_id"]) else str(doc["freelancer_id"])
    offer_link = (
        f"/dashboard/clarification-sessions/{doc['session_id']}/proposal/{request_id}"
        if recipient_id == str(doc["client_id"])
        else f"/dashboard/project-requests/{request_id}"
    )
    offer_title = str(doc.get("project_title") or "BriefReady project")
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_REQUEST_OFFER_RECEIVED",
        title="New negotiation counter-offer",
        message=f"{actor.full_name} submitted counter-offer v{next_version} for \"{offer_title}\".",
        related_session_id=str(doc["session_id"]),
        link=offer_link,
        rendered_email=render_approval_or_revision_email(
            subject=f"Counter-offer v{next_version} submitted: {offer_title}",
            heading=f"New counter-offer v{next_version} needs your review",
            summary=f"{actor.full_name} submitted commercial proposal v{next_version}. Sign in to review terms and respond.",
            project_title=offer_title,
            who_needs_to_act="Client owner" if recipient_id == str(doc["client_id"]) else "Invited freelancer",
            approval_state="Counter-offer pending review",
            version_label=f"v{next_version}",
            action_url=build_safe_action_url(offer_link),
            cta_label="Review counter-offer",
        ),
        email_idempotency_key=f"offer-received:{request_id}:{recipient_id}:v{next_version}",
        email_event_type="offer_received",
        session_document=doc,
        allowed_recipient_id=recipient_id,
    )
    return _offer_to_response(offer_doc)


async def decide_project_request_offer(
    request_id: str,
    offer_id: str,
    payload: OfferDecisionPayload,
    actor: AuthUser,
) -> ProjectRequestOfferResponse:
    offers_col = project_request_offers_collection()
    requests = project_assignment_requests_collection()
    if offers_col is None or requests is None:
        raise DatabaseError("Negotiation storage is unavailable")

    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    if doc["status"] not in ACTIVE_REQUEST_STATUSES:
        raise ConflictError(f"Cannot decide an offer when request is {doc['status']}")

    offer_doc = offers_col.find_one({"_id": str(offer_id), "request_id": request_id})
    if offer_doc is None:
        raise NotFoundError("Negotiation offer was not found")
    if str(offer_doc["sender_id"]) == actor.id and actor.role != "ADMIN":
        raise InvalidInputError("You cannot accept or reject your own counter-offer")
    if offer_doc.get("decision_status") != "PENDING":
        raise ConflictError("This offer has already been decided")

    now = _now_utc()
    updated_offer = offers_col.find_one_and_update(
        {"_id": str(offer_id), "request_id": request_id, "decision_status": "PENDING"},
        {
            "$set": {
                "decision_status": payload.decision,
                "decision_by_id": actor.id,
                "decision_note": payload.note.strip() if payload.note else None,
                "decision_at": now,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated_offer is None:
        raise ConflictError("This offer was already decided concurrently")

    if payload.decision == "ACCEPTED":
        agreed_terms = {
            "offer_id": str(offer_doc["_id"]),
            "version": int(offer_doc["version"]),
            "proposed_budget": offer_doc["proposed_budget"],
            "currency": offer_doc["currency"],
            "proposed_duration": offer_doc["proposed_duration"],
            "proposed_duration_unit": offer_doc.get("proposed_duration_unit") or "days",
            "proposed_completion_date": offer_doc.get("proposed_completion_date"),
            "milestones": offer_doc.get("milestones") or [],
            "scope_adjustments": offer_doc.get("scope_adjustments"),
            "conditions": offer_doc.get("conditions") or doc.get("conditions"),
            "agreed_at": now,
        }
        requests.update_one(
            {"request_id": request_id, "status": {"$in": list(ACTIVE_REQUEST_STATUSES)}},
            {
                "$set": {
                    "status": "READY_FOR_AGREEMENT",
                    "final_decision": "AGREED",
                    "agreed_offer_id": str(offer_doc["_id"]),
                    "agreed_terms_snapshot": agreed_terms,
                    "responded_at": now,
                    "updated_at": now,
                },
                "$inc": {"version": 1},
            },
        )
    else:
        limit_reached = bool(doc.get("negotiation_limit_reached")) or int(doc.get("counter_offer_count") or 0) >= MAX_COUNTER_OFFERS
        set_on_reject: dict[str, Any] = {"updated_at": now}
        if limit_reached:
            set_on_reject["status"] = "COUNTER_LIMIT_REACHED"
            set_on_reject["final_decision"] = "FINAL_OFFER_REJECTED"
        requests.update_one(
            {"request_id": request_id},
            {"$set": set_on_reject, "$inc": {"version": 1}},
        )
        if limit_reached:
            create_notification(
                recipient_id=str(doc["client_id"]),
                notification_type="PROJECT_NEGOTIATION_LIMIT_REACHED",
                title="Negotiation limit reached",
                message=f"The final counter-offer for \"{doc.get('project_title')}\" was declined. Choose another freelancer or withdraw this request.",
                related_session_id=str(doc["session_id"]),
                link=f"/dashboard/clarification-sessions/{doc['session_id']}/proposal/{request_id}",
            )

    notif_type = (
        "PROJECT_TERMS_AGREED"
        if payload.decision == "ACCEPTED"
        else "PROJECT_COUNTER_OFFER_REJECTED"
    )
    decision_link = (
        f"/dashboard/project-requests/{request_id}"
        if str(offer_doc["sender_id"]) == str(doc["freelancer_id"])
        else f"/dashboard/clarification-sessions/{doc['session_id']}/proposal/{request_id}"
    )
    decision_title = str(doc.get("project_title") or "BriefReady project")
    decision_lower = payload.decision.lower()
    create_notification(
        recipient_id=str(offer_doc["sender_id"]),
        notification_type=notif_type,
        title=f"Counter-offer v{offer_doc['version']} {decision_lower}",
        message=f"{actor.full_name} {decision_lower} counter-offer v{offer_doc['version']} for \"{decision_title}\".",
        related_session_id=str(doc["session_id"]),
        link=decision_link,
        rendered_email=render_approval_or_revision_email(
            subject=f"Counter-offer v{offer_doc['version']} {decision_lower}: {decision_title}",
            heading=f"Counter-offer v{offer_doc['version']} was {decision_lower}",
            summary=(
                f"{actor.full_name} {decision_lower} counter-offer v{offer_doc['version']} for \"{decision_title}\"."
            ),
            project_title=decision_title,
            who_needs_to_act="Client & freelancer (proceed to agreement)" if payload.decision == "ACCEPTED" else "Proposal sender",
            approval_state="Commercial terms agreed" if payload.decision == "ACCEPTED" else "Counter-offer declined",
            version_label=f"v{offer_doc['version']}",
            action_url=build_safe_action_url(decision_link),
            cta_label="Open proposal status",
        ),
        email_idempotency_key=f"offer-decision:{request_id}:{offer_doc['_id']}:{offer_doc['sender_id']}:{decision_lower}",
        email_event_type="offer_decision",
        session_document=doc,
        allowed_recipient_id=str(offer_doc["sender_id"]),
    )
    return _offer_to_response(updated_offer)


def list_request_messages(request_id: str, actor: AuthUser) -> ProjectRequestMessageListResponse:
    _load_authorized_request(request_id, actor)
    msgs_col = project_request_messages_collection()
    if msgs_col is None:
        raise DatabaseError("Request chat storage is unavailable")
    docs = list(msgs_col.find({"request_id": request_id}).sort("created_at", 1))
    unread = sum(1 for d in docs if actor.id not in (d.get("read_by_user_ids") or []))
    return ProjectRequestMessageListResponse(
        request_id=request_id,
        items=[_message_to_response(d) for d in docs],
        unread_count=unread,
    )


def send_request_message(
    request_id: str,
    payload: SendProjectRequestMessagePayload,
    actor: AuthUser,
) -> ProjectRequestMessageResponse:
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    msgs_col = project_request_messages_collection()
    if msgs_col is None:
        raise DatabaseError("Request chat storage is unavailable")

    if payload.idempotency_key:
        existing = msgs_col.find_one(
            {"request_id": request_id, "idempotency_key": payload.idempotency_key}
        )
        if existing is not None:
            return _message_to_response(existing)

    now = _now_utc()
    msg_doc = {
        "_id": str(uuid4()),
        "request_id": request_id,
        "session_id": str(doc["session_id"]),
        "sender_id": actor.id,
        "sender_name": actor.full_name,
        "sender_role": actor.role,
        "content": payload.content.strip(),
        "idempotency_key": payload.idempotency_key,
        "created_at": now,
        "read_by_user_ids": [actor.id],
    }
    try:
        msgs_col.insert_one(msg_doc)
    except DuplicateKeyError:
        existing = msgs_col.find_one(
            {"request_id": request_id, "idempotency_key": payload.idempotency_key}
        )
        if existing is not None:
            return _message_to_response(existing)
        raise DatabaseError("Message could not be saved")

    recipient_id = str(doc["client_id"]) if actor.id == str(doc["freelancer_id"]) else str(doc["freelancer_id"])
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_REQUEST_NEGOTIATION",
        title="New message on project request",
        message=f"{actor.full_name} sent a message regarding \"{doc.get('project_title')}\".",
        related_session_id=str(doc["session_id"]),
        link=(
            f"/dashboard/project-requests/{request_id}"
            if recipient_id == str(doc["freelancer_id"])
            else f"/dashboard/clarification-sessions/{doc['session_id']}/proposal/{request_id}"
        ),
    )
    return _message_to_response(msg_doc)


def mark_request_messages_read(request_id: str, actor: AuthUser) -> dict[str, int]:
    _load_authorized_request(request_id, actor)
    msgs_col = project_request_messages_collection()
    if msgs_col is None:
        raise DatabaseError("Request chat storage is unavailable")
    result = msgs_col.update_many(
        {"request_id": request_id, "read_by_user_ids": {"$ne": actor.id}},
        {"$addToSet": {"read_by_user_ids": actor.id}},
    )
    return {"updated": int(result.modified_count)}


def _build_workflow_response(doc: dict[str, Any], actor: AuthUser) -> ProposalWorkflowStateResponse:
    msgs_col = project_request_messages_collection()
    unread_count = (
        msgs_col.count_documents({"request_id": doc["request_id"], "read_by_user_ids": {"$ne": actor.id}})
        if msgs_col is not None
        else 0
    )
    wf = compute_proposal_workflow_state(doc, unread_count=unread_count)
    return ProposalWorkflowStateResponse(
        request_id=str(doc["request_id"]),
        session_id=str(doc["session_id"]),
        status=doc["status"],
        current_step=wf["current_step"],
        active_section=wf["active_section"],
        workflow_status=wf["workflow_status"],
        completion_state=wf["completion_state"],
        completed_sections=wf["completed_sections"],
        first_incomplete_section=wf["first_incomplete_section"],
        last_visited_at=doc.get("last_visited_at"),
        last_saved_at=doc.get("last_saved_at"),
        proposal_draft=doc.get("proposal_draft"),
        latest_offer_id=wf["latest_offer_id"],
        latest_offer_version=wf["latest_offer_version"],
        negotiation_status=wf["negotiation_status"],
        client_decision=wf["client_decision"],
        freelancer_decision=wf["freelancer_decision"],
        next_action=wf["next_action"],
        resume_target=wf["resume_target"],
        unread_messages_count=unread_count,
        agreement_id=wf["agreement_id"],
        counter_offer_count=int(doc.get("counter_offer_count") or 0),
        max_counter_offers=int(doc.get("max_counter_offers") or MAX_COUNTER_OFFERS),
        negotiation_limit_reached=bool(doc.get("negotiation_limit_reached", False)),
        final_decision=doc.get("final_decision"),
        updated_at=doc["updated_at"],
        version=int(doc.get("version", 1)),
    )


def _require_available_proposal_recipient(freelancer_id: str) -> dict:
    users = users_collection()
    if users is None:
        raise DatabaseError("Freelancer directory is unavailable")
    freelancer = users.find_one({"_id": freelancer_id, "role": "FREELANCER", "status": "ACTIVE"})
    profiles = freelancer_profiles_collection()
    profile = profiles.find_one({"user_id": freelancer_id}, {"availability_status": 1}) if profiles is not None else None
    if not freelancer or (profile or {}).get("availability_status") not in {None, "ACTIVE"}:
        raise ConflictError("This freelancer is no longer available for new proposals. Select another profile.")
    return freelancer


async def create_or_resume_proposal_draft(
    session_id: UUID,
    payload: CreateProposalDraftPayload,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise InvalidInputError("Only clients can create work proposal drafts")
    sessions = clarification_sessions_collection()
    requests = project_assignment_requests_collection()
    briefs = briefs_collection()
    if sessions is None or requests is None:
        raise DatabaseError("Project request storage is unavailable")

    project = sessions.find_one(project_session_query(session_id, actor, "owner"))
    if project is None:
        raise NotFoundError("Project was not found")

    freelancer_id = payload.freelancer_id.strip()
    existing = requests.find_one(
        {
            "session_id": str(session_id),
            "freelancer_id": freelancer_id,
            "status": {"$in": ["DRAFT", "PENDING", "NEGOTIATING", "COUNTER_LIMIT_REACHED", "READY_FOR_AGREEMENT", "ACCEPTED"]},
        },
        sort=[("updated_at", -1)],
    )
    if existing is not None:
        now = _now_utc()
        requests.update_one(
            {"request_id": existing["request_id"]},
            {"$set": {"last_visited_at": now}},
        )
        return await get_project_request_detail(str(existing["request_id"]), actor)

    if project.get("assigned_freelancer_ids"):
        raise ConflictError(
            "A freelancer is already assigned to this project. Revoke the assignment before inviting another."
        )

    freelancer = _require_available_proposal_recipient(freelancer_id)

    feas_report, feas_is_current = await _check_current_feasibility(session_id, actor)
    if feas_report is None:
        raise InvalidInputError(
            "Generate a project feasibility report before starting a work proposal."
        )
    if not feas_is_current:
        raise ConflictError(
            "The project feasibility report is outdated after scope changes. Refresh feasibility before starting a proposal."
        )

    brief_doc = None
    brief_id = project.get("generated_brief_id")
    if briefs is not None and brief_id:
        brief_doc = decrypt_brief_document(briefs.find_one({"brief_id": str(brief_id)}))

    scope_snapshot = _extract_scope_snapshot(project, brief_doc)
    feas_snapshot = _extract_feasibility_snapshot(feas_report)
    client_prev = _client_preview(str(project.get("owner_id") or actor.id))
    project_title = _derive_project_title(project, brief_doc)
    now = _now_utc()
    request_id = str(uuid4())

    if payload.draft is not None:
        initial_draft = payload.draft.model_dump(mode="json", exclude={"expected_version"})
    elif payload.reuse_from_request_id:
        prev_req = requests.find_one(
            {
                "request_id": payload.reuse_from_request_id.strip(),
                "session_id": str(session_id),
                "client_id": str(project.get("owner_id") or actor.id),
            }
        )
        prev_draft = dict(prev_req.get("proposal_draft") or {}) if prev_req else {}
        prev_budget = (prev_req.get("client_budget") or {}) if prev_req else {}
        prev_tl = (prev_req.get("client_target_timeline") or {}) if prev_req else {}
        prev_cond = (prev_req.get("conditions") or {}) if prev_req else {}
        initial_draft = {
            "selected_section": "scope",
            "completed_sections": ["scope"] if prev_req else [],
            "scope_reviewed": True if prev_req else False,
            "budget_amount": prev_draft.get("budget_amount") or prev_budget.get("amount"),
            "currency": prev_draft.get("currency") or prev_budget.get("currency") or "INR",
            "payment_type": prev_draft.get("payment_type") or prev_cond.get("payment_type") or "FIXED",
            "advance_terms": prev_draft.get("advance_terms") or prev_cond.get("advance_terms"),
            "remaining_payment_conditions": prev_draft.get("remaining_payment_conditions") or prev_cond.get("remaining_payment_conditions"),
            "proposed_start_date": prev_draft.get("proposed_start_date") or prev_cond.get("proposed_start_date"),
            "target_completion_date": prev_draft.get("target_completion_date") or prev_tl.get("target_date"),
            "estimated_duration": prev_draft.get("estimated_duration") or prev_tl.get("duration"),
            "duration_unit": prev_draft.get("duration_unit") or prev_tl.get("unit") or "days",
            "delivery_expectations": prev_draft.get("delivery_expectations") or prev_cond.get("delivery_expectations"),
            "revision_rounds": prev_draft.get("revision_rounds") if prev_draft.get("revision_rounds") is not None else prev_cond.get("revision_rounds"),
            "communication_expectations": prev_draft.get("communication_expectations") or prev_cond.get("communication_expectations"),
            "meeting_expectations": prev_draft.get("meeting_expectations") or prev_cond.get("meeting_expectations"),
            "support_requirements": prev_draft.get("support_requirements") or prev_cond.get("support_maintenance_conditions"),
            "conditions_note": prev_draft.get("conditions_note") or prev_cond.get("other_conditions"),
            "message": prev_draft.get("message"),
        }
    else:
        initial_draft = {
            "selected_section": "scope",
            "completed_sections": [],
            "scope_reviewed": False,
            "currency": "INR",
            "payment_type": "FIXED",
            "duration_unit": "days",
        }

    doc = {
        "_id": request_id,
        "request_id": request_id,
        "session_id": str(session_id),
        "client_id": str(project.get("owner_id") or actor.id),
        "freelancer_id": freelancer_id,
        "freelancer_name": str(freelancer.get("full_name") or "Freelancer"),
        "freelancer_email": freelancer.get("email"),
        "status": "DRAFT",
        "source_brief_id": str(brief_id) if brief_id else None,
        "source_feasibility_report_id": feas_snapshot.report_id,
        "source_session_revision": int(project.get("revision", 0)),
        "initial_offer_id": None,
        "agreed_offer_id": None,
        "current_offer_version": 0,
        "agreed_terms_snapshot": None,
        "project_title": project_title,
        "short_description": _short_description(project),
        "project_description": str(project.get("original_request") or ""),
        "project_category": initial_draft.get("project_category"),
        "project_location": initial_draft.get("project_location") or client_prev.location,
        "technologies": scope_snapshot.technical_stack[:12],
        "client_preview": client_prev.model_dump(mode="json"),
        "client_budget": None,
        "client_target_timeline": None,
        "conditions": None,
        "scope_snapshot": scope_snapshot.model_dump(mode="json"),
        "feasibility_snapshot": feas_snapshot.model_dump(mode="json"),
        "proposal_draft": initial_draft,
        "current_step": "proposal_details",
        "active_section": initial_draft.get("selected_section") or "scope",
        "last_visited_at": now,
        "last_saved_at": now,
        "decision_reason": None,
        "requested_at": now,
        "responded_at": None,
        "expires_at": None,
        "updated_at": now,
        "version": 1,
        "counter_offer_count": 0,
        "max_counter_offers": MAX_COUNTER_OFFERS,
        "negotiation_limit_reached": False,
        "final_decision": None,
    }
    requests.insert_one(doc)
    return await get_project_request_detail(request_id, actor)


def save_proposal_draft(
    request_id: str,
    payload: ProposalDraftPayload,
    actor: AuthUser,
) -> ProposalWorkflowStateResponse:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = _load_authorized_request(request_id, actor)
    if actor.role == "CLIENT" and str(doc.get("client_id")) != actor.id:
        raise NotFoundError("Project request was not found")
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise InvalidInputError("Only the project client can edit the proposal draft")
    if doc.get("status") != "DRAFT":
        raise ConflictError("Submitted proposals cannot be edited as a draft; use negotiation offers instead.")

    existing_draft = dict(doc.get("proposal_draft") or {})
    updates = payload.model_dump(mode="json", exclude_unset=True, exclude={"expected_version"})
    merged_draft = {**existing_draft, **updates}

    now = _now_utc()
    set_fields: dict[str, Any] = {
        "proposal_draft": merged_draft,
        "last_saved_at": now,
        "last_visited_at": now,
        "updated_at": now,
    }
    if merged_draft.get("selected_section"):
        set_fields["active_section"] = merged_draft["selected_section"]
    if merged_draft.get("project_category") is not None:
        set_fields["project_category"] = merged_draft["project_category"]
    if merged_draft.get("project_location") is not None:
        set_fields["project_location"] = merged_draft["project_location"]

    budget_amt = merged_draft.get("budget_amount")
    if isinstance(budget_amt, (int, float)) and budget_amt > 0:
        set_fields["client_budget"] = {
            "amount": float(budget_amt),
            "currency": str(merged_draft.get("currency") or "INR"),
        }
    if merged_draft.get("estimated_duration") or merged_draft.get("target_completion_date"):
        set_fields["client_target_timeline"] = {
            "duration": merged_draft.get("estimated_duration"),
            "unit": merged_draft.get("duration_unit") or "days",
            "target_date": merged_draft.get("target_completion_date"),
        }

    cond_fields = {
        "payment_type": merged_draft.get("payment_type") or "FIXED",
        "advance_terms": merged_draft.get("advance_terms"),
        "remaining_payment_conditions": merged_draft.get("remaining_payment_conditions"),
        "proposed_start_date": merged_draft.get("proposed_start_date"),
        "delivery_expectations": merged_draft.get("delivery_expectations"),
        "revision_rounds": merged_draft.get("revision_rounds"),
        "communication_expectations": merged_draft.get("communication_expectations"),
        "meeting_expectations": merged_draft.get("meeting_expectations"),
        "support_maintenance_conditions": merged_draft.get("support_requirements"),
        "other_conditions": merged_draft.get("conditions_note"),
    }
    set_fields["conditions"] = WorkProposalConditions.model_validate(cond_fields).model_dump(mode="json")

    query: dict[str, Any] = {"request_id": request_id, "status": "DRAFT"}
    if payload.expected_version is not None:
        query["version"] = payload.expected_version

    updated = requests.find_one_and_update(
        query,
        {"$set": set_fields, "$inc": {"version": 1}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Proposal draft was modified concurrently; reload the latest saved state.")
    return _build_workflow_response(updated, actor)


async def submit_proposal_draft(
    request_id: str,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    requests = project_assignment_requests_collection()
    offers_col = project_request_offers_collection()
    if requests is None or offers_col is None:
        raise DatabaseError("Project request storage is unavailable")

    doc = _load_authorized_request(request_id, actor)
    if actor.role == "CLIENT" and str(doc.get("client_id")) != actor.id:
        raise NotFoundError("Project request was not found")
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise InvalidInputError("Only the project client can submit a proposal draft")

    # Idempotent if already submitted
    if doc.get("status") == "PENDING":
        return await get_project_request_detail(request_id, actor)
    if doc.get("status") != "DRAFT":
        raise ConflictError(f"Cannot submit a proposal in {doc.get('status')} status")

    draft = dict(doc.get("proposal_draft") or {})
    budget_amt = draft.get("budget_amount")
    currency = str(draft.get("currency") or "INR").strip()
    if not isinstance(budget_amt, (int, float)) or budget_amt <= 0:
        raise InvalidInputError("Enter a positive proposed budget before submitting.")
    if not draft.get("estimated_duration") and not draft.get("target_completion_date"):
        raise InvalidInputError("Provide an estimated duration or target completion date before submitting.")

    milestones = draft.get("milestones") or []
    if milestones:
        amounts = [m.get("amount") for m in milestones if isinstance(m, dict) and m.get("amount") is not None]
        if amounts and len(amounts) == len(milestones):
            total_ms = sum(float(a) for a in amounts)
            if abs(total_ms - float(budget_amt)) > 0.01:
                raise InvalidInputError(
                    f"Milestone amounts ({total_ms:,.2f}) must reconcile with total proposed budget ({float(budget_amt):,.2f})."
                )

    session_uuid = UUID(str(doc["session_id"]))
    sessions = clarification_sessions_collection()
    if sessions is None:
        raise DatabaseError("Project storage is unavailable")
    project = sessions.find_one(project_session_query(session_uuid, actor, "owner"))
    if project is None:
        raise NotFoundError("Project was not found")
    if project.get("assigned_freelancer_ids"):
        raise ConflictError("This project already has an assigned freelancer.")
    _require_available_proposal_recipient(str(doc["freelancer_id"]))
    feas_report, feas_is_current = await _check_current_feasibility(session_uuid, actor)
    if feas_report is None:
        raise InvalidInputError("Generate a project feasibility report before submitting a proposal.")
    if not feas_is_current:
        raise ConflictError("The project feasibility report is outdated after scope changes. Refresh feasibility first.")

    now = _now_utc()
    offer_id = str(uuid4())
    cond_data = doc.get("conditions") or {
        "payment_type": draft.get("payment_type") or "FIXED",
        "advance_terms": draft.get("advance_terms"),
        "remaining_payment_conditions": draft.get("remaining_payment_conditions"),
        "proposed_start_date": draft.get("proposed_start_date"),
        "delivery_expectations": draft.get("delivery_expectations"),
        "revision_rounds": draft.get("revision_rounds"),
        "communication_expectations": draft.get("communication_expectations"),
        "meeting_expectations": draft.get("meeting_expectations"),
        "support_maintenance_conditions": draft.get("support_requirements"),
        "other_conditions": draft.get("conditions_note"),
    }

    expected_version = int(doc.get("version", 1))
    updated = requests.find_one_and_update(
        {"request_id": request_id, "status": "DRAFT", "version": expected_version},
        {
            "$set": {
                "status": "PENDING",
                "initial_offer_id": offer_id,
                "current_offer_version": 1,
                "client_budget": {"amount": float(budget_amt), "currency": currency},
                "client_target_timeline": {
                    "duration": draft.get("estimated_duration"),
                    "unit": draft.get("duration_unit") or "days",
                    "target_date": draft.get("target_completion_date"),
                },
                "conditions": cond_data,
                "current_step": "freelancer_response",
                "active_section": None,
                "requested_at": now,
                "last_saved_at": now,
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Proposal state changed concurrently; reload and retry.")

    offers_col.insert_one(
        {
            "_id": offer_id,
            "offer_id": offer_id,
            "request_id": request_id,
            "version": 1,
            "sender_id": str(doc["client_id"]),
            "sender_name": str((doc.get("client_preview") or {}).get("full_name") or actor.full_name),
            "sender_role": "CLIENT",
            "proposed_budget": float(budget_amt),
            "currency": currency,
            "proposed_duration": int(draft.get("estimated_duration") or 30),
            "proposed_duration_unit": draft.get("duration_unit") or "days",
            "proposed_completion_date": draft.get("target_completion_date"),
            "milestones": milestones,
            "scope_adjustments": None,
            "assumptions": None,
            "exclusions": None,
            "conditions": cond_data,
            "message": str(draft.get("message") or "").strip() or "Initial client work proposal.",
            "decision_status": "PENDING",
            "decision_by_id": None,
            "decision_note": None,
            "decision_at": None,
            "created_at": now,
        }
    )

    msg_text = str(draft.get("message") or "").strip()
    if msg_text:
        msgs_col = project_request_messages_collection()
        if msgs_col is not None:
            msgs_col.insert_one(
                {
                    "_id": str(uuid4()),
                    "request_id": request_id,
                    "session_id": str(doc["session_id"]),
                    "sender_id": actor.id,
                    "sender_name": actor.full_name,
                    "sender_role": actor.role,
                    "content": msg_text,
                    "created_at": now,
                    "read_by_user_ids": [actor.id],
                }
            )

    draft_link = f"/dashboard/project-requests/{request_id}"
    draft_title = str(doc.get("project_title") or "BriefReady project")
    create_notification(
        recipient_id=str(doc["freelancer_id"]),
        notification_type="PROJECT_PROPOSAL_RECEIVED",
        title="New work proposal received",
        message=(
            f"New work proposal received from {actor.full_name}. "
            "Review the project brief, feasibility report, and commercial terms."
        ),
        related_session_id=str(doc["session_id"]),
        link=draft_link,
        rendered_email=render_freelancer_invitation_email(
            project_title=draft_title,
            client_name=actor.full_name,
            invitation_message=msg_text,
            status="PENDING",
            expires_at=doc.get("expires_at"),
            request_url=build_safe_action_url(draft_link),
        ),
        email_idempotency_key=f"invitation-received:{request_id}:{doc['freelancer_id']}:v{int(doc.get('version') or 1) + 1}",
        email_event_type="freelancer_invited",
        session_document=doc,
        allowed_recipient_id=str(doc["freelancer_id"]),
    )

    return await get_project_request_detail(request_id, actor)


def get_proposal_workflow_state(request_id: str, actor: AuthUser) -> ProposalWorkflowStateResponse:
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    return _build_workflow_response(doc, actor)


def update_proposal_workflow_state(
    request_id: str,
    payload: WorkflowStateUpdatePayload,
    actor: AuthUser,
) -> ProposalWorkflowStateResponse:
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    wf = compute_proposal_workflow_state(doc)
    now = _now_utc()
    set_fields: dict[str, Any] = {}
    if payload.mark_visited:
        set_fields["last_visited_at"] = now

    if doc.get("status") == "DRAFT":
        if payload.active_section:
            if payload.active_section == "review" and not wf["completion_state"].get("proposal_details"):
                raise InvalidInputError("Complete required scope, budget, and timeline sections before reviewing.")
            set_fields["active_section"] = payload.active_section
            draft = dict(doc.get("proposal_draft") or {})
            draft["selected_section"] = payload.active_section
            set_fields["proposal_draft"] = draft
        if payload.current_step:
            if payload.current_step == "review_proposal" and not wf["completion_state"].get("proposal_details"):
                raise InvalidInputError("Complete required scope, budget, and timeline sections before reviewing.")
            if payload.current_step in {"freelancer_response", "negotiation", "final_terms", "agreement"}:
                raise InvalidInputError("Submit the proposal before advancing to later workflow steps.")
            set_fields["current_step"] = payload.current_step
    elif payload.current_step and payload.current_step != wf["current_step"]:
        # Allow navigating back to review submitted details, but never skip ahead of backend state
        allowed_submitted = {"proposal_details", "review_proposal", wf["current_step"]}
        if payload.current_step not in allowed_submitted:
            raise InvalidInputError("Cannot skip ahead of the current backend workflow state.")

    if set_fields:
        updated = requests.find_one_and_update(
            {"request_id": request_id},
            {"$set": set_fields},
            return_document=ReturnDocument.AFTER,
        )
        if updated is not None:
            doc = updated

    return _build_workflow_response(doc, actor)


def list_client_proposals(actor: AuthUser, session_id: UUID | None = None) -> ClientProposalListResponse:
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise NotFoundError("Client proposals are not available for this account")
    requests = project_assignment_requests_collection()
    offers_col = project_request_offers_collection()
    msgs_col = project_request_messages_collection()
    profiles_col = freelancer_profiles_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")

    query: dict[str, Any] = {} if actor.role == "ADMIN" else {"client_id": actor.id}
    if session_id is not None:
        query["session_id"] = str(session_id)

    docs = [_expire_if_needed(d) for d in requests.find(query).sort("updated_at", -1)]
    items: list[ClientProposalSummaryItem] = []
    action_required_count = 0

    for doc in docs:
        req_id = str(doc["request_id"])
        offers = (
            list(offers_col.find({"request_id": req_id}).sort("version", -1))
            if offers_col is not None
            else []
        )
        unread = (
            msgs_col.count_documents({"request_id": req_id, "read_by_user_ids": {"$ne": actor.id}})
            if msgs_col is not None
            else 0
        )
        wf = compute_proposal_workflow_state(doc, offers=offers, unread_count=unread)
        latest_offer = offers[0] if offers else None
        budget_info = doc.get("client_budget") if isinstance(doc.get("client_budget"), dict) else {}
        tl_info = doc.get("client_target_timeline") if isinstance(doc.get("client_target_timeline"), dict) else {}

        latest_budget = (
            float(latest_offer["proposed_budget"])
            if latest_offer and latest_offer.get("proposed_budget") is not None
            else (float(budget_info["amount"]) if budget_info.get("amount") is not None else None)
        )
        latest_currency = (
            str(latest_offer["currency"])
            if latest_offer and latest_offer.get("currency")
            else (str(budget_info["currency"]) if budget_info.get("currency") else None)
        )
        latest_duration = (
            int(latest_offer["proposed_duration"])
            if latest_offer and latest_offer.get("proposed_duration") is not None
            else (int(tl_info["duration"]) if tl_info.get("duration") is not None else None)
        )
        latest_duration_unit = (
            str(latest_offer["proposed_duration_unit"])
            if latest_offer and latest_offer.get("proposed_duration_unit")
            else (str(tl_info["unit"]) if tl_info.get("unit") else None)
        )
        latest_completion_date = (
            latest_offer.get("proposed_completion_date")
            if latest_offer and latest_offer.get("proposed_completion_date")
            else tl_info.get("target_date")
        )

        needs_action = wf["workflow_status"] in {
            "DRAFT_IN_PROGRESS",
            "READY_TO_SUBMIT",
            "COUNTER_OFFER_RECEIVED",
            "NEGOTIATION_IN_PROGRESS",
            "READY_FOR_AGREEMENT",
        } or unread > 0
        if needs_action:
            action_required_count += 1

        avatar_url = None
        if profiles_col is not None:
            prof = profiles_col.find_one({"user_id": str(doc["freelancer_id"])})
            if prof:
                avatar_url = prof.get("avatar_url") or prof.get("profile_image_url")

        last_activity = doc.get("last_saved_at") or doc.get("updated_at") or doc.get("requested_at")
        items.append(
            ClientProposalSummaryItem(
                request_id=req_id,
                session_id=str(doc["session_id"]),
                project_title=str(doc.get("project_title") or "Untitled Project"),
                freelancer_id=str(doc["freelancer_id"]),
                freelancer_name=doc.get("freelancer_name"),
                freelancer_email=doc.get("freelancer_email"),
                freelancer_avatar_url=avatar_url,
                latest_budget=latest_budget,
                latest_currency=latest_currency,
                latest_duration=latest_duration,
                latest_duration_unit=latest_duration_unit,
                latest_completion_date=latest_completion_date,
                status=doc["status"],
                workflow_status=wf["workflow_status"],
                current_step=wf["current_step"],
                next_action=wf["next_action"],
                resume_target=wf["resume_target"],
                unread_messages_count=unread,
                needs_client_action=needs_action,
                agreement_id=wf["agreement_id"],
                counter_offer_count=int(doc.get("counter_offer_count") or 0),
                max_counter_offers=int(doc.get("max_counter_offers") or MAX_COUNTER_OFFERS),
                negotiation_limit_reached=bool(doc.get("negotiation_limit_reached", False)),
                final_decision=doc.get("final_decision"),
                last_activity_at=last_activity,
                updated_at=doc["updated_at"],
            )
        )

    items.sort(key=lambda item: (not item.needs_client_action, -item.updated_at.timestamp()))
    return ClientProposalListResponse(
        items=items,
        total=len(items),
        action_required_count=action_required_count,
    )


async def change_freelancer_for_request(
    request_id: str,
    payload: ChangeFreelancerPayload,
    actor: AuthUser,
) -> ProjectRequestDetailResponse:
    """Close the current request as FREELANCER_CHANGED while preserving all offers, messages, brief, and feasibility."""
    requests = project_assignment_requests_collection()
    if requests is None:
        raise DatabaseError("Project request storage is unavailable")
    doc = _expire_if_needed(_load_authorized_request(request_id, actor))
    if actor.role == "CLIENT" and str(doc["client_id"]) != actor.id:
        raise NotFoundError("Project request was not found")
    if actor.role not in {"CLIENT", "ADMIN"}:
        raise InvalidInputError("Only the project client can change the freelancer")

    changeable = ACTIVE_REQUEST_STATUSES | {"DRAFT"}
    if doc["status"] not in changeable:
        raise ConflictError(f"Cannot change freelancer for a request in {doc['status']} status")

    was_draft = doc["status"] == "DRAFT"
    now = _now_utc()
    expected_version = int(doc.get("version", 1))
    updated = requests.find_one_and_update(
        {"request_id": request_id, "status": {"$in": list(changeable)}, "version": expected_version},
        {
            "$set": {
                "status": "FREELANCER_CHANGED",
                "final_decision": "FREELANCER_CHANGED",
                "decision_reason": payload.reason.strip() if payload.reason else "Client chose to select another freelancer.",
                "responded_at": now,
                "updated_at": now,
            },
            "$inc": {"version": 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Project request state changed concurrently; reload and retry")

    if not was_draft:
        create_notification(
            recipient_id=str(doc["freelancer_id"]),
            notification_type="PROJECT_FREELANCER_CHANGED",
            title="Project engagement closed",
            message=f"The client selected another collaborator for \"{doc.get('project_title')}\".",
            related_session_id=str(doc["session_id"]),
            link="/dashboard/project-requests",
        )
    return await get_project_request_detail(request_id, actor)
