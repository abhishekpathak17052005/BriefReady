"""Service for scheduling private project request meetings and relaying WebRTC E2EE signaling."""

from __future__ import annotations

from datetime import datetime, timezone
import secrets
from uuid import uuid4

from pymongo import ReturnDocument

from app.database.mongodb import project_request_meetings_collection
from app.schemas.auth_schema import AuthUser
from app.schemas.meeting_schema import (
    MeetingSignalPayload,
    MeetingSignalResponse,
    ProjectRequestMeetingListResponse,
    ProjectRequestMeetingResponse,
    RescheduleMeetingPayload,
    ScheduleMeetingPayload,
)
from app.services.notification_service import create_notification
from app.services.project_request_service import _load_authorized_request
from app.utils.exceptions import ConflictError, DatabaseError, NotFoundError


def _to_meeting_response(doc: dict) -> ProjectRequestMeetingResponse:
    signals = [
        MeetingSignalResponse(
            signal_id=str(s["signal_id"]),
            sender_id=str(s["sender_id"]),
            signal_type=s["signal_type"],
            payload=str(s["payload"]),
            created_at=s["created_at"],
        )
        for s in (doc.get("signals") or [])
    ]
    return ProjectRequestMeetingResponse(
        meeting_id=str(doc["meeting_id"]),
        request_id=str(doc["request_id"]),
        session_id=str(doc["session_id"]),
        organizer_id=str(doc["organizer_id"]),
        participant_ids=list(doc.get("participant_ids") or []),
        title=str(doc["title"]),
        scheduled_start=doc["scheduled_start"],
        duration_minutes=int(doc["duration_minutes"]),
        timezone=str(doc.get("timezone") or "UTC"),
        agenda=doc.get("agenda"),
        status=doc["status"],
        room_token=str(doc["room_token"]),
        e2ee_protocol=str(doc.get("e2ee_protocol") or "Signaling-Only-No-Server-Media"),
        server_media_access=False,
        recording_enabled=False,
        ai_analysis_enabled=False,
        signals=signals,
        created_at=doc["created_at"],
    )


def list_request_meetings(request_id: str, actor: AuthUser) -> ProjectRequestMeetingListResponse:
    _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    docs = list(col.find({"request_id": request_id}).sort("scheduled_start", 1))
    return ProjectRequestMeetingListResponse(
        request_id=request_id,
        items=[_to_meeting_response(d) for d in docs],
    )


def schedule_request_meeting(
    request_id: str,
    payload: ScheduleMeetingPayload,
    actor: AuthUser,
) -> ProjectRequestMeetingResponse:
    req = _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")

    now = datetime.now(timezone.utc)
    meeting_id = str(uuid4())
    participants = [str(req["client_id"]), str(req["freelancer_id"])]
    doc = {
        "_id": meeting_id,
        "meeting_id": meeting_id,
        "request_id": request_id,
        "session_id": str(req["session_id"]),
        "organizer_id": actor.id,
        "participant_ids": participants,
        "title": payload.title.strip(),
        "scheduled_start": payload.scheduled_start,
        "duration_minutes": int(payload.duration_minutes),
        "timezone": payload.timezone.strip(),
        "agenda": payload.agenda.strip() if payload.agenda else None,
        "status": "PROPOSED",
        "room_token": secrets.token_urlsafe(24),
        "e2ee_protocol": "Signaling-Only-No-Server-Media",
        "server_media_access": False,
        "recording_enabled": False,
        "ai_analysis_enabled": False,
        "signals": [],
        "created_at": now,
    }
    col.insert_one(doc)

    recipient_id = str(req["client_id"]) if actor.id == str(req["freelancer_id"]) else str(req["freelancer_id"])
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_MEETING_PROPOSED",
        title="Meeting proposed",
        message=f"{actor.full_name} proposed \"{doc['title']}\" for \"{req.get('project_title')}\".",
        related_session_id=str(req["session_id"]),
        link=(
            f"/dashboard/project-requests/{request_id}"
            if recipient_id == str(req["freelancer_id"])
            else f"/dashboard/clarification-sessions/{req['session_id']}/proposal/{request_id}"
        ),
    )
    return _to_meeting_response(doc)


