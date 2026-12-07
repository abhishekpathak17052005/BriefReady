"""Health-check endpoints."""

from fastapi import APIRouter, status
from pydantic import BaseModel

from app.core.config import get_settings
from app.database.mongodb import status as mongodb_status
from app.integrations.qdrant_integration import collection_status
from app.integrations.qdrant_integration import error_status as qdrant_error_status
from app.integrations.qdrant_integration import status as qdrant_status
from ai_engine.app.llm.gemini import get_gemini_model

router = APIRouter(tags=["Health"])


class HealthResponse(BaseModel):
    status: str
    message: str


class ServiceHealthResponse(BaseModel):
    mongodb: str
    qdrant: str
    gemini: str
    qdrant_collection: str | None = None
    qdrant_collection_status: str | None = None
    qdrant_error_status: str | None = None
    environment: str | None = None
    config_ready: bool | None = None
    production_ready: bool | None = None
    production_issues_count: int | None = None


def gemini_status() -> str:
    settings = get_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        return "unavailable"
    try:
        get_gemini_model()
        return "configured"
    except Exception:
        return "unavailable"


@router.get("/health", response_model=HealthResponse, summary="Backend health check")
async def health_check() -> HealthResponse:
    return HealthResponse(status="ok", message="BriefReady backend is running")


@router.get("/health/services", response_model=ServiceHealthResponse)
async def services_health() -> ServiceHealthResponse:
    from app.core.config import evaluate_production_readiness

    settings = get_settings()
    readiness = evaluate_production_readiness(settings)
    prod_issues = readiness.get("production_issues", [])
    response = ServiceHealthResponse(
        mongodb=mongodb_status(),
        qdrant=qdrant_status(),
        gemini=gemini_status(),
        qdrant_collection=settings.qdrant_collection if settings.qdrant_collection else None,
        qdrant_collection_status=collection_status(),
        qdrant_error_status=qdrant_error_status(),
        environment=settings.app_env,
        config_ready=bool(readiness.get("ready")),
        production_ready=bool(readiness.get("production_ready")),
        production_issues_count=len(prod_issues) if isinstance(prod_issues, list) else None,
    )
    return response
