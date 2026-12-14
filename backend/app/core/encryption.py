"""AES-256-GCM field encryption and document text normalization/compression helpers."""

import base64
import binascii
import hashlib
import hmac
import logging
import re
import secrets
import unicodedata
import zlib

logger = logging.getLogger("briefready")

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

_PLAIN_PREFIX = "br-enc-1:"
_COMPRESSED_PREFIX = "br-enc-z1:"
_EPHEMERAL_AES_KEY = secrets.token_bytes(32)
_TRAILING_WS_RE = re.compile(r"[ \t]+\n")
_EXTRA_BLANK_LINES_RE = re.compile(r"\n{3,}")
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class EncryptionError(RuntimeError):
    """Raised when encrypted database payloads cannot be authenticated or decrypted."""


def encryption_configured() -> bool:
    settings = get_settings()
    for secret in (settings.auth_encryption_key, settings.auth_csrf_secret):
        if secret is not None and len(secret.get_secret_value().strip()) >= 16:
            return True
    return False


def _decode_key_material(raw: str) -> bytes:
    cleaned = raw.strip()
    if len(cleaned) == 64 and all(ch in "0123456789abcdefABCDEF" for ch in cleaned):
        return bytes.fromhex(cleaned)
    try:
        padded = cleaned + "=" * (-len(cleaned) % 4)
        decoded = base64.urlsafe_b64decode(padded.encode("ascii"))
        if len(decoded) == 32:
            return decoded
    except (ValueError, UnicodeEncodeError, binascii.Error):
        pass
    return hashlib.sha256(cleaned.encode("utf-8")).digest()


def _aes_key() -> bytes:
    settings = get_settings()
    if settings.auth_encryption_key is not None:
        raw = settings.auth_encryption_key.get_secret_value().strip()
        if raw:
            return _decode_key_material(raw)
    if settings.auth_csrf_secret is not None:
        raw = settings.auth_csrf_secret.get_secret_value().strip()
        if raw:
            return hmac.new(raw.encode("utf-8"), b"briefready-aes-256-gcm-v1", hashlib.sha256).digest()
    return _EPHEMERAL_AES_KEY


def optimize_document_text(text: str, *, max_length: int | None = None) -> str:
    """Normalize Unicode, strip hidden control characters, and collapse redundant whitespace."""
    normalized = unicodedata.normalize("NFKC", text or "")
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n")
    normalized = _CONTROL_CHARS_RE.sub("", normalized)
    normalized = _TRAILING_WS_RE.sub("\n", normalized)
    normalized = _EXTRA_BLANK_LINES_RE.sub("\n\n", normalized)
    cleaned = normalized.strip()
    if max_length is not None and len(cleaned) > max_length:
        cleaned = cleaned[:max_length].rstrip()
    return cleaned


def is_encrypted_value(value: object) -> bool:
    return isinstance(value, str) and (
        value.startswith(_PLAIN_PREFIX) or value.startswith(_COMPRESSED_PREFIX)
    )


def encrypt_text(
    plaintext: str,
    *,
    aad: str = "",
    compress_threshold: int = 192,
    max_length: int | None = None,
    optimize: bool = True,
) -> str:
    """Optimize document text if requested and encrypt with authenticated AES-256-GCM."""
    prepared = optimize_document_text(plaintext, max_length=max_length) if optimize else plaintext
    if is_encrypted_value(prepared):
        return prepared
    raw_bytes = prepared.encode("utf-8")
    prefix = _PLAIN_PREFIX
    payload = raw_bytes
    if len(raw_bytes) >= compress_threshold:
        compressed = zlib.compress(raw_bytes, level=6)
        if len(compressed) < len(raw_bytes):
            payload = compressed
            prefix = _COMPRESSED_PREFIX
    nonce = secrets.token_bytes(12)
    aad_bytes = aad.encode("utf-8") if aad else None
    ciphertext = AESGCM(_aes_key()).encrypt(nonce, payload, aad_bytes)
    encoded = base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii").rstrip("=")
    return f"{prefix}{encoded}"


