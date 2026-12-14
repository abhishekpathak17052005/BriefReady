"""Health-check endpoints."""

from importlib.util import find_spec

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import get_settings
from app.database.mongodb import status as mongodb_status
from app.integrations.email_integration import email_delivery_configured
from app.integrations.qdrant_integration import collection_status
from app.integrations.qdrant_integration import error_status as qdrant_error_status
from app.integrations.qdrant_integration import status as qdrant_status
from ai_engine.app.llm.gemini import get_gemini_model

router = APIRouter(tags=["Health"])


class HealthResponse(BaseModel):
    status: str
    message: str


class BertHealthStatus(BaseModel):
    enabled: bool
    model_name: str
    model_loaded: bool
    device: str | None = None
    spacy_available: bool
    corpus_available: bool
    classifier_available: bool
    classifier_version: str | None = None
    filtering_mode: str


class ServiceHealthResponse(BaseModel):
    mongodb: str
    qdrant: str
    gemini: str
    resend: str | None = None
    qdrant_collection: str | None = None
    qdrant_collection_status: str | None = None
    qdrant_error_status: str | None = None
    environment: str | None = None
    config_ready: bool | None = None
    production_ready: bool | None = None
    production_issues_count: int | None = None
    bert: BertHealthStatus | None = None


def gemini_status() -> str:
    settings = get_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        return "unavailable"
    try:
        get_gemini_model()
        return "configured"
    except Exception:
        return "unavailable"


def _bert_health() -> BertHealthStatus:
    """Collect BERT module diagnostics without exposing sensitive paths."""
    try:
        from ai_engine.app.bert_completeness.config import get_bert_settings
        bsettings = get_bert_settings()
    except Exception:
        return BertHealthStatus(
            enabled=False,
            model_name="unknown",
            model_loaded=False,
            spacy_available=False,
            corpus_available=False,
            classifier_available=False,
            filtering_mode="unknown",
        )

    enabled = bsettings.bert_completeness_enabled
    model_name = bsettings.bert_model_name
    filtering_mode = bsettings.bert_filter_mode

    # Model loaded?
    try:
        from ai_engine.app.bert_completeness.bert.model import is_loaded
        model_loaded = is_loaded()
    except Exception:
        model_loaded = False

    # Device (only report when loaded)
    device_str: str | None = None
    if model_loaded:
        try:
            from ai_engine.app.bert_completeness.bert.model import _device
            device_str = str(_device) if _device is not None else None
        except Exception:
            pass

    # The probe checks installation without loading the optional NLP runtime.
    spacy_available = find_spec("spacy") is not None

    # Corpus available?
    corpus_available = False
    try:
        from ai_engine.app.bert_completeness.corpus.corpus_statistics import _stats_cache
        corpus_available = len(_stats_cache) > 0
    except Exception:
        pass

    # Classifier available?
    classifier_available = False
    classifier_version: str | None = None
    try:
        from ai_engine.app.bert_completeness.classifier.model_loader import (
            _classifier_artifact,
            classifier_available as clf_avail,
        )
        classifier_available = clf_avail()
        if classifier_available and _classifier_artifact is not None:
            classifier_version = _classifier_artifact.get("version")
    except Exception:
        pass

    return BertHealthStatus(
        enabled=enabled,
        model_name=model_name,
        model_loaded=model_loaded,
        device=device_str,
        spacy_available=spacy_available,
        corpus_available=corpus_available,
        classifier_available=classifier_available,
        classifier_version=classifier_version,
        filtering_mode=filtering_mode,
    )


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
        resend="configured" if email_delivery_configured() else "unconfigured",
        qdrant_collection=settings.qdrant_collection if settings.qdrant_collection else None,
        qdrant_collection_status=collection_status(),
        qdrant_error_status=qdrant_error_status(),
        environment=settings.app_env,
        config_ready=bool(readiness.get("ready")),
        production_ready=bool(readiness.get("production_ready")),
        production_issues_count=len(prod_issues) if isinstance(prod_issues, list) else None,
        bert=_bert_health(),
    )
    return response
