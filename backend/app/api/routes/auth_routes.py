from datetime import datetime, timedelta, timezone
import hmac
import logging
import math
import secrets
from typing import Literal
from uuid import uuid4
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.api.dependencies import require_csrf
from app.core.config import get_settings, public_demo_enabled
from app.core.encryption import encrypt_text
from app.core.security import (
    create_csrf_token,
    create_session_token,
    hash_password,
    hash_session_token,
    verify_password,
)
from app.database import mongodb
from app.data.public_demo import PUBLIC_DEMO_COOKIE, PUBLIC_DEMO_TTL_SECONDS, provision_public_demo
from app.integrations.email_integration import (
    email_delivery_configured,
    password_reset_base_url,
    queue_transactional_email,
)
from app.integrations.email_templates import render_password_reset_email
from app.schemas.auth_schema import (
    AuthLoginResponse,
    AuthSessionItem,
    AuthSessionListResponse,
    AuthUser,
    AuthUserResponse,
    CsrfResponse,
    LoginRequest,
    MessageResponse,
    MfaChallengeRequest,
    MfaChallengeResponse,
    MfaDisableRequest,
    MfaSetupConfirmRequest,
    MfaVerifyLoginRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
)
from app.security.authentication import (
    CSRF_COOKIE, SESSION_COOKIE, auth_cookie_name, current_user, request_session_token, requested_demo_role,
)
from app.security.rate_limit import (
    clear_failed_login,
    enforce_login_rate_limit,
    enforce_mfa_rate_limit,
    enforce_password_reset_rate_limit,
    enforce_register_rate_limit,
    record_failed_login,
)
from app.services.profile_service import ensure_default_freelancer_profile

router = APIRouter(prefix="/auth", tags=["authentication"])
logger = logging.getLogger("briefready")
_DUMMY_PASSWORD_HASH = hash_password("briefready-invalid-login-timing-sentinel")


def _cookie_secure() -> bool:
    settings = get_settings()
    if settings.auth_cookie_secure is not None:
        return settings.auth_cookie_secure
    return settings.app_env == "production"


def _cookie_domain() -> str | None:
    domain = get_settings().auth_cookie_domain
    return domain.strip() if isinstance(domain, str) and domain.strip() else None


def _issue_csrf_cookie(
    response: Response, *, session_token: str | None = None, demo_role: str | None = None,
) -> str:
    settings = get_settings()
    session_hash = hash_session_token(session_token) if session_token else None
    token = create_csrf_token(session_hash)
    response.set_cookie(
        auth_cookie_name(CSRF_COOKIE, demo_role),
        token,
        httponly=False,
        secure=_cookie_secure(),
        samesite=settings.auth_csrf_samesite,
        domain=_cookie_domain(),
        path="/",
        max_age=3600,
    )
    return token


def _public_user(document: dict) -> AuthUser:
    return AuthUser(
        id=str(document["_id"]),
        full_name=document["full_name"],
        email=document["email"],
        role=document["role"],
        status=document["status"],
        mfa_enabled=bool(document.get("mfa_enabled", False)),
    )


def _as_utc(value: object) -> datetime | None:
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if not local or not domain:
        return "***"
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{domain}"


def _device_label(request: Request | None) -> str:
    if request is None:
        return "Web browser"
    ua = (request.headers.get("user-agent") or "").strip()
    if not ua:
        return "Web browser"
    lowered = ua.lower()
    browser = "Browser"
    if "edg/" in lowered:
        browser = "Edge"
    elif "chrome/" in lowered and "safari/" in lowered:
        browser = "Chrome"
    elif "firefox/" in lowered:
        browser = "Firefox"
    elif "safari/" in lowered:
        browser = "Safari"
    elif "testclient" in lowered or "python" in lowered:
        browser = "API Client"
    os_name = ""
    if "windows" in lowered:
        os_name = "Windows"
    elif "mac os" in lowered or "macintosh" in lowered:
        os_name = "macOS"
    elif "android" in lowered:
        os_name = "Android"
    elif "iphone" in lowered or "ipad" in lowered:
        os_name = "iOS"
    elif "linux" in lowered:
        os_name = "Linux"
    return f"{browser} on {os_name}" if os_name else browser


