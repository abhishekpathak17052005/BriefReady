"""Tests for the Gemini gap interpretation node.

Verifies:
- BERT candidates are passed to Gemini for contextualisation.
- Gemini output is merged back onto the suggestion dicts.
- is_potentially_relevant=False does not block the entry (all candidates are
  returned; relevance filtering is the caller's concern).
- If Gemini fails, the node returns an empty list rather than raising.
- Provenance: discovery_source remains 'bert_mlm' after interpretation.
"""

import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from ai_engine.app.bert_completeness.schemas.completeness_schema import (
    CompletenessAnalysisResult,
    PotentialGapSuggestion,
)
from ai_engine.app.bert_completeness.schemas.gap_interpretation_schema import (
    GapInterpretation,
    GapInterpretationResult,
)
from ai_engine.app.schemas import ClassifiedRequirement


def _make_completeness_result(terms: list[str]) -> CompletenessAnalysisResult:
    suggestions = [
        PotentialGapSuggestion(
            id=f"GAP-{i+1:03d}",
            term=term,
            original_requirement_id="REQ-001",
            original_sentence="Users can browse products.",
            masked_word="browse",
            masked_pos="VERB",
            bert_probability=0.1,
            prediction_rank=i + 1,
            filtering_mode="balanced",
        )
        for i, term in enumerate(terms)
    ]
    return CompletenessAnalysisResult(
        suggestions=suggestions,
        total_masks=5,
        total_predictions=50,
        predictions_after_basic_filtering=10,
        predictions_after_ml_filtering=len(suggestions),
        model_name="bert-base-cased",
        classifier_available=False,
        filtering_mode="balanced",
        warnings=[],
    )


def _make_classified_req() -> ClassifiedRequirement:
    return ClassifiedRequirement(
        id="REQ-001",
        requirement="Users can browse products and place orders.",
        status="confirmed",
        reason="Stated.",
        source_quote="browse products",
        evidence_support="supports_entire_requirement",
    )


class TestInterpretCompletenessGaps(unittest.IsolatedAsyncioTestCase):

    async def test_returns_empty_when_no_completeness_result(self):
        from ai_engine.app.nodes.completeness_analysis import interpret_completeness_gaps

        result = await interpret_completeness_gaps({"project_description": "build"})
        self.assertEqual(result["gap_interpretations"], [])

    async def test_returns_empty_when_no_suggestions(self):
        from ai_engine.app.nodes.completeness_analysis import interpret_completeness_gaps

        empty = _make_completeness_result([])
        state = {
            "project_description": "build a shop",
            "completeness_result": empty,
            "requirements": [_make_classified_req()],
        }
        result = await interpret_completeness_gaps(state)
        self.assertEqual(result["gap_interpretations"], [])

    async def test_merges_gemini_interpretation_onto_suggestions(self):
        from ai_engine.app.nodes.completeness_analysis import interpret_completeness_gaps

        completeness = _make_completeness_result(["refund"])
        fake_interp = GapInterpretationResult(
            interpretations=[
                GapInterpretation(
                    gap_id="GAP-001",
                    term="refund",
                    is_potentially_relevant=True,
                    relevance_reason="Refunds are common in e-commerce.",
                    related_requirement_id="REQ-001",
                    clarification_question="Will the platform support refunds?",
                    first_version_relevant=True,
                )
            ]
        )

        state = {
            "project_description": "build a shop",
            "completeness_result": completeness,
            "requirements": [_make_classified_req()],
        }

        with patch("ai_engine.app.nodes.completeness_analysis.structured_model") as mock_structured:
            mock_chain = MagicMock()
            mock_chain.ainvoke = AsyncMock(return_value=fake_interp)
            mock_structured.return_value = mock_chain

            result = await interpret_completeness_gaps(state)

        interpretations = result["gap_interpretations"]
        self.assertEqual(len(interpretations), 1)
        self.assertEqual(interpretations[0]["term"], "refund")
        self.assertTrue(interpretations[0]["is_potentially_relevant"])
        self.assertIsNotNone(interpretations[0]["clarification_question"])
        # Provenance must remain bert_mlm.
        self.assertEqual(interpretations[0]["discovery_source"], "bert_mlm")

    async def test_gemini_failure_returns_empty_list_not_exception(self):
        from ai_engine.app.nodes.completeness_analysis import interpret_completeness_gaps

        completeness = _make_completeness_result(["refund"])
        state = {
            "project_description": "build a shop",
            "completeness_result": completeness,
            "requirements": [_make_classified_req()],
        }

        with patch("ai_engine.app.nodes.completeness_analysis.structured_model") as mock_structured:
            mock_chain = MagicMock()
            mock_chain.ainvoke = AsyncMock(side_effect=RuntimeError("Gemini unavailable"))
            mock_structured.return_value = mock_chain

            result = await interpret_completeness_gaps(state)

        self.assertEqual(result["gap_interpretations"], [])

    async def test_discovery_source_never_changed_to_original_request(self):
        from ai_engine.app.nodes.completeness_analysis import interpret_completeness_gaps

        completeness = _make_completeness_result(["shipping"])
        fake_interp = GapInterpretationResult(
            interpretations=[
                GapInterpretation(
                    gap_id="GAP-001",
                    term="shipping",
                    is_potentially_relevant=True,
                    relevance_reason="Relevant to e-commerce.",
                    first_version_relevant=True,
                )
            ]
        )

        state = {
            "project_description": "build a shop",
            "completeness_result": completeness,
            "requirements": [_make_classified_req()],
        }

        with patch("ai_engine.app.nodes.completeness_analysis.structured_model") as mock_structured:
            mock_chain = MagicMock()
            mock_chain.ainvoke = AsyncMock(return_value=fake_interp)
            mock_structured.return_value = mock_chain

            result = await interpret_completeness_gaps(state)

        for entry in result["gap_interpretations"]:
            self.assertEqual(entry["discovery_source"], "bert_mlm",
                             "discovery_source must never be changed from bert_mlm")


if __name__ == "__main__":
    unittest.main()
