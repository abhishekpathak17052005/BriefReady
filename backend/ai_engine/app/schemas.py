from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ExtractedRequirement(BaseModel):
    requirement: str = Field(description="One atomic, client-stated requirement")
    source_quote: str = Field(description="Exact substring copied from the client's request")


class ExtractionResult(BaseModel):
    requirements: list[ExtractedRequirement]


class ClassifiedRequirement(BaseModel):
    id: str
    requirement: str
    status: Literal["confirmed", "unclear", "missing"]
    reason: str
    source_quote: str | None


class ClassificationResult(BaseModel):
    requirements: list[ClassifiedRequirement]


class ClarificationQuestion(BaseModel):
    question: str
    related_requirement_id: str


class BriefDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str
    overview: str
    scope: str
    acceptance_criteria: list[str] = Field(default_factory=list)


class ProjectPlan(BaseModel):
    deliverables: list[str]
    clarification_questions: list[ClarificationQuestion]
    brief: BriefDraft