def _check_account_lockout(user: dict | None, now: datetime) -> None:
    if not user:
        return
    locked_until = _as_utc(user.get("locked_until"))
    if locked_until and locked_until > now:
        retry_after = max(1, math.ceil((locked_until - now).total_seconds()))
        minutes = max(1, math.ceil(retry_after / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Account temporarily locked after failed login attempts. Try again in {minutes} minute(s).",
            headers={"Retry-After": str(retry_after)},
        )


def _record_db_failed_login(users, user: dict | None, now: datetime) -> None:
    if not user:
        return
    settings = get_settings()
    window_delta = timedelta(minutes=settings.auth_login_lockout_minutes)
    window_start = _as_utc(user.get("failed_login_window_started_at"))
    locked_until = _as_utc(user.get("locked_until"))
    if window_start is None or (now - window_start) > window_delta or (locked_until and locked_until <= now):
        attempts = 1
        window_start = now
    else:
        attempts = int(user.get("failed_login_attempts") or 0) + 1
    next_locked_until = (
        now + window_delta if attempts >= settings.auth_login_max_attempts else None
    )
    users.update_one(
        {"_id": user["_id"]},
        {
            "$set": {
                "failed_login_attempts": attempts,
                "failed_login_window_started_at": window_start,
                "locked_until": next_locked_until,
                "updated_at": now,
            }
        },
    )


def _clear_db_login_failures(users, user: dict, now: datetime) -> None:
    if (
        int(user.get("failed_login_attempts") or 0) == 0
        and user.get("locked_until") is None
        and user.get("failed_login_window_started_at") is None
    ):
        return
    users.update_one(
        {"_id": user["_id"]},
        {
            "$set": {
                "failed_login_attempts": 0,
                "failed_login_window_started_at": None,
                "locked_until": None,
                "updated_at": now,
            }
        },
    )


def _send_mfa_email(email: str, otp_code: str, purpose: str, ttl_seconds: int, challenge_hash: str) -> None:
    ttl_minutes = max(1, ttl_seconds // 60)
    action_label = "sign in to BriefReady" if purpose == "login" else "verify your BriefReady security change"
    queue_transactional_email(
        recipient=email,
        subject="Your BriefReady verification code",
        text=(
            f"Your one-time verification code to {action_label} is: {otp_code}\n\n"
            f"This code expires in {ttl_minutes} minutes. Never share it with anyone."
        ),
        html=(
            f"<p>Your one-time verification code to {action_label} is:</p>"
            f'<p style="font-size:24px;font-weight:700;letter-spacing:4px">{otp_code}</p>'
            f"<p>This code expires in {ttl_minutes} minutes. Never share it with anyone.</p>"
        ),
        idempotency_key=f"mfa-{purpose}-{challenge_hash[:24]}",
    )


def _create_mfa_challenge(user: dict, *, purpose: Literal["login", "setup"]) -> tuple[str, str, int]:
    if not email_delivery_configured():
        raise HTTPException(
            status_code=503,
            detail="Email verification service is not configured for MFA",
        )
    challenges = mongodb.mfa_challenges_collection()
    if challenges is None:
        raise HTTPException(status_code=503, detail="MFA verification storage is unavailable")

    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl_seconds = settings.auth_mfa_otp_ttl_seconds
    raw_challenge = create_session_token()
    challenge_hash = hash_session_token(raw_challenge)
    otp_code = f"{secrets.randbelow(1_000_000):06d}"

    challenges.insert_one({
        "_id": challenge_hash,
        "user_id": user["_id"],
        "purpose": purpose,
        "code_digest": hash_session_token(f"{raw_challenge}:{otp_code}"),
        "code_encrypted": encrypt_text(otp_code, aad=f"mfa:{user['_id']}:{purpose}", compress_threshold=1024),
        "attempts": 0,
        "sent_count": 1,
        "created_at": now,
        "expires_at": now + timedelta(seconds=ttl_seconds),
        "used_at": None,
    })
    _send_mfa_email(str(user["email"]), otp_code, purpose, ttl_seconds, challenge_hash)
    return raw_challenge, _mask_email(str(user["email"])), ttl_seconds


def _verify_mfa_challenge_code(
    *,
    challenge_token: str,
    code: str,
    purpose: Literal["login", "setup"],
    expected_user_id: str | None = None,
) -> dict:
    challenges = mongodb.mfa_challenges_collection()
    if challenges is None:
        raise HTTPException(status_code=503, detail="MFA verification storage is unavailable")

    now = datetime.now(timezone.utc)
    challenge_hash = hash_session_token(challenge_token)
    challenge = challenges.find_one({
        "_id": challenge_hash,
        "purpose": purpose,
        "used_at": None,
        "expires_at": {"$gt": now},
    })
    if challenge is None:
        raise HTTPException(status_code=401, detail="Verification code is invalid or expired")
    if expected_user_id is not None and str(challenge.get("user_id")) != expected_user_id:
        raise HTTPException(status_code=401, detail="Verification code is invalid or expired")

    attempts = int(challenge.get("attempts") or 0)
    if attempts >= 5:
        challenges.update_one({"_id": challenge_hash}, {"$set": {"used_at": now}})
        raise HTTPException(status_code=429, detail="Too many incorrect verification codes. Request a new code.")

    expected_digest = str(challenge.get("code_digest") or "")
    provided_digest = hash_session_token(f"{challenge_token}:{code.strip()}")
    if not expected_digest or not hmac.compare_digest(expected_digest, provided_digest):
        next_attempts = attempts + 1
        update_fields: dict = {"attempts": next_attempts}
        if next_attempts >= 5:
            update_fields["used_at"] = now
        challenges.update_one({"_id": challenge_hash}, {"$set": update_fields})
        if next_attempts >= 5:
            raise HTTPException(status_code=429, detail="Too many incorrect verification codes. Request a new code.")
        raise HTTPException(status_code=401, detail="Invalid verification code")

    if hasattr(challenges, "find_one_and_update"):
        consumed = challenges.find_one_and_update(
            {"_id": challenge_hash, "used_at": None, "expires_at": {"$gt": now}},
            {"$set": {"used_at": now}},
            return_document=ReturnDocument.BEFORE,
        )
        if consumed is None:
            raise HTTPException(status_code=401, detail="Verification code has already been used")
    else:
        challenges.update_one({"_id": challenge_hash}, {"$set": {"used_at": now}})
    return challenge


def _collections():
    users = mongodb.users_collection()
    sessions = mongodb.auth_sessions_collection()
    if users is None or sessions is None:
        raise HTTPException(status_code=503, detail="Authentication storage is unavailable")
    return users, sessions


def _new_session(
    user: dict, response: Response, request: Request | None = None, *, demo_role: str | None = None,
) -> str:
    _, sessions = _collections()
    settings = get_settings()
    token = create_session_token()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=settings.auth_session_ttl_hours)
    sessions.insert_one({
        "_id": hash_session_token(token),
        "public_id": str(uuid4()),
        "user_id": user["_id"],
        "session_version": int(user.get("session_version", 0)),
        "device_label": _device_label(request),
        "created_at": now,
        "last_seen_at": now,
        "expires_at": expires,
        "revoked_at": None,
    })
    response.set_cookie(
        auth_cookie_name(SESSION_COOKIE, demo_role),
        token,
        httponly=True,
        secure=_cookie_secure(),
        samesite=settings.auth_session_samesite,
        domain=_cookie_domain(),
        path="/",
        max_age=int(settings.auth_session_ttl_hours * 3600),
    )
    return token


@router.get("/csrf", response_model=CsrfResponse)
def csrf(request: Request, response: Response) -> CsrfResponse:
    token = _issue_csrf_cookie(
        response, session_token=request_session_token(request), demo_role=requested_demo_role(request),
    )
    return CsrfResponse(csrf_token=token)


@router.post("/register", response_model=AuthUserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response) -> AuthUserResponse:
    if public_demo_enabled(get_settings()):
        raise HTTPException(status_code=403, detail="Use Quick demo access to enter this workspace.")
    require_csrf(request)
    enforce_register_rate_limit(request)
    users, _ = _collections()
    now = datetime.now(timezone.utc)
    document = {
        "_id": str(uuid4()),
        "full_name": payload.full_name.strip(),
        "email": str(payload.email).strip().lower(),
        "password_hash": hash_password(payload.password),
        "role": payload.account_type,
        "status": "ACTIVE",
        "created_at": now,
        "updated_at": now,
    }
    try:
        users.insert_one(document)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="An account with this email already exists") from exc
    if payload.account_type == "FREELANCER":
        ensure_default_freelancer_profile(document["_id"])
    session_token = _new_session(document, response, request)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(document))


