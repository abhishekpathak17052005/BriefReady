from datetime import datetime, timedelta, timezone
import secrets
from typing import Literal
from uuid import uuid4
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.api.dependencies import require_csrf
from app.core.config import get_settings
from app.core.security import (
    create_csrf_token,
    create_session_token,
    hash_password,
    hash_session_token,
    verify_password,
)
from app.database import mongodb
from app.integrations.email_integration import email_delivery_configured, queue_transactional_email
from app.schemas.auth_schema import (
    AuthUser,
    AuthUserResponse,
    CsrfResponse,
    LoginRequest,
    MessageResponse,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
)
from app.security.authentication import current_user
from app.security.rate_limit import (
    clear_failed_login,
    enforce_login_rate_limit,
    enforce_password_reset_rate_limit,
    enforce_register_rate_limit,
    record_failed_login,
)
from app.services.profile_service import ensure_default_freelancer_profile

router = APIRouter(prefix="/auth", tags=["authentication"])
SESSION_COOKIE = "briefready_session"
CSRF_COOKIE = "briefready_csrf"
_DUMMY_PASSWORD_HASH = hash_password("briefready-invalid-login-timing-sentinel")


def _cookie_secure() -> bool:
    settings = get_settings()
    if settings.auth_cookie_secure is not None:
        return settings.auth_cookie_secure
    return settings.app_env == "production"


def _cookie_domain() -> str | None:
    domain = get_settings().auth_cookie_domain
    return domain.strip() if isinstance(domain, str) and domain.strip() else None


def _issue_csrf_cookie(response: Response, *, session_token: str | None = None) -> str:
    settings = get_settings()
    session_hash = hash_session_token(session_token) if session_token else None
    token = create_csrf_token(session_hash)
    response.set_cookie(
        CSRF_COOKIE,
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
    )


def _collections():
    users = mongodb.users_collection()
    sessions = mongodb.auth_sessions_collection()
    if users is None or sessions is None:
        raise HTTPException(status_code=503, detail="Authentication storage is unavailable")
    return users, sessions


def _new_session(user: dict, response: Response) -> str:
    _, sessions = _collections()
    settings = get_settings()
    token = create_session_token()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=settings.auth_session_ttl_hours)
    sessions.insert_one({
        "_id": hash_session_token(token),
        "user_id": user["_id"],
        "created_at": now,
        "expires_at": expires,
        "revoked_at": None,
    })
    response.set_cookie(
        SESSION_COOKIE,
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
    session_token = request.cookies.get(SESSION_COOKIE)
    token = _issue_csrf_cookie(response, session_token=session_token)
    return CsrfResponse(csrf_token=token)


@router.post("/register", response_model=AuthUserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response) -> AuthUserResponse:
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
    session_token = _new_session(document, response)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(document))


@router.post("/login", response_model=AuthUserResponse)
def login(payload: LoginRequest, request: Request, response: Response) -> AuthUserResponse:
    require_csrf(request)
    enforce_login_rate_limit(request, str(payload.email))
    users, _ = _collections()
    normalized_email = str(payload.email).strip().lower()
    user = users.find_one({"email": normalized_email})
    valid_password = verify_password(
        user.get("password_hash", "") if user else _DUMMY_PASSWORD_HASH,
        payload.password,
    )
    if not user or user.get("status") != "ACTIVE" or not valid_password:
        record_failed_login(request, normalized_email)
        raise HTTPException(status_code=401, detail="Invalid email or password")
    clear_failed_login(request, normalized_email)
    session_token = _new_session(user, response)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(user))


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
    if client_host not in {"127.0.0.1", "::1", "localhost", "testclient"}:
        raise HTTPException(status_code=404, detail="Not found")

    require_csrf(request)
    demo_email, demo_password, expected_role = (
        (
            "client@demo.briefready.ai",
            settings.demo_client_password,
            "CLIENT",
        )
        if demo_role == "client"
        else (
            "freelancer@demo.briefready.ai",
            settings.demo_freelancer_password,
            "FREELANCER",
        )
    )
    if demo_password is None or not demo_password.get_secret_value().strip():
        raise HTTPException(
            status_code=503,
            detail="Demo sign-in is not configured for this development server",
        )

    enforce_login_rate_limit(request, demo_email)
    users, _ = _collections()
    user = users.find_one({"email": demo_email, "status": "ACTIVE"})
    if not user or user.get("role") != expected_role:
        record_failed_login(request, demo_email)
        raise HTTPException(
            status_code=503,
            detail="The development demo account is unavailable; restart the backend after configuring it",
        )

    clear_failed_login(request, demo_email)
    session_token = _new_session(user, response)
    _issue_csrf_cookie(response, session_token=session_token)
    return AuthUserResponse(user=_public_user(user))


