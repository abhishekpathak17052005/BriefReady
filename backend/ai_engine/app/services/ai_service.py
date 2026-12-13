import logging

from ai_engine.app.nodes.analysis import (
    generate_clarification_followups as _generate_followups,
    generate_clarification_project_plan as _generate_clarification_plan,
    generate_clarification_technology_suggestions as _generate_technology_suggestions,
    generate_decision_recommendation as _generate_decision_recommendation,
    explain_clarification_term as _explain_clarification_term,
)
from ai_engine.app.nodes.feasibility import (
    assess_project_feasibility as _assess_project_feasibility,
)
from ai_engine.app.nodes.implementation_plan import (
    generate_implementation_plan as _generate_implementation_plan,
)
from ai_engine.app.nodes.project_cost_proposal import (
    generate_project_cost_proposal as _generate_project_cost_proposal,
)
from ai_engine.app.workflows.brief_workflow import (
    build_brief_workflow,
    build_clarification_workflow,
)

logger = logging.getLogger(__name__)


async def generate_project_brief(project_description: str) -> dict:
    """Run the Gemini + BERT workflow and return the shared backend contract."""
    try:
        state = await build_brief_workflow({"project_description": project_description})
    except Exception:
        logger.exception("Brief generation workflow failed")
        raise
    return {
        "original_request": state["project_description"],
        "requirements": [item.model_dump() for item in state["requirements"]],
        "deliverables": state["deliverables"],
        "clarification_questions": state["clarification_questions"],
        "brief": state["brief"],
        # BERT completeness results — present alongside Gemini outputs, never replacing them.
        "completeness_result": (
            state["completeness_result"].model_dump()
            if state.get("completeness_result") is not None
            else None
        ),
        "gap_interpretations": state.get("gap_interpretations", []),
    }


async def analyze_clarification_session(
    project_description: str,
    reference_knowledge: list[dict] | None = None,
) -> dict:
    """Run extraction, classification, BERT analysis, and focused decision discovery."""
    initial_state: dict = {"project_description": project_description}
    if reference_knowledge:
        initial_state["reference_knowledge"] = reference_knowledge
    try:
        state = await build_clarification_workflow(initial_state)
    except Exception:
        logger.exception("Clarification analysis workflow failed")
        raise
    return {
        "project_description": state["project_description"],
        "extracted_requirements": state["extracted_requirements"],
        "requirements": [item.model_dump() for item in state["requirements"]],
        "decisions": state["clarification_decisions"],
    }


async def generate_clarification_followups(context: dict) -> list[dict]:
    """Analyze one submitted answer for new ambiguities without changing status."""
    try:
        return await _generate_followups(context)
    except Exception:
        logger.exception("Clarification follow-up generation failed")
        raise


async def recommend_clarification_decision(context: dict) -> dict:
    """Return an AI-assisted recommendation (advantages, limitations, suggested answer) for a question."""
    try:
        return await _generate_decision_recommendation(context)
    except Exception:
        logger.exception("Clarification decision recommendation failed")
        raise


async def generate_clarification_project_brief(context: dict) -> dict:
    """Generate only narrative brief sections from an existing validated session."""
    try:
        return await _generate_clarification_plan(context)
    except Exception:
        logger.exception("Clarification project brief generation failed")
        raise


async def generate_clarification_technology_suggestions(context: dict) -> dict:
    """Return advisory implementation technology options without changing project scope."""
    try:
        return await _generate_technology_suggestions(context)
    except Exception:
        logger.exception("Clarification technology suggestion generation failed")
        raise


async def explain_clarification_term(context: dict) -> dict:
    """Explain a selected term in the context of a saved clarification session."""
    try:
        return await _explain_clarification_term(context)
    except Exception:
        logger.exception("Clarification term explanation failed")
        raise


async def assess_project_feasibility(context: dict) -> dict:
    """Assess technical, budget, timeline, dependency, and conflict feasibility."""
    try:
        return await _assess_project_feasibility(context)
    except Exception:
        logger.exception("Project feasibility assessment failed")
        raise


async def generate_implementation_plan(context: dict) -> dict:
    """Generate a structured project implementation plan for review."""
    try:
        return await _generate_implementation_plan(context)
    except Exception:
        logger.exception("Implementation plan generation failed")
        raise


async def generate_project_cost_proposal(context: dict) -> dict:
    """Create a freelancer-reviewed proposal from manually supplied work-area prices."""
    try:
        return await _generate_project_cost_proposal(context)
    except Exception:
        logger.exception("Project cost proposal generation failed")
        raise