@router.post("/login", response_model=AuthLoginResponse)
def login(payload: LoginRequest, request: Request, response: Response) -> AuthLoginResponse:
    require_csrf(request)
    enforce_login_rate_limit(request, str(payload.email))
    users, _ = _collections()
    now = datetime.now(timezone.utc)
    normalized_email = str(payload.email).strip().lower()
    user = users.find_one({"email": normalized_email})
    _check_account_lockout(user, now)
    valid_password = verify_password(
        user.get("password_hash", "") if user else _DUMMY_PASSWORD_HASH,
        payload.password,
    )
    if not user or user.get("status") != "ACTIVE" or not valid_password:
        record_failed_login(request, normalized_email)
        _record_db_failed_login(users, user, now)
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if bool(user.get("mfa_enabled", False)):
        challenge_token, masked_email, ttl_seconds = _create_mfa_challenge(user, purpose="login")
        return AuthLoginResponse(
            user=None,
            mfa_required=True,
            challenge_token=challenge_token,
            masked_email=masked_email,
            expires_in_seconds=ttl_seconds,
        )

    clear_failed_login(request, normalized_email)
    _clear_db_login_failures(users, user, now)
    session_token = _new_session(user, response, request)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthLoginResponse(user=_public_user(user), mfa_required=False)