def accept_request_meeting(request_id: str, meeting_id: str, actor: AuthUser) -> ProjectRequestMeetingResponse:
    req = _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    updated = col.find_one_and_update(
        {"meeting_id": meeting_id, "request_id": request_id, "status": {"$in": ["PROPOSED", "RESCHEDULED"]}},
        {"$set": {"status": "SCHEDULED"}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        existing = col.find_one({"meeting_id": meeting_id, "request_id": request_id})
        if existing is None:
            raise NotFoundError("Meeting was not found")
        raise ConflictError("Meeting cannot be accepted in its current status")
    recipient_id = str(req["client_id"]) if actor.id == str(req["freelancer_id"]) else str(req["freelancer_id"])
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_MEETING_SCHEDULED",
        title="Meeting confirmed",
        message=f"{actor.full_name} accepted the meeting \"{updated['title']}\".",
        related_session_id=str(req["session_id"]),
        link=f"/dashboard/project-requests/{request_id}" if recipient_id == str(req["freelancer_id"]) else f"/dashboard/clarification-sessions/{req['session_id']}/proposal/{request_id}",
    )
    return _to_meeting_response(updated)


def decline_request_meeting(request_id: str, meeting_id: str, actor: AuthUser) -> ProjectRequestMeetingResponse:
    _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    updated = col.find_one_and_update(
        {"meeting_id": meeting_id, "request_id": request_id, "status": {"$in": ["PROPOSED", "RESCHEDULED", "SCHEDULED"]}},
        {"$set": {"status": "DECLINED"}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        existing = col.find_one({"meeting_id": meeting_id, "request_id": request_id})
        if existing is None:
            raise NotFoundError("Meeting was not found")
        raise ConflictError("Meeting cannot be declined in its current status")
    return _to_meeting_response(updated)


def reschedule_request_meeting(
    request_id: str,
    meeting_id: str,
    payload: RescheduleMeetingPayload,
    actor: AuthUser,
) -> ProjectRequestMeetingResponse:
    req = _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    updated = col.find_one_and_update(
        {"meeting_id": meeting_id, "request_id": request_id, "status": {"$in": ["PROPOSED", "SCHEDULED", "RESCHEDULED"]}},
        {
            "$set": {
                "scheduled_start": payload.scheduled_start,
                "duration_minutes": int(payload.duration_minutes),
                "timezone": payload.timezone.strip(),
                "status": "RESCHEDULED",
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        existing = col.find_one({"meeting_id": meeting_id, "request_id": request_id})
        if existing is None:
            raise NotFoundError("Meeting was not found")
        raise ConflictError("Meeting cannot be rescheduled in its current status")
    recipient_id = str(req["client_id"]) if actor.id == str(req["freelancer_id"]) else str(req["freelancer_id"])
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_MEETING_RESCHEDULED",
        title="Meeting rescheduled",
        message=f"{actor.full_name} rescheduled \"{updated['title']}\".",
        related_session_id=str(req["session_id"]),
        link=f"/dashboard/project-requests/{request_id}" if recipient_id == str(req["freelancer_id"]) else f"/dashboard/clarification-sessions/{req['session_id']}/proposal/{request_id}",
    )
    return _to_meeting_response(updated)


def cancel_request_meeting(
    request_id: str,
    meeting_id: str,
    actor: AuthUser,
) -> ProjectRequestMeetingResponse:
    req = _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    updated = col.find_one_and_update(
        {"meeting_id": meeting_id, "request_id": request_id, "status": {"$in": ["PROPOSED", "SCHEDULED", "RESCHEDULED"]}},
        {"$set": {"status": "CANCELLED"}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        existing = col.find_one({"meeting_id": meeting_id, "request_id": request_id})
        if existing is None:
            raise NotFoundError("Meeting was not found")
        raise ConflictError("Meeting is already cancelled or completed")
    recipient_id = str(req["client_id"]) if actor.id == str(req["freelancer_id"]) else str(req["freelancer_id"])
    create_notification(
        recipient_id=recipient_id,
        notification_type="PROJECT_MEETING_CANCELLED",
        title="Meeting cancelled",
        message=f"{actor.full_name} cancelled \"{updated['title']}\".",
        related_session_id=str(req["session_id"]),
        link=f"/dashboard/project-requests/{request_id}" if recipient_id == str(req["freelancer_id"]) else f"/dashboard/clarification-sessions/{req['session_id']}/proposal/{request_id}",
    )
    return _to_meeting_response(updated)


def relay_meeting_signal(
    request_id: str,
    meeting_id: str,
    payload: MeetingSignalPayload,
    actor: AuthUser,
) -> ProjectRequestMeetingResponse:
    _load_authorized_request(request_id, actor)
    col = project_request_meetings_collection()
    if col is None:
        raise DatabaseError("Meeting storage is unavailable")
    signal_entry = {
        "signal_id": str(uuid4()),
        "sender_id": actor.id,
        "signal_type": payload.signal_type,
        "payload": payload.payload,
        "created_at": datetime.now(timezone.utc),
    }
    updated = col.find_one_and_update(
        {"meeting_id": meeting_id, "request_id": request_id, "status": {"$in": ["PROPOSED", "SCHEDULED", "RESCHEDULED"]}},
        {"$push": {"signals": {"$each": [signal_entry], "$slice": -40}}},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise NotFoundError("Active scheduled meeting was not found")
    return _to_meeting_response(updated)
