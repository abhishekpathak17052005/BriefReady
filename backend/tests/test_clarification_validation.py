"""Tests for deterministic clarification-question validation."""

import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.nodes.analysis import (
    generate_clarifications_and_deliverables,
    validate_clarification_questions,
    validate_output,
)
from ai_engine.app.schemas import (
    BriefDraft,
    ClassifiedRequirement,
    ClarificationQuestion,
    ProjectPlan,
)


def make_requirement(requirement_id: str, status: str) -> ClassifiedRequirement:
    missing = status == "missing"
    return ClassifiedRequirement(
        id=requirement_id,
        requirement=f"Requirement {requirement_id}",
        status=status,
        reason="Needs a decision.",
        source_quote=None if missing else "the original wording",
        evidence_support=None if missing else "too_vague",
    )


class TestClarificationQuestionValidation(unittest.TestCase):
    def setUp(self) -> None:
        self.requirements = [
            make_requirement("REQ-001", "unclear"),
            make_requirement("REQ-002", "missing"),
            make_requirement("REQ-003", "confirmed"),
        ]

    def test_question_linked_to_unclear_requirement_is_accepted(self) -> None:
        validate_clarification_questions(
            [ClarificationQuestion(question="What style do you prefer?", related_requirement_id="REQ-001")],
            self.requirements,
        )

    def test_question_linked_to_missing_requirement_is_accepted(self) -> None:
        validate_clarification_questions(
            [ClarificationQuestion(question="What is the launch date?", related_requirement_id="REQ-002")],
            self.requirements,
        )

    def test_unknown_requirement_id_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "unknown requirement"):
            validate_clarification_questions(
                [ClarificationQuestion(question="What do you prefer?", related_requirement_id="REQ-999")],
                self.requirements,
            )

    def test_confirmed_requirement_id_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "confirmed requirement"):
            validate_clarification_questions(
                [ClarificationQuestion(question="What do you prefer?", related_requirement_id="REQ-003")],
                self.requirements,
            )

    def test_empty_question_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "must not be blank"):
            validate_clarification_questions(
                [ClarificationQuestion(question="", related_requirement_id="REQ-001")], self.requirements
            )

    def test_whitespace_only_question_is_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "must not be blank"):
            validate_clarification_questions(
                [ClarificationQuestion(question=" \t\n ", related_requirement_id="REQ-001")],
                self.requirements,
            )

    def test_duplicate_questions_normalize_case_and_whitespace(self) -> None:
        questions = [
            ClarificationQuestion(question="What is the launch date?", related_requirement_id="REQ-002"),
            ClarificationQuestion(question="  WHAT  is the launch date? ", related_requirement_id="REQ-002"),
        ]
        with self.assertRaisesRegex(ValueError, "Duplicate clarification question"):
            validate_clarification_questions(questions, self.requirements)

    def test_similar_but_different_questions_are_accepted(self) -> None:
        questions = [
            ClarificationQuestion(question="When should the project launch?", related_requirement_id="REQ-002"),
            ClarificationQuestion(question="How long should development take?", related_requirement_id="REQ-002"),
        ]
        validate_clarification_questions(questions, self.requirements)

    def test_multiple_distinct_questions_for_one_requirement_are_accepted(self) -> None:
        questions = [
            ClarificationQuestion(question="Which user roles are needed?", related_requirement_id="REQ-001"),
            ClarificationQuestion(question="What should each role be allowed to do?", related_requirement_id="REQ-001"),
        ]
        validate_clarification_questions(questions, self.requirements)

    def test_unclear_and_missing_requirements_may_have_no_questions(self) -> None:
        # Importance is a model judgment; validation permits an empty question list.
        validate_clarification_questions([], self.requirements)


