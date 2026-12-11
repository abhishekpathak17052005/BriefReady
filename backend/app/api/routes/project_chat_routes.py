"""API routes for assigned client-freelancer project chat."""

from fastapi import APIRouter, Depends, Query, Request, status

from app.api.dependencies import require_csrf
from app.security.rate_limit import enforce_messaging_rate_limit
from app.schemas.auth_schema import AuthUser, MessageResponse
from app.schemas.project_chat_schema import (
    ProjectChatThreadListResponse,
    ProjectMessageListResponse,
    ProjectMessageResponse,
    SendProjectMessageRequest,
)
from app.security.authentication import current_user
from app.security.resource_access import SessionIdentifier
from app.services.project_chat_service import (
    list_my_chat_threads,
    list_project_messages,
    mark_project_messages_read,
    send_project_message,
)

router = APIRouter(tags=["project chat"])


@router.get("/chats", response_model=ProjectChatThreadListResponse)
def list_chat_threads(
    actor: AuthUser = Depends(current_user),
) -> ProjectChatThreadListResponse:
    return list_my_chat_threads(actor)


@router.get("/clarification-sessions/{session_id}/messages", response_model=ProjectMessageListResponse)
def get_session_messages(
    session_id: SessionIdentifier,
    limit: int = Query(default=100, ge=1, le=200),
    actor: AuthUser = Depends(current_user),
) -> ProjectMessageListResponse:
    return list_project_messages(session_id, actor, limit=limit)


@router.post(
    "/clarification-sessions/{session_id}/messages",
    response_model=ProjectMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def post_session_message(
    session_id: SessionIdentifier,
    payload: SendProjectMessageRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectMessageResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return send_project_message(session_id, payload.content, actor)


@router.post("/clarification-sessions/{session_id}/messages/read", response_model=MessageResponse)
def read_session_messages(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MessageResponse:
    count = mark_project_messages_read(session_id, actor)
    return MessageResponse(message=f"Marked {count} message(s) as read")
