"""Service for per-project Client-Freelancer Project Services Agreements & electronic acceptance."""

from datetime import datetime, timezone
import hashlib
import json
from uuid import uuid4

from pymongo import ReturnDocument

from app.core.encryption import decrypt_agreement_document, encrypt_agreement_document
from app.integrations.email_integration import build_safe_action_url
from app.integrations.email_templates import render_approval_or_revision_email
from app.database.mongodb import (
    clarification_sessions_collection,
    project_agreements_collection,
    project_assignment_requests_collection,
    users_collection,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.project_agreement_schema import (
    AgreementStatus,
    ProjectAgreementAcceptanceRecord,
    ProjectAgreementMilestone,
    ProjectAgreementQuotation,
    ProjectAgreementResponse,
    ProjectAgreementScheduleA,
    ProjectAgreementScheduleC,
    ProjectAgreementUpdateRequest,
)
from app.security.resource_access import SessionIdentifier, require_project_document
from app.services.project_chat_service import _extract_project_context
from app.services.notification_service import notify_project_participants
from app.utils.exceptions import ConflictError, DatabaseError, ForbiddenError, InvalidInputError


def _compute_document_hash(doc: dict) -> str:
    canonical = {
        "session_id": str(doc.get("session_id") or ""),
        "version": int(doc.get("version") or 1),
        "project_type": doc.get("project_type") or "SOFTWARE",
        "city_state": str(doc.get("city_state") or ""),
        "quotation": doc.get("quotation") or {},
        "schedule_a": doc.get("schedule_a") or {},
        "milestones": doc.get("milestones") or [],
        "schedule_c": doc.get("schedule_c") or {},
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _lock_project_for_execution(session_doc: dict, agreement_doc: dict, now: datetime) -> None:
    canonical_id = _canonical_session_id(session_doc)
    sessions = clarification_sessions_collection()
    if sessions is not None:
        sessions.update_one(
            {"_id": session_doc["_id"]},
            {
                "$set": {
                    "execution_locked": True,
                    "locked_agreement_id": str(agreement_doc["_id"]),
                    "locked_agreement_version": int(agreement_doc.get("version") or 1),
                    "locked_at": now,
                }
            },
        )
    requests = project_assignment_requests_collection()
    if requests is not None:
        requests.update_many(
            {"session_id": canonical_id, "status": {"$in": ["PENDING", "NEGOTIATING"]}},
            {
                "$set": {
                    "status": "WITHDRAWN",
                    "decision_reason": "Superseded by executed Project Services Agreement",
                    "updated_at": now,
                }
            },
        )


def _canonical_session_id(session_doc: dict) -> str:
    return str(session_doc.get("session_id") or session_doc["_id"])


def _default_milestones() -> list[ProjectAgreementMilestone]:
    return [
        ProjectAgreementMilestone(
            code="M1",
            trigger="Project initiation and confirmed advance",
            fee="40%",
            due_date="Before work commences",
        ),
        ProjectAgreementMilestone(
            code="M2",
            trigger="Design and core functionality presented on staging",
            fee="30%",
            due_date="Upon staging milestone",
        ),
        ProjectAgreementMilestone(
            code="M3",
            trigger="Final handover and agreed source-code transfer",
            fee="30%",
            due_date="Before final deployment / handover",
        ),
    ]


def _party_names(session_doc: dict) -> tuple[str, list[str]]:
    users = users_collection()
    owner_id = str(session_doc.get("owner_id") or "")
    freelancer_ids = [str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or []) if fid]
    if users is None:
        return ("Client" if owner_id else ""), (["Assigned Freelancer"] * len(freelancer_ids))

    lookup_ids = [uid for uid in ([owner_id] + freelancer_ids) if uid]
    docs = list(users.find({"_id": {"$in": lookup_ids}}, {"full_name": 1})) if lookup_ids else []
    name_map = {str(doc["_id"]): str(doc.get("full_name") or "Participant") for doc in docs}
    client_name = name_map.get(owner_id, "Client" if owner_id else "")
    freelancer_names = [name_map.get(fid, "Freelancer") for fid in freelancer_ids]
    return client_name, freelancer_names


def _compute_status(
    client_acceptance: dict | None,
    freelancer_acceptance: dict | None,
) -> AgreementStatus:
    if client_acceptance and freelancer_acceptance:
        return "FULLY_EXECUTED"
    if client_acceptance:
        return "ACCEPTED_BY_CLIENT"
    if freelancer_acceptance:
        return "ACCEPTED_BY_FREELANCER"
    return "PENDING"


def _to_response(doc: dict, session_doc: dict) -> ProjectAgreementResponse:
    doc = decrypt_agreement_document(doc) or doc
    client_name, freelancer_names = _party_names(session_doc)
    assigned_ids = [str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or []) if fid]
    client_acc = doc.get("client_acceptance")
    freelancer_acc = doc.get("freelancer_acceptance")
    return ProjectAgreementResponse(
        agreement_id=str(doc["_id"]),
        session_id=str(doc["session_id"]),
        request_id=doc.get("request_id"),
        agreed_offer_id=doc.get("agreed_offer_id"),
        version=int(doc.get("version") or 1),
        status=_compute_status(client_acc, freelancer_acc),
        workflow_state=doc.get("workflow_state") or (
            "EXECUTED"
            if (client_acc and freelancer_acc)
            else "PARTIALLY_SIGNED"
            if (client_acc or freelancer_acc)
            else "DRAFT"
        ),
        template_id=str(doc.get("template_id") or "briefready-psa-v1"),
        template_version=str(doc.get("template_version") or "1.0"),
        document_hash=doc.get("document_hash") or _compute_document_hash(doc),
        frozen_at=doc.get("frozen_at"),
        locked_at=doc.get("locked_at"),
        execution_locked=bool(session_doc.get("execution_locked", False) or (client_acc and freelancer_acc)),
        client_reviewed_at=doc.get("client_reviewed_at"),
        freelancer_reviewed_at=doc.get("freelancer_reviewed_at"),
        revision_requests=list(doc.get("revision_requests") or []),
        amendment_history=list(doc.get("amendment_history") or []),
        project_type=doc.get("project_type") or "SOFTWARE",
        city_state=str(doc.get("city_state") or ""),
        client_name=client_name,
        freelancer_names=freelancer_names,
        has_assigned_freelancer=len(assigned_ids) > 0,
        quotation=ProjectAgreementQuotation(**(doc.get("quotation") or {})),
        schedule_a=ProjectAgreementScheduleA(**(doc.get("schedule_a") or {})),
        milestones=[ProjectAgreementMilestone(**m) for m in (doc.get("milestones") or _default_milestones())],
        schedule_c=ProjectAgreementScheduleC(**(doc.get("schedule_c") or {})),
        client_acceptance=ProjectAgreementAcceptanceRecord(**client_acc) if client_acc else None,
        freelancer_acceptance=ProjectAgreementAcceptanceRecord(**freelancer_acc) if freelancer_acc else None,
        updated_at=doc.get("updated_at") or datetime.now(timezone.utc),
    )