@router.post("/password-reset/request", response_model=MessageResponse)
def request_password_reset(payload: PasswordResetRequest, request: Request) -> MessageResponse:
    require_csrf(request)
    normalized_email = str(payload.email).strip().lower()
    enforce_password_reset_rate_limit(request, normalized_email)
    if not email_delivery_configured():
        raise HTTPException(status_code=503, detail="Password reset email is not configured")

    users, _ = _collections()
    reset_tokens = mongodb.password_reset_tokens_collection()
    if reset_tokens is None:
        raise HTTPException(status_code=503, detail="Password reset storage is unavailable")

    user = users.find_one(
        {"email": normalized_email, "status": "ACTIVE"},
        projection={"_id": 1},
    )
    if user:
        now = datetime.now(timezone.utc)
        reset_tokens.delete_many({"user_id": user["_id"]})
        raw_token = secrets.token_urlsafe(32)
        token_hash = hash_session_token(raw_token)
        reset_tokens.insert_one({
            "_id": token_hash,
            "user_id": user["_id"],
            "created_at": now,
            "expires_at": now + timedelta(minutes=30),
            "used_at": None,
        })

        settings = get_settings()
        frontend_url = settings.frontend_url
        if (
            settings.app_url
            and settings.app_env == "production"
            and frontend_url.startswith(("http://localhost", "http://127.0.0.1"))
        ):
            frontend_url = settings.app_url
        reset_url = f"{frontend_url.rstrip('/')}/reset-password?token={quote(raw_token, safe='')}"
        queue_transactional_email(
            recipient=normalized_email,
            subject="Reset your BriefReady password",
            text=(
                "We received a request to reset your BriefReady password. "
                f"Use this one-time link within 30 minutes: {reset_url}\n\n"
                "If you did not request this, you can ignore this email."
            ),
            html=(
                '<p>We received a request to reset your BriefReady password.</p>'
                f'<p><a href="{reset_url}">Choose a new password</a></p>'
                '<p>This one-time link expires in 30 minutes. If you did not request this, '
                'you can ignore this email.</p>'
            ),
            idempotency_key=f"password-reset-{token_hash}",
        )

    return MessageResponse(
        message="If an active account exists for that email, a password reset link will be sent."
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
    updated = users.update_one(
        {"_id": user_id, "status": "ACTIVE"},
        {"$set": {"password_hash": hash_password(payload.new_password), "updated_at": now}},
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
    session_token = request.cookies.get(SESSION_COOKIE)
    if session_token:
        _, sessions = _collections()
        sessions.update_one(
            {"_id": hash_session_token(session_token), "revoked_at": None},
            {"$set": {"revoked_at": datetime.now(timezone.utc)}},
        )
    response.delete_cookie(
        SESSION_COOKIE,
        path="/",
        domain=_cookie_domain(),
        secure=_cookie_secure(),
        httponly=True,
        samesite=get_settings().auth_session_samesite,
    )
    response.delete_cookie(
        CSRF_COOKIE,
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
