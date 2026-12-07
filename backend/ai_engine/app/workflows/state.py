from typing import TypedDict

from ai_engine.app.schemas import ClassifiedRequirement


class BriefState(TypedDict, total=False):
    project_description: str
    extracted_requirements: list[dict]
    requirements: list[ClassifiedRequirement]
    deliverables: list[str]
    clarification_questions: list[dict]
    brief: dict
    clarification_decisions: list[dict]
    reference_knowledge: list[dict]
