from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.brief_schema import BriefResponse


class BriefUnresolvedDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: str
    description: str
    status: Literal["unclear", "missing"]
    reason: str
    skipped: bool = False
    question_id: str | None = None


class ClarificationBriefResponse(BriefResponse):
    """Session-generated brief with explicit review and unresolved-scope metadata."""

    clarification_session_id: str
    brief_version: int = 1
    draft_status: Literal["draft_awaiting_client_review"] = "draft_awaiting_client_review"
    out_of_scope: list[str] = Field(default_factory=list)
    unresolved_decisions: list[BriefUnresolvedDecision] = Field(default_factory=list)
    missing_information: list[BriefUnresolvedDecision] = Field(default_factory=list)
    technical_suggestions: list[str] = Field(default_factory=list)
