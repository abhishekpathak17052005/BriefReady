"""Routes for AI-generated serial execution phases and sequential completion."""

from fastapi import APIRouter, Body, Depends, HTTPException

from app.api.dependencies import require_csrf, require_project_read_access
from app.schemas.auth_schema import AuthUser
from app.schemas.execution_phase_schema import (
    CompleteExecutionPhaseRequest,
    ExecutionPlanResponse,
    GenerateExecutionPlanRequest,
)
from app.security.resource_access import SessionIdentifier
from app.services.clarification_session_service import SessionConflictError
from app.services.execution_phase_service import (
    complete_execution_phase,
    generate_execution_plan,
    get_or_generate_execution_plan,
)
from app.utils.exceptions import ForbiddenError

router = APIRouter(prefix="/clarification-sessions", tags=["execution phases"])


@router.get("/{session_id}/phases", response_model=ExecutionPlanResponse)
async def get_session_execution_phases(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> ExecutionPlanResponse:
    return await get_or_generate_execution_plan(session_id, actor=actor)


@router.post("/{session_id}/phases", response_model=ExecutionPlanResponse)
async def regenerate_session_execution_phases(
    session_id: SessionIdentifier,
    request: GenerateExecutionPlanRequest = Body(default_factory=GenerateExecutionPlanRequest),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ExecutionPlanResponse:
    try:
        return await generate_execution_plan(session_id, request, actor=actor)
    except ForbiddenError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/{session_id}/phases/{phase_id}/complete", response_model=ExecutionPlanResponse)
async def mark_session_execution_phase_complete(
    session_id: SessionIdentifier,
    phase_id: str,
    request: CompleteExecutionPhaseRequest = Body(default_factory=CompleteExecutionPhaseRequest),
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> ExecutionPlanResponse:
    try:
        return await complete_execution_phase(session_id, phase_id, request, actor=actor)
    except ForbiddenError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
