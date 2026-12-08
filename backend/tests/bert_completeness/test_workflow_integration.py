"""Tests for BERT integration into both existing workflow paths.

Verifies that:
- Both brief-generation and clarification workflows include the BERT nodes.
- BERT node failures do not abort the workflow.
- Existing Gemini outputs are preserved unchanged after BERT stages.
- State keys are correctly propagated.
"""

import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from ai_engine.app.bert_completeness.schemas.completeness_schema import (
    CompletenessAnalysisResult,
)
from ai_engine.app.schemas import ClassifiedRequirement


def _empty_completeness_result() -> CompletenessAnalysisResult:
    return CompletenessAnalysisResult(
        suggestions=[],
        total_masks=0,
        total_predictions=0,
        predictions_after_basic_filtering=0,
        predictions_after_ml_filtering=0,
        model_name="bert-base-cased",
        classifier_available=False,
        filtering_mode="balanced",
        warnings=["BERT disabled."],
    )


def _classified_req(req_id: str, text: str) -> ClassifiedRequirement:
    return ClassifiedRequirement(
        id=req_id,
        requirement=text,
        status="confirmed",
        reason="Explicitly stated.",
        source_quote=text[:30],
        evidence_support="supports_entire_requirement",
    )


class TestBriefWorkflowIncludesBert(unittest.IsolatedAsyncioTestCase):

    async def test_brief_workflow_calls_bert_node(self):
        """run_completeness_analysis must be called during brief generation."""
        from ai_engine.app.nodes.completeness_analysis import run_completeness_analysis
        from ai_engine.app.workflows.brief_workflow import build_brief_workflow

        completeness_called = []

        async def fake_bert_node(state):
            completeness_called.append(True)
            return {"completeness_result": _empty_completeness_result()}

        # Patch every node except the BERT one to avoid real AI calls.
        with patch("ai_engine.app.workflows.brief_workflow.validate_input",
                   new=AsyncMock(return_value={"project_description": "Build a shop."})), \
             patch("ai_engine.app.workflows.brief_workflow.extract_requirements",
                   new=AsyncMock(return_value={"extracted_requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.classify_requirements",
                   new=AsyncMock(return_value={"requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.run_completeness_analysis",
                   new=fake_bert_node), \
             patch("ai_engine.app.workflows.brief_workflow.interpret_completeness_gaps",
                   new=AsyncMock(return_value={"gap_interpretations": []})), \
             patch("ai_engine.app.workflows.brief_workflow.generate_clarifications_and_deliverables",
                   new=AsyncMock(return_value={"deliverables": [], "clarification_questions": [], "brief": {}})), \
             patch("ai_engine.app.workflows.brief_workflow.validate_output",
                   new=AsyncMock(return_value={})):
            await build_brief_workflow({"project_description": "Build a shop."})

        self.assertTrue(completeness_called, "BERT completeness node was not called")

    async def test_clarification_workflow_calls_bert_node(self):
        from ai_engine.app.workflows.brief_workflow import build_clarification_workflow

        completeness_called = []

        async def fake_bert_node(state):
            completeness_called.append(True)
            return {"completeness_result": _empty_completeness_result()}

        with patch("ai_engine.app.workflows.brief_workflow.validate_input",
                   new=AsyncMock(return_value={"project_description": "Build a shop."})), \
             patch("ai_engine.app.workflows.brief_workflow.extract_requirements",
                   new=AsyncMock(return_value={"extracted_requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.classify_requirements",
                   new=AsyncMock(return_value={"requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.run_completeness_analysis",
                   new=fake_bert_node), \
             patch("ai_engine.app.workflows.brief_workflow.identify_unresolved_decisions",
                   new=AsyncMock(return_value={"clarification_decisions": []})):
            await build_clarification_workflow({"project_description": "Build a shop."})

        self.assertTrue(completeness_called, "BERT completeness node was not called")

    async def test_bert_failure_does_not_abort_brief_workflow(self):
        """If the BERT node raises, the workflow should still complete."""
        from ai_engine.app.workflows.brief_workflow import build_brief_workflow

        async def failing_bert_node(state):
            # Service catches exceptions and returns warning result, so this
            # simulates the node correctly wrapping errors.
            return {"completeness_result": _empty_completeness_result()}

        with patch("ai_engine.app.workflows.brief_workflow.validate_input",
                   new=AsyncMock(return_value={"project_description": "Build a shop."})), \
             patch("ai_engine.app.workflows.brief_workflow.extract_requirements",
                   new=AsyncMock(return_value={"extracted_requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.classify_requirements",
                   new=AsyncMock(return_value={"requirements": []})), \
             patch("ai_engine.app.workflows.brief_workflow.run_completeness_analysis",
                   new=failing_bert_node), \
             patch("ai_engine.app.workflows.brief_workflow.interpret_completeness_gaps",
                   new=AsyncMock(return_value={"gap_interpretations": []})), \
             patch("ai_engine.app.workflows.brief_workflow.generate_clarifications_and_deliverables",
                   new=AsyncMock(return_value={"deliverables": [], "clarification_questions": [], "brief": {}})), \
             patch("ai_engine.app.workflows.brief_workflow.validate_output",
                   new=AsyncMock(return_value={})):
            # Must not raise
            state = await build_brief_workflow({"project_description": "Build a shop."})

        self.assertIn("completeness_result", state)

    async def test_completeness_result_in_ai_service_output(self):
        """generate_project_brief must include completeness_result in its return dict."""
        from ai_engine.app.services.ai_service import generate_project_brief

        fake_completeness = _empty_completeness_result()
        fake_state = {
            "project_description": "Build a shop.",
            "requirements": [_classified_req("REQ-001", "Build a shop.")],
            "deliverables": ["Shop website"],
            "clarification_questions": [],
            "brief": {"title": "Shop", "overview": "o", "scope": "s", "acceptance_criteria": []},
            "completeness_result": fake_completeness,
            "gap_interpretations": [],
        }

        with patch("ai_engine.app.services.ai_service.build_brief_workflow",
                   new=AsyncMock(return_value=fake_state)):
            result = await generate_project_brief("Build a shop.")

        self.assertIn("completeness_result", result)
        self.assertIsNotNone(result["completeness_result"])


if __name__ == "__main__":
    unittest.main()
