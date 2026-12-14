"""Service for secure multi-modal project input processing (documents, images, audio, and reference URLs)."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
import html
from io import BytesIO
import ipaddress
import logging
from pathlib import Path
import re
import socket
from urllib.parse import urlparse
from uuid import uuid4
import xml.etree.ElementTree as ET
import zipfile

import httpx

from app.core.config import get_settings
from app.core.encryption import decrypt_text, encrypt_text, optimize_document_text
from app.database.mongodb import project_input_files_collection
from app.schemas.auth_schema import AuthUser
from app.schemas.project_input_schema import (
    ProjectInputFileResponse,
    UploadProjectFilePayload,
    WebsiteReferenceSummary,
)
from app.utils.exceptions import DatabaseError, InvalidInputError, NotFoundError

logger = logging.getLogger("briefready")

UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "artifacts" / "uploads"
MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB decoded cap

ALLOWED_MIME_BY_CATEGORY = {
    "document": {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "text/plain",
        "text/csv",
        "application/csv",
    },
    "image": {"image/png", "image/jpeg", "image/jpg", "image/webp"},
    "audio": {"audio/webm", "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4", "audio/m4a"},
}

ALLOWED_EXT_BY_CATEGORY = {
    "document": {".pdf", ".docx", ".txt", ".csv"},
    "image": {".png", ".jpg", ".jpeg", ".webp"},
    "audio": {".webm", ".mp3", ".wav", ".m4a"},
}


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name).strip("._")
    return (cleaned or "upload")[:120]


def _extract_docx_text(raw: bytes) -> str:
    with zipfile.ZipFile(BytesIO(raw)) as zf:
        if "word/document.xml" not in zf.namelist():
            return ""
        xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    texts = [el.text for el in root.iter() if el.tag.endswith("}t") and el.text]
    return " ".join(texts).strip()[:12000]


def _extract_pdf_text(raw: bytes) -> str:
    try:
        import pypdf  # type: ignore

        reader = pypdf.PdfReader(BytesIO(raw))
        pages = [page.extract_text() or "" for page in reader.pages[:20]]
        return "\n".join(pages).strip()[:12000]
    except Exception:
        # Lightweight fallback for uncompressed text literals in simple PDFs
        matches = re.findall(rb"\(([^()]{3,200})\)", raw)
        decoded = []
        for m in matches[:250]:
            try:
                text = m.decode("utf-8", errors="ignore").strip()
                if any(ch.isalnum() for ch in text):
                    decoded.append(text)
            except Exception:
                continue
        return " ".join(decoded).strip()[:8000]


async def _extract_multimodal_with_gemini(
    raw: bytes,
    mime_type: str,
    prompt: str,
) -> str | None:
    settings = get_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        return None
    try:
        from langchain_core.messages import HumanMessage
        from ai_engine.app.llm.gemini import get_gemini_model

        b64 = base64.b64encode(raw).decode("ascii")
        model = get_gemini_model()
        msg = HumanMessage(
            content=[
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{b64}"}},
            ]
        )
        res = await model.ainvoke([msg])
        content = res.content
        if isinstance(content, list):
            parts = [str(p.get("text", "")) for p in content if isinstance(p, dict)]
            text = " ".join(parts).strip()
        else:
            text = str(content or "").strip()
        return text[:8000] if text else None
    except Exception as exc:
        logger.warning("Multimodal Gemini extraction skipped: %s", type(exc).__name__)
        return None


async def process_and_store_file(
    payload: UploadProjectFilePayload,
    actor: AuthUser,
) -> ProjectInputFileResponse:
    if actor.role not in {"CLIENT", "FREELANCER", "ADMIN"}:
        raise InvalidInputError("Unauthorized account role")

    ext = Path(payload.filename).suffix.lower()
    mime = payload.content_type.split(";", 1)[0].strip().lower()
    if ext not in ALLOWED_EXT_BY_CATEGORY[payload.category] or mime not in ALLOWED_MIME_BY_CATEGORY[payload.category]:
        raise InvalidInputError(
            f"Unsupported file type ({ext or mime}) for {payload.category} upload."
        )

    b64_payload = payload.data_base64.split(",", 1)[-1].strip()
    try:
        raw = base64.b64decode(b64_payload, validate=True)
    except Exception as exc:
        raise InvalidInputError("Invalid base64 file payload") from exc

    if not raw or len(raw) > MAX_FILE_BYTES:
        raise InvalidInputError("File must be between 1 byte and 5 MB.")

    file_id = str(uuid4())
    safe_name = _safe_filename(payload.filename)
    owner_dir = UPLOAD_ROOT / actor.id
    owner_dir.mkdir(parents=True, exist_ok=True)
    disk_path = owner_dir / f"{file_id}_{safe_name}"
    disk_path.write_bytes(raw)

    extracted_text: str | None = None
    extraction_status: str = "stored_only"
    extraction_note: str | None = None

    if payload.category == "document":
        if ext in {".txt", ".csv"}:
            extracted_text = raw.decode("utf-8", errors="replace").strip()[:12000]
            extraction_status = "extracted"
        elif ext == ".docx":
            try:
                extracted_text = _extract_docx_text(raw)
                extraction_status = "extracted" if extracted_text else "stored_only"
            except Exception:
                extraction_note = "DOCX stored; text extraction failed."
        elif ext == ".pdf":
            extracted_text = _extract_pdf_text(raw)
            if extracted_text:
                extraction_status = "extracted"
            else:
                extraction_note = "PDF stored; no selectable text could be extracted."
    elif payload.category == "image":
        extracted_text = await _extract_multimodal_with_gemini(
            raw,
            mime,
            "Extract visible UI layout, screens, user flows, labels, and functional requirements from this project reference image. Be concise and factual.",
        )
        if extracted_text:
            extraction_status = "analyzed"
        else:
            extraction_note = "Image stored; AI visual analysis unavailable right now."
    elif payload.category == "audio":
        extracted_text = await _extract_multimodal_with_gemini(
            raw,
            mime,
            "Transcribe the spoken project requirements in this audio recording accurately into plain text.",
        )
        if extracted_text:
            extraction_status = "transcribed"
        else:
            extraction_note = "Audio stored; speech-to-text unavailable — you can edit the transcript manually."

    if extracted_text:
        extracted_text = optimize_document_text(extracted_text, max_length=12000)

    now = datetime.now(timezone.utc)
    collection = project_input_files_collection()
    stored_extracted_text = (
        encrypt_text(extracted_text, aad=f"input-file:{file_id}", max_length=12000)
        if extracted_text
        else None
    )
    doc = {
        "_id": file_id,
        "file_id": file_id,
        "owner_id": actor.id,
        "filename": safe_name,
        "content_type": mime,
        "category": payload.category,
        "size_bytes": len(raw),
        "storage_path": str(disk_path),
        "extracted_text": stored_extracted_text,
        "extraction_status": extraction_status,
        "extraction_note": extraction_note,
        "created_at": now,
    }
    if collection is not None:
        collection.insert_one(doc)

    return ProjectInputFileResponse(
        file_id=file_id,
        owner_id=actor.id,
        filename=safe_name,
        content_type=mime,
        category=payload.category,
        size_bytes=len(raw),
        extracted_text=extracted_text,
        extraction_status=extraction_status,  # type: ignore[arg-type]
        extraction_note=extraction_note,
        download_url=f"/api/v1/project-inputs/files/{file_id}",
        created_at=now,
    )


def get_authorized_file_record(file_id: str, actor: AuthUser) -> tuple[dict, Path]:
    collection = project_input_files_collection()
    if collection is None:
        raise DatabaseError("File storage metadata is unavailable")
    doc = collection.find_one({"file_id": str(file_id)})
    if doc is None:
        raise NotFoundError("File was not found")
    if actor.role != "ADMIN" and str(doc.get("owner_id")) != actor.id:
        raise NotFoundError("File was not found")
    path = Path(str(doc["storage_path"])).resolve()
    if not path.is_relative_to(UPLOAD_ROOT.resolve()) or not path.is_file():
        raise NotFoundError("File was not found")
    doc = dict(doc)
    if isinstance(doc.get("extracted_text"), str):
        doc["extracted_text"] = decrypt_text(doc["extracted_text"], aad=f"input-file:{file_id}")
    return doc, path


def _validate_public_http_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise InvalidInputError("Provide a valid http or https website URL.")
    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "127.0.0.1", "::1"} or hostname.endswith(".local"):
        raise InvalidInputError("Local or private network URLs cannot be analyzed.")
    try:
        infos = socket.getaddrinfo(hostname, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                raise InvalidInputError("Private or internal IP addresses are not permitted.")
    except socket.gaierror as exc:
        raise InvalidInputError("Website hostname could not be resolved.") from exc
    return parsed.geturl()


async def analyze_reference_website(url: str) -> WebsiteReferenceSummary:
    safe_url = _validate_public_http_url(url)
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
            resp = await client.get(safe_url, headers={"User-Agent": "BriefReady-ReferenceInspector/1.0"})
    except Exception as exc:
        raise InvalidInputError(f"Could not fetch reference website: {type(exc).__name__}") from exc

    if resp.status_code >= 400:
        raise InvalidInputError(f"Reference website returned HTTP {resp.status_code}.")

    body = resp.text[:512_000]
    title_match = re.search(r"<title[^>]*>(.*?)</title>", body, flags=re.IGNORECASE | re.DOTALL)
    title = html.unescape(title_match.group(1)).strip()[:160] if title_match else None

    colors = list(dict.fromkeys(re.findall(r"#[0-9a-fA-F]{6}\b", body)))[:8]
    fonts = list(
        dict.fromkeys(
            m.strip(" '\"")
            for m in re.findall(r"font-family\s*:\s*([^;}{]{2,80})", body, flags=re.IGNORECASE)
        )
    )[:5]

    nav_links = []
    for m in re.findall(r"<nav[^>]*>(.*?)</nav>", body, flags=re.IGNORECASE | re.DOTALL)[:2]:
        for link_txt in re.findall(r"<a[^>]*>(.*?)</a>", m, flags=re.IGNORECASE | re.DOTALL):
            clean = re.sub(r"<[^>]+>", "", html.unescape(link_txt)).strip()
            if 1 <= len(clean) <= 40:
                nav_links.append(clean)
    nav_links = list(dict.fromkeys(nav_links))[:10]

    patterns: list[str] = []
    lower = body.lower()
    if "<header" in lower or "<nav" in lower:
        patterns.append("Top navigation header")
    if "grid" in lower or "flex" in lower:
        patterns.append("Responsive grid / flex layout")
    if "<footer" in lower:
        patterns.append("Structured site footer")
    if "<form" in lower:
        patterns.append("Interactive form controls")

    visual_direction = (
        f"Extracted {len(colors)} hex color tokens, {len(fonts)} font-family declarations, "
        f"and {len(nav_links)} navigation items from reference metadata."
    )
    return WebsiteReferenceSummary(
        url=safe_url,
        title=title,
        typography=fonts,
        color_palette=colors,
        navigation_items=nav_links,
        layout_patterns=patterns,
        visual_direction=visual_direction,
        fetched_at=datetime.now(timezone.utc),
    )
