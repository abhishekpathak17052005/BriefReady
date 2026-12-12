"""API routes for per-project Client-Freelancer Project Services Agreements."""

from fastapi import APIRouter, Depends, Request

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.project_agreement_schema import (
    ProjectAgreementAcceptRequest,
    ProjectAgreementResponse,
    ProjectAgreementUpdateRequest,
)
from app.security.authentication import current_user
from app.security.rate_limit import enforce_messaging_rate_limit
from app.security.resource_access import SessionIdentifier
from app.services.project_agreement_service import (
    accept_project_agreement,
    get_project_agreement,
    update_project_agreement,
)

router = APIRouter(prefix="/clarification-sessions", tags=["project agreement"])


@router.get("/{session_id}/agreement", response_model=ProjectAgreementResponse)
def retrieve_project_agreement(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ProjectAgreementResponse:
    return get_project_agreement(session_id, actor)


@router.put("/{session_id}/agreement", response_model=ProjectAgreementResponse)
def save_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementUpdateRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return update_project_agreement(session_id, payload, actor)


@router.post("/{session_id}/agreement/accept", response_model=ProjectAgreementResponse)
def execute_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementAcceptRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return accept_project_agreement(session_id, payload.signature_name, actor)
