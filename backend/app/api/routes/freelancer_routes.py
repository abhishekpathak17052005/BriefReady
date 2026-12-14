from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.api.dependencies import require_client_or_admin, require_csrf
from app.security.rate_limit import enforce_ai_rate_limit
from app.schemas.auth_schema import AuthUser, FreelancerDirectoryResponse
from app.schemas.profile_schema import FreelancerRecommendationRequest, FreelancerRecommendationResponse
from app.services.freelancer_directory_service import list_active_freelancers
from app.services.freelancer_matching_service import recommend_freelancers

router = APIRouter(tags=["freelancers"])


def _validate_filter_terms(skills: str | None, technologies: str | None) -> None:
    for field, raw in (("skills", skills), ("technologies", technologies)):
        if raw and len([part for part in raw.split(",") if part.strip()]) > 10:
            raise HTTPException(status_code=422, detail=f"At most 10 {field} filters are allowed")


@router.get("/users/freelancers", response_model=FreelancerDirectoryResponse, response_model_exclude_unset=True)
@router.get("/freelancers", response_model=FreelancerDirectoryResponse, response_model_exclude_unset=True)
def list_freelancers(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    domain: str | None = Query(default=None, max_length=100),
    skills: str | None = Query(default=None, max_length=500),
    technologies: str | None = Query(default=None, max_length=500),
    min_experience: int | None = Query(default=None, ge=0, le=60),
    max_experience: int | None = Query(default=None, ge=0, le=60),
    min_rating: float | None = Query(default=None, ge=1, le=5),
    provider_type: Literal["individual", "team"] | None = None,
    sort_by: Literal["name", "rating", "experience"] = "name",
    _: AuthUser = Depends(require_client_or_admin),
) -> FreelancerDirectoryResponse:
    if min_experience is not None and max_experience is not None and min_experience > max_experience:
        raise HTTPException(status_code=422, detail="min_experience cannot exceed max_experience")
    _validate_filter_terms(skills, technologies)
    return list_active_freelancers(
        offset=offset, limit=limit, search=search, domain=domain, skills=skills,
        technologies=technologies, min_experience=min_experience, max_experience=max_experience,
        min_rating=min_rating, provider_type=provider_type, sort_by=sort_by,
    )


@router.post("/freelancers/recommendations", response_model=FreelancerRecommendationResponse)
async def get_freelancer_recommendations(
    payload: FreelancerRecommendationRequest,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> FreelancerRecommendationResponse:
    enforce_ai_rate_limit(request, actor.id)
    return await recommend_freelancers(payload)
