import logging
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

    if resolved_client is None:
        return KnowledgeRetrievalResult(
            status="unavailable",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="Qdrant client is disconnected or not configured.",
        )

    if resolved_threshold is None:
        return KnowledgeRetrievalResult(
            status="unconfigured",
            query=cleaned_query,
            hits=[],
            message=(
                "KNOWLEDGE_SIMILARITY_THRESHOLD must be calibrated against representative "
                "queries and configured before retrieval is enabled."
            ),
        )

    try:
        if not resolved_client.collection_exists(resolved_collection):
            return KnowledgeRetrievalResult(
                status="unavailable",
                query=cleaned_query,
                threshold_applied=resolved_threshold,
                hits=[],
                message=f"Qdrant collection '{resolved_collection}' does not exist.",
            )
        collection_info = resolved_client.get_collection(resolved_collection)
        configured_dimension = getattr(
            getattr(collection_info.config.params, "vectors", None),
            "size",
            None,
        )
        if configured_dimension != settings.embedding_dimension:
            return KnowledgeRetrievalResult(
                status="unavailable",
                query=cleaned_query,
                threshold_applied=resolved_threshold,
                hits=[],
                message="Qdrant collection vector dimension does not match embedding configuration.",
            )
    except Exception as exc:
        logger.warning("Qdrant collection check failed during retrieval: %s", type(exc).__name__)
        return KnowledgeRetrievalResult(
            status="unavailable",
            query=cleaned_query,
            threshold_applied=resolved_threshold,
            hits=[],
            message="Qdrant collection check failed.",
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
