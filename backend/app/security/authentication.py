from datetime import datetime, timezone

from fastapi import Cookie, HTTPException

from app.core.security import hash_session_token
from app.database import mongodb
from app.schemas.auth_schema import AuthUser

SESSION_COOKIE = "briefready_session"

def current_user(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE),
) -> AuthUser:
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

