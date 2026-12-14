"""Thread-safe in-memory sliding-window rate limiting for authentication routes."""

from collections import deque
import hashlib
import threading
import time

from fastapi import HTTPException, Request


class SlidingWindowLimiter:
    def __init__(self, *, max_attempts: int, window_seconds: int, max_keys: int = 4096) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._lock = threading.Lock()
        self._events: dict[str, deque[float]] = {}

    def _prune(self, queue: deque[float], cutoff: float) -> None:
        while queue and queue[0] <= cutoff:
            queue.popleft()

    def _ensure_capacity(self, cutoff: float) -> None:
        if len(self._events) < self.max_keys:
            return
        stale_keys = []
        for key, queue in self._events.items():
            self._prune(queue, cutoff)
            if not queue:
                stale_keys.append(key)
        for key in stale_keys:
            del self._events[key]
        if len(self._events) >= self.max_keys:
            oldest_key = next(iter(self._events))
            del self._events[oldest_key]

    def is_limited(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            queue = self._events.get(key)
            if queue is None:
                return False, 0
            self._prune(queue, cutoff)
            if not queue:
                del self._events[key]
                return False, 0
            if len(queue) >= self.max_attempts:
                retry_after = max(1, int(queue[0] + self.window_seconds - now))
                return True, retry_after
            return False, 0

    def record(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            queue = self._events.get(key)
            if queue is None:
                self._ensure_capacity(cutoff)
                queue = deque()
                self._events[key] = queue
            self._prune(queue, cutoff)
            if len(queue) >= self.max_attempts:
                retry_after = max(1, int(queue[0] + self.window_seconds - now))
                return True, retry_after
            queue.append(now)
            return False, 0

    def clear_key(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)

    def clear_all(self) -> None:
        with self._lock:
            self._events.clear()


_REGISTER_IP_LIMITER = SlidingWindowLimiter(max_attempts=20, window_seconds=60)
_LOGIN_IP_LIMITER = SlidingWindowLimiter(max_attempts=30, window_seconds=60)
_LOGIN_FAILURE_LIMITER = SlidingWindowLimiter(max_attempts=5, window_seconds=300)
_AI_USER_LIMITER = SlidingWindowLimiter(max_attempts=30, window_seconds=60)
_MESSAGING_USER_LIMITER = SlidingWindowLimiter(max_attempts=60, window_seconds=60)
_PASSWORD_RESET_IP_LIMITER = SlidingWindowLimiter(max_attempts=10, window_seconds=3600)
_PASSWORD_RESET_EMAIL_LIMITER = SlidingWindowLimiter(max_attempts=3, window_seconds=3600)
_MFA_ATTEMPT_LIMITER = SlidingWindowLimiter(max_attempts=5, window_seconds=600)


def client_identifier(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _login_failure_key(ip: str, email: str) -> str:
    email_digest = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:16]
    return f"{ip}:{email_digest}"


def enforce_register_rate_limit(request: Request) -> None:
    ip = client_identifier(request)
    limited, retry_after = _REGISTER_IP_LIMITER.record(f"reg:{ip}")
    if limited:
        raise HTTPException(
            status_code=429,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )


def enforce_login_rate_limit(request: Request, email: str) -> None:
    ip = client_identifier(request)
    limited_ip, retry_ip = _LOGIN_IP_LIMITER.record(f"login-ip:{ip}")
    if limited_ip:
        raise HTTPException(
            status_code=429,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(retry_ip)},
        )
    limited_fail, retry_fail = _LOGIN_FAILURE_LIMITER.is_limited(_login_failure_key(ip, email))
    if limited_fail:
        raise HTTPException(
            status_code=429,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(retry_fail)},
        )


def record_failed_login(request: Request, email: str) -> None:
    ip = client_identifier(request)
    _LOGIN_FAILURE_LIMITER.record(_login_failure_key(ip, email))


def clear_failed_login(request: Request, email: str) -> None:
    ip = client_identifier(request)
    _LOGIN_FAILURE_LIMITER.clear_key(_login_failure_key(ip, email))


def enforce_ai_rate_limit(request: Request, actor_id: str) -> None:
    ip = client_identifier(request)
    limited, retry_after = _AI_USER_LIMITER.record(f"ai:{actor_id}:{ip}")
    if limited:
        raise HTTPException(
            status_code=429,
            detail="Too many AI generation requests. Please wait a moment and retry.",
            headers={"Retry-After": str(retry_after)},
        )


def enforce_messaging_rate_limit(request: Request, actor_id: str) -> None:
    ip = client_identifier(request)
    limited, retry_after = _MESSAGING_USER_LIMITER.record(f"msg:{actor_id}:{ip}")
    if limited:
        raise HTTPException(
            status_code=429,
            detail="Too many messages or invitations sent. Please slow down.",
            headers={"Retry-After": str(retry_after)},
        )


def enforce_password_reset_rate_limit(request: Request, email: str) -> None:
    ip = client_identifier(request)
    limited_ip, retry_ip = _PASSWORD_RESET_IP_LIMITER.record(f"password-reset-ip:{ip}")
    if limited_ip:
        raise HTTPException(
            status_code=429,
            detail="Too many password reset requests. Please try again later.",
            headers={"Retry-After": str(retry_ip)},
        )
    email_digest = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()
    limited_email, retry_email = _PASSWORD_RESET_EMAIL_LIMITER.record(f"password-reset-email:{email_digest}")
    if limited_email:
        raise HTTPException(
            status_code=429,
            detail="Too many password reset requests. Please try again later.",
            headers={"Retry-After": str(retry_email)},
        )


def enforce_mfa_rate_limit(request: Request, challenge_key: str) -> None:
    ip = client_identifier(request)
    limited, retry_after = _MFA_ATTEMPT_LIMITER.record(f"mfa:{ip}:{challenge_key}")
    if limited:
        raise HTTPException(
            status_code=429,
            detail="Too many verification attempts. Please request a new code later.",
            headers={"Retry-After": str(retry_after)},
        )


def reset_rate_limiters() -> None:
    _REGISTER_IP_LIMITER.clear_all()
    _LOGIN_IP_LIMITER.clear_all()
    _LOGIN_FAILURE_LIMITER.clear_all()
    _AI_USER_LIMITER.clear_all()
    _MESSAGING_USER_LIMITER.clear_all()
    _PASSWORD_RESET_IP_LIMITER.clear_all()
    _PASSWORD_RESET_EMAIL_LIMITER.clear_all()
    _MFA_ATTEMPT_LIMITER.clear_all()
