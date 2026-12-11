from datetime import datetime, timezone
from functools import lru_cache

from fastapi import Cookie, HTTPException

from app.core.security import hash_session_token
from app.database import mongodb
from app.schemas.auth_schema import AuthUser

SESSION_COOKIE = "briefready_session"

# In-memory cache for session validation (expires in 30 seconds)
_session_cache: dict[str, tuple[AuthUser, float]] = {}
_CACHE_TTL = 30.0  # seconds


@lru_cache(maxsize=256)
def _hash_and_cache(session_token: str) -> str:
    """Cache session token hashes to avoid repeated hashing."""
    return hash_session_token(session_token)


def current_user(
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE),
) -> AuthUser:
    if not session_token:
        raise HTTPException(status_code=401, detail="Authentication required")
    
    # Check cache first
    now_ts = datetime.now(timezone.utc).timestamp()
    cached = _session_cache.get(session_token)
    if cached:
        cached_user, cached_time = cached
        if now_ts - cached_time < _CACHE_TTL:
            return cached_user
        else:
            # Remove expired cache entry
            _session_cache.pop(session_token, None)
    
    users = mongodb.users_collection()
    sessions = mongodb.auth_sessions_collection()
    if users is None or sessions is None:
        raise HTTPException(status_code=503, detail="Authentication storage is unavailable")
    
    now = datetime.now(timezone.utc)
    session_hash = _hash_and_cache(session_token)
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
    
    auth_user = AuthUser(
        id=str(user["_id"]), full_name=user["full_name"], email=user["email"],
        role=user["role"], status=user["status"],
    )
    
    # Cache the result
    _session_cache[session_token] = (auth_user, now_ts)
    
    # Clean up old cache entries (keep only last 100)
    if len(_session_cache) > 100:
        # Remove oldest 20 entries
        sorted_items = sorted(_session_cache.items(), key=lambda x: x[1][1])
        for key, _ in sorted_items[:20]:
            _session_cache.pop(key, None)
    
    return auth_user


def invalidate_session_cache(session_token: str | None) -> None:
    """Immediately evict a single session token from the in-memory auth cache."""
    if session_token:
        _session_cache.pop(session_token, None)


def invalidate_user_session_cache(user_id: str) -> None:
    """Immediately evict all cached sessions belonging to a user (e.g., on suspension)."""
    stale_tokens = [token for token, (cached_user, _) in _session_cache.items() if cached_user.id == user_id]
    for token in stale_tokens:
        _session_cache.pop(token, None)

