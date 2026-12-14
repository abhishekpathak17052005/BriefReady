"""Best-effort transactional email delivery through Resend."""

from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from email.utils import parseaddr
import hashlib
import json
import logging
import re
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from app.core.config import Settings, get_settings

logger = logging.getLogger("briefready")
_EMAIL_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="briefready-email")
_IDEMPOTENCY_LOCK = threading.Lock()
_SENT_IDEMPOTENCY_KEYS: OrderedDict[str, None] = OrderedDict()
_MAX_IDEMPOTENCY_KEYS = 4096
_RETRY_DELAYS = (0.0, 1.0, 2.0)


def _safe_provider_error(exc: HTTPError) -> str:
    """Extract useful provider error context without logging recipient addresses or links."""
    try:
        raw = exc.read(4096).decode("utf-8", "replace")
        payload = json.loads(raw)
        if isinstance(payload, dict):
            name = str(payload.get("name") or payload.get("code") or "")
            message = str(payload.get("message") or payload.get("error") or "")
            detail = ": ".join(part for part in (name, message) if part)
        else:
            detail = raw
    except Exception:
        detail = ""
    detail = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+", "[email]", detail)
    detail = re.sub(r"https?://\S+", "[link]", detail)
    detail = re.sub(r"\s+", " ", detail).strip()
    return detail[:300] or "provider returned no safe error details"


def _idempotency_digest(key: str | None) -> str:
    if not key:
        return "none"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:12]


def reset_email_idempotency_cache() -> None:
    """Clear in-memory email idempotency deduplication state (intended for tests)."""
    with _IDEMPOTENCY_LOCK:
        _SENT_IDEMPOTENCY_KEYS.clear()


def _reserve_idempotency_key(key: str | None) -> bool:
    if not key:
        return True
    cleaned = key.strip()[:256]
    if not cleaned:
        return True
    with _IDEMPOTENCY_LOCK:
        if cleaned in _SENT_IDEMPOTENCY_KEYS:
            return False
        _SENT_IDEMPOTENCY_KEYS[cleaned] = None
        if len(_SENT_IDEMPOTENCY_KEYS) > _MAX_IDEMPOTENCY_KEYS:
            _SENT_IDEMPOTENCY_KEYS.popitem(last=False)
        return True


def _release_idempotency_key(key: str | None) -> None:
    if not key:
        return
    with _IDEMPOTENCY_LOCK:
        _SENT_IDEMPOTENCY_KEYS.pop(key.strip()[:256], None)


def public_app_url(settings: Settings | None = None) -> str:
    """Resolve the configured public frontend base URL without reading untrusted Host headers."""
    cfg = settings or get_settings()
    frontend_url = (cfg.frontend_url or "").strip()
    app_url = (cfg.app_url or "").strip()
    if (
        app_url
        and cfg.app_env == "production"
        and (not frontend_url or frontend_url.startswith(("http://localhost", "http://127.0.0.1")))
    ):
        base = app_url
    else:
        base = frontend_url or app_url or "http://localhost:5173"
    return base.rstrip("/")


def _public_https_origin(value: str) -> bool:
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return (
        parsed.scheme == "https"
        and parsed.hostname is not None
        and parsed.hostname not in {"localhost", "127.0.0.1", "::1", "0.0.0.0"}
        and "*" not in parsed.netloc
        and parsed.username is None
        and not (parsed.path or parsed.query or parsed.fragment)
    )


def password_reset_base_url(settings: Settings) -> str | None:
    """Build reset links from trusted configuration, even on a split Render deployment."""
    if settings.app_env != "production" and not settings.render_external_url:
        return public_app_url(settings)

    for value in (settings.frontend_url, settings.app_url):
        candidate = (value or "").strip().rstrip("/")
        if _public_https_origin(candidate):
            return candidate

    origins = {origin.strip().rstrip("/") for origin in settings.frontend_origins}
    origins = {origin for origin in origins if _public_https_origin(origin)}
    return next(iter(origins)) if len(origins) == 1 else None


def build_safe_action_url(path: str | None, *, settings: Settings | None = None) -> str:
    """Build a canonical action URL under the configured public frontend origin."""
    base = public_app_url(settings)
    cleaned = (path or "").strip()
    if not cleaned or not cleaned.startswith("/") or cleaned.startswith("//"):
        cleaned = "/dashboard"
    return f"{base}{cleaned}"


