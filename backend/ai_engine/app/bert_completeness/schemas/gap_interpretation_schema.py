"""Pydantic schema for Gemini's interpretation of BERT gap candidates."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class GapInterpretation(BaseModel):
    """Gemini's contextual assessment of one BERT candidate term."""

    model_config = ConfigDict(extra="forbid")

    gap_id: str = Field(description="The PotentialGapSuggestion.id being interpreted")

    term: str = Field(description="The candidate term")

    is_potentially_relevant: bool = Field(
        description=(
            "True when this term plausibly represents a missing concept for this project. "
            "False when it is likely a prediction artefact with no project relevance."
        )
    )

    relevance_reason: str = Field(
        description="One to three sentences explaining why this term may or may not be relevant",
        min_length=5,
        max_length=800,
    )

    related_requirement_id: str | None = Field(
        default=None,
        description="ID of the existing requirement this gap relates to, if any",
    )

    clarification_question: str | None = Field(
        default=None,
        description=(
            "A focused question to ask the client when is_potentially_relevant is True. "
            "Null when the term is not relevant."
        ),
        max_length=500,
    )

    first_version_relevant: bool = Field(
        default=False,
        description="True when this gap is likely important for the first version",
    )


class GapInterpretationResult(BaseModel):
    """Gemini's interpretations for a batch of gap candidates."""

    model_config = ConfigDict(extra="forbid")

    interpretations: list[GapInterpretation] = Field(
        description="One interpretation per submitted candidate, in the same order"
    )
