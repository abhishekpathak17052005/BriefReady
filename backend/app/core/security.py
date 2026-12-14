import hashlib
import hmac
import secrets
from threading import BoundedSemaphore

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings

_password_hasher = PasswordHasher()
# Each default Argon2 operation allocates 64 MiB. Bound the number per worker.
_password_hash_slots = BoundedSemaphore(get_settings().auth_password_hash_concurrency)
_EPHEMERAL_CSRF_KEY = secrets.token_bytes(32)


def hash_password(password: str) -> str:
    with _password_hash_slots:
        return _password_hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    with _password_hash_slots:
        try:
            return _password_hasher.verify(password_hash, password)
        except (VerificationError, InvalidHashError):
            return False


def create_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _csrf_signing_key() -> bytes:
    secret = get_settings().auth_csrf_secret
    if secret is not None:
        raw = secret.get_secret_value()
        if raw:
            return hashlib.sha256(raw.encode("utf-8")).digest()
    return _EPHEMERAL_CSRF_KEY


def _csrf_signature(nonce: str, session_hash: str | None) -> str:
    scope = session_hash or "anon"
    payload = f"{nonce}:{scope}".encode("utf-8")
    return hmac.new(_csrf_signing_key(), payload, hashlib.sha256).hexdigest()


def create_csrf_token(session_hash: str | None = None) -> str:
    nonce = secrets.token_urlsafe(24)
    return f"{nonce}.{_csrf_signature(nonce, session_hash)}"


def verify_csrf_token(token: str, session_hash: str | None = None) -> bool:
    if not token or "." not in token:
        return False
    nonce, signature = token.split(".", 1)
    if not nonce or not signature:
        return False
    expected = _csrf_signature(nonce, session_hash)
    return hmac.compare_digest(signature, expected)
