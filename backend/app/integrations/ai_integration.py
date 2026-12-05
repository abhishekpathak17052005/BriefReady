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
        raise IntegrationUnavailable(
            f"AI integration is not configured: expected {settings.ai_module}.{settings.ai_function}"
        ) from exc
    result = function(project_description)
    if inspect.isawaitable(result):
        result = await result
    return result