@router.post("/mfa/verify-login", response_model=AuthUserResponse)
def verify_mfa_login(
    payload: MfaVerifyLoginRequest,
    request: Request,
    response: Response,
) -> AuthUserResponse:
    require_csrf(request)
    enforce_mfa_rate_limit(request, hash_session_token(payload.challenge_token)[:16])
    users, _ = _collections()
    challenge = _verify_mfa_challenge_code(
        challenge_token=payload.challenge_token,
        code=payload.code,
        purpose="login",
    )
    now = datetime.now(timezone.utc)
    user = users.find_one({"_id": challenge["user_id"], "status": "ACTIVE"})
    if not user:
        raise HTTPException(status_code=401, detail="Verification code is invalid or expired")

    normalized_email = str(user["email"]).strip().lower()
    clear_failed_login(request, normalized_email)
    _clear_db_login_failures(users, user, now)
    session_token = _new_session(user, response, request)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(user))


@router.post("/mfa/resend", response_model=MfaChallengeResponse)
def resend_mfa_code(payload: MfaChallengeRequest, request: Request) -> MfaChallengeResponse:
    require_csrf(request)
    challenge_hash = hash_session_token(payload.challenge_token)
    enforce_mfa_rate_limit(request, f"resend:{challenge_hash[:16]}")
    if not email_delivery_configured():
        raise HTTPException(status_code=503, detail="Email verification service is not configured for MFA")
    users, _ = _collections()
    challenges = mongodb.mfa_challenges_collection()
    if challenges is None:
        raise HTTPException(status_code=503, detail="MFA verification storage is unavailable")

    now = datetime.now(timezone.utc)
    challenge = challenges.find_one({
        "_id": challenge_hash,
        "purpose": "login",
        "used_at": None,
        "expires_at": {"$gt": now},
    })
    if challenge is None:
        raise HTTPException(status_code=401, detail="Verification session expired; please sign in again")
    if int(challenge.get("sent_count") or 1) >= 4:
        raise HTTPException(status_code=429, detail="Maximum code resends reached; please sign in again")
    user = users.find_one({"_id": challenge["user_id"], "status": "ACTIVE"})
    if user is None:
        raise HTTPException(status_code=401, detail="Verification session expired; please sign in again")

    settings = get_settings()
    ttl_seconds = settings.auth_mfa_otp_ttl_seconds
    otp_code = f"{secrets.randbelow(1_000_000):06d}"
    next_sent = int(challenge.get("sent_count") or 1) + 1
    challenges.update_one(
        {"_id": challenge_hash},
        {
            "$set": {
                "code_digest": hash_session_token(f"{payload.challenge_token}:{otp_code}"),
                "code_encrypted": encrypt_text(
                    otp_code, aad=f"mfa:{user['_id']}:login", compress_threshold=1024
                ),
                "attempts": 0,
                "sent_count": next_sent,
                "expires_at": now + timedelta(seconds=ttl_seconds),
            }
        },
    )
    _send_mfa_email(str(user["email"]), otp_code, "login", ttl_seconds, f"{challenge_hash}-{next_sent}")
    return MfaChallengeResponse(
        challenge_token=payload.challenge_token,
        masked_email=_mask_email(str(user["email"])),
        expires_in_seconds=ttl_seconds,
        message="A new 6-digit verification code has been sent to your email.",
    )


