"""Schemas for privacy-preserving E2EE meeting scheduling and WebRTC peer signaling."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MeetingStatus = Literal["PROPOSED", "SCHEDULED", "DECLINED", "RESCHEDULED", "CANCELLED", "COMPLETED"]
SignalType = Literal["offer", "answer", "ice-candidate"]


class ScheduleMeetingPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=2, max_length=160)
    scheduled_start: datetime
    duration_minutes: int = Field(default=30, ge=15, le=240)
    timezone: str = Field(default="UTC", min_length=2, max_length=64)
    agenda: str | None = Field(default=None, max_length=1000)


class RescheduleMeetingPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scheduled_start: datetime
    duration_minutes: int = Field(default=30, ge=15, le=240)
    timezone: str = Field(default="UTC", min_length=2, max_length=64)
    reason: str | None = Field(default=None, max_length=600)


class MeetingSignalPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    signal_type: SignalType
    payload: str = Field(min_length=2, max_length=32000)


class MeetingSignalResponse(BaseModel):
    signal_id: str
    sender_id: str
    signal_type: SignalType
    payload: str
    created_at: datetime


class ProjectRequestMeetingResponse(BaseModel):
    meeting_id: str
    request_id: str
    session_id: str
    organizer_id: str
    participant_ids: list[str]
    title: str
    scheduled_start: datetime
    duration_minutes: int
    timezone: str = "UTC"
    agenda: str | None = None
    status: MeetingStatus
    room_token: str
    e2ee_protocol: str = "Signaling-Only-No-Server-Media"
    server_media_access: bool = False
    recording_enabled: bool = False
    ai_analysis_enabled: bool = False
    signals: list[MeetingSignalResponse] = Field(default_factory=list)
    created_at: datetime


class ProjectRequestMeetingListResponse(BaseModel):
    request_id: str
    items: list[ProjectRequestMeetingResponse] = Field(default_factory=list)