def _candidate_aes_keys() -> list[bytes]:
    """Return primary AES-256 key plus configured legacy fallback keys for backwards-compatible decryption."""
    keys: list[bytes] = [_aes_key()]
    settings = get_settings()
    if settings.auth_encryption_key is not None and settings.auth_csrf_secret is not None:
        csrf_raw = settings.auth_csrf_secret.get_secret_value().strip()
        if csrf_raw:
            csrf_key = hmac.new(csrf_raw.encode("utf-8"), b"briefready-aes-256-gcm-v1", hashlib.sha256).digest()
            if csrf_key not in keys:
                keys.append(csrf_key)
    fallback_raw = getattr(settings, "auth_encryption_fallback_keys", None)
    if isinstance(fallback_raw, str) and fallback_raw.strip():
        for entry in fallback_raw.split(","):
            if entry.strip():
                k = _decode_key_material(entry)
                if k not in keys:
                    keys.append(k)
    return keys


def decrypt_text(value: str | None, *, aad: str = "", alternate_aads: tuple[str, ...] = ()) -> str:
    """Decrypt AES-256-GCM ciphertext while transparently passing through legacy plaintext."""
    if value is None:
        return ""
    if not isinstance(value, str):
        return str(value)
    if value.startswith(_COMPRESSED_PREFIX):
        compressed = True
        token = value[len(_COMPRESSED_PREFIX) :]
    elif value.startswith(_PLAIN_PREFIX):
        compressed = False
        token = value[len(_PLAIN_PREFIX) :]
    else:
        return value

    try:
        padded = token + "=" * (-len(token) % 4)
        blob = base64.urlsafe_b64decode(padded.encode("ascii"))
        if len(blob) < 28:
            raise ValueError("Ciphertext envelope too short")
        nonce, ciphertext = blob[:12], blob[12:]
    except (ValueError, UnicodeEncodeError, binascii.Error) as exc:
        raise EncryptionError("Encrypted payload failed authentication or decoding") from exc

    aad_candidates: list[str] = [aad]
    for alt in alternate_aads:
        if alt not in aad_candidates:
            aad_candidates.append(alt)

    last_exc: Exception | None = None
    for key in _candidate_aes_keys():
        for candidate_aad in aad_candidates:
            aad_bytes = candidate_aad.encode("utf-8") if candidate_aad else None
            try:
                plaintext_bytes = AESGCM(key).decrypt(nonce, ciphertext, aad_bytes)
                if compressed:
                    plaintext_bytes = zlib.decompress(plaintext_bytes)
                if candidate_aad == "" and aad != "":
                    logger.warning(
                        "decrypt_text: succeeded with empty-string AAD fallback (primary_aad=%r); "
                        "document was likely encrypted before the 'brief:' prefix convention — "
                        "verify no new documents are being written with aad=''",
                        aad,
                    )
                return plaintext_bytes.decode("utf-8")
            except (InvalidTag, zlib.error, UnicodeDecodeError) as exc:
                last_exc = exc
                continue

    raise EncryptionError("Encrypted payload failed authentication or decoding") from last_exc


def encrypt_string_list(values: list[str] | None, *, aad: str = "") -> list[str]:
    items = [optimize_document_text(str(item)) for item in (values or []) if str(item).strip()]
    return [encrypt_text(item, aad=aad, optimize=False) for item in items]


def decrypt_string_list(values: list[str] | None, *, aad: str = "") -> list[str]:
    return [decrypt_text(str(item), aad=aad) for item in (values or [])]


def _brief_aad(doc: dict) -> str:
    brief_id = str(doc.get("brief_id") or doc.get("clarification_session_id") or "")
    return f"brief:{brief_id}"


def encrypt_brief_document(doc: dict) -> dict:
    """Optimize and AES-256-GCM encrypt narrative text fields in a persisted brief document."""
    copy_doc = dict(doc)
    aad = _brief_aad(copy_doc)
    if isinstance(copy_doc.get("original_request"), str) and copy_doc["original_request"]:
        copy_doc["original_request"] = encrypt_text(copy_doc["original_request"], aad=aad)
    if isinstance(copy_doc.get("problem_statement"), str) and copy_doc["problem_statement"]:
        copy_doc["problem_statement"] = encrypt_text(copy_doc["problem_statement"], aad=aad)
    brief_body = copy_doc.get("brief")
    if isinstance(brief_body, dict):
        next_brief = dict(brief_body)
        for field in ("overview", "scope"):
            val = next_brief.get(field)
            if isinstance(val, str) and val:
                next_brief[field] = encrypt_text(val, aad=aad)
        copy_doc["brief"] = next_brief
    return copy_doc