@router.post("/mfa/setup/request", response_model=MfaChallengeResponse)
def request_mfa_setup(
    request: Request,
    actor: AuthUser = Depends(current_user),
) -> MfaChallengeResponse:
    require_csrf(request)
    users, _ = _collections()
    user = users.find_one({"_id": actor.id, "status": "ACTIVE"})
    if user is None:
        raise HTTPException(status_code=401, detail="Session is invalid or expired")
    challenge_token, masked_email, ttl_seconds = _create_mfa_challenge(user, purpose="setup")
    return MfaChallengeResponse(
        challenge_token=challenge_token,
        masked_email=masked_email,
        expires_in_seconds=ttl_seconds,
        message=f"Enter the 6-digit verification code sent to {masked_email} to enable MFA.",
    )


@router.post("/mfa/setup/confirm", response_model=AuthUserResponse)
def confirm_mfa_setup(
    payload: MfaSetupConfirmRequest,
    request: Request,
    response: Response,
    actor: AuthUser = Depends(current_user),
) -> AuthUserResponse:
    require_csrf(request)
    enforce_mfa_rate_limit(request, f"setup:{actor.id}")
    users, sessions = _collections()
    _verify_mfa_challenge_code(
        challenge_token=payload.challenge_token,
        code=payload.code,
        purpose="setup",
        expected_user_id=actor.id,
    )
    now = datetime.now(timezone.utc)
    users.update_one(
        {"_id": actor.id},
        {"$set": {"mfa_enabled": True, "mfa_method": "email_otp", "mfa_updated_at": now, "updated_at": now}},
    )
    current_token = request_session_token(request)
    current_hash = hash_session_token(current_token) if current_token else None
    if hasattr(sessions, "update_many"):
        filter_q: dict = {"user_id": actor.id, "revoked_at": None}
        if current_hash:
            filter_q["_id"] = {"$ne": current_hash}
        sessions.update_many(filter_q, {"$set": {"revoked_at": now}})
    updated = users.find_one({"_id": actor.id, "status": "ACTIVE"})
    if not updated:
        raise HTTPException(status_code=401, detail="Session is invalid or expired")
    _issue_csrf_cookie(response, session_token=current_token, demo_role=requested_demo_role(request))
    return AuthUserResponse(user=_public_user(updated))


@router.post("/mfa/disable", response_model=AuthUserResponse)
def disable_mfa(
    payload: MfaDisableRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
) -> AuthUserResponse:
    require_csrf(request)
    users, _ = _collections()
    user = users.find_one({"_id": actor.id, "status": "ACTIVE"})
    if not user or not verify_password(user.get("password_hash", ""), payload.password):
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    now = datetime.now(timezone.utc)
    users.update_one(
        {"_id": actor.id},
        {"$set": {"mfa_enabled": False, "mfa_method": None, "mfa_updated_at": now, "updated_at": now}},
    )
    updated = users.find_one({"_id": actor.id, "status": "ACTIVE"})
    if not updated:
        raise HTTPException(status_code=401, detail="Session is invalid or expired")
    return AuthUserResponse(user=_public_user(updated))


