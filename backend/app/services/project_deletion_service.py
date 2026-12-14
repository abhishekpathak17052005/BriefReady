"""Idempotent, cascade Project Deletion service with legal/financial retention enforcement."""

from __future__ import annotations

from datetime import datetime, timezone
import logging
from pathlib import Path
from time import perf_counter
from typing import Any
from uuid import uuid4

from pydantic import BaseModel

from app.core.request_context import current_request_id
from app.database.mongodb import (
    assignment_audit_logs_collection,
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
    implementation_plans_collection,
    milestone_change_requests_collection,
    milestone_disputes_collection,
    milestone_submissions_collection,
    notifications_collection,
    payment_transactions_collection,
    payment_transfers_collection,
    project_activations_collection,
    project_agreement_amendments_collection,
    project_agreement_events_collection,
    project_agreement_signatures_collection,
    project_agreement_versions_collection,
    project_agreements_collection,
    project_assignment_requests_collection,
    project_cost_proposals_collection,
    project_deletion_jobs_collection,
    project_deliverable_submissions_collection,
    project_execution_operations_collection,
    project_execution_records_collection,
    project_input_files_collection,
    project_messages_collection,
    project_milestone_proposals_collection,
    project_milestones_collection,
    project_payment_obligations_collection,
    project_request_meetings_collection,
    project_request_messages_collection,
    project_request_offers_collection,
    project_reviews_collection,
)
from app.schemas.auth_schema import AuthUser
from app.security.resource_access import SessionIdentifier, find_project_session_document
from app.services.project_input_service import UPLOAD_ROOT
from app.utils.exceptions import ConflictError, DatabaseError, NotFoundError

logger = logging.getLogger("briefready")


class ProjectDeletionResponse(BaseModel):
    session_id: str
    job_id: str
    status: str
    deleted_counts: dict[str, int]
    deleted_files_count: int
    message: str


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _log_deletion(
    *,
    session_id: str,
    job_id: str,
    actor_id: str,
    stage: str,
    started_at: float,
    status_label: str,
    error_code: str | None = None,
) -> None:
    logger.info(
        "project_deletion stage=%s status=%s session_id=%s job_id=%s actor_id=%s request_id=%s duration_ms=%.2f error_code=%s",
        stage,
        status_label,
        session_id,
        job_id,
        actor_id,
        current_request_id(),
        (perf_counter() - started_at) * 1000.0,
        error_code or "",
    )


def _check_retention_constraints(
    *,
    sid: str,
    agreement_ids: list[str],
    obligation_ids: list[str],
) -> list[str]:
    """Return human-readable reasons why permanent deletion is prohibited by legal/financial retention."""
    reasons: list[str] = []

    agreements_col = project_agreements_collection()
    if agreements_col is not None:
        executed_count = agreements_col.count_documents({"session_id": sid, "workflow_state": "EXECUTED"})
        if executed_count > 0:
            reasons.append("an executed Project Services Agreement")

    sigs_col = project_agreement_signatures_collection()
    if sigs_col is not None and agreement_ids:
        sig_count = sigs_col.count_documents({"agreement_id": {"$in": agreement_ids}})
        if sig_count > 0:
            reasons.append("verified electronic signature evidence")

    txn_col = payment_transactions_collection()
    if txn_col is not None and obligation_ids:
        txns = list(
            txn_col.find(
                {
                    "payment_obligation_id": {"$in": obligation_ids},
                    "payment_status": {"$in": ["PAID", "PROCESSING", "REFUNDED", "PARTIALLY_REFUNDED", "DISPUTED"]},
                }
            )
        )
        if txns:
            reasons.append("verified payment or refund ledger transactions")
        trf_col = payment_transfers_collection()
        txn_ids = [str(t["internal_transaction_id"]) for t in txns if t.get("internal_transaction_id")]
        if trf_col is not None and txn_ids:
            trf_count = trf_col.count_documents(
                {
                    "payment_transaction_id": {"$in": txn_ids},
                    "transfer_status": {"$in": ["PENDING", "PROCESSING", "TRANSFERRED"]},
                }
            )
            if trf_count > 0:
                reasons.append("pending or completed freelancer payout transfers")

    disputes_col = milestone_disputes_collection()
    if disputes_col is not None:
        open_disputes = disputes_col.count_documents(
            {"session_id": sid, "status": {"$in": ["OPEN", "UNDER_REVIEW", "INFORMATION_REQUESTED"]}}
        )
        if open_disputes > 0:
            reasons.append("open milestone disputes")

    return reasons


