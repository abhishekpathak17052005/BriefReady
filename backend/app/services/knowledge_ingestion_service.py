from datetime import datetime, timezone
import hashlib
import json
import logging
from pathlib import Path
import re
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from app.core.config import get_settings
from app.integrations.embedding_integration import embed_texts
from app.integrations.qdrant_integration import ensure_knowledge_collection
from app.schemas.knowledge_schema import (
    IngestionDocumentResult,
    KnowledgeChunkPayload,
    KnowledgeDocumentInput,
)

logger = logging.getLogger(__name__)

_CLIENT_PROJECT_MARKERS = {"session_id", "brief_id", "original_request", "client_answer"}


def reject_private_client_data(payload: Any) -> None:
    """Block accidental ingestion of private client requests, sessions, or briefs."""
    if isinstance(payload, KnowledgeDocumentInput):
        if payload.is_client_project:
            raise ValueError("Private client projects cannot be ingested into knowledge storage")
        return
    if isinstance(payload, dict):
        if payload.get("is_client_project") is True or any(
            key in payload for key in _CLIENT_PROJECT_MARKERS
        ):
            raise ValueError("Private client projects cannot be ingested into knowledge storage")


def extract_document_text(content_or_path: str | Path, *, file_type: str | None = None) -> str:
    """Extract plain text from raw text, Markdown, JSON, or a supported file path."""
    if isinstance(content_or_path, Path):
        raw = content_or_path.read_text(encoding="utf-8")
        resolved_type = (file_type or content_or_path.suffix.lstrip(".")).lower()
    elif isinstance(content_or_path, str):
        raw = content_or_path
        resolved_type = (file_type or "text").lower()
    else:
        raise ValueError("Document input must be a string or Path")

    if resolved_type == "json":
        parsed = json.loads(raw)

        def scalar_values(value: Any) -> list[str]:
            if isinstance(value, dict):
                return [part for nested in value.values() for part in scalar_values(nested)]
            if isinstance(value, list):
                return [part for nested in value for part in scalar_values(nested)]
            if isinstance(value, (str, int, float, bool)):
                return [str(value)]
            return []

        return "\n".join(scalar_values(parsed))
    if resolved_type in {"md", "markdown"}:
        # Strip decorative markdown fences while keeping heading/bullet content readable.
        cleaned = re.sub(r"```[^\n]*\n?", "", raw)
        return cleaned
    return raw