def decrypt_brief_document(doc: dict | None) -> dict | None:
    """Decrypt narrative text fields from a persisted brief document (supports legacy plaintext & AAD migration)."""
    if doc is None:
        return None
    copy_doc = dict(doc)
    aad = _brief_aad(copy_doc)
    session_id = str(copy_doc.get("clarification_session_id") or "").strip()
    brief_id_field = str(copy_doc.get("brief_id") or "").strip()
    alt_aad_set = {f"brief:{session_id}", f"brief:{brief_id_field}", ""}
    alt_aads = tuple(a for a in alt_aad_set if a != aad)
    if isinstance(copy_doc.get("original_request"), str):
        copy_doc["original_request"] = decrypt_text(copy_doc["original_request"], aad=aad, alternate_aads=alt_aads)
    if isinstance(copy_doc.get("problem_statement"), str):
        copy_doc["problem_statement"] = decrypt_text(copy_doc["problem_statement"], aad=aad, alternate_aads=alt_aads)
    brief_body = copy_doc.get("brief")
    if isinstance(brief_body, dict):
        next_brief = dict(brief_body)
        for field in ("overview", "scope"):
            val = next_brief.get(field)
            if isinstance(val, str):
                next_brief[field] = decrypt_text(val, aad=aad, alternate_aads=alt_aads)
        copy_doc["brief"] = next_brief
    return copy_doc


def _agreement_aad(doc: dict) -> str:
    return f"agreement:{doc.get('session_id') or doc.get('_id') or ''}"


def encrypt_agreement_document(doc: dict) -> dict:
    """Optimize and AES-256-GCM encrypt sensitive commercial and scope text in an agreement."""
    copy_doc = dict(doc)
    aad = _agreement_aad(copy_doc)
    if isinstance(copy_doc.get("quotation"), dict):
        quotation = dict(copy_doc["quotation"])
        if isinstance(quotation.get("payment_beneficiary"), str) and quotation["payment_beneficiary"]:
            quotation["payment_beneficiary"] = encrypt_text(quotation["payment_beneficiary"], aad=aad)
        copy_doc["quotation"] = quotation
    if isinstance(copy_doc.get("schedule_a"), dict):
        sched_a = dict(copy_doc["schedule_a"])
        for field in ("project_description", "client_requirements", "deliverables"):
            val = sched_a.get(field)
            if isinstance(val, str) and val:
                sched_a[field] = encrypt_text(val, aad=aad)
        copy_doc["schedule_a"] = sched_a
    if isinstance(copy_doc.get("schedule_c"), dict):
        sched_c = dict(copy_doc["schedule_c"])
        val = sched_c.get("identified_work")
        if isinstance(val, str) and val:
            sched_c["identified_work"] = encrypt_text(val, aad=aad)
        copy_doc["schedule_c"] = sched_c
    return copy_doc


def decrypt_agreement_document(doc: dict | None) -> dict | None:
    """Decrypt agreement document fields (supports legacy plaintext)."""
    if doc is None:
        return None
    copy_doc = dict(doc)
    aad = _agreement_aad(copy_doc)
    if isinstance(copy_doc.get("quotation"), dict):
        quotation = dict(copy_doc["quotation"])
        if isinstance(quotation.get("payment_beneficiary"), str):
            quotation["payment_beneficiary"] = decrypt_text(quotation["payment_beneficiary"], aad=aad)
        copy_doc["quotation"] = quotation
    if isinstance(copy_doc.get("schedule_a"), dict):
        sched_a = dict(copy_doc["schedule_a"])
        for field in ("project_description", "client_requirements", "deliverables"):
            val = sched_a.get(field)
            if isinstance(val, str):
                sched_a[field] = decrypt_text(val, aad=aad)
        copy_doc["schedule_a"] = sched_a
    if isinstance(copy_doc.get("schedule_c"), dict):
        sched_c = dict(copy_doc["schedule_c"])
        if isinstance(sched_c.get("identified_work"), str):
            sched_c["identified_work"] = decrypt_text(sched_c["identified_work"], aad=aad)
        copy_doc["schedule_c"] = sched_c
    return copy_doc

