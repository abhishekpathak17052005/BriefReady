"""Workflow nodes for BERT completeness analysis and Gemini interpretation.

Two nodes are provided:

run_completeness_analysis
    Calls the BERT completeness service.  CPU-bound inference runs in a thread
    pool so the event loop is not blocked.  Failures set a warning and an empty
    result — they never abort the brief-generation workflow.

interpret_completeness_gaps
    Calls Gemini to contextualise relevant BERT candidates.  It assesses whether
    each term represents a meaningful potential omission for the specific project
    and proposes a focused clarification question when appropriate.

Important provenance rules
--------------------------
- BERT candidates carry discovery_source = "bert_mlm".
- Gemini interpretations are assessments, not confirmations.
- No BERT prediction is ever promoted to a confirmed requirement automatically.
- Gemini must not fabricate source quotes for BERT-originated items.
- is_potentially_relevant=True means "worth asking about", not "confirmed scope".
"""

from __future__ import annotations

import json
import logging

from ai_engine.app.bert_completeness.schemas.completeness_schema import (
    CompletenessAnalysisResult,
    PotentialGapSuggestion,
)
from ai_engine.app.bert_completeness.schemas.gap_interpretation_schema import (
    GapInterpretation,
    GapInterpretationResult,
)
from ai_engine.app.llm.gemini import structured_model
from ai_engine.app.workflows.state import BriefState

logger = logging.getLogger(__name__)

# Maximum number of BERT candidates passed to Gemini in a single batch.
# Keeps the prompt size manageable.
_MAX_GEMINI_CANDIDATES = 20


async def run_completeness_analysis(state: BriefState) -> dict:
    """Stage node: run the BERT completeness module on classified requirements.

    Input state keys: project_description, requirements (list[ClassifiedRequirement])
    Output state key: completeness_result (CompletenessAnalysisResult)
    """
    from ai_engine.app.bert_completeness.services.completeness_service import (
        analyze_requirement_completeness,
    )

    requirements = state.get("requirements", [])
    if not requirements:
        return {
            "completeness_result": CompletenessAnalysisResult(
                suggestions=[],
                total_masks=0,
                total_predictions=0,
                predictions_after_basic_filtering=0,
                predictions_after_ml_filtering=0,
                model_name="bert-base-cased",
                classifier_available=False,
                filtering_mode="balanced",
                warnings=["No requirements available for completeness analysis."],
            )
        }

    req_dicts = [
        r.model_dump() if hasattr(r, "model_dump") else r
        for r in requirements
    ]

    result = await analyze_requirement_completeness(
        project_description=state.get("project_description", ""),
        requirements=req_dicts,
    )

    if result.warnings:
        for w in result.warnings:
            logger.info("BERT completeness: %s", w)

    return {"completeness_result": result}


async def interpret_completeness_gaps(state: BriefState) -> dict:
    """Stage node: use Gemini to contextualise BERT gap candidates.

    Input state keys: project_description, requirements, completeness_result
    Output state key: gap_interpretations (list[dict])

    Skips gracefully when:
    - No completeness_result is in state.
    - BERT analysis produced no suggestions.
    - Gemini is unavailable (logs a warning, returns empty list).
    """
    completeness_result: CompletenessAnalysisResult | None = state.get("completeness_result")
    if completeness_result is None or not completeness_result.suggestions:
        return {"gap_interpretations": []}

    suggestions = completeness_result.suggestions[:_MAX_GEMINI_CANDIDATES]
    project_description = state.get("project_description", "")
    requirements = state.get("requirements", [])
    req_dicts = [
        r.model_dump(exclude={"evidence_support"}) if hasattr(r, "model_dump") else r
        for r in requirements
    ]

    # Build a compact representation of candidates for the prompt.
    candidates_for_prompt = [
        {
            "gap_id": s.id,
            "term": s.term,
            "masked_word": s.masked_word,
            "original_sentence": s.original_sentence,
            "original_requirement_id": s.original_requirement_id,
        }
        for s in suggestions
    ]

    prompt = """You are reviewing candidate terms proposed by a BERT Masked Language Model
analysis of the client's requirements.  Each term was predicted as a contextually
plausible alternative for a noun or verb in an existing requirement sentence.

Your task is to assess whether each term represents a potentially overlooked
project concept that the client may not have explicitly mentioned.

CRITICAL RULES:
- Treat these terms as suggestions to investigate, not as confirmed requirements.
- Do not add, remove, or rewrite any existing requirements.
- Do not fabricate source quotes.  You have no source quote for BERT-predicted terms.
- Do not mark any BERT suggestion as confirmed, explicitly requested, or evidence-backed.
- A "clarification_question" is appropriate only when is_potentially_relevant=true
  and asking would genuinely help define scope.
- Keep questions concise and non-technical.
- Return exactly one interpretation per candidate, in the same order as the input list.
- If the original request already clearly addresses a candidate term, mark
  is_potentially_relevant=false.

Original client request (JSON): {request}

Existing classified requirements (JSON): {requirements}

BERT candidate terms (JSON): {candidates}

For each candidate, return:
- gap_id: the same id from the input
- term: the candidate term
- is_potentially_relevant: true or false
- relevance_reason: 1-3 sentences
- related_requirement_id: an existing requirement ID, or null
- clarification_question: a focused question, or null
- first_version_relevant: true or false""".format(
        request=json.dumps(project_description, ensure_ascii=False),
        requirements=json.dumps(req_dicts, ensure_ascii=False),
        candidates=json.dumps(candidates_for_prompt, ensure_ascii=False),
    )

    try:
        result = await structured_model(GapInterpretationResult).ainvoke(prompt)
    except Exception as exc:
        logger.warning("Gemini gap interpretation failed: %s", exc)
        return {"gap_interpretations": []}

    # Validate order and IDs match.
    expected_ids = [s.id for s in suggestions]
    actual_ids = [i.gap_id for i in result.interpretations]
    if actual_ids != expected_ids:
        logger.warning(
            "Gemini returned gap interpretations in a different order or with "
            "different IDs; matching by gap_id."
        )

    interpretations_by_id: dict[str, GapInterpretation] = {
        i.gap_id: i for i in result.interpretations
    }

    # Merge interpretation back onto suggestions.
    merged: list[dict] = []
    for suggestion in suggestions:
        interp = interpretations_by_id.get(suggestion.id)
        entry = suggestion.model_dump()
        if interp is not None:
            entry.update(
                {
                    "is_potentially_relevant": interp.is_potentially_relevant,
                    "relevance_reason": interp.relevance_reason,
                    "clarification_question": interp.clarification_question,
                    "first_version_relevant": interp.first_version_relevant,
                }
            )
        merged.append(entry)

    return {"gap_interpretations": merged}
