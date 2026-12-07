import logging
import math
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class EmbeddingConfigurationError(RuntimeError):
    """Raised when Gemini embedding settings or API credentials are missing."""


class EmbeddingGenerationError(RuntimeError):
    """Raised when embedding generation fails or returns unexpected vector dimensions."""


def _normalize_l2(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm <= 0.0:
        raise EmbeddingGenerationError("Embedding vector has zero norm")
    return [value / norm for value in vector]


def _build_genai_client(api_key: str) -> Any:
    from google import genai

    return genai.Client(api_key=api_key)


def _require_embedding_config() -> tuple[str, str, int]:
    settings = get_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        raise EmbeddingConfigurationError("GEMINI_API_KEY is not configured for embeddings")
    if not settings.gemini_embedding_model or not settings.gemini_embedding_model.strip():
        raise EmbeddingConfigurationError("GEMINI_EMBEDDING_MODEL is not configured")
    if settings.embedding_dimension is None or not 128 <= settings.embedding_dimension <= 3072:
        raise EmbeddingConfigurationError(
            "EMBEDDING_DIMENSION must be between 128 and 3072 for Gemini embeddings"
        )
    return (
        settings.gemini_api_key.get_secret_value().strip(),
        settings.gemini_embedding_model.strip(),
        int(settings.embedding_dimension),
    )


def embed_texts(
    texts: list[str],
    *,
    task_type: str = "RETRIEVAL_DOCUMENT",
) -> list[list[float]]:
    """Generate L2-normalized Gemini embeddings matching EMBEDDING_DIMENSION."""
    if not texts:
        return []
    cleaned = [text.strip() for text in texts]
    if any(not item for item in cleaned):
        raise ValueError("Texts to embed must not be empty")

    api_key, model_name, expected_dim = _require_embedding_config()

    try:
        from google.genai import types

        client = _build_genai_client(api_key)
        config = types.EmbedContentConfig(
            output_dimensionality=expected_dim,
            task_type=task_type,
        )
        response = client.models.embed_content(
            model=model_name,
            contents=cleaned,
            config=config,
        )
    except EmbeddingConfigurationError:
        raise
    except Exception as exc:
        logger.warning("Gemini embedding request failed: %s", type(exc).__name__)
        raise EmbeddingGenerationError("Embedding generation failed") from exc

    raw_embeddings = getattr(response, "embeddings", None)
    if not isinstance(raw_embeddings, list) or len(raw_embeddings) != len(cleaned):
        raise EmbeddingGenerationError("Embedding response count did not match input texts")

    vectors: list[list[float]] = []
    for index, embedding in enumerate(raw_embeddings):
        values = getattr(embedding, "values", None)
        if not isinstance(values, list) or len(values) != expected_dim:
            actual = len(values) if isinstance(values, list) else None
            raise EmbeddingGenerationError(
                f"Embedding vector at index {index} has dimension {actual}; expected {expected_dim}"
            )
        vectors.append(_normalize_l2([float(value) for value in values]))
    return vectors


def embed_text(text: str, *, task_type: str = "RETRIEVAL_QUERY") -> list[float]:
    """Generate one L2-normalized Gemini embedding matching EMBEDDING_DIMENSION."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError("Query text for embedding must not be empty")
    return embed_texts([text], task_type=task_type)[0]
