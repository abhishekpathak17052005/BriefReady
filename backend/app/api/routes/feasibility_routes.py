from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.feasibility_schema import FeasibilityReportResponse, FeasibilityRequest
from app.services.clarification_session_service import SessionConflictError
from app.services.feasibility_service import (
    assess_clarification_session_feasibility,
    get_clarification_session_feasibility,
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