class TestClarificationFinalWorkflowValidation(unittest.IsolatedAsyncioTestCase):
    def make_state(self, requirements: list[ClassifiedRequirement], questions: list[dict]) -> dict:
        return {
            "project_description": "The original project request is long enough for validation.",
            "extracted_requirements": [
                {
                    "id": item.id,
                    "requirement": item.requirement,
                    "source_quote": item.source_quote,
                }
                for item in requirements
            ],
            "requirements": requirements,
            "deliverables": [],
            "clarification_questions": questions,
            "brief": {"title": "Draft", "overview": "Draft overview", "scope": "Draft scope"},
        }

    async def test_confirmed_requirement_with_no_question_passes_final_validation(self) -> None:
        confirmed = make_requirement("REQ-001", "confirmed")
        await validate_output(self.make_state([confirmed], []))

    async def test_unclear_requirement_question_passes_with_its_exact_id(self) -> None:
        unclear = make_requirement("REQ-001", "unclear")
        state = self.make_state(
            [unclear],
            [{"question": "What visual style should the website use?", "related_requirement_id": "REQ-001"}],
        )
        await validate_output(state)

    async def test_missing_requirement_question_passes_with_its_exact_id(self) -> None:
        missing = make_requirement("REQ-002", "missing")
        state = self.make_state(
            [missing],
            [{"question": "Which payment provider do you prefer?", "related_requirement_id": "REQ-002"}],
        )
        await validate_output(state)

    async def test_invalid_requirement_id_is_rejected_by_final_validation(self) -> None:
        unclear = make_requirement("REQ-001", "unclear")
        state = self.make_state(
            [unclear],
            [{"question": "What visual style should the website use?", "related_requirement_id": "REQ-999"}],
        )
        with self.assertRaisesRegex(ValueError, "unknown requirement"):
            await validate_output(state)

    async def test_duplicate_questions_are_rejected_by_final_validation(self) -> None:
        missing = make_requirement("REQ-002", "missing")
        question = {"question": "Which payment provider do you prefer?", "related_requirement_id": "REQ-002"}
        duplicate = {"question": " WHICH  PAYMENT provider do you prefer? ", "related_requirement_id": "REQ-002"}
        with self.assertRaisesRegex(ValueError, "Duplicate clarification question"):
            await validate_output(self.make_state([missing], [question, duplicate]))


