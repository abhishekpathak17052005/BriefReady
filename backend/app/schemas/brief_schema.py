from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

ProjectDescription = Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=20000)]
RequirementStatus = Literal["confirmed", "unclear", "missing"]


class BriefGenerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_description: ProjectDescription


class Requirement(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    requirement: str
    status: RequirementStatus
    reason: str
    source_quote: str | None = None
    evidence: dict[str, Any] | None = None


class ClarificationQuestion(BaseModel):
    model_config = ConfigDict(extra="allow")
    question: str
    related_requirement_id: str | None = None


class StructuredBrief(BaseModel):
    model_config = ConfigDict(extra="allow")
    title: str
    overview: str
    scope: str
    acceptance_criteria: list[str] = Field(default_factory=list)


class GeneratedBrief(BaseModel):
    model_config = ConfigDict(extra="allow")
    requirements: list[Requirement]
    deliverables: list[str] = Field(default_factory=list)
    clarification_questions: list[ClarificationQuestion] = Field(default_factory=list)
    brief: StructuredBrief


class BriefResponse(GeneratedBrief):
    brief_id: str
    original_request: str
    created_at: datetime
    updated_at: datetime
