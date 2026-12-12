import importlib
import inspect
from typing import Any

from app.core.config import get_settings


class IntegrationUnavailable(RuntimeError):
    pass


async def generate_brief(project_description: str) -> Any:
    """Load the team's AI callable without embedding a second AI pipeline here.

    The configured function must accept the source description as its first
    positional argument and return a dict or Pydantic model matching GeneratedBrief.
    """
    settings = get_settings()
    try:
        module = importlib.import_module(settings.ai_module)
        function = getattr(module, settings.ai_function)
    except (ImportError, AttributeError) as exc:
        print(
            f"AI LOADER DEBUG: {type(exc).__name__}: {exc!r}",
            flush=True,
        )
        raise IntegrationUnavailable(
            f"AI integration is not configured: expected {settings.ai_module}.{settings.ai_function}"
        ) from exc

    result = function(project_description)
    if inspect.isawaitable(result):
        result = await result
    return result


async def _invoke_configured_ai(function_name: str, *args: Any) -> Any:
    settings = get_settings()
    try:
        module = importlib.import_module(settings.ai_module)
        function = getattr(module, function_name)
    except (ImportError, AttributeError) as exc:
        raise IntegrationUnavailable(
            f"AI integration is not configured: expected {settings.ai_module}.{function_name}"
        ) from exc

    result = function(*args)
    if inspect.isawaitable(result):
        result = await result
    return result


async def analyze_clarification_session(
    project_description: str,
    reference_knowledge: list[dict[str, Any]] | None = None,
) -> Any:
    settings = get_settings()
    if reference_knowledge:
        return await _invoke_configured_ai(
            settings.clarification_ai_function,
            project_description,
            reference_knowledge,
        )
    return await _invoke_configured_ai(
        settings.clarification_ai_function,
        project_description,
    )


async def generate_clarification_followups(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.clarification_followup_ai_function,
        context,
    )


async def recommend_clarification_decision(context: dict) -> Any:
    return await _invoke_configured_ai(
        "ai_engine.app.services.ai_service:recommend_clarification_decision",
        context,
    )


async def generate_clarification_project_brief(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.clarification_brief_ai_function,
        context,
    )


async def generate_clarification_technology_suggestions(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.clarification_technology_suggestions_ai_function,
        context,
    )


async def explain_clarification_term(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.clarification_explanation_ai_function,
        context,
    )


async def assess_project_feasibility(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.feasibility_ai_function,
        context,
    )


async def generate_implementation_plan(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.implementation_plan_ai_function,
        context,
    )


async def generate_project_cost_proposal(context: dict) -> Any:
    settings = get_settings()
    return await _invoke_configured_ai(
        settings.cost_proposal_ai_function,
        context,
    )
