"""Focused tests for session-scoped plain-language explanations."""

import os
import sys
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pydantic import ValidationError

from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    ExplainClarificationRequest,
    PlainLanguageExplanation,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
)
from tests.auth_test_helpers import TEST_CLIENT
from app.services.clarification_explanation_service import (
    clear_explanation_cache,
    explain_session_term,
)
from app.utils.exceptions import AIProcessingError, InvalidInputError, NotFoundError
from ai_engine.app.nodes.analysis import explain_clarification_term
from ai_engine.app.schemas import PlainLanguageExplanationDraft


SESSION_ID = "b3152411-686f-4b11-a5a8-9b924f55ab7e"


def session_document():
    requirement = SessionRequirement(
        id="DEC-001",
        requirement="Appointment request details",
        status="missing",
        reason="The clinic has not described how requests are handled.",
        information_source="none",
    )
    unrelated_requirement = SessionRequirement(
        id="DEC-002",
        requirement="Clinic admin access",
        status="missing",
        reason="Access rules are not specified.",
        information_source="none",
    )
    question = SessionQuestion(
        id="Q-001",
        requirement_id="DEC-001",
        question="How should the clinic confirm appointment requests?",
        why_needed="Patients and clinic staff need to know when a request is accepted.",
        suggested_options=["Email", "Phone call", "Other"],
        required=False,
    )
    session = ClarificationSessionResponse(
        session_id=SESSION_ID,
        original_request="A clinic website for viewing doctors and requesting appointments.",
        requirements=[requirement, unrelated_requirement],
        questions=[question],
        current_question=question,
        progress=SessionProgress(
            total_questions=1,
            answered_questions=0,
            skipped_questions=0,
            remaining_questions=1,
            completion_status="in_progress",
        ),
        status="in_progress",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    ).model_dump()
    session["_id"] = SESSION_ID
    session["owner_id"] = TEST_CLIENT.id
    session["assigned_freelancer_ids"] = []
    return session


class FakeCollection:
    def __init__(self, document):
        self.document = deepcopy(document)

    def find_one(self, _query):
        return deepcopy(self.document)


class TestClarificationExplanationService(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        clear_explanation_cache()
        self.document = session_document()
        self.collection = FakeCollection(self.document)
        self.collection_patch = patch(
            "app.services.clarification_explanation_service.clarification_sessions_collection",
            return_value=self.collection,
        )
        self.collection_patch.start()
        self.addCleanup(self.collection_patch.stop)

    async def test_explains_question_from_stored_session_context_without_mutating_it(self):
        expected = {
            "meaning": "A confirmation method tells patients whether the clinic received their request.",
            "example": "For example, the clinic could reply to a request by email.",
            "why_it_matters": "It helps patients know what happens after they ask for an appointment.",
        }
        ai = AsyncMock(return_value=expected)
        request = ExplainClarificationRequest(term="appointment confirmation", question_id="Q-001")
        with patch(
            "app.services.clarification_explanation_service.request_ai_explanation",
            new=ai,
        ):
            response = await explain_session_term(UUID(SESSION_ID), request, TEST_CLIENT)

        self.assertEqual(response, PlainLanguageExplanation(**expected))
        context = ai.await_args.args[0]
        self.assertEqual(context["question"], self.document["questions"][0]["question"])
        self.assertEqual(context["why_needed"], self.document["questions"][0]["why_needed"])
        self.assertEqual(context["requirement_status"], "missing")
        self.assertEqual(self.collection.document, self.document)

    async def test_same_term_and_context_use_cached_explanation(self):
        expected = {"meaning": "A short meaning.", "example": "A clinic example.", "why_it_matters": ""}
        ai = AsyncMock(return_value=expected)
        with patch(
            "app.services.clarification_explanation_service.request_ai_explanation",
            new=ai,
        ):
            first = await explain_session_term(
                UUID(SESSION_ID),
                ExplainClarificationRequest(term="  Appointment   confirmation ", question_id="Q-001"),
                TEST_CLIENT,
            )
            second = await explain_session_term(
                UUID(SESSION_ID),
                ExplainClarificationRequest(term="appointment confirmation", question_id="Q-001"),
                TEST_CLIENT,
            )

        self.assertEqual(first, second)
        ai.assert_awaited_once()

    async def test_unknown_question_is_rejected(self):
        with self.assertRaises(NotFoundError):
            await explain_session_term(
                UUID(SESSION_ID),
                ExplainClarificationRequest(term="appointment confirmation", question_id="Q-999"),
                TEST_CLIENT,
            )

    async def test_mismatched_question_and_requirement_are_rejected(self):
        with self.assertRaises(InvalidInputError):
            await explain_session_term(
                UUID(SESSION_ID),
                ExplainClarificationRequest(
                    term="appointment confirmation",
                    question_id="Q-001",
                    requirement_id="DEC-002",
                ),
                TEST_CLIENT,
            )

    async def test_malformed_ai_output_is_rejected(self):
        with patch(
            "app.services.clarification_explanation_service.request_ai_explanation",
            new=AsyncMock(return_value={"meaning": "Only one field"}),
        ):
            with self.assertRaises(AIProcessingError):
                await explain_session_term(
                    UUID(SESSION_ID),
                    ExplainClarificationRequest(term="appointment confirmation", question_id="Q-001"),
                    TEST_CLIENT,
                )

    def test_explanation_request_requires_a_valid_term_and_session_context(self):
        with self.assertRaises(ValidationError):
            ExplainClarificationRequest(term="appointment")
        with self.assertRaises(ValidationError):
            ExplainClarificationRequest(term=" ", requirement_id="DEC-001")


class TestExplanationPrompt(unittest.IsolatedAsyncioTestCase):
    async def test_prompt_requests_education_not_project_decisions(self):
        expected = {
            "meaning": "A confirmation method tells the patient their request was received.",
            "example": "The clinic might send an email after receiving a request.",
            "why_it_matters": "Patients need to know the request reached the clinic.",
        }
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=PlainLanguageExplanationDraft(**expected)))
        context = {"term": "appointment confirmation", "question": "How should the clinic confirm?"}
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model) as factory:
            output = await explain_clarification_term(context)

        factory.assert_called_once_with(PlainLanguageExplanationDraft)
        model.ainvoke.assert_awaited_once()
        prompt = model.ainvoke.await_args.args[0]
        self.assertIn("beginner-friendly", prompt)
        self.assertIn("Do not make or approve project decisions", prompt)
        self.assertIn("appointment confirmation", prompt)
        self.assertEqual(output, expected)


if __name__ == "__main__":
    unittest.main()