@router.get("/sessions", response_model=AuthSessionListResponse)
def list_active_sessions(
    request: Request,
    actor: AuthUser = Depends(current_user),
) -> AuthSessionListResponse:
    _, sessions = _collections()
    now = datetime.now(timezone.utc)
    current_token = request_session_token(request)
    current_hash = hash_session_token(current_token) if current_token else ""
    docs = list(
        sessions.find({"user_id": actor.id, "revoked_at": None, "expires_at": {"$gt": now}})
    )
    items = [
        AuthSessionItem(
            session_id=str(doc.get("public_id") or str(doc["_id"])[:16]),
            created_at=doc.get("created_at") or now,
            expires_at=doc.get("expires_at") or now,
            last_seen_at=doc.get("last_seen_at"),
            device_label=str(doc.get("device_label") or "Web browser"),
            is_current=str(doc.get("_id")) == current_hash,
        )
        for doc in docs
    ]
    items.sort(key=lambda item: (not item.is_current, item.created_at), reverse=False)
    return AuthSessionListResponse(items=items)


@router.delete("/sessions/{session_id}", response_model=MessageResponse)
def revoke_session_by_id(
    session_id: str,
    request: Request,
    response: Response,
    actor: AuthUser = Depends(current_user),
) -> MessageResponse:
    require_csrf(request)
    settings = get_settings()
    _, sessions = _collections()
    now = datetime.now(timezone.utc)
    current_token = request_session_token(request)
    current_hash = hash_session_token(current_token) if current_token else ""
    docs = list(sessions.find({"user_id": actor.id, "revoked_at": None, "expires_at": {"$gt": now}}))
    target = next(
        (
            doc
            for doc in docs
            if str(doc.get("public_id") or "") == session_id or str(doc.get("_id") or "")[:16] == session_id
        ),
        None,
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Active session was not found")
    sessions.update_one({"_id": target["_id"]}, {"$set": {"revoked_at": now}})
    if str(target.get("_id")) == current_hash:
        response.delete_cookie(
            auth_cookie_name(SESSION_COOKIE, requested_demo_role(request)),
            path="/",
            domain=_cookie_domain(),
            secure=_cookie_secure(),
            httponly=True,
            samesite=settings.auth_session_samesite,
        )
    return MessageResponse(message="Session revoked")


@router.post("/sessions/revoke-others", response_model=MessageResponse)
def revoke_other_sessions(
    request: Request,
    actor: AuthUser = Depends(current_user),
) -> MessageResponse:
    require_csrf(request)
    _, sessions = _collections()
    now = datetime.now(timezone.utc)
    current_token = request_session_token(request)
    current_hash = hash_session_token(current_token) if current_token else ""
    if hasattr(sessions, "update_many"):
        result = sessions.update_many(
            {"user_id": actor.id, "revoked_at": None, "_id": {"$ne": current_hash}},
            {"$set": {"revoked_at": now}},
        )
        count = int(getattr(result, "modified_count", 0))
    else:
        count = 0
        for doc in list(sessions.find({"user_id": actor.id, "revoked_at": None})):
            if str(doc.get("_id")) != current_hash:
                res = sessions.update_one({"_id": doc["_id"]}, {"$set": {"revoked_at": now}})
                count += int(getattr(res, "modified_count", 0))
    return MessageResponse(message=f"Revoked {count} other active session(s)")


@router.post("/sessions/revoke-all", response_model=MessageResponse)
def revoke_all_sessions(
    request: Request,
    response: Response,
    actor: AuthUser = Depends(current_user),
) -> MessageResponse:
    require_csrf(request)
    settings = get_settings()
    users, sessions = _collections()
    now = datetime.now(timezone.utc)
    user = users.find_one({"_id": actor.id})
    next_version = int((user or {}).get("session_version", 0)) + 1
    users.update_one({"_id": actor.id}, {"$set": {"session_version": next_version, "updated_at": now}})
    if hasattr(sessions, "update_many"):
        sessions.update_many({"user_id": actor.id, "revoked_at": None}, {"$set": {"revoked_at": now}})
    else:
        for doc in list(sessions.find({"user_id": actor.id, "revoked_at": None})):
            sessions.update_one({"_id": doc["_id"]}, {"$set": {"revoked_at": now}})
    demo_role = requested_demo_role(request)
    response.delete_cookie(
        auth_cookie_name(SESSION_COOKIE, demo_role),
        path="/",
        domain=_cookie_domain(),
        secure=_cookie_secure(),
        httponly=True,
        samesite=settings.auth_session_samesite,
    )
    response.delete_cookie(
        auth_cookie_name(CSRF_COOKIE, demo_role),
        path="/",
        domain=_cookie_domain(),
        secure=_cookie_secure(),
        httponly=False,
        samesite=settings.auth_csrf_samesite,
    )
    return MessageResponse(message="All active sessions revoked")


@router.post("/demo-login/{demo_role}", response_model=AuthUserResponse)
def demo_login(
    demo_role: Literal["client", "freelancer"],
    request: Request,
    response: Response,
) -> AuthUserResponse:
    """Issue a normal session for a configured demo account on local development only."""
    settings = get_settings()
    if settings.app_env != "development":
        raise HTTPException(status_code=404, detail="Not found")
    if not settings.enable_demo_accounts:
        raise HTTPException(status_code=404, detail="Not found")

    client_host = request.client.host.lower() if request.client and request.client.host else ""
    local_hosts = {"127.0.0.1", "::1", "localhost"}
    is_test_client = client_host == "testclient" and request.url.hostname == "testserver"
    if not is_test_client and (client_host not in local_hosts or request.url.hostname not in local_hosts):
        raise HTTPException(status_code=404, detail="Not found")

    require_csrf(request)
    demo_email, expected_role = (
        ("client@demo.briefready.ai", "CLIENT")
        if demo_role == "client"
        else ("freelancer@demo.briefready.ai", "FREELANCER")
    )

    enforce_login_rate_limit(request, demo_email)
    users, _ = _collections()
    user = users.find_one({"email": demo_email, "status": "ACTIVE"})
    if not user or user.get("role") != expected_role:
        record_failed_login(request, demo_email)
        raise HTTPException(
            status_code=503,
            detail="This demo account is unavailable. Check that it is active or seed the demo accounts.",
        )
    if user.get("mfa_enabled"):
        raise HTTPException(status_code=403, detail="This demo account requires two-factor verification. Sign in with its email and password.")

    clear_failed_login(request, demo_email)
    session_token = _new_session(user, response, request)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(user))


