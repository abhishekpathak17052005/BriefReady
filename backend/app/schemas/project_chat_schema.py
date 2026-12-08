"""Pydantic schemas for assigned client-freelancer project chat."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

ProjectMessageStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class SendProjectMessageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: ProjectMessageStr


class ProjectChatParticipant(BaseModel):
    id: str
    full_name: str
    role: Literal["CLIENT", "FREELANCER", "ADMIN"]


class ProjectMessageResponse(BaseModel):
    id: str
    session_id: str
    sender_id: str
    sender_name: str
    sender_role: str
    content: str
    created_at: datetime
    is_read: bool = False


class ProjectChatThreadSummary(BaseModel):
    session_id: str
    project_title: str
    client: ProjectChatParticipant | None = None
    assigned_freelancers: list[ProjectChatParticipant] = Field(default_factory=list)
    last_message: ProjectMessageResponse | None = None
    unread_count: int = 0
    updated_at: datetime


class ProjectChatThreadListResponse(BaseModel):
    items: list[ProjectChatThreadSummary] = Field(default_factory=list)
    total_unread: int = 0


class ProjectMessageListResponse(BaseModel):
    session_id: str
    project_title: str
    participants: list[ProjectChatParticipant] = Field(default_factory=list)
    items: list[ProjectMessageResponse] = Field(default_factory=list)
    unread_count: int = 0
