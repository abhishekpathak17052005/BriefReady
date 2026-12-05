import importlib
import inspect
from typing import Any

from app.core.config import get_settings


async def validate_requirements(project_description: str, requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Use Aditya's validator when configured, then enforce exact quote presence.

    The partner validator accepts (source_text, requirements) and returns the
    requirement list with its evidence fields. The exact substring check is a
    backend integrity guard described in the PRD.
    """
    settings = get_settings()
    try:
        module = importlib.import_module(settings.evidence_module)
        function = getattr(module, settings.evidence_function)
    except (ImportError, AttributeError):
        validated = [dict(item) for item in requirements]
    else:
        validated = function(project_description, requirements)
        if inspect.isawaitable(validated):
            validated = await validated
        if not isinstance(validated, list) or len(validated) != len(requirements):
            raise ValueError("Evidence validator must return one requirement per input requirement")

    for item in validated:
        quote = item.get("source_quote")
        valid = isinstance(quote, str) and bool(quote) and quote in project_description
        evidence = item.get("evidence")
        evidence = dict(evidence) if isinstance(evidence, dict) else {}
        evidence.update({"verified": valid, "method": "exact_substring"})
        item["evidence"] = evidence
        if not valid:
            item["source_quote"] = None
    return validated