@router.get("/public-demo")
def public_demo_status(response: Response) -> dict[str, bool]:
    # The static frontend checks public demo availability without sending cookies.
    response.headers["Access-Control-Allow-Origin"] = "*"
    return {"enabled": public_demo_enabled(get_settings())}


@router.post("/public-demo/{demo_role}", response_model=AuthUserResponse)
def public_demo_login(
    demo_role: Literal["client", "freelancer"],
    request: Request,
    response: Response,
) -> AuthUserResponse:
    if not public_demo_enabled(get_settings()):
        raise HTTPException(status_code=404, detail="The public demo is not enabled.")
    cookie_role = requested_demo_role(request)
    if cookie_role and cookie_role != demo_role:
        raise HTTPException(status_code=403, detail="The requested demo role does not match this sign-in.")
    require_csrf(request)
    enforce_login_rate_limit(request, "public-demo")
    user, browser_token = provision_public_demo(request.cookies.get(PUBLIC_DEMO_COOKIE), demo_role)
    # Older demo builds still use the shared cookie. The current frontend selects
    # a role explicitly so one demo tab cannot overwrite the other role's session.
    token = _new_session(user, response, request, demo_role=cookie_role)
    _issue_csrf_cookie(response, session_token=token, demo_role=cookie_role)
    response.set_cookie(
        PUBLIC_DEMO_COOKIE,
        browser_token,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
        max_age=PUBLIC_DEMO_TTL_SECONDS,
    )
    return AuthUserResponse(user=_public_user(user))