class TestClarificationPrompt(unittest.IsolatedAsyncioTestCase):
    """Inspect prompt instructions; mocked model text is not semantic validation."""

    def assert_prompt_contains(self, prompt: str, *fragments: str) -> None:
        normalized_prompt = " ".join(prompt.split()).casefold()
        for fragment in fragments:
            normalized_fragment = " ".join(fragment.split()).casefold()
            with self.subTest(required_instruction=fragment):
                self.assertIn(normalized_fragment, normalized_prompt)

    async def generate_mocked_plan(
        self,
        plan: ProjectPlan | None = None,
        requirements: list[ClassifiedRequirement] | None = None,
    ) -> tuple[dict, str]:
        if plan is None:
            plan = ProjectPlan(
                deliverables=["Online appointment booking"],
                clarification_questions=[
                    ClarificationQuestion(
                        question="Which payment provider would you prefer?",
                        related_requirement_id="REQ-002",
                    )
                ],
                brief=BriefDraft(
                    title="Draft: Clinic booking website",
                    overview="A draft for client review.",
                    scope="Online appointment booking. Payment provider pending confirmation.",
                    acceptance_criteria=["A visitor can request an appointment online."],
                ),
            )
        model = type("MockModel", (), {"ainvoke": AsyncMock(return_value=plan)})()
        if requirements is None:
            requirements = [
                ClassifiedRequirement(
                    id="REQ-001",
                    requirement="Visitors can request appointments online",
                    status="confirmed",
                    reason="Explicitly requested.",
                    source_quote="request appointments online",
                    evidence_support="supports_entire_requirement",
                ),
                ClassifiedRequirement(
                    id="REQ-002",
                    requirement="Payment provider selection",
                    status="missing",
                    reason="No provider was selected.",
                    source_quote=None,
                    evidence_support=None,
                ),
            ]
        state = {
            "project_description": "Build a clinic website where visitors can request appointments online.",
            "requirements": requirements,
        }

        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model) as model_factory:
            result = await generate_clarifications_and_deliverables(state)

        model_factory.assert_called_once_with(ProjectPlan)
        model.ainvoke.assert_awaited_once()
        return result, model.ainvoke.await_args.args[0]

    async def test_prompt_separates_all_requirements_from_question_eligible_items(self) -> None:
        requirements = [
            make_requirement("REQ-001", "confirmed"),
            make_requirement("REQ-002", "unclear"),
            make_requirement("REQ-003", "missing"),
        ]
        _, prompt = await self.generate_mocked_plan(requirements=requirements)

        self.assertIn("All classified requirements (including confirmed requirements, for brief context)", prompt)
        unresolved_section = prompt.split(
            "Unresolved requirements eligible for clarification questions (unclear or missing only): ", 1
        )[1]
        self.assertIn('"REQ-002"', unresolved_section)
        self.assertIn('"REQ-003"', unresolved_section)
        self.assertNotIn('"REQ-001"', unresolved_section)
        self.assertIn("Generate questions ONLY for items in the unresolved requirements list below", prompt)

    async def test_empty_unresolved_list_has_empty_mocked_question_list(self) -> None:
        confirmed = make_requirement("REQ-001", "confirmed")
        plan = ProjectPlan(
            deliverables=["Confirmed deliverable"],
            clarification_questions=[],
            brief=BriefDraft(title="Draft", overview="Draft overview", scope="Confirmed scope"),
        )
        result, prompt = await self.generate_mocked_plan(plan, [confirmed])

        unresolved_section = prompt.split(
            "Unresolved requirements eligible for clarification questions (unclear or missing only): ", 1
        )[1]
        self.assertEqual(unresolved_section, "[]")
        self.assertIn("If the unresolved requirements list is empty, return an empty clarification_questions list", prompt)
        self.assertEqual(result["clarification_questions"], [])

    async def test_prompt_forbids_unsupported_deliverables_and_expansion(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Every deliverable must be supported",
            "the original request or a confirmed requirement",
            "Do not invent features, integrations, dashboards, modules, or services",
            "suggestions into agreed deliverables",
            "Confirmed requirements may be committed scope",
            "do not expand them into features the client did not request",
        )

    async def test_prompt_marks_unclear_items_pending_confirmation(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Clearly mark unclear requirements as pending client confirmation",
            "Preserve known details",
            "leaving unresolved details open",
            "do not present them as agreed decisions",
        )

    async def test_prompt_keeps_missing_decisions_out_of_scope(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Do not include missing decisions as committed scope",
            "Never assume a technology, payment provider, feature, budget, deadline",
            "Ask a useful clarification question",
        )

    async def test_prompt_limits_acceptance_criteria_to_supported_testable_items(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Include only acceptance criteria supported by explicit requirements",
            "Make them testable when the request provides enough detail",
            "Do not invent performance targets, numerical thresholds",
            "availability guarantees, or security guarantees",
            "If no supported criteria can be written, return an empty list",
        )

    async def test_prompt_prohibits_website_to_mobile_application_expansion(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Do not describe a website as a mobile application",
            "unless the client explicitly requested one",
        )

    async def test_prompt_requires_cross_section_consistency(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Make the title, overview, scope, deliverables, criteria, and questions agree",
            "A question must not ask for a decision the brief presents as confirmed",
            "Do not promise a feature absent from confirmed requirements",
        )

    async def test_prompt_marks_brief_as_draft_and_keeps_unknowns_visible(self) -> None:
        _, prompt = await self.generate_mocked_plan()
        self.assert_prompt_contains(
            prompt,
            "Clearly identify the brief as a draft awaiting client review",
            "Keep unresolved decisions visible instead of silently assuming answers",
        )

    async def test_valid_mocked_plan_preserves_existing_output_structure(self) -> None:
        plan = ProjectPlan(
            deliverables=[],
            clarification_questions=[],
            brief=BriefDraft(
                title="Draft: Appointment website",
                overview="A draft appointment website plan.",
                scope="Visitors can request appointments online.",
                acceptance_criteria=["A visitor can submit an appointment request."],
            ),
        )
        result, _ = await self.generate_mocked_plan(plan)

        self.assertEqual(
            set(result),
            {"deliverables", "clarification_questions", "brief"},
        )
        self.assertEqual(result["deliverables"], [])
        self.assertEqual(result["clarification_questions"], [])
        self.assertEqual(result["brief"]["acceptance_criteria"], ["A visitor can submit an appointment request."])


if __name__ == "__main__":
    unittest.main(verbosity=2)
