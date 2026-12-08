from fastapi import APIRouter, Depends, HTTPException, Query

from app.security.resource_access import SessionIdentifier

from app.api.dependencies import require_csrf, require_roles
from app.schemas.auth_schema import (
    AccountStatusUpdateRequest,
    AdminUserDirectoryResponse,
    AdminUserItem,
    AuthUser,
    LegacyOwnerAdoptionRequest,
    SecurityAuditEvent,
    SecurityAuditResponse,
    UserAccountStatus,
    UserRole,
)
from app.services.admin_service import (
    adopt_legacy_project_owner,
    list_admin_users,
    list_security_audit_logs,
    update_user_account_status,
)
from app.services.clarification_session_service import SessionConflictError

require_admin = require_roles("ADMIN")
router = APIRouter(prefix="/admin", tags=["administration"])


@router.get("/users", response_model=AdminUserDirectoryResponse)
def get_admin_users(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    role: UserRole | None = Query(default=None),
    user_status: UserAccountStatus | None = Query(default=None, alias="status"),
    _: AuthUser = Depends(require_admin),
) -> AdminUserDirectoryResponse:
    return list_admin_users(
        offset=offset,
        limit=limit,
        search=search,
        role=role,
        status_filter=user_status,
    )


@router.put("/users/{user_id}/status", response_model=AdminUserItem)
def change_user_status(
    user_id: str,
    request: AccountStatusUpdateRequest,
    actor: AuthUser = Depends(require_admin),
    _: None = Depends(require_csrf),
) -> AdminUserItem:
    return update_user_account_status(user_id, request, actor)


@router.post("/projects/{session_id}/owner", response_model=SecurityAuditEvent)
def adopt_legacy_owner(
    session_id: SessionIdentifier,
    request: LegacyOwnerAdoptionRequest,
    actor: AuthUser = Depends(require_admin),
    _: None = Depends(require_csrf),
) -> SecurityAuditEvent:
    try:
        return adopt_legacy_project_owner(session_id, request, actor)
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.get("/audit-logs", response_model=SecurityAuditResponse)
def get_security_audit_logs(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=30, ge=1, le=100),
    _: AuthUser = Depends(require_admin),
) -> SecurityAuditResponse:
    return list_security_audit_logs(offset=offset, limit=limit)