@router.post("/password-reset/request", response_model=MessageResponse)
def request_password_reset(payload: PasswordResetRequest, request: Request) -> MessageResponse:
    require_csrf(request)
    normalized_email = str(payload.email).strip().lower()
    enforce_password_reset_rate_limit(request, normalized_email)
    if not email_delivery_configured():
        raise HTTPException(status_code=503, detail="Password reset email is not configured")
    base_url = password_reset_base_url(get_settings())
    if not base_url:
        logger.error("Password reset requires a public HTTPS frontend URL. Set FRONTEND_URL on the backend.")
        raise HTTPException(status_code=503, detail="Password reset links are temporarily unavailable")

    users, _ = _collections()
    reset_tokens = mongodb.password_reset_tokens_collection()
    if reset_tokens is None:
        raise HTTPException(status_code=503, detail="Password reset storage is unavailable")

    user = users.find_one(
        {"email": normalized_email, "status": "ACTIVE"},
        projection={"_id": 1, "password_reset_version": 1},
    )
    if user:
        now = datetime.now(timezone.utc)
        raw_token = secrets.token_urlsafe(32)
        token_hash = hash_session_token(raw_token)
        reset_tokens.insert_one({
            "_id": token_hash,
            "user_id": user["_id"],
            "password_reset_version": user.get("password_reset_version"),
            "created_at": now,
            "expires_at": now + timedelta(minutes=30),
            "used_at": None,
        })

        reset_url = f"{base_url}/reset-password?token={quote(raw_token, safe='')}"
        rendered_reset = render_password_reset_email(reset_url=reset_url, expires_minutes=30)
        queue_transactional_email(
            recipient=normalized_email,
            subject=rendered_reset.subject,
            text=rendered_reset.text,
            html=rendered_reset.html,
            idempotency_key=f"password-reset:{token_hash}",
            event_type="password_reset",
        )

    return MessageResponse(
        message="If an active account exists for that email, check your inbox and spam folder for a password reset link."
    )


@router.post("/password-reset/confirm", response_model=MessageResponse)
def confirm_password_reset(
    payload: PasswordResetConfirmRequest,
    request: Request,
) -> MessageResponse:
    require_csrf(request)
    users, sessions = _collections()
    reset_tokens = mongodb.password_reset_tokens_collection()
    if reset_tokens is None:
        raise HTTPException(status_code=503, detail="Password reset storage is unavailable")

    now = datetime.now(timezone.utc)
    token = reset_tokens.find_one_and_update(
        {
            "_id": hash_session_token(payload.token),
            "expires_at": {"$gt": now},
            "used_at": None,
        },
        {"$set": {"used_at": now}},
        return_document=ReturnDocument.BEFORE,
    )
    if token is None:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired")

    user_id = str(token["user_id"])
    reset_version = token.get("password_reset_version")
    # Allow a resend to leave earlier links usable. Only one link for the
    # current password can change it, even when confirmations overlap.
    updated = users.update_one(
        {"_id": user_id, "status": "ACTIVE", "password_reset_version": reset_version},
        {"$set": {
            "password_hash": hash_password(payload.new_password),
            "password_reset_version": (reset_version or 0) + 1,
            "updated_at": now,
        }},
    )
    if updated.matched_count != 1:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or expired")

    sessions.update_many(
        {"user_id": user_id, "revoked_at": None},
        {"$set": {"revoked_at": now}},
    )
    return MessageResponse(message="Your password has been updated. You can now sign in.")


@router.post("/logout", response_model=MessageResponse)
def logout(request: Request, response: Response) -> MessageResponse:
    require_csrf(request)
    demo_role = requested_demo_role(request)
    session_token = request_session_token(request)
    if session_token:
        _, sessions = _collections()
        sessions.update_one(
            {"_id": hash_session_token(session_token), "revoked_at": None},
            {"$set": {"revoked_at": datetime.now(timezone.utc)}},
        )
    response.delete_cookie(
        auth_cookie_name(SESSION_COOKIE, demo_role),
        path="/",
        domain=_cookie_domain(),
        secure=_cookie_secure(),
        httponly=True,
        samesite=get_settings().auth_session_samesite,
    )
    response.delete_cookie(
        auth_cookie_name(CSRF_COOKIE, demo_role),
        path="/",
        domain=_cookie_domain(),
        secure=_cookie_secure(),
        httponly=False,
        samesite=get_settings().auth_csrf_samesite,
    )
    return MessageResponse(message="Logged out")


@router.get("/me", response_model=AuthUserResponse)
def me(user: AuthUser = Depends(current_user)) -> AuthUserResponse:
    return AuthUserResponse(user=user)
