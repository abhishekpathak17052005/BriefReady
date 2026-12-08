"""Best-effort transactional email delivery through Resend."""

from concurrent.futures import ThreadPoolExecutor
import json
import logging
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import get_settings

logger = logging.getLogger("briefready")
_EMAIL_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="briefready-email")


def email_delivery_configured() -> bool:
    settings = get_settings()
    key = settings.resend_api_key.get_secret_value().strip() if settings.resend_api_key else ""
    return bool(key and (settings.resend_from_email or "").strip())


def _send_email(*, recipient: str, subject: str, text: str, html: str, idempotency_key: str | None) -> None:
    settings = get_settings()
    api_key = settings.resend_api_key.get_secret_value().strip() if settings.resend_api_key else ""
    from_email = (settings.resend_from_email or "").strip()
    if not api_key or not from_email:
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
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key[:256]
    request = Request("https://api.resend.com/emails", data=payload, headers=headers, method="POST")
    try:
        with urlopen(request, timeout=8) as response:
            if not 200 <= response.status < 300:
                logger.warning("Transactional email provider returned status=%s", response.status)
    except HTTPError as exc:
        logger.warning("Transactional email provider rejected an email status=%s", exc.code)
    except (URLError, TimeoutError, OSError):
        logger.warning("Transactional email delivery failed due to a provider connection error")
    except Exception:
        logger.exception("Transactional email delivery failed unexpectedly")


def queue_transactional_email(
    *,
    recipient: str,
    subject: str,
    text: str,
    html: str,
    idempotency_key: str | None = None,
) -> bool:
    """Queue mail without delaying or failing the primary application operation."""
    if not recipient.strip() or not email_delivery_configured():
        return False
    try:
        _EMAIL_EXECUTOR.submit(
            _send_email,
            recipient=recipient,
            subject=subject,
            text=text,
            html=html,
            idempotency_key=idempotency_key,
        )
    except RuntimeError:
        logger.exception("Transactional email could not be queued")
        return False
    return True
