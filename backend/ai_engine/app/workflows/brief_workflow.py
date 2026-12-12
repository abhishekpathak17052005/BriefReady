"""Brief generation and clarification workflows.

Parallelism strategy
--------------------
Both workflows run three sequential Gemini stages that must be ordered
(extract → classify, then everything that needs classified requirements).
Within the third tier, independent tasks run concurrently with asyncio.gather:

  Brief workflow:
    tier 1: validate_input
    tier 2: extract_requirements
    tier 3: classify_requirements
    tier 4: run_completeness_analysis ║ generate_clarifications_and_deliverables  (parallel)
    tier 5: interpret_completeness_gaps
    tier 6: validate_output

  Clarification workflow:
    tier 1: validate_input
    tier 2: extract_requirements
    tier 3: classify_requirements
    tier 4: run_completeness_analysis ║ identify_unresolved_decisions  (parallel)

BERT nodes (run_completeness_analysis, interpret_completeness_gaps) are
disabled by default and return instantly with an empty result, so there is
no performance cost when BERT is off.
"""

import asyncio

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
    """Run brief-generation stages, parallelising where safe to do so."""
    state = dict(initial_state)

    # Tier 1 — input validation (fast, no I/O)
    async with trace_stage("validate_input"):
        state.update(await validate_input(state))

    # Tier 2 — extraction (one Gemini call)
    async with trace_stage("extract_requirements"):
        state.update(await extract_requirements(state))

    # Tier 3 — classification (one Gemini call, needs extraction output)
    async with trace_stage("classify_requirements"):
        state.update(await classify_requirements(state))

    # Tier 4 — BERT completeness analysis and clarification/deliverables generation
    # run in parallel. Both only need the classified requirements from tier 3.
    async with trace_stage("tier4_parallel"):
        bert_task = asyncio.create_task(run_completeness_analysis(state))
        clarif_task = asyncio.create_task(generate_clarifications_and_deliverables(state))
        bert_result, clarif_result = await asyncio.gather(bert_task, clarif_task)
        state.update(bert_result)
        state.update(clarif_result)

    # Tier 5 — Gemini interprets BERT gap candidates (needs completeness_result)
    async with trace_stage("interpret_completeness_gaps"):
        state.update(await interpret_completeness_gaps(state))

    # Tier 6 — output validation (fast, no I/O)
    async with trace_stage("validate_output"):
        state.update(await validate_output(state))

    return state


async def build_clarification_workflow(initial_state: BriefState) -> BriefState:
    """Run clarification-session stages, parallelising where safe to do so."""
    state = dict(initial_state)

    # Tier 1 — input validation
    async with trace_stage("validate_input"):
        state.update(await validate_input(state))

    # Tier 2 — extraction (one Gemini call)
    async with trace_stage("extract_requirements"):
        state.update(await extract_requirements(state))

    # Tier 3 — classification (one Gemini call, needs extraction output)
    async with trace_stage("classify_requirements"):
        state.update(await classify_requirements(state))

    # Tier 4 — BERT completeness analysis and unresolved-decision identification
    # run in parallel. Both only need the classified requirements from tier 3.
    async with trace_stage("tier4_parallel"):
        bert_task = asyncio.create_task(run_completeness_analysis(state))
        decisions_task = asyncio.create_task(identify_unresolved_decisions(state))
        bert_result, decisions_result = await asyncio.gather(bert_task, decisions_task)
        state.update(bert_result)
        state.update(decisions_result)

    return state