def _cleanup_unshared_files(sessions_col, session_doc: dict, sid: str) -> int:
    """Delete uploaded files on disk & metadata ONLY if no other session references them."""
    files_col = project_input_files_collection()
    if files_col is None:
        return 0

    candidate_file_ids: set[str] = {
        str(fid) for fid in (session_doc.get("input_file_ids") or []) if fid
    }
    for att in session_doc.get("attachments") or []:
        if isinstance(att, dict) and att.get("file_id"):
            candidate_file_ids.add(str(att["file_id"]))
    for doc in files_col.find({"session_id": sid}):
        if doc.get("file_id"):
            candidate_file_ids.add(str(doc["file_id"]))

    deleted_files = 0
    upload_root_resolved = UPLOAD_ROOT.resolve()
    for fid in candidate_file_ids:
        # Never delete a file still referenced by another project session.
        other_refs = sessions_col.count_documents({"_id": {"$ne": sid}, "input_file_ids": fid})
        if other_refs > 0:
            continue
        file_doc = files_col.find_one({"file_id": fid})
        if file_doc is None:
            continue
        storage_path = file_doc.get("storage_path")
        if storage_path:
            try:
                resolved = Path(str(storage_path)).resolve()
                if resolved.is_relative_to(upload_root_resolved) and resolved.is_file():
                    resolved.unlink(missing_ok=True)
            except Exception as exc:
                raise DatabaseError("Uploaded project file cleanup failed; retry deletion safely.") from exc
        files_col.delete_one({"file_id": fid})
        deleted_files += 1
    return deleted_files