def formatted_from_address(settings: Settings | None = None) -> str:
    cfg = settings or get_settings()
    raw_from = (cfg.resend_from_email or "").strip()
    if not raw_from:
        return ""
    if "<" in raw_from and ">" in raw_from:
        return raw_from
    sender_name = " ".join((cfg.resend_from_name or "BriefReady").split())[:80] or "BriefReady"
    return f"{sender_name} <{raw_from}>"


def support_contact_email(settings: Settings | None = None) -> str | None:
    cfg = settings or get_settings()
    explicit = (cfg.support_email or "").strip()
    if explicit and "@" in explicit:
        _, parsed = parseaddr(explicit)
        return parsed or explicit
    raw_from = (cfg.resend_from_email or "").strip()
    if raw_from:
        _, parsed = parseaddr(raw_from)
        if parsed and "@" in parsed:
            return parsed
    return None


def email_delivery_configured() -> bool:
    settings = get_settings()
    key = settings.resend_api_key.get_secret_value().strip() if settings.resend_api_key else ""
    return bool(key and (settings.resend_from_email or "").strip())


def _send_email(
    *,
    recipient: str,
    subject: str,
    text: str,
    html: str,
    idempotency_key: str | None,
    event_type: str = "transactional",
) -> None:
    settings = get_settings()
    api_key = settings.resend_api_key.get_secret_value().strip() if settings.resend_api_key else ""
    from_email = formatted_from_address(settings)
    if not api_key or not from_email:
        _release_idempotency_key(idempotency_key)
        return

    payload = json.dumps({
        "from": from_email,
        "to": [recipient],
        "subject": subject[:180],
        "text": text,
        "html": html,
    }).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        # Cloudflare can reject generic library user agents before the Resend API
        # sees the request. Identify this as an application API client.
        "User-Agent": "BriefReady/1.0 (transactional email)",
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key[:256]
    digest = _idempotency_digest(idempotency_key)
    request = Request("https://api.resend.com/emails", data=payload, headers=headers, method="POST")
    delays = _RETRY_DELAYS if idempotency_key else (0.0,)
    for attempt, delay in enumerate(delays, start=1):
        if delay:
            time.sleep(delay)
        try:
            with urlopen(request, timeout=8) as response:
                if 200 <= response.status < 300:
                    logger.info(
                        "Transactional email accepted event=%s idempotency=%s status=%s attempt=%s",
                        event_type,
                        digest,
                        response.status,
                        attempt,
                    )
                    return
                logger.warning(
                    "Transactional email provider returned event=%s idempotency=%s status=%s",
                    event_type,
                    digest,
                    response.status,
                )
                break
        except HTTPError as exc:
            logger.warning(
                "Transactional email provider rejected event=%s idempotency=%s status=%s attempt=%s reason=%s",
                event_type,
                digest,
                exc.code,
                attempt,
                _safe_provider_error(exc),
            )
            if exc.code != 429 and not 500 <= exc.code < 600:
                break
        except (URLError, TimeoutError, OSError):
            logger.warning(
                "Transactional email connection failed event=%s idempotency=%s attempt=%s",
                event_type,
                digest,
                attempt,
            )
        except Exception:
            logger.exception(
                "Transactional email delivery failed unexpectedly event=%s idempotency=%s",
                event_type,
                digest,
            )
            break
    _release_idempotency_key(idempotency_key)


def queue_transactional_email(
    *,
    recipient: str,
    subject: str,
    text: str,
    html: str,
    idempotency_key: str | None = None,
    event_type: str = "transactional",
) -> bool:
    """Queue mail without delaying or failing the primary application operation."""
    if not recipient.strip() or not email_delivery_configured():
        return False
    if not _reserve_idempotency_key(idempotency_key):
        logger.info(
            "Skipped duplicate transactional email event=%s idempotency=%s",
            event_type,
            _idempotency_digest(idempotency_key),
        )
        return False
    try:
        _EMAIL_EXECUTOR.submit(
            _send_email,
            recipient=recipient,
            subject=subject,
            text=text,
            html=html,
            idempotency_key=idempotency_key,
            event_type=event_type,
        )
        return True
    except Exception:
        _release_idempotency_key(idempotency_key)
        logger.exception(
            "Failed to enqueue transactional email event=%s idempotency=%s",
            event_type,
            _idempotency_digest(idempotency_key),
        )
        return False
