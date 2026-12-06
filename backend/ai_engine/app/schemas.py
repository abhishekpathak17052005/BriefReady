from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

EvidenceSupport = Literal[
    "supports_entire_requirement",
    "unrelated",
    "unsupported_addition",
    "meaning_changed",
    "partial_support",
    "too_vague",
]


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
    evidence_support: EvidenceSupport | None = Field(
        description=(
            "Whether the source quote supports the entire requirement; null only for missing requirements "
            "or unclear requirements without a quote"
        )
    )

    @model_validator(mode="after")
    def validate_evidence_support(self):
        if self.status == "missing":
            if self.source_quote is not None or self.evidence_support is not None:
                raise ValueError("Missing requirements must have null source_quote and evidence_support")
        elif self.status == "confirmed" and self.evidence_support is None:
            raise ValueError("Confirmed requirements require an evidence_support assessment")
        elif self.status == "unclear" and self.source_quote is not None and self.evidence_support is None:
            raise ValueError("Unclear requirements with a source quote require an evidence_support assessment")
        return self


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


class ClarificationProjectPlan(BaseModel):
    """Narrative sections generated from already validated session facts."""

    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    overview: str = Field(min_length=1, max_length=3000)
    scope: str = Field(min_length=1, max_length=8000)
    deliverables: list[str] = Field(default_factory=list, max_length=30)
    acceptance_criteria: list[str] = Field(default_factory=list, max_length=40)
    out_of_scope: list[str] = Field(default_factory=list, max_length=30)


class ClarificationDecisionDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: str = Field(min_length=3, max_length=240)
    reason: str = Field(min_length=3, max_length=500)
    question: str = Field(min_length=5, max_length=500)
    why_needed: str = Field(min_length=3, max_length=500)
    suggested_options: list[str] = Field(min_length=1, max_length=8)
    required: bool
    related_requirement_id: str | None = None


class ClarificationDecisionResult(BaseModel):
    decisions: list[ClarificationDecisionDraft] = Field(max_length=12)
