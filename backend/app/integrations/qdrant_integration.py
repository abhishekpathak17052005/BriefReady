import logging
from typing import Any
from urllib.parse import urlparse

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_client: Any = None
_status = "disconnected"
_collection_status = "uninitialized"
_error_status = "not_checked"


def _is_placeholder_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return (
        "your-cluster" in host
        or "example" in host
        or "placeholder" in host
        or not host.endswith(".qdrant.io")
    )


def connect() -> None:
    global _client, _status, _collection_status, _error_status
    settings = get_settings()
    if not settings.qdrant_url or not settings.qdrant_api_key:
        _status = "disconnected"
        _collection_status = "missing_qdrant_configuration"
        _error_status = "missing_configuration"
        return
    if _is_placeholder_url(settings.qdrant_url):
        _status = "disconnected"
        _collection_status = "invalid_qdrant_url"
        _error_status = "invalid_url"
        logger.warning("Qdrant initialization skipped: QDRANT_URL is not a configured Cloud endpoint")
        return

    try:
        from qdrant_client import QdrantClient
        from qdrant_client.http.models import Distance, VectorParams

        _client = QdrantClient(
            url=settings.qdrant_url,
            api_key=settings.qdrant_api_key.get_secret_value(),
            timeout=10,
            check_compatibility=False,
        )
        _client.get_collections()
        _status = "connected"
        _error_status = "none"

        if not settings.gemini_embedding_model or not settings.embedding_dimension:
            _collection_status = "embedding_configuration_missing"
            logger.warning(
                "Qdrant connected, but collection initialization skipped: "
                "set GEMINI_EMBEDDING_MODEL and EMBEDDING_DIMENSION"
            )
            return

        exists = _client.collection_exists(settings.qdrant_collection)
        if exists:
            info = _client.get_collection(settings.qdrant_collection)
            _collection_status = "exists"
            vectors = getattr(info.config.params, "vectors", None)
            size = getattr(vectors, "size", None)
            if size is not None and size != settings.embedding_dimension:
                _collection_status = "dimension_mismatch"
                logger.warning("Existing Qdrant collection has a different vector dimension")
            return

        _client.create_collection(
            collection_name=settings.qdrant_collection,
            vectors_config=VectorParams(
                size=settings.embedding_dimension,
                distance=Distance.COSINE,
            ),
        )
        _collection_status = "created"
    except Exception as exc:
        _status = "disconnected"
        _collection_status = "connection_failed"
        error_name = type(exc).__name__
        status_code = getattr(exc, "status_code", None)
        if status_code in (401, 403):
            _error_status = "authentication_failed"
        elif "Timeout" in error_name or "timeout" in str(exc).lower():
            _error_status = "timeout"
        elif "DNS" in str(exc) or "Resolve" in str(exc) or "NXDOMAIN" in str(exc):
            _error_status = "dns_error"
        else:
            _error_status = "connection_failed"
        logger.warning("Qdrant initialization failed: %s", _error_status)
        _client = None


def close() -> None:
    global _client, _status, _collection_status, _error_status
    if _client is not None:
        _client.close()
    _client = None
    _status = "disconnected"
    _collection_status = "closed"
    _error_status = "closed"


def status() -> str:
    return _status


def collection_status() -> str:
    return _collection_status


def error_status() -> str:
    return _error_status


def get_client() -> Any:
    return _client
