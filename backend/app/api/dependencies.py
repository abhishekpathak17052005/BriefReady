import hmac
from collections.abc import Callable

from fastapi import Depends, HTTPException, Request

from app.core.config import get_settings
from app.core.security import hash_session_token, verify_csrf_token
from app.schemas.auth_schema import AuthUser
from app.security.authentication import (
    CSRF_COOKIE, auth_cookie_name, current_user, request_session_token, requested_demo_role,
)
from app.security.resource_access import ProjectAccess, SessionIdentifier, require_project_document


def require_roles(*roles: str) -> Callable:
    allowed = frozenset(roles)

    def dependency(user: AuthUser = Depends(current_user)) -> AuthUser:
        if user.role not in allowed:
            raise HTTPException(status_code=403, detail="This operation is not permitted for your role")
        return user

    return dependency


require_client_or_admin = require_roles("CLIENT", "ADMIN")


def _project_dependency(access: ProjectAccess, *, assigned_only: bool = False):
    def dependency(
        session_id: SessionIdentifier,
        user: AuthUser = Depends(current_user),
    ) -> AuthUser:
        if assigned_only and user.role not in {"FREELANCER", "ADMIN"}:
            raise HTTPException(status_code=404, detail="Project was not found")
        require_project_document(session_id, user, access)
        return user

    return dependency


require_project_owner_or_admin = _project_dependency("owner")
require_assigned_freelancer_or_admin = _project_dependency("read", assigned_only=True)
require_project_read_access = _project_dependency("read")


def require_csrf(request: Request) -> None:
    cookie_token = request.cookies.get(auth_cookie_name(CSRF_COOKIE, requested_demo_role(request)), "")
    header_token = request.headers.get("X-CSRF-Token", "")
    if not cookie_token or not header_token or not hmac.compare_digest(cookie_token, header_token):
        raise HTTPException(status_code=403, detail="CSRF validation failed")
    origin = request.headers.get("origin")
    if origin and origin not in get_settings().frontend_origins:
        raise HTTPException(status_code=403, detail="Request origin is not allowed")
    session_token = request_session_token(request)
    session_hash = hash_session_token(session_token) if session_token else None
    if not verify_csrf_token(header_token, session_hash):
        raise HTTPException(status_code=403, detail="CSRF validation failed")
