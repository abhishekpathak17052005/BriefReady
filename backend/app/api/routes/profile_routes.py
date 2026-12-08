"""Phase 1 routes for two-sided Freelancer/Client profiles and availability."""

from fastapi import APIRouter, Body, Depends, HTTPException

from app.security.resource_access import SessionIdentifier

from app.api.dependencies import require_csrf, require_roles
from app.schemas.auth_schema import AuthUser
from app.schemas.profile_schema import (
    AvailabilityStatusResponse,
    AvailabilityUpdateRequest,
    ClientProfileResponse,
    FreelancerProfileResponse,
    MyProfileResponse,
)
from app.security.authentication import current_user
from app.services.profile_service import (
    get_my_profile,
    get_public_client_profile,
    get_public_freelancer_profile,
    get_session_client_profile,
    update_freelancer_availability,
    update_my_profile,
)

router = APIRouter(tags=["profiles"])


@router.get("/profiles/me", response_model=MyProfileResponse)
def read_my_profile(actor: AuthUser = Depends(current_user)) -> MyProfileResponse:
    return get_my_profile(actor)


@router.put("/profiles/me", response_model=MyProfileResponse)
def save_my_profile(
    payload: dict = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MyProfileResponse:
    if actor.role not in {"CLIENT", "FREELANCER"}:
        raise HTTPException(status_code=403, detail="Only CLIENT and FREELANCER accounts have editable profiles")
    return update_my_profile(payload, actor)


@router.patch("/freelancers/me/availability", response_model=AvailabilityStatusResponse)
def set_my_freelancer_availability(
    request: AvailabilityUpdateRequest,
    actor: AuthUser = Depends(require_roles("FREELANCER")),
    _: None = Depends(require_csrf),
) -> AvailabilityStatusResponse:
    return update_freelancer_availability(actor.id, request, actor)


@router.patch("/freelancers/{freelancer_id}/availability", response_model=AvailabilityStatusResponse)
def set_freelancer_availability(
    freelancer_id: str,
    request: AvailabilityUpdateRequest,
    actor: AuthUser = Depends(require_roles("FREELANCER", "ADMIN")),
    _: None = Depends(require_csrf),
) -> AvailabilityStatusResponse:
    return update_freelancer_availability(freelancer_id, request, actor)


@router.get("/freelancers/{freelancer_id}/profile", response_model=FreelancerProfileResponse)
def read_freelancer_public_profile(
    freelancer_id: str,
    actor: AuthUser = Depends(current_user),
) -> FreelancerProfileResponse:
    return get_public_freelancer_profile(freelancer_id, actor)


@router.get("/clients/{client_id}/profile", response_model=ClientProfileResponse)
def read_client_public_profile(
    client_id: str,
    actor: AuthUser = Depends(current_user),
) -> ClientProfileResponse:
    return get_public_client_profile(client_id, actor)


@router.get("/clarification-sessions/{session_id}/client-profile", response_model=ClientProfileResponse)
def read_session_client_profile(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ClientProfileResponse:
    return get_session_client_profile(str(session_id), actor)
