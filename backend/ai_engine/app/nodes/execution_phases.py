"""AI-driven serial execution phase planner grounded in confirmed project requirements."""

import json
import logging
from typing import Any

from pydantic import BaseModel, Field

from ai_engine.app.llm.gemini import structured_model

logger = logging.getLogger(__name__)


class GeneratedExecutionPhaseDraft(BaseModel):
    """Single AI-generated delivery phase in strict serial sequence."""

    order: int = Field(ge=1, le=10)
    title: str = Field(min_length=3, max_length=140)
    description: str = Field(min_length=10, max_length=600)
    deliverables: list[str] = Field(min_length=1, max_length=6)
    estimated_duration: str = Field(min_length=2, max_length=80)


class GeneratedExecutionPlanDraft(BaseModel):
    """Structured serial execution phases output returned by Gemini."""

    phases: list[GeneratedExecutionPhaseDraft] = Field(min_length=5, max_length=10)


def _append_scope_items(
    target: list[str],
    values: Any,
    *,
    item_key: str | None = None,
) -> None:
    if isinstance(values, str):
        values = [values]
    if not isinstance(values, list):
        return

    for value in values:
        if isinstance(value, dict):
            if value.get("status") and value["status"] != "confirmed":
                continue
            value = value.get(item_key) if item_key else None
        if isinstance(value, str) and value.strip():
            item = value.strip()
            if item.casefold() not in {existing.casefold() for existing in target}:
                target.append(item)


def _deterministic_fallback_phases(context: dict[str, Any]) -> list[dict[str, Any]]:
    """Build fallback phases directly from the project's specified scope."""
    project_brief = context.get("project_brief")
    project_brief = project_brief if isinstance(project_brief, dict) else {}
    scope_items: list[str] = []

    _append_scope_items(scope_items, project_brief.get("requirements"), item_key="requirement")
    _append_scope_items(scope_items, context.get("confirmed_requirements"), item_key="requirement")
    _append_scope_items(scope_items, context.get("deliverables"))
    for key in (
        "objectives",
        "features_and_modules",
        "technical_requirements",
        "non_functional_requirements",
        "deliverables",
        "acceptance_criteria",
    ):
        _append_scope_items(scope_items, project_brief.get(key))

    if not scope_items:
        _append_scope_items(
            scope_items,
            project_brief.get("scope")
            or project_brief.get("overview")
            or context.get("original_request")
            or context.get("project_title"),
        )

    if not scope_items:
        return []

    project_name = str(
        project_brief.get("title")
        or context.get("project_title")
        or "the project"
    ).strip()
    target_phases = min(10, max(5, len(scope_items)))

    # If the brief has 5+ distinct scope items, distribute them directly across 5..10 phases.
    if len(scope_items) >= 5:
        items_per_phase = (len(scope_items) + target_phases - 1) // target_phases
        phases = []
        for start in range(0, len(scope_items), items_per_phase):
            order = len(phases) + 1
            items = scope_items[start : start + items_per_phase]
            title_scope = items[0]
            if len(title_scope) > 110:
                title_scope = f"{title_scope[:107].rstrip()}..."
            phases.append(
                {
                    "order": order,
                    "title": f"Phase {order}: {title_scope}",
                    "description": (
                        "Implement and verify the project-specific scope listed in this phase "
                        "against the brief's acceptance criteria."
                    ),
                    "deliverables": items,
                    "estimated_duration": "Needs project-specific estimate",
                }
            )
        return phases

    # When concise briefs list 1-4 confirmed items, expand into 5 concrete serial phases
    # grounded strictly in the supplied brief without inventing out-of-scope work.
    phases: list[dict[str, Any]] = [
        {
            "order": 1,
            "title": f"Phase 1: {project_name} Architecture & Visual Setup",
            "description": (
                f"Align technical structure, layout foundations, and confirmed preferences for {project_name}."
            ),
            "deliverables": [f"Scoped delivery blueprint for {scope_items[0]}"],
            "estimated_duration": "Needs project-specific estimate",
        }
    ]
    for item in scope_items:
        if len(phases) >= 4 and len(scope_items) > 2:
            break
        order = len(phases) + 1
        title_scope = f"{item[:107].rstrip()}..." if len(item) > 110 else item
        phases.append(
            {
                "order": order,
                "title": f"Phase {order}: {title_scope}",
                "description": (
                    f"Implement and test {item} directly according to the confirmed project brief."
                ),
                "deliverables": [item],
                "estimated_duration": "Needs project-specific estimate",
            }
        )
    while len(phases) < 4:
        order = len(phases) + 1
        focus_item = scope_items[(order - 2) % len(scope_items)]
        phases.append(
            {
                "order": order,
                "title": f"Phase {order}: Refinement & Edge-Case Handling for {focus_item[:75]}",
                "description": (
                    f"Complete validation, responsive polish, and error handling for {focus_item}."
                ),
                "deliverables": [f"Validated edge-case flows for {focus_item}"],
                "estimated_duration": "Needs project-specific estimate",
            }
        )
    final_order = len(phases) + 1
    phases.append(
        {
            "order": final_order,
            "title": f"Phase {final_order}: Final Verification & Acceptance Handoff",
            "description": (
                f"Verify all confirmed deliverables for {project_name} against the brief's acceptance criteria."
            ),
            "deliverables": scope_items[:4],
            "estimated_duration": "Needs project-specific estimate",
        }
    )
    return phases


async def generate_execution_phases(context: dict[str, Any]) -> dict[str, Any]:
    """Generate an ordered 5-10 phase project-specific plan, with a scope-derived fallback."""
    fallback = _deterministic_fallback_phases(context)
    try:
        model = structured_model(GeneratedExecutionPlanDraft)
        prompt = (
            "You are a software delivery planner. Create a strictly sequential execution plan "
            "from the project's brief and confirmed requirements.\n"
            "Rules:\n"
            "- Generate BETWEEN 5 AND 10 consecutive serial phases (minimum 5 phases, maximum 10 phases).\n"
            "- Derive every phase title, description, and deliverable strictly from the supplied project brief, "
            "confirmed requirements, or answered client decisions (including theme, typography, 3D/animation if requested).\n"
            "- Break large features across clear sequential milestones (e.g., design/setup, core user flows, "
            "supporting workflows/integrations present in scope, validation/testing, and final acceptance verification) "
            "while keeping 5 to 10 total phases.\n"
            "- Respect the brief's out-of-scope items and never invent unrequested payments, security, or AI systems.\n"
            "- Estimate each duration from the described scope; if there is not enough information, "
            "write 'Needs project-specific estimate' rather than inventing a precise duration.\n"
            "- Keep phases concrete, non-duplicative, and numbered consecutively from 1.\n\n"
            f"PROJECT CONTEXT:\n{json.dumps(context, ensure_ascii=False, default=str)}"
        )
        draft = await model.ainvoke(prompt)
        ordered = sorted(draft.phases, key=lambda item: item.order)
        normalized = [
            {
                "order": index + 1,
                "title": item.title.strip(),
                "description": item.description.strip(),
                "deliverables": [d.strip() for d in item.deliverables if d.strip()],
                "estimated_duration": item.estimated_duration.strip(),
            }
            for index, item in enumerate(ordered)
        ]
        if 5 <= len(normalized) <= 10:
            return {"phases": normalized, "generation_source": "gemini_ai"}
    except Exception as exc:
        logger.warning(
            "AI execution phase generation fell back to deterministic serial plan: %s",
            type(exc).__name__,
        )

    return {"phases": fallback, "generation_source": "deterministic_fallback"}
