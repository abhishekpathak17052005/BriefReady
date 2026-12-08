"""Phase 3 FastAPI routes for project invitations and freelancer responses."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.security.resource_access import SessionIdentifier

from app.api.dependencies import (
    require_client_or_admin,
    require_csrf,
    require_project_owner_or_admin,
    require_roles,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.invitation_schema import (
    CreateInvitationRequest,
    CreateSessionInvitationRequest,
    InvitationListResponse,
    InvitationProjectReviewResponse,
    InvitationResponse,
    InvitationStatus,
)
from app.security.authentication import current_user
from app.services.invitation_service import (
    accept_invitation,
    cancel_invitation,
    create_invitation,
    decline_invitation,
    get_invitation_detail,
    get_invitation_project_review,
    list_invitations,
)

router = APIRouter(tags=["invitations"])


@router.post("/invitations", response_model=InvitationResponse, status_code=status.HTTP_201_CREATED)
def send_invitation(
    request: CreateInvitationRequest,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> InvitationResponse:
    return create_invitation(
        session_id=request.session_id,
        freelancer_id=request.freelancer_id,
        message=request.message,
        actor=actor,
    )


@router.post(
    "/clarification-sessions/{session_id}/invitations",
    response_model=InvitationResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_session_invitation(
    session_id: SessionIdentifier,
    request: CreateSessionInvitationRequest,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> InvitationResponse:
    return create_invitation(
        session_id=session_id,
        freelancer_id=request.freelancer_id,
        message=request.message,
        actor=actor,
    )


@router.get(
    "/clarification-sessions/{session_id}/invitations",
    response_model=InvitationListResponse,
)
def list_session_invitations(
    session_id: SessionIdentifier,
    invitation_status: InvitationStatus | None = Query(default=None, alias="status"),
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    actor: AuthUser = Depends(require_project_owner_or_admin),
) -> InvitationListResponse:
    return list_invitations(
        actor,
        status_filter=invitation_status,
        session_id=session_id,
        offset=offset,
        limit=limit,
    )


@router.get("/invitations", response_model=InvitationListResponse)
def list_my_invitations(
    invitation_status: InvitationStatus | None = Query(default=None, alias="status"),
    session_id: SessionIdentifier | None = Query(default=None),
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    actor: AuthUser = Depends(current_user),
) -> InvitationListResponse:
    return list_invitations(
        actor,
        status_filter=invitation_status,
        session_id=session_id,
        offset=offset,
        limit=limit,
    )


@router.get("/invitations/{invitation_id}", response_model=InvitationResponse)
def read_invitation_detail(
    invitation_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> InvitationResponse:
    return get_invitation_detail(str(invitation_id), actor)


@router.get(
    "/invitations/{invitation_id}/project-review",
    response_model=InvitationProjectReviewResponse,
)
def read_invited_project_review(
    invitation_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> InvitationProjectReviewResponse:
    return get_invitation_project_review(str(invitation_id), actor)


@router.post("/invitations/{invitation_id}/accept", response_model=InvitationResponse)
def accept_project_invitation(
    invitation_id: UUID,
    actor: AuthUser = Depends(require_roles("FREELANCER")),
    _: None = Depends(require_csrf),
) -> InvitationResponse:
    return accept_invitation(str(invitation_id), actor)


@router.post("/invitations/{invitation_id}/decline", response_model=InvitationResponse)
def decline_project_invitation(
    invitation_id: UUID,
    actor: AuthUser = Depends(require_roles("FREELANCER")),
    _: None = Depends(require_csrf),
) -> InvitationResponse:
    return decline_invitation(str(invitation_id), actor)


@router.post("/invitations/{invitation_id}/cancel", response_model=InvitationResponse)
def cancel_project_invitation(
    invitation_id: UUID,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> InvitationResponse:
    return cancel_invitation(str(invitation_id), actor)
