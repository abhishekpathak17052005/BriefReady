import logging
import threading
from typing import Any

from app.core.config import get_settings
from app.integrations.embedding_integration import (
    EmbeddingConfigurationError,
    EmbeddingGenerationError,
    embed_text,
)
from app.integrations.qdrant_integration import get_client
from app.schemas.knowledge_schema import KnowledgeRetrievalHit, KnowledgeRetrievalResult

logger = logging.getLogger(__name__)

# Cache the result of the Qdrant collection check so we don't make a remote
# network round-trip on every retrieval call. Invalidated when the client
# reconnects or the collection name changes.
_collection_check_lock = threading.Lock()
_collection_check_cache: dict[str, str | None] = {}  # collection_name → error msg or None (OK)


def _build_query_filter(
    *,
    categories: list[str] | None,
    source_types: list[str] | None,
    include_unapproved: bool,
) -> Any:
    from qdrant_client.http.models import FieldCondition, Filter, MatchAny, MatchValue

    conditions: list[Any] = []
    if not include_unapproved:
        conditions.append(
            FieldCondition(key="approval_status", match=MatchValue(value="approved"))
        )
    if categories:
        clean_categories = [c.strip() for c in categories if isinstance(c, str) and c.strip()]
        if clean_categories:
            conditions.append(
                FieldCondition(key="category", match=MatchAny(any=clean_categories))
            )
    if source_types:
        clean_types = [s.strip() for s in source_types if isinstance(s, str) and s.strip()]
        if clean_types:
            conditions.append(
                FieldCondition(key="source_type", match=MatchAny(any=clean_types))
            )

    if not conditions:
        return None
    return Filter(must=conditions)


def _check_collection_cached(
    client: Any,
    collection_name: str,
    expected_dimension: int,
) -> str | None:
    """Return None when the collection is usable, or an error message string.

    Result is cached for the lifetime of the process to avoid a remote
    round-trip on every retrieval call.  Cache is invalidated by calling
    invalidate_collection_cache().
    """
    cache_key = f"{id(client)}:{collection_name}:{expected_dimension}"
    with _collection_check_lock:
        if cache_key in _collection_check_cache:
            return _collection_check_cache[cache_key]

    # First call — do the actual check.
    error: str | None = None
    try:
        if not client.collection_exists(collection_name):
            error = f"Qdrant collection '{collection_name}' does not exist."
        else:
            info = client.get_collection(collection_name)
            dimension = getattr(getattr(info.config.params, "vectors", None), "size", None)
            if dimension != expected_dimension:
                error = "Qdrant collection vector dimension does not match embedding configuration."
    except Exception as exc:
        error = f"Qdrant collection check failed: {type(exc).__name__}"
        logger.warning(error)
        # Don't cache failures — let the next request try again.
        return error

    with _collection_check_lock:
        _collection_check_cache[cache_key] = error
    return error


def invalidate_collection_cache() -> None:
    """Clear cached collection check results (call after reconnect or reconfiguration)."""
    with _collection_check_lock:
        _collection_check_cache.clear()


def retrieve_knowledge(
    query: str,
    *,
    top_k: int | None = None,
    categories: list[str] | None = None,
    source_types: list[str] | None = None,
    min_score: float | None = None,
    include_unapproved: bool = False,
    client: Any = None,
    collection_name: str | None = None,
) -> KnowledgeRetrievalResult:
    """Retrieve approved semantic knowledge chunks from Qdrant without failing core flows."""
    cleaned_query = query.strip() if isinstance(query, str) else ""
    if not cleaned_query:
        return KnowledgeRetrievalResult(
            status="empty",
            query="",
            hits=[],
            message="Query text was empty.",
        )

    settings = get_settings()
    resolved_top_k = max(1, min(top_k or settings.knowledge_retrieval_top_k, 20))
    resolved_threshold = (
        settings.knowledge_similarity_threshold if min_score is None else float(min_score)
    )
    resolved_collection = collection_name or settings.qdrant_collection
    resolved_client = client if client is not None else get_client()

    # --- Fast-path exits: avoid any network calls when preconditions are unmet ---

    if resolved_threshold is None:
        # Threshold not calibrated — skip immediately without touching Qdrant.
        return KnowledgeRetrievalResult(
            status="unconfigured",
            query=cleaned_query,
            hits=[],
            message=(
                "KNOWLEDGE_SIMILARITY_THRESHOLD must be calibrated against representative "
                "queries and configured before retrieval is enabled."
            ),
        )

    if resolved_client is None:
        return KnowledgeRetrievalResult(
            status="unavailable",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="Qdrant client is disconnected or not configured.",
        )

    # --- Collection existence and dimension check (cached after first call) ---

    collection_error = _check_collection_cached(
        resolved_client, resolved_collection, settings.embedding_dimension
    )
    if collection_error:
        return KnowledgeRetrievalResult(
            status="unavailable",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message=collection_error,
        )

    try:
        query_vector = embed_text(cleaned_query, task_type="RETRIEVAL_QUERY")
    except EmbeddingConfigurationError as exc:
        logger.warning("Embedding configuration missing during retrieval")
        return KnowledgeRetrievalResult(
            status="unconfigured",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message=str(exc),
        )
    except EmbeddingGenerationError as exc:
        logger.warning("Embedding generation failed during retrieval: %s", type(exc).__name__)
        return KnowledgeRetrievalResult(
            status="error",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="Query embedding generation failed.",
        )

    query_filter = _build_query_filter(
        categories=categories,
        source_types=source_types,
        include_unapproved=include_unapproved,
    )

    try:
        response = resolved_client.query_points(
            collection_name=resolved_collection,
            query=query_vector,
            query_filter=query_filter,
            limit=resolved_top_k,
            score_threshold=resolved_threshold,
            with_payload=True,
        )
    except Exception as exc:
        logger.warning("Qdrant query_points failed during retrieval: %s", type(exc).__name__)
        return KnowledgeRetrievalResult(
            status="error",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="Vector search against Qdrant failed.",
        )

    raw_points = getattr(response, "points", response) or []
    hits: list[KnowledgeRetrievalHit] = []
    for point in raw_points:
        payload = getattr(point, "payload", None) or {}
        score = float(getattr(point, "score", 0.0) or 0.0)
        if score < resolved_threshold:
            continue
        if not include_unapproved and payload.get("approval_status") != "approved":
            continue
        try:
            hits.append(
                KnowledgeRetrievalHit(
                    doc_id=payload["doc_id"],
                    title=payload["title"],
                    source=payload["source"],
                    source_type=payload["source_type"],
                    category=payload["category"],
                    version=int(payload.get("version", 1)),
                    chunk_index=int(payload.get("chunk_index", 0)),
                    approval_status=payload["approval_status"],
                    content_hash=payload["content_hash"],
                    score=round(score, 4),
                    text=payload["text"],
                )
            )
        except Exception:
            continue

    if not hits:
        return KnowledgeRetrievalResult(
            status="empty",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="No approved knowledge chunks met the relevance threshold.",
        )

    return KnowledgeRetrievalResult(
        status="ok",
        query=cleaned_query,
        threshold_applied=resolved_threshold,
        hits=hits,
    )