def normalize_knowledge_text(text: str) -> str:
    """Normalize line endings and repeated blank lines without losing semantic structure."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in normalized.splitlines()]
    collapsed = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", collapsed).strip()


def chunk_text(
    text: str,
    *,
    max_chars: int = 900,
    overlap_chars: int = 120,
) -> list[str]:
    """Split normalized text into coherent overlapping chunks."""
    if max_chars <= 0:
        raise ValueError("max_chars must be positive")
    if overlap_chars < 0 or overlap_chars >= max_chars:
        raise ValueError("overlap_chars must be >= 0 and smaller than max_chars")

    normalized = normalize_knowledge_text(text)
    if not normalized:
        return []
    if len(normalized) <= max_chars:
        return [normalized]

    paragraphs = [p.strip() for p in re.split(r"\n{2,}", normalized) if p.strip()]
    chunks: list[str] = []
    current = ""

    def _flush(buf: str) -> str:
        if buf:
            chunks.append(buf)
        if overlap_chars and buf:
            tail = buf[-overlap_chars:].lstrip()
            return tail
        return ""

    for paragraph in paragraphs:
        if len(paragraph) > max_chars:
            if current:
                current = _flush(current)
            start = 0
            step = max_chars - overlap_chars
            while start < len(paragraph):
                piece = paragraph[start : start + max_chars].strip()
                if piece:
                    chunks.append(piece)
                if start + max_chars >= len(paragraph):
                    break
                start += step
            current = ""
            continue

        candidate = f"{current}\n\n{paragraph}".strip() if current else paragraph
        if len(candidate) <= max_chars:
            current = candidate
        else:
            carry = _flush(current)
            combined = f"{carry}\n\n{paragraph}".strip() if carry else paragraph
            if len(combined) <= max_chars:
                current = combined
            else:
                current = paragraph

    if current and (not chunks or current != chunks[-1]):
        chunks.append(current)

    return chunks


def compute_document_hash(document: KnowledgeDocumentInput, normalized_content: str) -> str:
    payload = {
        "doc_id": document.doc_id,
        "title": document.title,
        "source": document.source,
        "source_type": document.source_type,
        "category": document.category,
        "version": document.version,
        "approval_status": document.approval_status,
        "tags": sorted(document.tags),
        "content": normalized_content,
    }
    serialized = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _point_id(doc_id: str, content_hash: str, chunk_index: int) -> str:
    return str(uuid5(NAMESPACE_URL, f"briefready-knowledge:{doc_id}:{content_hash}:c{chunk_index}"))


def _doc_filter(doc_id: str) -> Any:
    from qdrant_client.http.models import FieldCondition, Filter, MatchValue

    return Filter(
        must=[FieldCondition(key="doc_id", match=MatchValue(value=doc_id))]
    )


def _existing_doc_records(client: Any, collection_name: str, doc_id: str) -> list[Any]:
    records, _ = client.scroll(
        collection_name=collection_name,
        scroll_filter=_doc_filter(doc_id),
        limit=256,
        with_payload=True,
        with_vectors=False,
    )
    return list(records or [])


def ingest_knowledge_document(
    document: KnowledgeDocumentInput | dict[str, Any],
    *,
    client: Any = None,
    collection_name: str | None = None,
) -> IngestionDocumentResult:
    """Validate, chunk, embed, deduplicate, and store a knowledge document."""
    reject_private_client_data(document)
    validated = (
        document
        if isinstance(document, KnowledgeDocumentInput)
        else KnowledgeDocumentInput.model_validate(document)
    )

    if client is None:
        resolved_client, resolved_collection = ensure_knowledge_collection()
    else:
        resolved_client = client
        resolved_collection = collection_name or get_settings().qdrant_collection

    normalized_text = normalize_knowledge_text(
        extract_document_text(validated.content, file_type=validated.content_format)
    )
    chunks = chunk_text(normalized_text)
    if not chunks:
        raise ValueError(f"Knowledge document '{validated.doc_id}' produced no non-empty chunks")

    content_hash = compute_document_hash(validated, normalized_text)
    existing = _existing_doc_records(resolved_client, resolved_collection, validated.doc_id)
    if existing and len(existing) == len(chunks):
        existing_hashes = {
            (getattr(rec, "payload", None) or {}).get("content_hash") for rec in existing
        }
        if existing_hashes == {content_hash}:
            return IngestionDocumentResult(
                doc_id=validated.doc_id,
                status="skipped_duplicate",
                chunks_count=len(existing),
                content_hash=content_hash,
                version=validated.version,
            )

    had_existing = bool(existing)
    # Embed and prepare the replacement before touching existing points. If Gemini
    # fails, the previously approved document remains searchable.
    vectors = embed_texts(chunks, task_type="RETRIEVAL_DOCUMENT")
    now = datetime.now(timezone.utc).isoformat()
    created_at = (
        ((getattr(existing[0], "payload", None) or {}).get("created_at") if existing else None)
        or now
    )

    from qdrant_client.http.models import PointStruct

    points: list[Any] = []
    for index, (chunk, vector) in enumerate(zip(chunks, vectors)):
        payload = KnowledgeChunkPayload(
            doc_id=validated.doc_id,
            title=validated.title,
            source=validated.source,
            source_type=validated.source_type,
            category=validated.category,
            version=validated.version,
            chunk_index=index,
            total_chunks=len(chunks),
            approval_status=validated.approval_status,
            content_hash=content_hash,
            text=chunk,
            tags=validated.tags,
            created_at=created_at,
            updated_at=now,
        ).model_dump()
        points.append(
            PointStruct(
                id=_point_id(validated.doc_id, content_hash, index),
                vector=vector,
                payload=payload,
            )
        )

    resolved_client.upsert(collection_name=resolved_collection, points=points)
    if existing:
        # New point IDs include the content hash, so they cannot collide with the
        # old version. Remove old points only after the replacement upsert succeeds.
        from qdrant_client.http.models import PointIdsList

        replacement_ids = {str(point.id) for point in points}
        old_point_ids = [
            point_id
            for record in existing
            if (point_id := getattr(record, "id", None)) is not None
            and str(point_id) not in replacement_ids
        ]
        if old_point_ids:
            resolved_client.delete(
                collection_name=resolved_collection,
                points_selector=PointIdsList(points=old_point_ids),
            )
    return IngestionDocumentResult(
        doc_id=validated.doc_id,
        status="updated" if had_existing else "ingested",
        chunks_count=len(points),
        content_hash=content_hash,
        version=validated.version,
    )


def ingest_knowledge_documents(
    documents: list[KnowledgeDocumentInput | dict[str, Any]],
    *,
    client: Any = None,
    collection_name: str | None = None,
) -> list[IngestionDocumentResult]:
    """Ingest a batch of knowledge documents safely."""
    results: list[IngestionDocumentResult] = []
    for doc in documents:
        results.append(
            ingest_knowledge_document(doc, client=client, collection_name=collection_name)
        )
    return results


def ingest_knowledge_file(
    metadata: dict[str, Any],
    path: str | Path,
    *,
    client: Any = None,
    collection_name: str | None = None,
) -> IngestionDocumentResult:
    """Extract and ingest a UTF-8 .txt, .md, .markdown, or .json knowledge file."""
    file_path = Path(path)
    file_type = file_path.suffix.lstrip(".").lower()
    if file_type not in {"txt", "text", "md", "markdown", "json"}:
        raise ValueError("Supported knowledge file types are TXT, Markdown, and JSON")
    reject_private_client_data(metadata)
    extracted_text = extract_document_text(file_path, file_type=file_type)
    document_data = {
        **metadata,
        "content": extracted_text,
        "content_format": "text",
    }
    return ingest_knowledge_document(
        document_data,
        client=client,
        collection_name=collection_name,
    )


def remove_knowledge_document(
    doc_id: str,
    *,
    client: Any = None,
    collection_name: str | None = None,
) -> int:
    """Remove all Qdrant chunks belonging to doc_id and return removed count."""
    if client is None:
        resolved_client, resolved_collection = ensure_knowledge_collection()
    else:
        resolved_client = client
        resolved_collection = collection_name or get_settings().qdrant_collection

    existing = _existing_doc_records(resolved_client, resolved_collection, doc_id)
    if not existing:
        return 0
    from qdrant_client.http.models import FilterSelector

    resolved_client.delete(
        collection_name=resolved_collection,
        points_selector=FilterSelector(filter=_doc_filter(doc_id)),
    )
    return len(existing)
