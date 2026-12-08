from typing import TYPE_CHECKING, TypedDict

from ai_engine.app.schemas import ClassifiedRequirement

if TYPE_CHECKING:
    from ai_engine.app.bert_completeness.schemas.completeness_schema import (
        CompletenessAnalysisResult,
    )


class BriefState(TypedDict, total=False):
    project_description: str
    extracted_requirements: list[dict]
    requirements: list[ClassifiedRequirement]
    deliverables: list[str]
    clarification_questions: list[dict]
    brief: dict
    clarification_decisions: list[dict]

    # BERT completeness analysis results (Phase 4 integration)
    completeness_result: "CompletenessAnalysisResult"
    gap_interpretations: list[dict]
    reference_knowledge: list[dict]