def delete_project_session(session_id: SessionIdentifier, actor: AuthUser) -> ProjectDeletionResponse:
    """Safely cascade-delete an eligible project session, associated records, and unshared files."""
    started = perf_counter()
    job_id = f"DEL-{uuid4().hex[:10].upper()}"

    sessions_col = clarification_sessions_collection()
    jobs_col = project_deletion_jobs_collection()
    if sessions_col is None:
        raise DatabaseError("Project storage is unavailable")

    session_key = str(session_id)
    session_doc = find_project_session_document(sessions_col, session_id, actor, "owner")
    if session_doc is None:
        # Check idempotency: if a completed deletion job exists for this requester, handle cleanly
        if jobs_col is not None:
            completed_job = jobs_col.find_one({"session_id": session_key, "actor_id": actor.id, "status": "COMPLETED"})
            if completed_job is not None:
                return ProjectDeletionResponse(
                    session_id=session_key,
                    job_id=str(completed_job["job_id"]),
                    status="COMPLETED",
                    deleted_counts=dict(completed_job.get("deleted_counts") or {}),
                    deleted_files_count=int(completed_job.get("deleted_files_count") or 0),
                    message="Project was already deleted.",
                )
        raise NotFoundError("Project was not found")

    sid = str(session_doc["_id"])
    _log_deletion(
        session_id=sid,
        job_id=job_id,
        actor_id=actor.id,
        stage="validate_request",
        started_at=started,
        status_label="STARTED",
    )

    if jobs_col is not None:
        existing_job = jobs_col.find_one({"session_id": sid})
        if existing_job is not None:
            if existing_job.get("status") == "PROCESSING":
                raise ConflictError("Project deletion is already running. Please wait for completion.")
            if existing_job.get("status") == "COMPLETED":
                return ProjectDeletionResponse(
                    session_id=sid,
                    job_id=str(existing_job["job_id"]),
                    status="COMPLETED",
                    deleted_counts=dict(existing_job.get("deleted_counts") or {}),
                    deleted_files_count=int(existing_job.get("deleted_files_count") or 0),
                    message="Project was already deleted.",
                )

    requests_col = project_assignment_requests_collection()
    agreements_col = project_agreements_collection()
    obls_col = project_payment_obligations_collection()

    request_ids = (
        [str(r["request_id"]) for r in requests_col.find({"session_id": sid}, {"request_id": 1}) if r.get("request_id")]
        if requests_col is not None
        else []
    )
    agreement_ids = (
        [str(a["_id"]) for a in agreements_col.find({"session_id": sid}, {"_id": 1})]
        if agreements_col is not None
        else []
    )
    obligation_ids = (
        [
            str(o["payment_obligation_id"])
            for o in obls_col.find({"session_id": sid}, {"payment_obligation_id": 1})
            if o.get("payment_obligation_id")
        ]
        if obls_col is not None
        else []
    )

    # Legal and financial retention check BEFORE mutating anything
    retention_reasons = _check_retention_constraints(
        sid=sid,
        agreement_ids=agreement_ids,
        obligation_ids=obligation_ids,
    )
    if retention_reasons:
        reason_text = ", ".join(retention_reasons)
        _log_deletion(
            session_id=sid,
            job_id=job_id,
            actor_id=actor.id,
            stage="retention_check",
            started_at=started,
            status_label="BLOCKED",
            error_code="LEGAL_RETENTION_REQUIRED",
        )
        raise ConflictError(
            f"Permanent deletion is unavailable because this project contains legally retained records ({reason_text}). "
            "Contracts, signature evidence, and financial ledger entries must remain preserved."
        )

    now = _now()
    # Mark root project as DELETION_PENDING to block new mutations immediately
    sessions_col.update_one(
        {"_id": session_doc["_id"]},
        {"$set": {"deletion_status": "DELETION_PENDING", "updated_at": now}},
    )
    if jobs_col is not None:
        jobs_col.update_one(
            {"session_id": sid},
            {
                "$set": {
                    "job_id": job_id,
                    "session_id": sid,
                    "actor_id": actor.id,
                    "status": "PROCESSING",
                    "started_at": now,
                    "updated_at": now,
                    "error_code": None,
                }
            },
            upsert=True,
        )

    deleted_counts: dict[str, int] = {}
    try:
        deleted_files_count = _cleanup_unshared_files(sessions_col, session_doc, sid)

        def _del(name: str, col, q: dict[str, Any]) -> None:
            if col is not None and all(v != [] for v in q.values() if isinstance(v, list)):
                # Skip empty $in filters cleanly
                in_vals = [v.get("$in") for v in q.values() if isinstance(v, dict) and "$in" in v]
                if any(iv == [] for iv in in_vals):
                    deleted_counts[name] = 0
                    return
                res = col.delete_many(q)
                deleted_counts[name] = int(getattr(res, "deleted_count", 0))

        _del("briefs", briefs_collection(), {"clarification_session_id": sid})
        _del("feasibility_reports", feasibility_reports_collection(), {"session_id": sid})
        _del("implementation_plans", implementation_plans_collection(), {"session_id": sid})
        _del("project_cost_proposals", project_cost_proposals_collection(), {"session_id": sid})
        _del("project_milestone_proposals", project_milestone_proposals_collection(), {"session_id": sid})
        _del("project_assignment_requests", requests_col, {"session_id": sid})
        if request_ids:
            _del("project_request_offers", project_request_offers_collection(), {"request_id": {"$in": request_ids}})
            _del("project_request_messages", project_request_messages_collection(), {"request_id": {"$in": request_ids}})
            _del("project_request_meetings", project_request_meetings_collection(), {"request_id": {"$in": request_ids}})
        _del("project_messages", project_messages_collection(), {"session_id": sid})
        _del("project_reviews", project_reviews_collection(), {"session_id": sid})
        _del("project_agreements", agreements_col, {"session_id": sid})
        if agreement_ids:
            _del("project_agreement_versions", project_agreement_versions_collection(), {"agreement_id": {"$in": agreement_ids}})
            _del("project_agreement_events", project_agreement_events_collection(), {"agreement_id": {"$in": agreement_ids}})
            _del(
                "project_agreement_amendments",
                project_agreement_amendments_collection(),
                {"original_agreement_id": {"$in": agreement_ids}},
            )
        _del("project_activations", project_activations_collection(), {"session_id": sid})
        _del("project_execution_records", project_execution_records_collection(), {"session_id": sid})
        _del("project_milestones", project_milestones_collection(), {"session_id": sid})
        _del("project_payment_obligations", obls_col, {"session_id": sid})
        if obligation_ids:
            _del("payment_transactions", payment_transactions_collection(), {"payment_obligation_id": {"$in": obligation_ids}})
        _del("milestone_submissions", milestone_submissions_collection(), {"session_id": sid})
        _del("milestone_change_requests", milestone_change_requests_collection(), {"session_id": sid})
        _del("milestone_disputes", milestone_disputes_collection(), {"session_id": sid})
        _del("project_deliverable_submissions", project_deliverable_submissions_collection(), {"session_id": sid})
        _del("project_execution_operations", project_execution_operations_collection(), {"session_id": sid})
        _del("notifications", notifications_collection(), {"related_session_id": sid})
        _del("assignment_audit_logs", assignment_audit_logs_collection(), {"session_id": sid})

        # Remove root session last after verified cleanup
        root_res = sessions_col.delete_one({"_id": session_doc["_id"]})
        deleted_counts["clarification_sessions"] = int(getattr(root_res, "deleted_count", 0))

        if jobs_col is not None:
            completed_at = _now()
            jobs_col.update_one(
                {"session_id": sid},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "deleted_counts": deleted_counts,
                        "deleted_files_count": deleted_files_count,
                        "completed_at": completed_at,
                        "updated_at": completed_at,
                    }
                },
            )
        _log_deletion(
            session_id=sid,
            job_id=job_id,
            actor_id=actor.id,
            stage="complete",
            started_at=started,
            status_label="COMPLETED",
        )
        return ProjectDeletionResponse(
            session_id=sid,
            job_id=job_id,
            status="COMPLETED",
            deleted_counts=deleted_counts,
            deleted_files_count=deleted_files_count,
            message="Project and associated records deleted.",
        )
    except Exception as exc:
        if jobs_col is not None:
            jobs_col.update_one(
                {"session_id": sid},
                {
                    "$set": {
                        "status": "FAILED",
                        "error_code": type(exc).__name__,
                        "updated_at": _now(),
                    }
                },
            )
        _log_deletion(
            session_id=sid,
            job_id=job_id,
            actor_id=actor.id,
            stage="cleanup",
            started_at=started,
            status_label="FAILED",
            error_code=type(exc).__name__,
        )
        if isinstance(exc, DatabaseError):
            raise
        raise DatabaseError("Project cleanup failed partway through. Retry deletion safely.") from exc
