from datetime import datetime, timezone

from fastapi import Cookie, HTTPException, Request

from app.core.config import get_settings, public_demo_enabled
from app.core.security import hash_session_token
from app.database import mongodb
from app.schemas.auth_schema import AuthUser

SESSION_COOKIE = "briefready_session"
CSRF_COOKIE = "briefready_csrf"
DEMO_ROLE_HEADER = "X-BriefReady-Demo-Role"


def requested_demo_role(request: Request) -> str | None:
    role = request.headers.get(DEMO_ROLE_HEADER)
    if role in {"client", "freelancer"} and public_demo_enabled(get_settings()):
        return role
    return None


def auth_cookie_name(cookie: str, demo_role: str | None) -> str:
    return f"__Host-{cookie}_{demo_role}" if demo_role else cookie


def request_session_token(request: Request) -> str | None:
    return request.cookies.get(auth_cookie_name(SESSION_COOKIE, requested_demo_role(request)))

def current_user(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE),
    request: Request = None,
) -> AuthUser:
    demo_role = requested_demo_role(request) if request is not None else None
    if demo_role:
        session_token = request.cookies.get(auth_cookie_name(SESSION_COOKIE, demo_role))
    if not session_token:
        raise HTTPException(status_code=401, detail="Authentication required")

    users = mongodb.users_collection()
    sessions = mongodb.auth_sessions_collection()
    if users is None or sessions is None:
        raise HTTPException(status_code=503, detail="Authentication storage is unavailable")
    
    now = datetime.now(timezone.utc)
    session_hash = hash_session_token(session_token)
    session = sessions.find_one({
        "_id": session_hash,
        "revoked_at": None,
        "expires_at": {"$gt": now},
    })
    if not session:
        raise HTTPException(status_code=401, detail="Session is invalid or expired")
    
    user = users.find_one({"_id": session["user_id"], "status": "ACTIVE"})
    if not user:
        raise HTTPException(status_code=401, detail="Session is invalid or expired")

    if demo_role and (not user.get("is_public_demo") or user["role"] != demo_role.upper()):
        raise HTTPException(status_code=401, detail="Session is invalid or expired")

    if int(session.get("session_version", 0)) != int(user.get("session_version", 0)):
        raise HTTPException(status_code=401, detail="Session has been revoked")

    auth_user = AuthUser(
        id=str(user["_id"]),
        full_name=user["full_name"],
        email=user["email"],
        role=user["role"],
        status=user["status"],
        mfa_enabled=bool(user.get("mfa_enabled", False)),
    )
    return auth_user

