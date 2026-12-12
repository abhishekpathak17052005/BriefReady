from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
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
from app.schemas.auth_schema import (
    AuthUser,
    AuthUserResponse,
    CsrfResponse,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
)
from app.security.authentication import current_user, invalidate_session_cache
from app.security.rate_limit import (
    clear_failed_login,
    enforce_login_rate_limit,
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
        samesite="lax",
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


@router.post("/logout", response_model=MessageResponse)
def logout(request: Request, response: Response) -> MessageResponse:
    require_csrf(request)
    session_token = request.cookies.get(SESSION_COOKIE)
    if session_token:
        invalidate_session_cache(session_token)
        _, sessions = _collections()
        sessions.update_one(
            {"_id": hash_session_token(session_token), "revoked_at": None},
            {"$set": {"revoked_at": datetime.now(timezone.utc)}},
        )
    response.delete_cookie(
        SESSION_COOKIE, path="/", domain=_cookie_domain(), secure=_cookie_secure(), httponly=True, samesite="lax"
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
