"""Phase 3 Official Agreement Generation, Versioning, Dual-Signature Execution, Project Activation & Amendments."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import logging
from typing import Any
from uuid import UUID, uuid4

logger = logging.getLogger(__name__)

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.database.mongodb import (
    assignment_audit_logs_collection,
    clarification_sessions_collection,
    project_activations_collection,
    project_agreement_amendments_collection,
    project_agreement_events_collection,
    project_agreement_signatures_collection,
    project_agreement_versions_collection,
    project_agreements_collection,
    project_assignment_requests_collection,
    project_milestone_proposals_collection,
    project_request_offers_collection,
)
from app.integrations.signature_provider import create_signing_request
from app.schemas.auth_schema import AuthUser
from app.schemas.project_agreement_schema import (
    AgreementEventDetail,
    AgreementRevisionRequestPayload,
    AgreementSignatureDetail,
    AgreementSigningSessionPayload,
    AgreementVersionDetail,
    CreateFormalAmendmentPayload,
    ExecutionStatusResponse,
    FormalAmendmentDetail,
    ProjectAgreementMilestone,
    ProjectAgreementQuotation,
    ProjectAgreementResponse,
    ProjectAgreementScheduleA,
    ProjectAgreementScheduleC,
    ProjectAgreementUpdateRequest,
)
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import (
    render_approval_or_revision_email,
    render_project_assignment_email,
)
from app.services.clarification_session_service import _commit_session_assignment_change
from app.services.notification_service import create_notification
from app.services.project_agreement_service import (
    _compute_document_hash,
    _default_milestones,
    _to_response,
)
from app.services.project_request_service import _load_authorized_request
from app.utils.exceptions import (
    ConflictError,
    DatabaseError,
    ForbiddenError,
    InvalidInputError,
    NotFoundError,
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _record_event(
    *,
    agreement_id: str,
    version: int,
    actor_id: str,
    actor_role: str,
    event_type: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    events = project_agreement_events_collection()
    if events is None:
        return
    events.insert_one(
        {
            "_id": str(uuid4()),
            "event_id": str(uuid4()),
            "agreement_id": agreement_id,
            "version": int(version),
            "actor_id": actor_id,
            "actor_role": actor_role,
            "event_type": event_type,
            "event_metadata": metadata or {},
            "timestamp": _now(),
        }
    )


def _save_immutable_version(doc: dict[str, Any]) -> None:
    versions = project_agreement_versions_collection()
    if versions is None:
        return
    ver_doc = {
        "_id": f"{doc['_id']}:v{int(doc['version'])}",
        "agreement_id": str(doc["_id"]),
        "session_id": str(doc["session_id"]),
        "version": int(doc["version"]),
        "workflow_state": str(doc.get("workflow_state") or "DRAFT"),
        "document_hash": str(doc.get("document_hash") or _compute_document_hash(doc)),
        "snapshot": {
            "project_type": doc.get("project_type"),
            "city_state": doc.get("city_state"),
            "quotation": doc.get("quotation"),
            "schedule_a": doc.get("schedule_a"),
            "milestones": doc.get("milestones"),
            "schedule_c": doc.get("schedule_c"),
        },
        "created_at": doc.get("updated_at") or _now(),
        "frozen_at": doc.get("frozen_at"),
        "executed_at": doc.get("locked_at"),
    }
    try:
        versions.insert_one(ver_doc)
    except DuplicateKeyError:
        versions.update_one(
            {"agreement_id": str(doc["_id"]), "version": int(doc["version"])},
            {
                "$set": {
                    "workflow_state": ver_doc["workflow_state"],
                    "frozen_at": ver_doc["frozen_at"],
                    "executed_at": ver_doc["executed_at"],
                }
            },
        )


def _load_authorized_agreement(agreement_id: str, actor: AuthUser) -> tuple[dict[str, Any], dict[str, Any]]:
    agreements = project_agreements_collection()
    sessions = clarification_sessions_collection()
    if agreements is None or sessions is None:
        raise DatabaseError("Agreement storage is unavailable")
    doc = agreements.find_one({"_id": str(agreement_id)})
    if doc is None:
        raise NotFoundError("Project agreement was not found")
    session_doc = sessions.find_one({"_id": str(doc["session_id"])})
    if session_doc is None:
        raise NotFoundError("Project session was not found")

    if actor.role == "ADMIN":
        return doc, session_doc
    if actor.id in {str(doc.get("client_id") or session_doc.get("owner_id") or ""), str(doc.get("freelancer_id") or "")}:
        return doc, session_doc
    if actor.id in [str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or [])]:
        return doc, session_doc
    raise NotFoundError("Project agreement was not found")


def generate_agreement_from_request(request_id: str, actor: AuthUser) -> ProjectAgreementResponse:
    req = _load_authorized_request(request_id, actor)
    sessions = clarification_sessions_collection()
    agreements = project_agreements_collection()
    activations = project_activations_collection()
    if sessions is None or agreements is None:
        raise DatabaseError("Agreement storage is unavailable")

    session_id = str(req["session_id"])
    session_doc = sessions.find_one({"_id": session_id})
    if session_doc is None:
        raise NotFoundError("Project session was not found")

    existing = agreements.find_one({"request_id": request_id}) or agreements.find_one({"session_id": session_id})
    if existing is not None and req.get("status") in {"READY_FOR_AGREEMENT", "ACCEPTED"}:
        return _to_response(existing, session_doc)

    if req.get("status") != "READY_FOR_AGREEMENT":
        raise ConflictError(
            "Official agreement can only be generated when the project request is READY_FOR_AGREEMENT."
        )
    agreed_offer_id = req.get("agreed_offer_id")
    if not agreed_offer_id:
        raise InvalidInputError("No mutually accepted commercial offer was found for this request.")

    offers_col = project_request_offers_collection()
    if offers_col is not None:
        offer_doc = offers_col.find_one({"_id": str(agreed_offer_id), "request_id": request_id})
        if offer_doc is None or offer_doc.get("decision_status") != "ACCEPTED":
            raise ConflictError("Agreed offer is missing or not in ACCEPTED status.")
    else:
        offer_doc = None

    if activations is not None:
        existing_act = activations.find_one({"session_id": session_id})
        if existing_act and str(existing_act.get("request_id")) != request_id:
            raise ConflictError("This project is already activated under another agreement.")

    terms = req.get("agreed_terms_snapshot") or {}
    conditions = terms.get("conditions") or req.get("conditions") or {}
    budget_val = terms.get("proposed_budget")
    curr = str(terms.get("currency") or "INR")
    total_fee_str = f"{curr} {budget_val:,.0f}" if isinstance(budget_val, (int, float)) else ""
    dur = terms.get("proposed_duration")
    dur_unit = terms.get("proposed_duration_unit") or "days"
    duration_str = f"{dur} {dur_unit}" if dur else ""

    payment_type = str(conditions.get("payment_type") or "MILESTONE").upper()
    pricing_method = (
        "HOURLY" if payment_type == "HOURLY" else "DAILY" if payment_type == "RETAINER" else "FIXED_PRICE"
    )
    mp_col = project_milestone_proposals_collection()
    accepted_mp = mp_col.find_one({"request_id": request_id, "status": "ACCEPTED"}) if mp_col is not None else None
    if accepted_mp is not None:
        curr = str(accepted_mp.get("currency") or curr)
        total_fee_str = f"{curr} {accepted_mp['total_amount']}"
        raw_mp_ms = list(accepted_mp.get("milestones") or [])
        milestones = [
            ProjectAgreementMilestone(
                code=str(m.get("milestone_id") or f"M{idx + 1}"),
                trigger=str(m.get("title") or f"Milestone {idx + 1}"),
                fee=f"{curr} {m.get('amount')} ({m.get('percentage')}%)",
                due_date=str(m.get("due_date") or "TBD"),
            ).model_dump()
            for idx, m in enumerate(raw_mp_ms)
        ]
    else:
        raw_ms = terms.get("milestones") or []
        milestones = (
            [
                ProjectAgreementMilestone(
                    code=f"M{idx + 1}",
                    trigger=str(m.get("title") or f"Milestone {idx + 1}"),
                    fee=f"{curr} {m['amount']:,.0f}" if m.get("amount") is not None else "Per schedule",
                    due_date=f"{m['duration_days']} days" if m.get("duration_days") else "TBD",
                ).model_dump()
                for idx, m in enumerate(raw_ms)
            ]
            if raw_ms
            else [m.model_dump() for m in _default_milestones()]
        )

    scope_snap = req.get("scope_snapshot") or {}
    confirmed_lines = [
        str(r.get("text") or r.get("title") or "")
        for r in (scope_snap.get("confirmed_requirements") or [])
        if str(r.get("text") or r.get("title") or "").strip()
    ]
    deliverables = [str(d) for d in (scope_snap.get("deliverables") or [])]

    now = _now()
    agreement_id = f"AGR-{str(uuid4())[:8].upper()}"
    doc = {
        "_id": agreement_id,
        "session_id": session_id,
        "request_id": request_id,
        "agreed_offer_id": str(agreed_offer_id),
        "client_id": str(req["client_id"]),
        "freelancer_id": str(req["freelancer_id"]),
        "version": 1,
        "workflow_state": "DRAFT",
        "template_id": "briefready-psa-v1",
        "template_version": "1.0",
        "project_type": "SOFTWARE",
        "city_state": str(req.get("project_location") or ""),
        "quotation": ProjectAgreementQuotation(
            total_fee=total_fee_str,
            pricing_method=pricing_method,  # type: ignore[arg-type]
            advance_payment=str(conditions.get("advance_terms") or "40%"),
            milestone_payments="30%",
            final_payment="30%",
            estimated_duration=duration_str,
            revisions_included=int(conditions["revision_rounds"]) if conditions.get("revision_rounds") is not None else 2,
        ).model_dump(),
        "schedule_a": ProjectAgreementScheduleA(
            project_title=str(req.get("project_title") or "")[:190],
            project_description=str(req.get("project_description") or "")[:1900],
            client_requirements="\n".join(f"• {line}" for line in confirmed_lines)[:1900],
            deliverables="\n".join(f"• {d}" for d in deliverables)[:1900],
            tech_stack=", ".join(scope_snap.get("technical_stack") or [])[:1900],
            exclusions=", ".join(scope_snap.get("scope_exclusions") or [])[:1900],
            start_date=str(conditions.get("proposed_start_date") or ""),
            estimated_completion=str(terms.get("proposed_completion_date") or ""),
            client_dependencies=", ".join(scope_snap.get("dependencies") or [])[:1900],
        ).model_dump(),
        "milestones": milestones,
        "accepted_milestone_proposal_id": accepted_mp["proposal_id"] if accepted_mp else None,
        "accepted_milestone_proposal_version": int(accepted_mp["version"]) if accepted_mp else None,
        "schedule_b": {
            "total_fee": accepted_mp["total_amount"] if accepted_mp else budget_val,
            "currency": curr,
            "estimated_duration": dur,
            "duration_unit": dur_unit,
            "proposed_start_date": conditions.get("proposed_start_date"),
            "proposed_completion_date": terms.get("proposed_completion_date"),
            "milestones": accepted_mp["milestones"] if accepted_mp else raw_ms,
        },
        "schedule_c": ProjectAgreementScheduleC().model_dump(),
        "client_acceptance": None,
        "freelancer_acceptance": None,
        "client_reviewed_at": None,
        "freelancer_reviewed_at": None,
        "revision_requests": [],
        "amendment_history": [],
        "frozen_at": None,
        "locked_at": None,
        "updated_at": now,
    }
    doc["document_hash"] = _compute_document_hash(doc)
    agreements.insert_one(doc)
    _save_immutable_version(doc)
    _record_event(
        agreement_id=agreement_id,
        version=1,
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="AGREEMENT_DRAFT_CREATED",
        metadata={"request_id": request_id, "agreed_offer_id": str(agreed_offer_id)},
    )

    agreement_link = f"/dashboard/agreements/{agreement_id}"
    agreement_title = str(req.get("project_title") or "BriefReady project")
    for recipient in (str(req["client_id"]), str(req["freelancer_id"])):
        if recipient != actor.id:
            create_notification(
                recipient_id=recipient,
                notification_type="AGREEMENT_DRAFT_CREATED",
                title="Project Agreement draft generated",
                message=f"{actor.full_name} generated the Project Services Agreement draft for \"{agreement_title}\".",
                related_session_id=session_id,
                link=agreement_link,
                session_document=session_doc,
                allowed_recipient_id=recipient,
                rendered_email=render_approval_or_revision_email(
                    subject=f"Project agreement draft ready: {agreement_title}",
                    heading="Project Services Agreement draft ready for review",
                    summary=f"{actor.full_name} generated the agreement draft (v1). Sign in to review commercial terms and accept.",
                    project_title=agreement_title,
                    who_needs_to_act="Client and freelancer",
                    approval_state="Draft v1 — awaiting signatures",
                    version_label="v1",
                    action_url=build_safe_action_url(agreement_link),
                    cta_label="Review agreement draft",
                ),
                email_idempotency_key=f"agreement-draft:{agreement_id}:{recipient}:v1",
                email_event_type="agreement_draft_created",
            )
    return _to_response(doc, session_doc)


def get_agreement_by_id(agreement_id: str, actor: AuthUser) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    return _to_response(doc, session_doc)


def list_agreement_versions(agreement_id: str, actor: AuthUser) -> list[AgreementVersionDetail]:
    doc, _ = _load_authorized_agreement(agreement_id, actor)
    versions = project_agreement_versions_collection()
    if versions is None:
        return [
            AgreementVersionDetail(
                agreement_id=str(doc["_id"]),
                version=int(doc.get("version") or 1),
                workflow_state=doc.get("workflow_state") or "DRAFT",
                document_hash=str(doc.get("document_hash") or _compute_document_hash(doc)),
                created_at=doc.get("updated_at") or _now(),
                frozen_at=doc.get("frozen_at"),
                executed_at=doc.get("locked_at"),
            )
        ]
    rows = list(versions.find({"agreement_id": str(doc["_id"])}).sort("version", -1))
    return [
        AgreementVersionDetail(
            agreement_id=str(r["agreement_id"]),
            version=int(r["version"]),
            workflow_state=r.get("workflow_state") or "DRAFT",
            document_hash=str(r["document_hash"]),
            created_at=r["created_at"],
            frozen_at=r.get("frozen_at"),
            executed_at=r.get("executed_at"),
        )
        for r in rows
    ]


def mark_agreement_reviewed(agreement_id: str, actor: AuthUser) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    if doc.get("workflow_state") == "EXECUTED" or (doc.get("client_acceptance") and doc.get("freelancer_acceptance")):
        raise ConflictError("Executed agreements cannot be moved back to review.")
    agreements = project_agreements_collection()
    assert agreements is not None

    now = _now()
    client_id = str(doc.get("client_id") or session_doc.get("owner_id") or "")
    freelancer_id = str(doc.get("freelancer_id") or "")
    field = "client_reviewed_at" if actor.id == client_id else "freelancer_reviewed_at" if actor.id == freelancer_id else None
    if not field:
        raise ForbiddenError("Only agreement participants can mark review complete.")

    other_reviewed = doc.get("freelancer_reviewed_at" if field == "client_reviewed_at" else "client_reviewed_at")
    next_state = "READY_TO_SIGN" if other_reviewed else "IN_REVIEW"
    updated = agreements.find_one_and_update(
        {"_id": str(doc["_id"]), "version": int(doc.get("version") or 1)},
        {"$set": {field: now, "workflow_state": next_state, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Agreement version changed concurrently.")
    _record_event(
        agreement_id=str(doc["_id"]),
        version=int(updated["version"]),
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="AGREEMENT_REVIEW_COMPLETED",
    )
    return _to_response(updated, session_doc)


def add_agreement_revision_request(
    agreement_id: str,
    payload: AgreementRevisionRequestPayload,
    actor: AuthUser,
) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    if doc.get("frozen_at") or doc.get("workflow_state") == "EXECUTED":
        raise ConflictError("Frozen or executed agreements require a formal amendment.")
    agreements = project_agreements_collection()
    assert agreements is not None

    now = _now()
    entry = {
        "revision_request_id": str(uuid4()),
        "section": payload.section.strip(),
        "description": payload.description.strip(),
        "requested_correction": payload.requested_correction.strip(),
        "requested_by_id": actor.id,
        "requested_by_name": actor.full_name,
        "requested_by_role": actor.role,
        "status": "OPEN",
        "created_at": now,
    }
    updated = agreements.find_one_and_update(
        {"_id": str(doc["_id"]), "version": int(doc.get("version") or 1)},
        {
            "$push": {"revision_requests": entry},
            "$set": {"workflow_state": "REVISION_REQUESTED", "updated_at": now},
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Agreement version changed concurrently.")
    _record_event(
        agreement_id=str(doc["_id"]),
        version=int(updated["version"]),
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="AGREEMENT_REVISION_REQUESTED",
        metadata={"section": entry["section"]},
    )
    return _to_response(updated, session_doc)


def create_agreement_revision_version(
    agreement_id: str,
    reason: str,
    payload: ProjectAgreementUpdateRequest,
    actor: AuthUser,
) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    if doc.get("workflow_state") == "EXECUTED":
        raise ConflictError("Executed agreements cannot be revised directly; create a formal amendment.")
    agreements = project_agreements_collection()
    assert agreements is not None

    now = _now()
    next_version = int(doc.get("version") or 1) + 1
    milestones = payload.milestones if payload.milestones else _default_milestones()
    resolved_requests = [{**r, "status": "RESOLVED"} for r in (doc.get("revision_requests") or [])]

    update_fields = {
        "version": next_version,
        "workflow_state": "IN_REVIEW",
        "project_type": payload.project_type,
        "city_state": payload.city_state,
        "quotation": payload.quotation.model_dump(),
        "schedule_a": payload.schedule_a.model_dump(),
        "milestones": [m.model_dump() for m in milestones],
        "schedule_c": payload.schedule_c.model_dump(),
        "client_acceptance": None,
        "freelancer_acceptance": None,
        "client_reviewed_at": None,
        "freelancer_reviewed_at": None,
        "frozen_at": None,
        "revision_requests": resolved_requests,
        "updated_at": now,
    }
    candidate = {**doc, **update_fields}
    update_fields["document_hash"] = _compute_document_hash(candidate)

    updated = agreements.find_one_and_update(
        {"_id": str(doc["_id"]), "version": int(doc.get("version") or 1)},
        {"$set": update_fields},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Agreement version changed concurrently.")
    _save_immutable_version(updated)
    _record_event(
        agreement_id=str(doc["_id"]),
        version=next_version,
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="AGREEMENT_REVISION_CREATED",
        metadata={"reason": reason},
    )
    return _to_response(updated, session_doc)


def freeze_agreement_for_signing(agreement_id: str, actor: AuthUser) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    if doc.get("workflow_state") == "EXECUTED":
        raise ConflictError("Agreement is already executed.")
    agreements = project_agreements_collection()
    assert agreements is not None

    now = _now()
    doc_hash = _compute_document_hash(doc)
    updated = agreements.find_one_and_update(
        {"_id": str(doc["_id"]), "version": int(doc.get("version") or 1)},
        {"$set": {"workflow_state": "READY_TO_SIGN", "frozen_at": now, "document_hash": doc_hash, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Agreement version changed concurrently.")
    _save_immutable_version(updated)
    _record_event(
        agreement_id=str(doc["_id"]),
        version=int(updated["version"]),
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="AGREEMENT_FROZEN",
        metadata={"document_hash": doc_hash},
    )
    return _to_response(updated, session_doc)


def initiate_signing_session(
    agreement_id: str,
    payload: AgreementSigningSessionPayload,
    actor: AuthUser,
) -> ProjectAgreementResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    agreements = project_agreements_collection()
    sigs = project_agreement_signatures_collection()
    assert agreements is not None

    client_id = str(doc.get("client_id") or session_doc.get("owner_id") or "")
    freelancer_id = str(doc.get("freelancer_id") or "")
    if actor.role == "CLIENT" and actor.id == client_id:
        party_role = "CLIENT"
        acc_field = "client_acceptance"
    elif actor.role == "FREELANCER" and (actor.id == freelancer_id or actor.id in [str(x) for x in (session_doc.get("assigned_freelancer_ids") or [])]):
        party_role = "FREELANCER"
        acc_field = "freelancer_acceptance"
    else:
        raise ForbiddenError("Only the project client or selected freelancer can sign this agreement.")

    version = int(doc.get("version") or 1)
    if version != payload.expected_version:
        raise ConflictError("Agreement version changed; reload and sign the latest version.")
    doc_hash = str(doc.get("document_hash") or _compute_document_hash(doc))
    sig_result = create_signing_request(
        agreement_id=str(doc["_id"]),
        version=version,
        document_hash=doc_hash,
        signer_id=actor.id,
        signer_role=party_role,
        idempotency_key=payload.idempotency_key,
    )

    if sigs is not None:
        try:
            sigs.insert_one(
                {
                    "_id": str(uuid4()),
                    "signature_id": str(uuid4()),
                    "agreement_id": str(doc["_id"]),
                    "agreement_version": version,
                    "signer_id": actor.id,
                    "signer_role": party_role,
                    "signer_name": actor.full_name,
                    "signature_provider": sig_result.provider,
                    "provider_transaction_id": sig_result.transaction_id,
                    "document_hash": doc_hash,
                    "verification_status": sig_result.verification_status,
                    "evidence_ref": sig_result.evidence_ref,
                    "signed_at": sig_result.signed_at,
                    "created_at": sig_result.signed_at,
                }
            )
        except DuplicateKeyError:
            pass  # Idempotent repeat signing by same actor on same version

    acceptance_record = {
        "party_role": party_role,
        "user_id": actor.id,
        "full_name": actor.full_name,
        "signature_name": payload.signature_name.strip(),
        "accepted_at": sig_result.signed_at,
    }
    other_field = "freelancer_acceptance" if acc_field == "client_acceptance" else "client_acceptance"
    both_signed = bool(doc.get(other_field))
    next_state = "EXECUTED" if both_signed else "PARTIALLY_SIGNED"
    set_fields: dict[str, Any] = {
        acc_field: acceptance_record,
        "document_hash": doc_hash,
        "workflow_state": next_state,
        "updated_at": sig_result.signed_at,
    }
    if not doc.get("frozen_at"):
        set_fields["frozen_at"] = sig_result.signed_at
    if both_signed:
        set_fields["locked_at"] = sig_result.signed_at

    updated = agreements.find_one_and_update(
        {"_id": str(doc["_id"]), "version": version},
        {"$set": set_fields},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise ConflictError("Agreement version changed while signing; reload and sign the latest version.")

    _record_event(
        agreement_id=str(doc["_id"]),
        version=version,
        actor_id=actor.id,
        actor_role=actor.role,
        event_type=f"AGREEMENT_{party_role}_SIGNED",
        metadata={"transaction_id": sig_result.transaction_id, "document_hash": doc_hash},
    )

    if both_signed:
        _save_immutable_version(updated)
        activate_project_from_agreement(str(doc["_id"]), actor)
        session_doc = clarification_sessions_collection().find_one({"_id": str(doc["session_id"])}) or session_doc  # type: ignore[union-attr]

    return _to_response(updated, session_doc)


def list_agreement_signatures(agreement_id: str, actor: AuthUser) -> list[AgreementSignatureDetail]:
    doc, _ = _load_authorized_agreement(agreement_id, actor)
    sigs = project_agreement_signatures_collection()
    if sigs is None:
        return []
    rows = list(sigs.find({"agreement_id": str(doc["_id"])}).sort("signed_at", 1))
    return [
        AgreementSignatureDetail(
            signature_id=str(r["signature_id"]),
            agreement_id=str(r["agreement_id"]),
            agreement_version=int(r["agreement_version"]),
            signer_id=str(r["signer_id"]),
            signer_role=r["signer_role"],
            signer_name=str(r["signer_name"]),
            signature_provider=str(r["signature_provider"]),
            provider_transaction_id=str(r["provider_transaction_id"]),
            document_hash=str(r["document_hash"]),
            verification_status={
                "verified_authenticated_session": "authenticated_session_only",
                "verified_external_provider": "external_provider_unverified",
            }.get(str(r["verification_status"]), str(r["verification_status"])),
            evidence_ref=str(r["evidence_ref"]),
            signed_at=r["signed_at"],
        )
        for r in rows
    ]


def activate_project_from_agreement(agreement_id: str, actor: AuthUser) -> ExecutionStatusResponse:
    doc, session_doc = _load_authorized_agreement(agreement_id, actor)
    if not (doc.get("client_acceptance") and doc.get("freelancer_acceptance")):
        raise ConflictError("Both client and freelancer signatures are required before project activation.")

    sessions = clarification_sessions_collection()
    activations = project_activations_collection()
    audit_logs = assignment_audit_logs_collection()
    requests = project_assignment_requests_collection()
    if sessions is None or audit_logs is None:
        raise DatabaseError("Activation storage is unavailable")

    session_id = str(doc["session_id"])
    freelancer_id = str(doc.get("freelancer_id") or "")
    if not freelancer_id:
        assigned = list(session_doc.get("assigned_freelancer_ids") or [])
        freelancer_id = str(assigned[0]) if assigned else ""
    if not freelancer_id:
        raise InvalidInputError("No freelancer associated with this agreement.")

    now = _now()
    if activations is not None:
        existing_act = activations.find_one({"session_id": session_id})
        if existing_act is not None:
            return ExecutionStatusResponse(
                session_id=session_id,
                execution_locked=True,
                activation_status="ACTIVE",
                agreement_id=str(existing_act["agreement_id"]),
                agreement_version=int(existing_act["agreement_version"]),
                request_id=existing_act.get("request_id"),
                assigned_freelancer_ids=list(session_doc.get("assigned_freelancer_ids") or [freelancer_id]),
                activated_at=existing_act["activated_at"],
            )

    previous_ids = [str(x) for x in (session_doc.get("assigned_freelancer_ids") or []) if x]
    if previous_ids and previous_ids != [freelancer_id]:
        raise ConflictError("Project already has a different assigned freelancer.")

    if previous_ids != [freelancer_id]:
        _commit_session_assignment_change(
            sessions=sessions,
            audit_logs=audit_logs,
            session_id=UUID(session_id),
            query={"_id": session_id},
            authorization_revision=int(session_doc.get("authorization_revision", 0)),
            previous_ids=previous_ids,
            normalized_ids=[freelancer_id],
            actor=actor,
            validate_fn=lambda **_: None,
            audit_event="agreement_executed_project_activated",
        )

    sessions.update_one(
        {"_id": session_id},
        {
            "$set": {
                "execution_locked": True,
                "project_lifecycle_status": "ACTIVE",
                "locked_agreement_id": str(doc["_id"]),
                "locked_agreement_version": int(doc.get("version") or 1),
                "locked_at": now,
            }
        },
    )

    req_id = doc.get("request_id")
    if requests is not None:
        if req_id:
            requests.update_one(
                {"request_id": str(req_id)},
                {"$set": {"status": "ACCEPTED", "updated_at": now}},
            )
        requests.update_many(
            {
                "session_id": session_id,
                "request_id": {"$ne": str(req_id)} if req_id else {"$ne": ""},
                "status": {"$in": ["PENDING", "NEGOTIATING", "READY_FOR_AGREEMENT"]},
            },
            {"$set": {"status": "WITHDRAWN", "decision_reason": "Another agreement was executed", "updated_at": now}},
        )

    if activations is not None:
        try:
            activations.insert_one(
                {
                    "_id": session_id,
                    "session_id": session_id,
                    "request_id": req_id,
                    "agreement_id": str(doc["_id"]),
                    "agreement_version": int(doc.get("version") or 1),
                    "freelancer_id": freelancer_id,
                    "activation_status": "ACTIVE",
                    "activated_at": now,
                    "activation_event_id": str(uuid4()),
                }
            )
        except DuplicateKeyError:
            pass

    _record_event(
        agreement_id=str(doc["_id"]),
        version=int(doc.get("version") or 1),
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="PROJECT_ACTIVATED",
        metadata={"freelancer_id": freelancer_id, "session_id": session_id},
    )

    try:
        from app.services.project_progress_service import activate_executed_agreement_resilient

        updated_session_for_timeline = {**session_doc, "assigned_freelancer_ids": [freelancer_id]}
        import asyncio as _asyncio
        _asyncio.run(activate_executed_agreement_resilient(doc, updated_session_for_timeline, actor))
    except Exception:
        logger.exception("Post-agreement implementation timeline/execution initialization failed agreement_id=%s", doc["_id"])

    workspace_link = f"/dashboard/project-progress/{session_id}"
    workspace_url = build_safe_action_url(workspace_link)
    client_uid = str(doc.get("client_id") or session_doc.get("owner_id") or "")
    updated_session_doc = {**session_doc, "assigned_freelancer_ids": [freelancer_id]}
    activated_title = str((doc.get("schedule_a") or {}).get("project_title") or session_doc.get("original_request") or "BriefReady project")[:120]
    agreement_ver = int(doc.get("version") or 1)
    for uid in {client_uid, freelancer_id}:
        if uid:
            is_freelancer = uid == freelancer_id
            create_notification(
                recipient_id=uid,
                notification_type="PROJECT_ACTIVATED",
                title="Project Agreement Executed — Workspace Active",
                message="Both parties signed the agreement. The project is now locked and active for delivery.",
                related_session_id=session_id,
                link=workspace_link,
                session_document=updated_session_doc,
                rendered_email=render_project_assignment_email(
                    project_title=activated_title,
                    recipient_role="FREELANCER" if is_freelancer else "CLIENT",
                    counterpart_name=None,
                    workspace_url=workspace_url,
                    activated_by_agreement=True,
                ),
                email_idempotency_key=f"project-activated:{session_id}:{uid}:v{agreement_ver}",
                email_event_type="project_activated",
            )

    return ExecutionStatusResponse(
        session_id=session_id,
        execution_locked=True,
        activation_status="ACTIVE",
        agreement_id=str(doc["_id"]),
        agreement_version=int(doc.get("version") or 1),
        request_id=req_id,
        assigned_freelancer_ids=[freelancer_id],
        activated_at=now,
    )


def get_session_execution_status(session_id: UUID, actor: AuthUser) -> ExecutionStatusResponse:
    sessions = clarification_sessions_collection()
    activations = project_activations_collection()
    if sessions is None:
        raise DatabaseError("Session storage is unavailable")
    session_doc = sessions.find_one({"_id": str(session_id)})
    if session_doc is None:
        raise NotFoundError("Project was not found")

    if actor.role != "ADMIN":
        allowed_ids = {str(session_doc.get("owner_id") or "")} | {
            str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or [])
        }
        if actor.id not in allowed_ids:
            raise NotFoundError("Project was not found")

    act_doc = activations.find_one({"session_id": str(session_id)}) if activations is not None else None
    locked = bool(session_doc.get("execution_locked", False) or act_doc is not None)
    return ExecutionStatusResponse(
        session_id=str(session_id),
        execution_locked=locked,
        activation_status="ACTIVE" if act_doc is not None else "NOT_ACTIVATED",
        agreement_id=str(act_doc["agreement_id"]) if act_doc else session_doc.get("locked_agreement_id"),
        agreement_version=int(act_doc["agreement_version"]) if act_doc else session_doc.get("locked_agreement_version"),
        request_id=act_doc.get("request_id") if act_doc else None,
        assigned_freelancer_ids=list(session_doc.get("assigned_freelancer_ids") or []),
        activated_at=act_doc.get("activated_at") if act_doc else session_doc.get("locked_at"),
    )


def create_formal_amendment(
    agreement_id: str,
    payload: CreateFormalAmendmentPayload,
    actor: AuthUser,
) -> FormalAmendmentDetail:
    doc, _ = _load_authorized_agreement(agreement_id, actor)
    if not (doc.get("client_acceptance") and doc.get("freelancer_acceptance")):
        raise ConflictError("Formal amendments apply only after the agreement is executed.")
    amendments = project_agreement_amendments_collection()
    if amendments is None:
        raise DatabaseError("Amendment storage is unavailable")

    latest = amendments.find_one({"original_agreement_id": str(doc["_id"])}, sort=[("amendment_version", -1)])
    next_ver = int(latest["amendment_version"]) + 1 if latest else 1
    now = _now()
    amendment_id = f"AMD-{str(uuid4())[:8].upper()}"
    hash_input = json.dumps(
        {
            "original_agreement_id": str(doc["_id"]),
            "amendment_version": next_ver,
            "proposed_changes": payload.proposed_changes.strip(),
            "affected_sections": payload.affected_sections,
            "cost_impact": payload.cost_impact,
            "timeline_impact": payload.timeline_impact,
        },
        sort_keys=True,
    ).encode("utf-8")
    doc_hash = hashlib.sha256(hash_input).hexdigest()
    amd_doc = {
        "_id": amendment_id,
        "amendment_id": amendment_id,
        "original_agreement_id": str(doc["_id"]),
        "amendment_version": next_ver,
        "request_id": doc.get("request_id"),
        "proposed_changes": payload.proposed_changes.strip(),
        "affected_sections": list(payload.affected_sections),
        "cost_impact": payload.cost_impact,
        "timeline_impact": payload.timeline_impact,
        "status": "PENDING_SIGNATURES",
        "document_hash": doc_hash,
        "client_signed_at": None,
        "freelancer_signed_at": None,
        "executed_at": None,
        "created_at": now,
    }
    amendments.insert_one(amd_doc)
    _record_event(
        agreement_id=str(doc["_id"]),
        version=int(doc.get("version") or 1),
        actor_id=actor.id,
        actor_role=actor.role,
        event_type="PROJECT_AMENDMENT_REQUESTED",
        metadata={"amendment_id": amendment_id, "amendment_version": next_ver},
    )
    return FormalAmendmentDetail(**{k: amd_doc[k] for k in FormalAmendmentDetail.model_fields})


def list_formal_amendments(agreement_id: str, actor: AuthUser) -> list[FormalAmendmentDetail]:
    doc, _ = _load_authorized_agreement(agreement_id, actor)
    amendments = project_agreement_amendments_collection()
    if amendments is None:
        return []
    rows = list(amendments.find({"original_agreement_id": str(doc["_id"])}).sort("amendment_version", -1))
    return [FormalAmendmentDetail(**{k: r[k] for k in FormalAmendmentDetail.model_fields}) for r in rows]


def sign_formal_amendment(amendment_id: str, actor: AuthUser) -> FormalAmendmentDetail:
    amendments = project_agreement_amendments_collection()
    if amendments is None:
        raise DatabaseError("Amendment storage is unavailable")
    amd = amendments.find_one({"amendment_id": str(amendment_id)})
    if amd is None:
        raise NotFoundError("Amendment was not found")
    doc, session_doc = _load_authorized_agreement(str(amd["original_agreement_id"]), actor)
    client_id = str(doc.get("client_id") or session_doc.get("owner_id") or "")
    freelancer_id = str(doc.get("freelancer_id") or "")
    if actor.id == client_id:
        field = "client_signed_at"
        other = "freelancer_signed_at"
    elif actor.id == freelancer_id or actor.id in [str(x) for x in (session_doc.get("assigned_freelancer_ids") or [])]:
        field = "freelancer_signed_at"
        other = "client_signed_at"
    else:
        raise ForbiddenError("Only agreement participants can sign this amendment.")

    now = _now()
    both = bool(amd.get(other))
    set_doc: dict[str, Any] = {field: now}
    if both:
        set_doc["status"] = "EXECUTED"
        set_doc["executed_at"] = now
    updated = amendments.find_one_and_update(
        {"amendment_id": str(amendment_id)},
        {"$set": set_doc},
        return_document=ReturnDocument.AFTER,
    )
    assert updated is not None
    return FormalAmendmentDetail(**{k: updated[k] for k in FormalAmendmentDetail.model_fields})
