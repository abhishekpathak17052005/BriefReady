"""Tests for the sequential Python brief workflow controller."""

import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.workflows import brief_workflow


class TestBriefWorkflow(unittest.IsolatedAsyncioTestCase):
    async def test_nodes_run_in_order_and_propagate_accumulated_state(self) -> None:
        events: list[str] = []
        received_states: list[dict] = []

        def make_node(name: str, update: dict):
            async def node(state: dict) -> dict:
                events.append(name)
                received_states.append(dict(state))
                return update

            return node

        updates = [
            {"project_description": "normalized request"},
            {"extracted_requirements": ["extracted"]},
            {"requirements": ["classified"]},
            {
                "deliverables": ["deliverable"],
                "clarification_questions": ["question"],
                "brief": {"title": "Draft"},
            },
            {"validation_result": "complete"},
        ]
        names = [
            "validate_input",
            "extract_requirements",
            "classify_requirements",
            "generate_clarifications_and_deliverables",
            "validate_output",
        ]

        patches = []
        for name, update in zip(names, updates):
            patches.append(
                patch.object(
                    brief_workflow,
                    name,
                    new=make_node(name, update),
                )
            )
        for node_patch in patches:
            node_patch.start()
            self.addCleanup(node_patch.stop)

        result = await brief_workflow.build_brief_workflow(
            {"project_description": "original request"}
        )

        self.assertEqual(events, names)
        self.assertEqual(received_states[0], {"project_description": "original request"})
        self.assertEqual(received_states[1]["project_description"], "normalized request")
        self.assertEqual(received_states[2]["extracted_requirements"], ["extracted"])
        self.assertEqual(received_states[3]["requirements"], ["classified"])
        self.assertEqual(received_states[4]["brief"], {"title": "Draft"})
        self.assertEqual(result["validation_result"], "complete")
        self.assertEqual(result["project_description"], "normalized request")

    async def test_controller_requires_no_langgraph_graph_construction(self) -> None:
        self.assertFalse(hasattr(brief_workflow, "StateGraph"))
        nodes = (
            "validate_input",
            "extract_requirements",
            "classify_requirements",
            "run_completeness_analysis",
            "interpret_completeness_gaps",
            "generate_clarifications_and_deliverables",
            "validate_output",
        )
        patches = [
            patch.object(brief_workflow, name, new=AsyncMock(return_value={}))
            for name in nodes
        ]
        for node_patch in patches:
            node_patch.start()
            self.addCleanup(node_patch.stop)

        result = await brief_workflow.build_brief_workflow({"project_description": "request"})

        self.assertEqual(result, {"project_description": "request"})

    async def test_node_exceptions_propagate(self) -> None:
        expected_error = RuntimeError("extraction failed")
        with (
            patch.object(brief_workflow, "validate_input", new=AsyncMock(return_value={"validated": True})),
            patch.object(brief_workflow, "extract_requirements", new=AsyncMock(side_effect=expected_error)) as extract,
            patch.object(brief_workflow, "classify_requirements", new=AsyncMock()) as classify,
            patch.object(brief_workflow, "generate_clarifications_and_deliverables", new=AsyncMock()) as plan,
            patch.object(brief_workflow, "validate_output", new=AsyncMock()) as validate,
        ):
            with self.assertRaisesRegex(RuntimeError, "extraction failed"):
                await brief_workflow.build_brief_workflow({"project_description": "request"})

        extract.assert_awaited_once()
        classify.assert_not_awaited()
        plan.assert_not_awaited()
        validate.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
