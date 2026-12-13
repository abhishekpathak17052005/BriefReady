"""Electronic signature provider adapter with webhook verification and honest assurance reporting."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import os
from uuid import uuid4


@dataclass(frozen=True)
class SigningSessionResult:
    provider: str
    transaction_id: str
    verification_status: str
    signed_at: datetime
    evidence_ref: str


def configured_signature_provider() -> str:
    return os.getenv("SIGNATURE_PROVIDER", "briefready_authenticated_session").strip() or "briefready_authenticated_session"


def create_signing_request(
    *,
    agreement_id: str,
    version: int,
    document_hash: str,
    signer_id: str,
    signer_role: str,
    idempotency_key: str | None = None,
) -> SigningSessionResult:
    provider = configured_signature_provider()
    now = datetime.now(timezone.utc)
    tx_seed = idempotency_key or f"{agreement_id}:{version}:{signer_id}:{uuid4()}"
    tx_id = f"SIG-{hashlib.sha256(tx_seed.encode('utf-8')).hexdigest()[:16].upper()}"
    # This adapter records authenticated acceptance locally; it does not call an
    # external provider or verify a provider callback. Never claim external
    # verification based only on the configured provider name.
    verification_status = (
        "authenticated_session_only"
        if provider in {"briefready_authenticated_session", "local"}
        else "external_provider_unverified"
    )
    return SigningSessionResult(
        provider=provider,
        transaction_id=tx_id,
        verification_status=verification_status,
        signed_at=now,
        evidence_ref=f"sha256:{document_hash}:{tx_id}",
    )


def verify_provider_webhook_signature(
    *,
    raw_body: bytes,
    signature_header: str | None,
    secret: str | None,
) -> bool:
    if not secret or not signature_header:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    provided = signature_header.removeprefix("sha256=").strip()
    return hmac.compare_digest(expected, provided)
