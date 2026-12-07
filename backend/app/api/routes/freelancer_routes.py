from fastapi import APIRouter, Depends, Query

from app.api.dependencies import require_client_or_admin
from app.schemas.auth_schema import AuthUser, FreelancerDirectoryResponse
from app.services.freelancer_directory_service import list_active_freelancers

router = APIRouter(tags=["freelancers"])


def _get_active_freelancers(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    _: AuthUser = Depends(require_client_or_admin),
) -> FreelancerDirectoryResponse:
    return list_active_freelancers(offset=offset, limit=limit, search=search)


@router.get("/users/freelancers", response_model=FreelancerDirectoryResponse)
def list_users_freelancers(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    actor: AuthUser = Depends(require_client_or_admin),
) -> FreelancerDirectoryResponse:
    return _get_active_freelancers(offset=offset, limit=limit, search=search, _=actor)


@router.get("/freelancers", response_model=FreelancerDirectoryResponse)
def list_freelancers(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    actor: AuthUser = Depends(require_client_or_admin),
) -> FreelancerDirectoryResponse:
    return _get_active_freelancers(offset=offset, limit=limit, search=search, _=actor)
