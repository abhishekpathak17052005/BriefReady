"""Pydantic schemas for AI-generated serial execution phases and completion tracking."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

ExecutionPhaseStatus = Literal["pending", "in_progress", "completed"]


class ExecutionPhaseItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phase_id: str
    order: int = Field(ge=1)
    title: str
    description: str
    deliverables: list[str] = Field(default_factory=list)
    estimated_duration: str
    status: ExecutionPhaseStatus = "pending"
    completed_at: datetime | None = None
    completed_by_user_id: str | None = None
    completed_by_name: str | None = None
    completion_note: str | None = None
    email_sent: bool = False
    email_recipient: str | None = None
    email_sent_at: datetime | None = None


class ExecutionPlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: str
    project_title: str
    generation_source: Literal["gemini_ai", "deterministic_fallback"] = "deterministic_fallback"
    phases: list[ExecutionPhaseItem] = Field(default_factory=list)
    current_phase_order: int | None = None
    completed_count: int = 0
    total_count: int = 0
    created_at: datetime
    updated_at: datetime


class GenerateExecutionPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    force_regenerate: bool = False


class CompleteExecutionPhaseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    completion_note: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=1000)
    ] | None = None
