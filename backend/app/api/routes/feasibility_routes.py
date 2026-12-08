from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.feasibility_schema import (
    FeasibilityApprovalUpdateRequest,
    FeasibilityReportResponse,
    FeasibilityRequest,
)
from app.services.clarification_session_service import SessionConflictError
from app.services.feasibility_service import (
    FeasibilityForbiddenError,
    assess_clarification_session_feasibility,
    get_clarification_session_feasibility,
    list_clarification_session_feasibility_history,
    update_clarification_session_feasibility_approvals,
)
from app.api.dependencies import (
    require_csrf,
    require_project_owner_or_admin,
    require_project_read_access,
)
from app.schemas.auth_schema import AuthUser

router = APIRouter(prefix="/clarification-sessions", tags=["feasibility"])


@router.post("/{session_id}/feasibility", response_model=FeasibilityReportResponse)
async def assess_session_feasibility(
    session_id: UUID,
    request: FeasibilityRequest = Body(default_factory=FeasibilityRequest),
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> FeasibilityReportResponse:
    try:
        return await assess_clarification_session_feasibility(session_id, request, actor=actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI feasibility service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail="Clarification session changed during feasibility assessment; retry",
        ) from exc


@router.get("/{session_id}/feasibility", response_model=FeasibilityReportResponse)
async def retrieve_session_feasibility(
    session_id: UUID,
    actor: AuthUser = Depends(require_project_read_access),
) -> FeasibilityReportResponse:
    return await get_clarification_session_feasibility(session_id, actor)


@router.get("/{session_id}/feasibility/history", response_model=list[FeasibilityReportResponse])
async def list_session_feasibility_history(
    session_id: UUID,
    actor: AuthUser = Depends(require_project_read_access),
) -> list[FeasibilityReportResponse]:
    return await list_clarification_session_feasibility_history(session_id, actor)


@router.patch("/{session_id}/feasibility/approvals", response_model=FeasibilityReportResponse)
async def update_session_feasibility_approvals(
    session_id: UUID,
    request: FeasibilityApprovalUpdateRequest = Body(...),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> FeasibilityReportResponse:
    try:
        return await update_clarification_session_feasibility_approvals(
            session_id, request, actor=actor
        )
    except FeasibilityForbiddenError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except SessionConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail="Feasibility report is stale; reassess it before approving the plan.",
        ) from exc
