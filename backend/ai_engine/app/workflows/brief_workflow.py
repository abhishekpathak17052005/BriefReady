from ai_engine.app.nodes.analysis import (
    classify_requirements,
    extract_requirements,
    generate_clarifications_and_deliverables,
    identify_unresolved_decisions,
    validate_input,
    validate_output,
)
from ai_engine.app.nodes.completeness_analysis import (
    interpret_completeness_gaps,
    run_completeness_analysis,
)
from ai_engine.app.workflows.state import BriefState
from app.core.stage_timing import trace_stage


async def build_brief_workflow(initial_state: BriefState) -> BriefState:
    """Run the brief-generation stages in order, merging each state update.

    Extended flow (Phase 4 — BERT integration):
        validate_input
            → extract_requirements (Gemini)
            → classify_requirements (Gemini)
            → run_completeness_analysis (BERT MLM)
            → interpret_completeness_gaps (Gemini contextualisation)
            → generate_clarifications_and_deliverables (Gemini)
            → validate_output

    BERT stages fail gracefully: if disabled or unavailable, they return an
    empty result and the remaining nodes run unchanged.
    """
    state = dict(initial_state)
    for node in (
        validate_input,
        extract_requirements,
        classify_requirements,
        run_completeness_analysis,
        interpret_completeness_gaps,
        generate_clarifications_and_deliverables,
        validate_output,
    ):
        async with trace_stage(node.__name__):
            state.update(await node(state))
    return state


async def build_clarification_workflow(initial_state: BriefState) -> BriefState:
    """Extract and classify source requirements, then propose separate open decisions.

    Extended flow (Phase 4 — BERT integration):
        validate_input
            → extract_requirements (Gemini)
            → classify_requirements (Gemini)
            → run_completeness_analysis (BERT MLM)
            → identify_unresolved_decisions (Gemini)

    BERT stages fail gracefully.
    """
    state = dict(initial_state)
    for node in (
        validate_input,
        extract_requirements,
        classify_requirements,
        run_completeness_analysis,
        interpret_completeness_gaps,
        identify_unresolved_decisions,
    ):
        async with trace_stage(node.__name__):
            state.update(await node(state))
    return state
