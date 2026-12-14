"""AI implementation planning routes linked to clarification-session project roots."""

from fastapi import APIRouter, Body, Depends, HTTPException

from app.api.dependencies import (
    require_assigned_freelancer_or_admin,
    require_csrf,
    require_project_read_access,
)
from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.auth_schema import AuthUser
from app.schemas.implementation_plan_schema import (
    ImplementationPhaseCompletionRequest,
    ImplementationPlanApprovalRequest,
    ImplementationPlanDraftUpdateRequest,
    ImplementationPlanFeedbackRequest,
    ImplementationPlanResponse,
    PhaseRevisionRequest,
    PhaseTransitionRequest,
    ProjectReviewRequest,
    ProjectReviewResponse,
    TimelinePhaseCommentRequest,
)
from app.security.resource_access import SessionIdentifier
from app.services.implementation_plan_service import (
    add_timeline_phase_comment,
    approve_implementation_plan,
    approve_phase_deliverables,
    complete_implementation_phase,
    generate_initial_implementation_plan,
    get_project_review,
    get_current_implementation_plan,
    list_implementation_plan_versions,
    request_implementation_plan_adjustment,
    request_phase_revision,
    start_implementation_phase,
    submit_phase_for_review,
    submit_project_review,
    update_freelancer_timeline_draft,
)

router = APIRouter(prefix="/clarification-sessions", tags=["implementation plans"])


@router.get("/{session_id}/implementation-plan", response_model=ImplementationPlanResponse | None)
def get_implementation_plan(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> ImplementationPlanResponse | None:
    return get_current_implementation_plan(session_id, actor)


@router.post("/{session_id}/implementation-plan", response_model=ImplementationPlanResponse)
async def create_implementation_plan(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_assigned_freelancer_or_admin),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    try:
        return await generate_initial_implementation_plan(session_id, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI implementation planning is unavailable") from exc


@router.put("/{session_id}/implementation-plan/draft", response_model=ImplementationPlanResponse)
def update_implementation_plan_draft_route(
    session_id: SessionIdentifier,
    request: ImplementationPlanDraftUpdateRequest = Body(...),
    actor: AuthUser = Depends(require_assigned_freelancer_or_admin),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return update_freelancer_timeline_draft(session_id, request, actor)


@router.get("/{session_id}/implementation-plan/versions", response_model=list[ImplementationPlanResponse])
def list_implementation_plan_versions_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> list[ImplementationPlanResponse]:
    return list_implementation_plan_versions(session_id, actor)


@router.post("/{session_id}/implementation-plan/comments", response_model=ImplementationPlanResponse)
def add_implementation_plan_comment_route(
    session_id: SessionIdentifier,
    request: TimelinePhaseCommentRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return add_timeline_phase_comment(session_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/adjustments",
    response_model=ImplementationPlanResponse,
)
async def adjust_implementation_plan(
    session_id: SessionIdentifier,
    request: ImplementationPlanFeedbackRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    try:
        return await request_implementation_plan_adjustment(session_id, request, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI implementation planning is unavailable") from exc


@router.post(
    "/{session_id}/implementation-plan/approvals",
    response_model=ImplementationPlanResponse,
)
def approve_implementation_plan_route(
    session_id: SessionIdentifier,
    request: ImplementationPlanApprovalRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return approve_implementation_plan(session_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/phases/{phase_id}/completion",
    response_model=ImplementationPlanResponse,
)
def complete_implementation_phase_route(
    session_id: SessionIdentifier,
    phase_id: str,
    request: ImplementationPhaseCompletionRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return complete_implementation_phase(session_id, phase_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/phases/{phase_id}/start",
    response_model=ImplementationPlanResponse,
)
def start_implementation_phase_route(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return start_implementation_phase(session_id, phase_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/phases/{phase_id}/submit-review",
    response_model=ImplementationPlanResponse,
)
def submit_phase_for_review_route(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return submit_phase_for_review(session_id, phase_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/phases/{phase_id}/client-approve",
    response_model=ImplementationPlanResponse,
)
def approve_phase_deliverables_route(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseTransitionRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return approve_phase_deliverables(session_id, phase_id, request, actor)


@router.post(
    "/{session_id}/implementation-plan/phases/{phase_id}/request-revision",
    response_model=ImplementationPlanResponse,
)
def request_phase_revision_route(
    session_id: SessionIdentifier,
    phase_id: str,
    request: PhaseRevisionRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ImplementationPlanResponse:
    return request_phase_revision(session_id, phase_id, request, actor)


@router.get(
    "/{session_id}/implementation-plan/review",
    response_model=ProjectReviewResponse | None,
)
def get_project_review_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> ProjectReviewResponse | None:
    return get_project_review(session_id, actor)


@router.post(
    "/{session_id}/implementation-plan/review",
    response_model=ProjectReviewResponse,
)
def submit_project_review_route(
    session_id: SessionIdentifier,
    request: ProjectReviewRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ProjectReviewResponse:
    return submit_project_review(session_id, request, actor)
