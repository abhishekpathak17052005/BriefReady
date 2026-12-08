"""Pydantic schemas for BERT completeness analysis results.

Design notes
------------
- PotentialGapSuggestion represents one BERT candidate term together with its
  full provenance.  It is always a suggestion until a human confirms relevance.
- discovery_source = "bert_mlm" distinguishes BERT-originated items from
  evidence derived from the original client request ("original_request") or
  from client answers ("client_answer").
- Status field uses GapStatus enum: proposed / accepted / rejected / deferred.
- CompletenessAnalysisResult carries both the suggestions and diagnostic
  counters so callers can accurately report what happened at each stage.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class GapStatus(str, Enum):
    proposed = "proposed"
    accepted = "accepted"
    rejected = "rejected"
    deferred = "deferred"


class PotentialGapSuggestion(BaseModel):
    """One BERT-predicted term that may indicate a missing project concept."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(description="Stable identifier, e.g. GAP-001")

    term: str = Field(description="The BERT-predicted token")

    original_requirement_id: str = Field(
        description="ID of the requirement whose sentence was masked"
    )

    original_sentence: str = Field(
        description="The unchanged sentence from which the mask was produced"
    )

    masked_word: str = Field(
        description="The noun/verb that was replaced by [MASK]"
    )

    masked_pos: str = Field(description="Coarse POS tag of the masked word")

    bert_probability: float = Field(
        description="BERT softmax probability for this prediction"
    )

    prediction_rank: int = Field(
        description="1-indexed rank among top-k predictions for this mask position"
    )

    relevance_probability: float | None = Field(
        default=None,
        description=(
            "Probability score from the supervised relevance classifier. "
            "Null when no trained classifier is available."
        ),
    )

    filtering_mode: str = Field(
        description="Filtering mode active when this suggestion was produced"
    )

    status: GapStatus = Field(
        default=GapStatus.proposed,
        description="Human review status of this suggestion",
    )

    # Provenance label — MUST remain 'bert_mlm' for all items in this schema.
    # Never set to 'original_request' or 'client_answer'.
    discovery_source: Literal["bert_mlm"] = "bert_mlm"


class CompletenessAnalysisResult(BaseModel):
    """Full result from the BERT completeness analysis stage."""

    model_config = ConfigDict(extra="forbid")

    suggestions: list[PotentialGapSuggestion] = Field(default_factory=list)

    total_masks: int = Field(description="Number of [MASK] positions generated")

    total_predictions: int = Field(
        description="Total raw BERT predictions before any filtering"
    )

    predictions_after_basic_filtering: int = Field(
        description="Predictions surviving noise / stopword / duplicate filters"
    )

    predictions_after_ml_filtering: int = Field(
        description=(
            "Predictions surviving the supervised relevance classifier. "
            "Equals predictions_after_basic_filtering when no classifier is available."
        )
    )

    model_name: str = Field(description="BERT checkpoint name used for inference")

    classifier_available: bool = Field(
        description="Whether a trained relevance classifier was applied"
    )

    filtering_mode: str = Field(
        description="Filtering mode: strict | balanced | lenient"
    )

    warnings: list[str] = Field(
        default_factory=list,
        description="Diagnostic messages about degraded analysis (unavailable components, etc.)",
    )
