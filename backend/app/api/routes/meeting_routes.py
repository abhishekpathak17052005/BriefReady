"""Routes for private E2EE project request meeting scheduling and WebRTC peer signaling."""

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.api.dependencies import current_user, require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.meeting_schema import (
    MeetingSignalPayload,
    ProjectRequestMeetingListResponse,
    ProjectRequestMeetingResponse,
    RescheduleMeetingPayload,
    ScheduleMeetingPayload,
)
from app.security.rate_limit import enforce_messaging_rate_limit
from app.services.meeting_service import (
    accept_request_meeting,
    cancel_request_meeting,
    decline_request_meeting,
    list_request_meetings,
    relay_meeting_signal,
    reschedule_request_meeting,
    schedule_request_meeting,
)

router = APIRouter(tags=["Project Request Meetings"])


@router.get(
    "/project-requests/{request_id}/meetings",
    response_model=ProjectRequestMeetingListResponse,
)
def list_meetings_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProjectRequestMeetingListResponse:
    return list_request_meetings(str(request_id), actor)


@router.post(
    "/project-requests/{request_id}/meetings",
    response_model=ProjectRequestMeetingResponse,
    status_code=status.HTTP_201_CREATED,
)
def schedule_meeting_endpoint(
    request_id: UUID,
    payload: ScheduleMeetingPayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return schedule_request_meeting(str(request_id), payload, actor)


@router.patch(
    "/project-requests/{request_id}/meetings/{meeting_id}",
    response_model=ProjectRequestMeetingResponse,
)
def reschedule_meeting_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    payload: RescheduleMeetingPayload,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    return reschedule_request_meeting(str(request_id), str(meeting_id), payload, actor)


@router.post(
    "/project-requests/{request_id}/meetings/{meeting_id}/accept",
    response_model=ProjectRequestMeetingResponse,
)
def accept_meeting_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    return accept_request_meeting(str(request_id), str(meeting_id), actor)


@router.post(
    "/project-requests/{request_id}/meetings/{meeting_id}/decline",
    response_model=ProjectRequestMeetingResponse,
)
def decline_meeting_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    return decline_request_meeting(str(request_id), str(meeting_id), actor)


@router.post(
    "/project-requests/{request_id}/meetings/{meeting_id}/cancel",
    response_model=ProjectRequestMeetingResponse,
)
def cancel_meeting_post_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    return cancel_request_meeting(str(request_id), str(meeting_id), actor)


@router.patch(
    "/project-requests/{request_id}/meetings/{meeting_id}/cancel",
    response_model=ProjectRequestMeetingResponse,
)
def cancel_meeting_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    return cancel_request_meeting(str(request_id), str(meeting_id), actor)


@router.post(
    "/project-requests/{request_id}/meetings/{meeting_id}/signal",
    response_model=ProjectRequestMeetingResponse,
)
def signal_meeting_endpoint(
    request_id: UUID,
    meeting_id: UUID,
    payload: MeetingSignalPayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMeetingResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return relay_meeting_signal(str(request_id), str(meeting_id), payload, actor)
