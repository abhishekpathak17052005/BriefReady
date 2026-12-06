from ai_engine.app.nodes.analysis import (
    classify_requirements,
    extract_requirements,
    generate_clarifications_and_deliverables,
    identify_unresolved_decisions,
    validate_input,
    validate_output,
)
from ai_engine.app.workflows.state import BriefState


async def build_brief_workflow(initial_state: BriefState) -> BriefState:
    """Run the brief-generation stages in order, merging each state update."""
    state = dict(initial_state)
    for node in (
        validate_input,
        extract_requirements,
        classify_requirements,
        generate_clarifications_and_deliverables,
        validate_output,
    ):
        state.update(await node(state))
    return state


async def build_clarification_workflow(initial_state: BriefState) -> BriefState:
    """Extract and classify source requirements, then propose separate open decisions."""
    state = dict(initial_state)
    for node in (
        validate_input,
        extract_requirements,
        classify_requirements,
        identify_unresolved_decisions,
    ):
        state.update(await node(state))
    return state
