"""Project Progress Dashboard, Timeline, Milestones, Deliverable Submissions & Change Requests API."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, Query

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.project_progress_schema import (
    CheckoutSessionResponse,
    DeliverableReviewRequest,
    DeliverableSubmissionItem,
    DeliverableSubmissionRequest,
    PaymentObligationDetail,
    ProjectActivationStatusResponse,
    ProjectChangeRequestPayload,
    ProjectExecutionDetail,
    ProjectExecutionSummary,
    ProjectMilestoneItem,
    ProjectPaymentsOverview,
    ProjectProgressListResponse,
)
from app.security.authentication import current_user
from app.security.resource_access import SessionIdentifier
from app.services.payment_service import (
    create_milestone_checkout,
    get_milestone_payment_detail,
    get_project_payments_overview,
)
from app.services.project_progress_service import (
    create_project_change_request,
    get_project_activation_status,
    get_project_progress_detail,
    list_project_progress,
    retry_timeline_generation,
    review_deliverable_submission,
    start_working_on_assigned_project,
    submit_phase_deliverables,
)

router = APIRouter(prefix="/project-progress", tags=["project progress"])


@router.get("", response_model=ProjectProgressListResponse)
def list_project_progress_route(
    status: str = Query(default="ALL"),
    search: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    actor: AuthUser = Depends(current_user),
) -> ProjectProgressListResponse:
    return list_project_progress(
        actor,
        status_filter=status,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.post("/{session_id}/start-working", response_model=ProjectExecutionSummary)
async def start_working_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectExecutionSummary:
    return await start_working_on_assigned_project(session_id, actor)


@router.get("/{session_id}/activation-status", response_model=ProjectActivationStatusResponse)
def get_activation_status_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ProjectActivationStatusResponse:
    return get_project_activation_status(session_id, actor)


@router.post("/{session_id}/retry-timeline", response_model=ProjectActivationStatusResponse)
async def retry_timeline_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectActivationStatusResponse:
    return await retry_timeline_generation(session_id, actor)


@router.get("/{session_id}", response_model=ProjectExecutionDetail)
def get_project_progress_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ProjectExecutionDetail:
    return get_project_progress_detail(session_id, actor)


@router.get("/{session_id}/timeline", response_model=dict[str, Any])
def get_project_timeline_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    detail = get_project_progress_detail(session_id, actor)
    return {
        "session_id": detail.session_id,
        "execution_id": detail.execution_id,
        "timeline_summary": detail.timeline_summary,
        "phases": detail.phases,
    }


@router.get("/{session_id}/phases", response_model=list[dict[str, Any]])
def get_project_phases_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> list[dict[str, Any]]:
    return get_project_progress_detail(session_id, actor).phases


@router.get("/{session_id}/milestones", response_model=list[ProjectMilestoneItem])
def get_project_milestones_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> list[ProjectMilestoneItem]:
    return get_project_progress_detail(session_id, actor).milestones


@router.post("/{session_id}/phases/{phase_id}/submissions", response_model=DeliverableSubmissionItem)
def submit_phase_deliverables_route(
    session_id: SessionIdentifier,
    phase_id: str,
    payload: DeliverableSubmissionRequest = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> DeliverableSubmissionItem:
    return submit_phase_deliverables(session_id, phase_id, payload, actor)


@router.post("/{session_id}/submissions/{submission_id}/review", response_model=DeliverableSubmissionItem)
def review_deliverable_submission_route(
    session_id: SessionIdentifier,
    submission_id: str,
    payload: DeliverableReviewRequest = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> DeliverableSubmissionItem:
    return review_deliverable_submission(session_id, submission_id, payload, actor)


@router.post("/{session_id}/change-requests", response_model=dict[str, Any])
def create_project_change_request_route(
    session_id: SessionIdentifier,
    payload: ProjectChangeRequestPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict[str, Any]:
    return create_project_change_request(session_id, payload, actor)


@router.get("/{session_id}/payments", response_model=ProjectPaymentsOverview)
def get_project_payments_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ProjectPaymentsOverview:
    return get_project_payments_overview(session_id, actor)


@router.get("/{session_id}/milestones/{milestone_id}/payment", response_model=PaymentObligationDetail)
def get_milestone_payment_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
) -> PaymentObligationDetail:
    return get_milestone_payment_detail(session_id, milestone_id, actor)


@router.post("/{session_id}/milestones/{milestone_id}/checkout", response_model=CheckoutSessionResponse)
def create_milestone_checkout_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> CheckoutSessionResponse:
    return create_milestone_checkout(session_id, milestone_id, actor)


@router.get("/{session_id}/payment-history", response_model=dict[str, Any])
def get_project_payment_history_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> dict[str, Any]:
    overview = get_project_payments_overview(session_id, actor)
    return {
        "session_id": overview.session_id,
        "transactions": overview.transactions,
        "transfers": overview.transfers,
    }
