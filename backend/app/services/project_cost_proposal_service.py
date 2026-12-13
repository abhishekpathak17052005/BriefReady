"""Freelancer-submitted project cost proposals and client decisions."""

from datetime import datetime, timezone
import logging
from math import fsum
from uuid import UUID, uuid4

from pymongo import ReturnDocument

from app.core.encryption import decrypt_brief_document
from app.database.mongodb import (
    briefs_collection,
    clarification_sessions_collection,
    feasibility_reports_collection,
    project_cost_proposals_collection,
)
from app.integrations.ai_integration import (
    IntegrationUnavailable,
    generate_project_cost_proposal,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.clarification_session_schema import ClarificationSessionResponse
from app.schemas.project_cost_proposal_schema import (
    ProjectCostProposalCreateRequest,
    ProjectCostProposalDecisionRequest,
    ProjectCostProposalDocumentDraft,
    ProjectCostProposalDraftRequest,
    ProjectCostProposalLineItemInput,
    ProjectCostProposalDraftResponse,
    ProjectCostProposalResponse,
)
from app.security.resource_access import SessionIdentifier, find_project_session_document
from app.services.clarification_session_service import session_response_from_document
from app.services.feasibility_service import get_clarification_session_feasibility
from app.services.notification_service import create_notification
from app.utils.exceptions import AIProcessingError, ConflictError, DatabaseError, ForbiddenError, NotFoundError

logger = logging.getLogger("briefready")


def _proposal_session_ids(project: dict, requested_session_id: SessionIdentifier, canonical_session_id: str) -> list[str]:
    """Match current and legacy proposal rows for this already-authorized project only."""
    candidates: set[str] = set()
    for raw_value in (canonical_session_id, str(requested_session_id), project.get("session_id"), project.get("_id")):
        if raw_value is None:
            continue
        value = str(raw_value).strip()
        if not value:
            continue
        candidates.add(value)
        try:
            normalized_uuid = str(UUID(value))
        except (ValueError, AttributeError):
            if len(value) == 24 and all(character in "0123456789abcdefABCDEF" for character in value):
                candidates.update({value.lower(), value.upper()})
            continue
        candidates.update({normalized_uuid, normalized_uuid.upper(), normalized_uuid.replace("-", ""), normalized_uuid.replace("-", "").upper()})
    return sorted(candidates)


def _proposal_report_ids(session_ids: list[str]) -> list[str]:
    """Return report IDs attached to this authorized project for legacy proposal recovery."""
    reports = feasibility_reports_collection()
    if reports is None:
        return []
    try:
        documents = reports.find(
            {"session_id": {"$in": session_ids}},
            {"report_id": 1},
        )
        return sorted({str(document["report_id"]) for document in documents if document.get("report_id")})
    except Exception as exc:
        raise DatabaseError("Feasibility report history could not be retrieved") from exc


def _proposal_project_query(session_ids: list[str], report_ids: list[str]) -> dict:
    clauses = [{"session_id": {"$in": session_ids}}]
    if report_ids:
        clauses.append({"source_feasibility_report_id": {"$in": report_ids}})
    return {"$or": clauses}


def _load_project(session_id: SessionIdentifier, actor: AuthUser) -> tuple[dict, str, int]:
    sessions = clarification_sessions_collection()
    if sessions is None:
        raise DatabaseError("Project storage is unavailable")
    try:
        project = find_project_session_document(sessions, session_id, actor, "read")
    except Exception as exc:
        raise DatabaseError("Project could not be retrieved") from exc
    if project is None:
        raise NotFoundError("Project was not found")
    try:
        session = session_response_from_document(project)
    except Exception as exc:
        raise DatabaseError("Project data could not be retrieved") from exc
    return project, session.session_id, session.revision


async def _current_report(session_id: str, actor: AuthUser) -> dict | None:
    try:
        report = await get_clarification_session_feasibility(session_id, actor)
        return report.model_dump()
    except NotFoundError:
        return None
    except Exception as exc:
        raise DatabaseError("Feasibility report could not be retrieved") from exc


def _proposal_is_stale(proposal: dict, report: dict | None) -> bool:
    return (
        report is None
        or bool(report.get("is_stale"))
        or proposal.get("source_feasibility_report_id") != report.get("report_id")
    )


def _price_report_workstreams(
    report: dict,
    items: list[ProjectCostProposalLineItemInput],
) -> tuple[list[dict], float, float]:
    """Resolve freelancer prices against the current feasibility report's workstreams."""
    estimate = report.get("cost_estimate") or {}
    source_items = estimate.get("line_items") or []
    by_category = {str(item.get("category")): item for item in source_items}
    if not by_category:
        raise ConflictError("The current feasibility report has no workstreams to price.")

    categories = [item.category for item in items]
    if len(categories) != len(set(categories)):
        raise ConflictError("Each feasibility workstream can be priced only once.")

    required_categories = {
        str(item.get("category"))
        for item in source_items
        if item.get("necessity") == "required" and not item.get("is_recurring")
    }
    missing = required_categories - set(categories)
    if missing:
        raise ConflictError("Price every required workstream from the feasibility report before sending.")

    canonical_items: list[dict] = []
    for requested in items:
        source = by_category.get(requested.category)
        if source is None:
            raise ConflictError("A submitted workstream is not present in the current feasibility report.")

        hours_min = int(source.get("effort_hours_min") or 0)
        hours_max = int(source.get("effort_hours_max") or 0)
        is_optional_add_on = source.get("necessity") != "required" and hours_max <= 0

        canonical_items.append({
            "category": requested.category,
            "area": str(source.get("label") or requested.category),
            "amount": requested.amount,
            "description": requested.description or str(source.get("description") or ""),
            "is_recurring": bool(source.get("is_recurring")),
            "necessity": str(source.get("necessity") or "optional"),
            "effort_hours_min": hours_min,
            "effort_hours_max": hours_max,
            "calculation_basis": (
                "Optional freelancer add-on; the feasibility report did not estimate hours or include this in confirmed scope."
                if is_optional_add_on
                else str(source.get("calculation_basis") or "")
            ),
        })

    one_time_total = round(fsum(item["amount"] for item in canonical_items if not item["is_recurring"]), 2)
    monthly_total = round(fsum(item["amount"] for item in canonical_items if item["is_recurring"]), 2)
    return canonical_items, one_time_total, monthly_total


async def _validate_freelancer_proposal_context(
    session_id: SessionIdentifier,
    source_report_id: str,
    actor: AuthUser,
) -> tuple[dict, str, int, ClarificationSessionResponse, dict]:
    if actor.role != "FREELANCER":
        raise ForbiddenError("Only an assigned freelancer can prepare a project cost proposal.")

    project, canonical_session_id, session_revision = _load_project(session_id, actor)
    assigned_ids = {str(value) for value in project.get("assigned_freelancer_ids", [])}
    if actor.id not in assigned_ids:
        raise NotFoundError("Project was not found")
    if not str(project.get("owner_id") or ""):
        raise ConflictError("A project owner is required before a cost proposal can be prepared.")

    report = await _current_report(canonical_session_id, actor)
    if (
        report is None
        or report.get("is_stale")
        or int(report.get("session_revision", -1)) != session_revision
        or report.get("report_id") != source_report_id
    ):
        raise ConflictError("Generate a current feasibility report before preparing a cost proposal.")

    try:
        session = session_response_from_document(project)
    except Exception as exc:
        raise DatabaseError("Project details could not be retrieved") from exc
    return project, canonical_session_id, session_revision, session, report


async def generate_project_cost_proposal_draft(
    session_id: SessionIdentifier,
    request: ProjectCostProposalDraftRequest,
    actor: AuthUser,
) -> ProjectCostProposalDraftResponse:
    _, _, _, session, report = await _validate_freelancer_proposal_context(
        session_id, request.source_feasibility_report_id, actor
    )
    priced_items, one_time_total, monthly_total = _price_report_workstreams(report, request.items)

    approved_brief = None
    briefs = briefs_collection()
    if briefs is not None and session.generated_brief_id:
        try:
            brief_doc = decrypt_brief_document(
                briefs.find_one({
                    "brief_id": session.generated_brief_id,
                    "clarification_session_id": session.session_id,
                    "draft_status": "approved",
                })
            )
        except Exception as exc:
            raise DatabaseError("The approved project brief could not be retrieved") from exc
        if brief_doc:
            brief = brief_doc.get("brief") if isinstance(brief_doc.get("brief"), dict) else {}
            approved_brief = {
                "title": str(brief.get("title") or "")[:160],
                "overview": str(brief.get("overview") or "")[:2000],
                "scope": str(brief.get("scope") or "")[:3000],
                "deliverables": [str(value)[:400] for value in list(brief_doc.get("deliverables") or [])[:30]],
                "acceptance_criteria": [str(value)[:400] for value in list(brief.get("acceptance_criteria") or [])[:30]],
                "out_of_scope": [str(value)[:400] for value in list(brief_doc.get("out_of_scope") or [])[:30]],
            }

    context = {
        "original_request": session.original_request[:6000],
        "approved_brief": approved_brief,
        "confirmed_requirements": [
            {
                "id": item.id,
                "requirement": item.requirement[:500],
                "source_quote": item.source_quote[:500] if item.source_quote else None,
            }
            for item in session.requirements
            if item.active and item.status == "confirmed"
        ][:80],
        "client_answers": [
            {"question": item.question[:400], "answer": item.answer[:500] if item.answer else None}
            for item in session.questions
            if item.active and item.answer and not item.skipped
        ][:80],
        "unresolved_items": [
            item.requirement[:500]
            for item in session.requirements
            if item.active and item.status in {"unclear", "missing"}
        ][:40],
        "feasibility": {
            "verdict": report.get("overall_verdict"),
            "summary": str(report.get("verdict_summary") or "")[:1200],
            "technical_summary": str((report.get("technical_feasibility") or {}).get("summary") or "")[:800],
            "timeline_summary": str((report.get("timeline_feasibility") or {}).get("summary") or "")[:800],
        },
        "currency": request.currency,
        "freelancer_items": priced_items,
    }

    try:
        raw_draft = await generate_project_cost_proposal(context)
        draft = ProjectCostProposalDocumentDraft.model_validate(raw_draft)
        if len(draft.item_descriptions) != len(request.items):
            raise ValueError("The generated estimate did not preserve the entered work-item count")
    except IntegrationUnavailable:
        raise
    except AIProcessingError:
        raise
    except Exception as exc:
        logger.exception("Cost proposal AI generation/validation failed error_type=%s", type(exc).__name__)
        raise AIProcessingError("The AI cost estimate could not be generated safely. Please retry.") from exc

    response_items = [
        {
            **item,
            # The report supplies the canonical workstream and description.
            "description": item["description"] or draft.item_descriptions[index],
        }
        for index, item in enumerate(priced_items)
    ]
    return ProjectCostProposalDraftResponse(
        source_feasibility_report_id=request.source_feasibility_report_id,
        currency=request.currency,
        title=draft.title,
        summary=draft.summary,
        items=response_items,
        total_amount=one_time_total,
        monthly_recurring_amount=monthly_total,
        assumptions=draft.assumptions,
        exclusions=draft.exclusions,
    )


def _to_response(proposal: dict, *, is_stale: bool) -> ProjectCostProposalResponse:
    return ProjectCostProposalResponse(
        proposal_id=str(proposal["proposal_id"]),
        session_id=str(proposal["session_id"]),
        version=int(proposal["version"]),
        source_feasibility_report_id=str(proposal["source_feasibility_report_id"]),
        currency=proposal["currency"],
        items=proposal["items"],
        total_amount=float(proposal["total_amount"]),
        monthly_recurring_amount=float(proposal.get("monthly_recurring_amount") or 0),
        title=str(proposal.get("title") or "Freelancer cost proposal"),
        summary=str(proposal.get("summary") or "Line-item estimate submitted by the assigned freelancer."),
        assumptions=list(proposal.get("assumptions") or []),
        exclusions=list(proposal.get("exclusions") or []),
        status=proposal["status"],
        freelancer_name=str(proposal["freelancer_name"]),
        submitted_at=proposal["submitted_at"],
        freelancer_approved_at=proposal.get("freelancer_approved_at"),
        decided_at=proposal.get("decided_at"),
        decision_note=proposal.get("decision_note"),
        is_stale=is_stale,
    )


async def get_project_cost_proposal(
    session_id: SessionIdentifier,
    actor: AuthUser,
) -> ProjectCostProposalResponse | None:
    project, canonical_session_id, _ = _load_project(session_id, actor)
    session_ids = _proposal_session_ids(project, session_id, canonical_session_id)
    report_ids = _proposal_report_ids(session_ids)
    proposals = project_cost_proposals_collection()
    if proposals is None:
        raise DatabaseError("Cost proposal storage is unavailable")
    try:
        found = list(
            proposals.find(_proposal_project_query(session_ids, report_ids))
            .sort([("version", -1)])
            .limit(1)
        )
    except Exception as exc:
        raise DatabaseError("Cost proposal could not be retrieved") from exc
    if not found:
        return None
    report = await _current_report(canonical_session_id, actor)
    proposal = found[0]
    return _to_response(proposal, is_stale=_proposal_is_stale(proposal, report))


async def submit_project_cost_proposal(
    session_id: SessionIdentifier,
    request: ProjectCostProposalCreateRequest,
    actor: AuthUser,
) -> ProjectCostProposalResponse:
    project, canonical_session_id, _, _, report = await _validate_freelancer_proposal_context(
        session_id, request.source_feasibility_report_id, actor
    )
    owner_id = str(project.get("owner_id") or "")
    session_ids = _proposal_session_ids(project, session_id, canonical_session_id)
    report_ids = _proposal_report_ids(session_ids)

    proposals = project_cost_proposals_collection()
    if proposals is None:
        raise DatabaseError("Cost proposal storage is unavailable")
    try:
        previous = list(
            proposals.find(_proposal_project_query(session_ids, report_ids))
            .sort([("version", -1)])
            .limit(1)
        )
    except Exception as exc:
        raise DatabaseError("Cost proposal history could not be retrieved") from exc
    latest = previous[0] if previous else None
    revising_pending_proposal = False
    same_report_proposal = bool(
        latest and latest.get("source_feasibility_report_id") == report.get("report_id")
    )
    if same_report_proposal and latest and latest.get("status") == "pending":
        if request.supersedes_proposal_id != latest.get("proposal_id"):
            raise ConflictError("A proposal is already awaiting a decision. Use Edit prices to submit a revised version.")
        revising_pending_proposal = True
    elif request.supersedes_proposal_id:
        raise ConflictError("The proposal selected for revision is no longer current. Refresh and try again.")
    elif same_report_proposal and latest and latest.get("status") != "rejected":
        raise ConflictError("An approved or superseded proposal cannot be replaced.")

    now = datetime.now(timezone.utc)
    items, total, monthly_total = _price_report_workstreams(report, request.items)
    document = {
        "_id": str(uuid4()),
        "proposal_id": str(uuid4()),
        "session_id": canonical_session_id,
        "version": int(latest.get("version", 0)) + 1 if latest else 1,
        "source_feasibility_report_id": request.source_feasibility_report_id,
        "currency": request.currency,
        "items": items,
        "total_amount": total,
        "monthly_recurring_amount": monthly_total,
        "supersedes_proposal_id": latest.get("proposal_id") if revising_pending_proposal and latest else None,
        "title": request.title,
        "summary": request.summary,
        "assumptions": request.assumptions,
        "exclusions": request.exclusions,
        "status": "pending",
        "freelancer_id": actor.id,
        "freelancer_name": actor.full_name,
        "submitted_at": now,
        "freelancer_approved_at": now,
        "decided_at": None,
        "decision_note": None,
    }
    try:
        proposals.insert_one(document)
    except Exception as exc:
        raise DatabaseError("Cost proposal could not be saved") from exc

    if revising_pending_proposal and latest:
        try:
            superseded = proposals.update_one(
                {
                    **_proposal_project_query(session_ids, report_ids),
                    "proposal_id": latest["proposal_id"],
                    "version": latest["version"],
                    "status": "pending",
                },
                {
                    "$set": {
                        "status": "superseded",
                        "superseded_by_proposal_id": document["proposal_id"],
                        "superseded_at": now,
                    }
                },
            )
            if superseded.matched_count != 1:
                proposals.delete_one({"proposal_id": document["proposal_id"], "status": "pending"})
                raise ConflictError("The pending proposal changed while you were editing it. Refresh and try again.")
        except ConflictError:
            raise
        except Exception as exc:
            try:
                proposals.delete_one({"proposal_id": document["proposal_id"], "status": "pending"})
            except Exception:
                logger.exception("Could not remove a revised proposal after version replacement failed")
            raise DatabaseError("The previous proposal could not be replaced safely") from exc

    try:
        create_notification(
            recipient_id=owner_id,
            notification_type="PROJECT_COST_PROPOSAL_SUBMITTED",
            title="Freelancer cost proposal received",
            message=f"{actor.full_name} submitted a cost proposal for your project.",
            related_session_id=canonical_session_id,
            link=f"/dashboard/clarification-sessions/{canonical_session_id}/cost-estimate",
            required=True,
        )
    except Exception as exc:
        try:
            proposals.delete_one({"proposal_id": document["proposal_id"], "status": "pending"})
        except Exception:
            logger.exception("Could not roll back a cost proposal after notification failure")
        if revising_pending_proposal and latest:
            try:
                proposals.update_one(
                    {
                        "proposal_id": latest["proposal_id"],
                        "status": "superseded",
                        "superseded_by_proposal_id": document["proposal_id"],
                    },
                    {
                        "$set": {"status": "pending"},
                        "$unset": {"superseded_by_proposal_id": "", "superseded_at": ""},
                    },
                )
            except Exception:
                logger.exception("Could not restore the earlier pending proposal after notification failure")
        raise DatabaseError("Cost proposal notification could not be saved") from exc

    return _to_response(document, is_stale=False)


async def decide_project_cost_proposal(
    session_id: SessionIdentifier,
    proposal_id: str,
    request: ProjectCostProposalDecisionRequest,
    actor: AuthUser,
) -> ProjectCostProposalResponse:
    project, canonical_session_id, session_revision = _load_project(session_id, actor)
    session_ids = _proposal_session_ids(project, session_id, canonical_session_id)
    if actor.role != "CLIENT" or str(project.get("owner_id") or "") != actor.id:
        raise ForbiddenError("Only the project owner can approve or reject a cost proposal.")

    report = await _current_report(canonical_session_id, actor)
    if report is None or report.get("is_stale") or int(report.get("session_revision", -1)) != session_revision:
        raise ConflictError("The project feasibility report is out of date. Reassess before deciding.")

    proposals = project_cost_proposals_collection()
    if proposals is None:
        raise DatabaseError("Cost proposal storage is unavailable")
    report_ids = [str(report.get("report_id"))] if report.get("report_id") else []
    proposal_scope = _proposal_project_query(session_ids, report_ids)
    try:
        current = proposals.find_one(
            {
                **proposal_scope,
                "proposal_id": proposal_id,
                "version": request.version,
            }
        )
    except Exception as exc:
        raise DatabaseError("Cost proposal could not be retrieved") from exc
    if current is None:
        raise NotFoundError("Cost proposal was not found")
    if _proposal_is_stale(current, report):
        raise ConflictError("This cost proposal is based on an outdated feasibility report.")
    if current.get("status") != "pending":
        raise ConflictError("This cost proposal already has a decision.")

    now = datetime.now(timezone.utc)
    note = request.note.strip() if request.note else None
    try:
        updated = proposals.find_one_and_update(
            {
                **proposal_scope,
                "proposal_id": proposal_id,
                "version": request.version,
                "status": "pending",
                "source_feasibility_report_id": report.get("report_id"),
            },
            {
                "$set": {
                    "status": request.decision,
                    "decided_at": now,
                    "decision_note": note,
                }
            },
            return_document=ReturnDocument.AFTER,
        )
    except Exception as exc:
        raise DatabaseError("Cost proposal decision could not be saved") from exc
    if updated is None:
        raise ConflictError("This cost proposal changed before your decision was saved. Refresh and try again.")

    try:
        create_notification(
            recipient_id=str(updated["freelancer_id"]),
            notification_type="PROJECT_COST_PROPOSAL_DECIDED",
            title="Client responded to your cost proposal",
            message=f"The client {request.decision} your cost proposal for the project.",
            related_session_id=canonical_session_id,
            link=f"/dashboard/clarification-sessions/{canonical_session_id}/cost-estimate",
            required=True,
        )
    except Exception as exc:
        try:
            proposals.find_one_and_update(
                {
                    "proposal_id": proposal_id,
                    "version": request.version,
                    "status": request.decision,
                    "decided_at": now,
                },
                {"$set": {"status": "pending", "decided_at": None, "decision_note": None}},
                return_document=ReturnDocument.AFTER,
            )
        except Exception:
            logger.exception("Could not restore a cost proposal after notification failure")
        raise DatabaseError("Cost proposal decision notification could not be saved") from exc

    return _to_response(updated, is_stale=False)
