import logging

from ai_engine.app.workflows.brief_workflow import build_brief_workflow

logger = logging.getLogger(__name__)


async def generate_project_brief(project_description: str) -> dict:
    """Run the Gemini/LangGraph workflow and return the shared backend contract."""
    try:
        state = await build_brief_workflow().ainvoke({"project_description": project_description})
    except Exception:
        logger.exception("Brief generation workflow failed")
        raise
    return {
        "original_request": state["project_description"],
        "requirements": [item.model_dump() for item in state["requirements"]],
        "deliverables": state["deliverables"],
        "clarification_questions": state["clarification_questions"],
        "brief": state["brief"],
    }