def get_project_agreement(session_id: SessionIdentifier, actor: AuthUser) -> ProjectAgreementResponse:
    agreements = project_agreements_collection()
    if agreements is None:
        raise DatabaseError("Project agreement storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    canonical_id = _canonical_session_id(session_doc)
    existing = decrypt_agreement_document(agreements.find_one({"session_id": canonical_id}))
    if existing is not None:
        return _to_response(existing, session_doc)

    project_title, project_summary = _extract_project_context(session_doc)
    confirmed_reqs = [
        str(req.get("requirement") or "").strip()
        for req in (session_doc.get("requirements") or [])
        if req.get("active", True) and req.get("status") == "confirmed"
    ]
    now = datetime.now(timezone.utc)
    default_doc = {
        "_id": f"AGR-{canonical_id[:8].upper()}",
        "session_id": canonical_id,
        "version": 1,
        "project_type": "SOFTWARE",
        "city_state": "",
        "quotation": ProjectAgreementQuotation().model_dump(),
        "schedule_a": ProjectAgreementScheduleA(
            project_title=project_title[:160],
            project_description=project_summary[:2000],
            client_requirements="\n".join(confirmed_reqs)[:2000],
        ).model_dump(),
        "milestones": [m.model_dump() for m in _default_milestones()],
        "schedule_c": ProjectAgreementScheduleC().model_dump(),
        "client_acceptance": None,
        "freelancer_acceptance": None,
        "updated_at": now,
    }
    return _to_response(default_doc, session_doc)


def update_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementUpdateRequest,
    actor: AuthUser,
    *,
    amendment_reason: str | None = None,
) -> ProjectAgreementResponse:
    agreements = project_agreements_collection()
    if agreements is None:
        raise DatabaseError("Project agreement storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    canonical_id = _canonical_session_id(session_doc)
    existing = decrypt_agreement_document(agreements.find_one({"session_id": canonical_id}))

    now = datetime.now(timezone.utc)
    next_version = int(existing.get("version") or 1) + 1 if existing is not None else 1
    agreement_id = str(existing["_id"]) if existing is not None else f"AGR-{str(uuid4())[:8].upper()}"
    amendment_history = list((existing or {}).get("amendment_history") or [])
    if existing is not None and _compute_status(existing.get("client_acceptance"), existing.get("freelancer_acceptance")) == "FULLY_EXECUTED":
        amendment_history.append(
            {
                "version": next_version,
                "amended_by_id": actor.id,
                "amended_by_name": actor.full_name,
                "reason": amendment_reason or "Scope or commercial terms updated after execution",
                "amended_at": now,
            }
        )

    milestones = payload.milestones if payload.milestones else _default_milestones()
    document = {
        "_id": agreement_id,
        "session_id": canonical_id,
        "version": next_version,
        "project_type": payload.project_type,
        "city_state": payload.city_state,
        "quotation": payload.quotation.model_dump(),
        "schedule_a": payload.schedule_a.model_dump(),
        "milestones": [m.model_dump() for m in milestones],
        "schedule_c": payload.schedule_c.model_dump(),
        # Any commercial/scope amendment requires fresh acceptance by both parties (Section 20.4).
        "client_acceptance": None,
        "freelancer_acceptance": None,
        "locked_at": None,
        "amendment_history": amendment_history,
        "updated_at": now,
    }
    document["document_hash"] = _compute_document_hash(document)
    encrypted_doc = encrypt_agreement_document(document)
    agreements.update_one({"session_id": canonical_id}, {"$set": encrypted_doc}, upsert=True)

    project_title, _ = _extract_project_context(session_doc)
    agr_link = f"/dashboard/clarification-sessions/{canonical_id}"
    agr_url = build_safe_action_url(agr_link)
    notify_project_participants(
        session_doc,
        actor_id=actor.id,
        notification_type="PROJECT_BRIEF_UPDATED",
        title=f"Agreement updated (v{next_version}): {project_title}",
        message=f"{actor.full_name} updated the Project Services Agreement draft (v{next_version}). Review and accept when ready.",
        related_session_id=canonical_id,
        link=agr_link,
        email_renderer=lambda _rid: render_approval_or_revision_email(
            subject=f"Agreement draft v{next_version} updated: {project_title}",
            heading=f"Project Services Agreement v{next_version} updated",
            summary=f"{actor.full_name} updated the agreement draft. Both parties must sign in to review and accept the latest version.",
            project_title=project_title,
            who_needs_to_act="Client and assigned freelancer",
            approval_state=f"Draft v{next_version} — pending acceptance",
            version_label=f"v{next_version}",
            action_url=agr_url,
            cta_label="Review agreement draft",
        ),
        email_idempotency_prefix=f"agreement-updated:{canonical_id}:v{next_version}",
        email_event_type="agreement_updated",
    )
    return _to_response(document, session_doc)


def accept_project_agreement(
    session_id: SessionIdentifier,
    signature_name: str,
    actor: AuthUser,
) -> ProjectAgreementResponse:
    agreements = project_agreements_collection()
    if agreements is None:
        raise DatabaseError("Project agreement storage requires an active MongoDB connection")

    session_doc = require_project_document(session_id, actor, access="read")
    assigned_ids = [str(fid) for fid in (session_doc.get("assigned_freelancer_ids") or []) if fid]
    if not assigned_ids:
        raise InvalidInputError("Assign at least one freelancer before executing the project agreement")

    if actor.role == "CLIENT" and str(session_doc.get("owner_id") or "") == actor.id:
        acceptance_field = "client_acceptance"
        party_role = "CLIENT"
    elif actor.role == "FREELANCER" and actor.id in assigned_ids:
        acceptance_field = "freelancer_acceptance"
        party_role = "FREELANCER"
    else:
        raise ForbiddenError("Only the project client or an assigned freelancer can electronically accept this agreement")

    canonical_id = _canonical_session_id(session_doc)
    existing = decrypt_agreement_document(agreements.find_one({"session_id": canonical_id}))
    now = datetime.now(timezone.utc)
    if existing is None:
        initial = get_project_agreement(session_id, actor)
        existing = {
            "_id": initial.agreement_id,
            "session_id": canonical_id,
            "version": initial.version,
            "project_type": initial.project_type,
            "city_state": initial.city_state,
            "quotation": initial.quotation.model_dump(),
            "schedule_a": initial.schedule_a.model_dump(),
            "milestones": [m.model_dump() for m in initial.milestones],
            "schedule_c": initial.schedule_c.model_dump(),
            "client_acceptance": None,
            "freelancer_acceptance": None,
            "updated_at": now,
        }

    expected_version = int(existing.get("version") or 1)
    acceptance_record = ProjectAgreementAcceptanceRecord(
        party_role=party_role,  # type: ignore[arg-type]
        user_id=actor.id,
        full_name=actor.full_name,
        signature_name=signature_name.strip(),
        accepted_at=now,
    ).model_dump()

    doc_hash = existing.get("document_hash") or _compute_document_hash(existing)
    if agreements.find_one({"session_id": canonical_id}) is None:
        base_insert = encrypt_agreement_document(
            {
                **existing,
                acceptance_field: acceptance_record,
                "document_hash": doc_hash,
                "updated_at": now,
            }
        )
        agreements.update_one({"session_id": canonical_id}, {"$set": base_insert}, upsert=True)
        updated_doc = agreements.find_one({"session_id": canonical_id}) or base_insert
    else:
        update_filter = {"session_id": canonical_id, "version": expected_version}
        update_doc = {
            "$set": {
                acceptance_field: acceptance_record,
                "document_hash": doc_hash,
                "updated_at": now,
            }
        }
        if hasattr(agreements, "find_one_and_update"):
            updated_doc = agreements.find_one_and_update(
                update_filter,
                update_doc,
                return_document=ReturnDocument.AFTER,
            )
            if updated_doc is None:
                raise ConflictError("Agreement version changed while signing; reload and review the latest version.")
        else:
            res = agreements.update_one(update_filter, update_doc)
            if getattr(res, "matched_count", 0) == 0:
                raise ConflictError("Agreement version changed while signing; reload and review the latest version.")
            updated_doc = agreements.find_one({"session_id": canonical_id}) or {**existing, **update_doc["$set"]}

    new_status = _compute_status(updated_doc.get("client_acceptance"), updated_doc.get("freelancer_acceptance"))
    if new_status == "FULLY_EXECUTED":
        agreements.update_one(
            {"session_id": canonical_id, "version": expected_version},
            {"$set": {"locked_at": now}},
        )
        updated_doc["locked_at"] = now
        _lock_project_for_execution(session_doc, updated_doc, now)
        session_doc["execution_locked"] = True

    project_title, _ = _extract_project_context(session_doc)
    agr_link = f"/dashboard/clarification-sessions/{canonical_id}"
    agr_url = build_safe_action_url(agr_link)
    agr_ver = int(updated_doc["version"])
    if new_status == "FULLY_EXECUTED":
        approval_state = "Fully executed by client and freelancer"
        who_acts = "No pending signature — project active"
    else:
        approval_state = (
            "Client signed — awaiting freelancer signature"
            if party_role == "CLIENT"
            else "Freelancer signed — awaiting client signature"
        )
        who_acts = "Assigned freelancer" if party_role == "CLIENT" else "Project owner (client)"
    notify_project_participants(
        session_doc,
        actor_id=actor.id,
        notification_type="PROJECT_BRIEF_APPROVED" if new_status == "FULLY_EXECUTED" else "PROJECT_BRIEF_UPDATED",
        title=(
            f"Project Agreement Executed: {project_title}"
            if new_status == "FULLY_EXECUTED"
            else f"Agreement accepted by {actor.full_name}: {project_title}"
        ),
        message=(
            f"Both parties have signed Agreement v{agr_ver} for \"{project_title}\". The project is now locked for execution."
            if new_status == "FULLY_EXECUTED"
            else f"{actor.full_name} accepted Agreement v{agr_ver} for \"{project_title}\"."
        ),
        related_session_id=canonical_id,
        link=agr_link,
        email_renderer=lambda _rid: render_approval_or_revision_email(
            subject=(
                f"Agreement executed (v{agr_ver}): {project_title}"
                if new_status == "FULLY_EXECUTED"
                else f"Agreement signed by {actor.full_name} (v{agr_ver}): {project_title}"
            ),
            heading=(
                f"Project Agreement v{agr_ver} fully executed"
                if new_status == "FULLY_EXECUTED"
                else f"Agreement v{agr_ver} accepted by {actor.full_name}"
            ),
            summary=(
                f"Both parties signed Agreement v{agr_ver} for \"{project_title}\"."
                if new_status == "FULLY_EXECUTED"
                else f"{actor.full_name} accepted Agreement v{agr_ver}. Waiting on counterpart signature."
            ),
            project_title=project_title,
            who_needs_to_act=who_acts,
            approval_state=approval_state,
            version_label=f"v{agr_ver}",
            action_url=agr_url,
            cta_label="Open project agreement",
        ),
        email_idempotency_prefix=f"agreement-signed:{canonical_id}:v{agr_ver}:{party_role}:{new_status}",
        email_event_type="agreement_signed",
    )
    return _to_response(updated_doc, session_doc)
