"""Session-based brief generation tests with AI and MongoDB mocked."""

import os
import sys
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, call, patch
from uuid import UUID

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
    SubmitClarificationAnswerRequest,
    UpdateClarificationBriefRequest,
)
from tests.auth_test_helpers import TEST_CLIENT
from app.services.clarification_brief_service import (
    generate_brief_from_clarification_session,
    update_generated_clarification_brief,
)
from app.services.clarification_session_service import submit_clarification_answer
from app.utils.exceptions import AIProcessingError, InvalidInputError, NotFoundError
from ai_engine.app.nodes.analysis import generate_clarification_project_plan
from ai_engine.app.schemas import ClarificationProjectPlan, ClarificationUserRolesDraft


SESSION_ID = "b3152411-686f-4b11-a5a8-9b924f55ab7e"
REQUEST = "A clinic website with appointment requests."


def make_session() -> dict:
    requirements = [
        SessionRequirement(
            id="REQ-001",
            requirement="A clinic website",
            status="confirmed",
            reason="The client requested a clinic website.",
            source_quote="clinic website",
            evidence={"verified": True, "method": "exact_substring"},
            information_source="original_request",
        ),
        SessionRequirement(
            id="DEC-001",
            requirement="Appointment request details",
            status="confirmed",
            reason="The client answered the clarification question.",
            client_answer="Patients can request appointments online.",
            information_source="client_answer",
        ),
        SessionRequirement(
            id="DEC-002",
            requirement="Payment provider",
            status="missing",
            reason="No payment provider was selected.",
            information_source="none",
        ),
    ]
    questions = [
        SessionQuestion(
            id="Q-001",
            requirement_id="DEC-001",
            question="How should patients request appointments?",
            why_needed="This defines the appointment request flow.",
            suggested_options=["Online form", "Phone"],
            required=True,
            answer="Patients can request appointments online.",
        ),
        SessionQuestion(
            id="Q-002",
            requirement_id="DEC-002",
            question="Which payment provider should be used?",
            why_needed="This is needed only if online payments are in scope.",
            suggested_options=["Other"],
            required=False,
            skipped=True,
        ),
    ]
    session = ClarificationSessionResponse(
        session_id=SESSION_ID,
        original_request=REQUEST,
        requirements=requirements,
        questions=questions,
        current_question=None,
        progress=SessionProgress(
            total_questions=2,
            answered_questions=1,
            skipped_questions=1,
            remaining_questions=0,
            completion_status="complete",
        ),
        status="complete",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
        revision=4,
    ).model_dump()
    session["_id"] = SESSION_ID
    session["owner_id"] = TEST_CLIENT.id
    session["assigned_freelancer_ids"] = []
    session["_source_evidence_support"] = {
        "REQ-001": "supports_entire_requirement",
    }
    return session


def plan(**overrides) -> dict:
    value = {
        "title": "Clinic Website",
        "overview": "A draft awaiting client review for a clinic website.",
        "scope": "Draft awaiting client review. The site will support the confirmed clinic website and appointment request flow.",
        "deliverables": ["Clinic website", "Appointment request form"],
        "acceptance_criteria": ["A patient can submit an appointment request."],
        "out_of_scope": [],
    }
    value.update(overrides)
    return value


class FakeCollection:
    def __init__(self, documents=None):
        self.documents = deepcopy(documents or {})
        self.replacements = 0

    def find_one(self, query):
        if "_id" in query:
            document = self.documents.get(query["_id"])
            return deepcopy(document) if document else None
        for document in self.documents.values():
            if document.get("brief_id") == query.get("brief_id"):
                return deepcopy(document)
        return None

    def replace_one(self, query, document, upsert=False):
        current = self.documents.get(query["_id"])
        if current is None and not upsert:
            return SimpleNamespace(matched_count=0, upserted_id=None)
        if "revision" in query and (current is None or current.get("revision") != query["revision"]):
            return SimpleNamespace(matched_count=0, upserted_id=None)
        self.documents[query["_id"]] = deepcopy(document)
        self.replacements += 1
        return SimpleNamespace(matched_count=1, upserted_id=None)


class TestClarificationBriefGeneration(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.session_collection = FakeCollection({SESSION_ID: make_session()})
        self.brief_collection = FakeCollection()
        self.patches = [
            patch(
                "app.services.clarification_brief_service.clarification_sessions_collection",
                return_value=self.session_collection,
            ),
            patch(
                "app.services.clarification_session_service.clarification_sessions_collection",
                return_value=self.session_collection,
            ),
            patch(
                "app.services.clarification_brief_service.briefs_collection",
                return_value=self.brief_collection,
            ),
            patch(
                "app.services.clarification_brief_service.generate_clarification_project_brief",
                new=AsyncMock(return_value=plan()),
            ),
            patch(
                "app.services.clarification_brief_service.validate_requirements",
                new=AsyncMock(side_effect=self._verify_source_requirements),
            ),
        ]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)

    async def _verify_source_requirements(self, project_description, requirements):
        self.assertEqual(project_description, REQUEST)
        self.assertEqual([item["id"] for item in requirements], ["REQ-001"])
        self.assertEqual(
            requirements[0]["evidence_support"],
            "supports_entire_requirement",
        )
        result = deepcopy(requirements)
        result[0].pop("evidence_support")
        result[0]["evidence"] = {"verified": True, "method": "exact_substring"}
        return result

    async def test_generates_brief_from_original_request_and_client_answer(self):
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(return_value=plan()),
        ) as generate:
            result = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)

        context = generate.await_args.args[0]
        self.assertEqual(context["original_request"], REQUEST)
        self.assertEqual(context["requirements"][1]["client_answer"], "Patients can request appointments online.")
        self.assertEqual(context["requirements"][1]["information_source"], "client_answer")
        self.assertEqual(result.original_request, REQUEST)
        self.assertEqual(result.requirements[0].source_quote, "clinic website")
        self.assertEqual(result.requirements[1].client_answer, "Patients can request appointments online.")
        self.assertIsNone(result.requirements[1].source_quote)

    async def test_structured_roles_are_generated_from_confirmed_answers_and_saved_as_client_editable(self):
        answer_excerpt = "Patients can request appointments online."
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(return_value=plan(user_roles=[
                {
                    "name": "Patient",
                    "description": {"text": "A patient requests an appointment online.", "evidence": [
                        {"requirement_id": "DEC-001", "excerpt": answer_excerpt}
                    ]},
                    "evidence": [{"requirement_id": "DEC-001", "excerpt": answer_excerpt}],
                    "workflows": [{
                        "title": "Request an appointment",
                        "goal": {"text": "Request an appointment online.", "evidence": [
                            {"requirement_id": "DEC-001", "excerpt": answer_excerpt}
                        ]},
                        "steps": [{"action": {"text": "The patient requests an appointment online.", "evidence": [
                            {"requirement_id": "DEC-001", "excerpt": answer_excerpt}
                        ]}}],
                        "expected_outcome": {"text": "An appointment request is submitted.", "evidence": [
                            {"requirement_id": "DEC-001", "excerpt": answer_excerpt}
                        ]},
                        "open_questions": [{
                            "decision": "Online payment",
                            "question": "Should patients pay when submitting a request?",
                            "related_requirement_id": "DEC-002",
                        }],
                    }],
                }
            ])),
        ):
            generated = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)

        patient = generated.user_roles[0]
        workflow = patient.workflows[0]
        self.assertEqual(patient.source_status, "confirmed")
        self.assertEqual(patient.evidence[0].requirement_id, "DEC-001")
        self.assertEqual(workflow.grounding_status, "partially_supported")
        self.assertEqual(workflow.expected_outcome.support_status, "suggested")
        self.assertEqual(workflow.open_questions[0].status, "unresolved")
        self.assertEqual(workflow.open_questions[0].question_id, "Q-002")

        edited_step = workflow.steps[0].model_copy(update={
            "action": workflow.steps[0].action.model_copy(update={
                "text": "Submit the appointment request online."
            })
        })
        edited_role = patient.model_copy(update={
            "workflows": [workflow.model_copy(update={"steps": [edited_step]})]
        })
        saved = await update_generated_clarification_brief(
            UUID(SESSION_ID),
            UpdateClarificationBriefRequest(
                title=generated.brief.title,
                overview=generated.brief.overview,
                scope=generated.brief.scope,
                deliverables=generated.deliverables,
                acceptance_criteria=generated.brief.acceptance_criteria,
                out_of_scope=generated.out_of_scope,
                user_roles=[edited_role],
            ),
            TEST_CLIENT,
        )
        saved_action = saved.user_roles[0].workflows[0].steps[0].action
        self.assertEqual(saved_action.text, "Submit the appointment request online.")
        self.assertEqual(saved_action.support_status, "client_edited")
        self.assertEqual(saved_action.evidence, [])
        self.assertEqual(saved.user_roles[0].provenance, "client_edited")

        persisted_session = self.session_collection.find_one({"_id": SESSION_ID})
        persisted_session.pop("generated_brief_id", None)
        persisted_session["generated_brief_history"] = [generated.brief_id]
        self.session_collection.documents[SESSION_ID] = persisted_session
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(return_value=plan()),
        ):
            regenerated = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(regenerated.brief_version, 2)
        self.assertEqual(regenerated.user_roles[0].name, "Patient")
        self.assertEqual(
            regenerated.user_roles[0].workflows[0].steps[0].action.text,
            "Submit the appointment request online.",
        )

    async def test_skipped_decision_stays_missing_and_is_reported_unresolved(self):
        result = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        skipped = next(item for item in result.requirements if item.id == "DEC-002")
        self.assertEqual(skipped.status, "missing")
        self.assertIsNone(skipped.client_answer)
        self.assertIsNone(skipped.source_quote)
        self.assertTrue(next(item for item in result.clarification_questions if item.question.startswith("Which payment")).skipped)
        unresolved = next(item for item in result.unresolved_decisions if item.requirement_id == "DEC-002")
        self.assertTrue(unresolved.skipped)
        self.assertEqual([item.requirement_id for item in result.missing_information], ["DEC-002"])

    async def test_original_request_and_verified_quote_are_preserved(self):
        result = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(result.original_request, REQUEST)
        self.assertEqual(result.requirements[0].source_quote, "clinic website")
        self.assertEqual(result.requirements[0].evidence["verified"], True)

    async def test_brief_is_persisted_and_linked_to_session(self):
        result = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        storage_id = f"clarification-session:{SESSION_ID}:brief:v1"
        saved = self.brief_collection.find_one({"_id": storage_id})
        updated_session = self.session_collection.find_one({"_id": SESSION_ID})
        self.assertEqual(saved["brief_id"], result.brief_id)
        self.assertEqual(updated_session["generated_brief_id"], result.brief_id)
        self.assertEqual(updated_session["revision"], 5)

    async def test_repeated_generation_returns_saved_brief_without_duplicate_or_second_ai_call(self):
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(return_value=plan()),
        ) as generate:
            first = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
            second = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)

        self.assertEqual(first.brief_id, second.brief_id)
        self.assertEqual(len(self.brief_collection.documents), 1)
        generate.assert_awaited_once()

    async def test_unknown_session_is_rejected(self):
        with self.assertRaises(NotFoundError):
            await generate_brief_from_clarification_session(UUID("00000000-0000-0000-0000-000000000001"), TEST_CLIENT)

    async def test_incomplete_session_is_rejected(self):
        document = make_session()
        document["status"] = "in_progress"
        document["progress"]["remaining_questions"] = 1
        document["progress"]["completion_status"] = "in_progress"
        document["questions"][1]["skipped"] = False
        self.session_collection.documents[SESSION_ID] = document
        with self.assertRaises(InvalidInputError):
            await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)

    async def test_invalid_ai_output_is_rejected_without_persisting(self):
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(return_value={"title": "Missing fields"}),
        ):
            with self.assertRaises(AIProcessingError):
                await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(self.brief_collection.documents, {})
        self.assertIsNone(self.session_collection.find_one({"_id": SESSION_ID}).get("generated_brief_id"))

    async def test_gemini_generation_failure_is_reported_without_saving_partial_workflow_data(self):
        with patch(
            "app.services.clarification_brief_service.generate_clarification_project_brief",
            new=AsyncMock(side_effect=RuntimeError("provider unavailable")),
        ):
            with self.assertRaises(AIProcessingError):
                await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(self.brief_collection.documents, {})
        self.assertIsNone(self.session_collection.find_one({"_id": SESSION_ID}).get("generated_brief_id"))

    async def test_duplicate_generation_does_not_mutate_existing_brief(self):
        existing = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        prior = self.brief_collection.find_one({"brief_id": existing.brief_id})
        prior["brief"]["title"] = "Client-edited title"
        self.brief_collection.documents[prior["_id"]] = prior

        returned = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(returned.brief.title, "Client-edited title")

    async def test_editing_answers_keeps_the_previous_brief_and_regeneration_creates_a_version(self):
        first = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(return_value=[]),
        ):
            edited_session = await submit_clarification_answer(
                UUID(SESSION_ID),
                "Q-001",
                SubmitClarificationAnswerRequest(answer="Patients can request visits online."),
                TEST_CLIENT,
            )

        self.assertIsNone(edited_session.generated_brief_id)
        self.assertEqual(edited_session.generated_brief_history, [first.brief_id])
        stored_after_edit = self.session_collection.find_one({"_id": SESSION_ID})
        self.assertNotIn("generated_brief_id", stored_after_edit)
        self.assertEqual(stored_after_edit["generated_brief_history"], [first.brief_id])
        second = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(second.brief_version, 2)
        self.assertNotEqual(first.brief_id, second.brief_id)
        self.assertEqual(len(self.brief_collection.documents), 2)
        self.assertIsNotNone(self.brief_collection.find_one({"brief_id": first.brief_id}))
        self.assertEqual(second.original_request, REQUEST)
        self.assertEqual(second.requirements[0].source_quote, "clinic website")
        self.assertTrue(second.requirements[0].evidence["verified"])
        self.assertEqual(
            second.requirements[1].client_answer,
            "Patients can request visits online.",
        )
        self.assertIsNone(second.requirements[1].source_quote)

    async def test_editable_brief_sections_are_saved_without_rewriting_requirements(self):
        generated = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        edited = await update_generated_clarification_brief(
            UUID(SESSION_ID),
            UpdateClarificationBriefRequest(
                title="Client-edited clinic brief",
                overview="Updated overview for client review.",
                scope="Updated confirmed scope.",
                deliverables=["Clinic website"],
                acceptance_criteria=["Appointment form accepts requests."],
                out_of_scope=[],
            ),
            TEST_CLIENT,
        )
        self.assertEqual(edited.brief_id, generated.brief_id)
        self.assertEqual(edited.brief.title, "Client-edited clinic brief")
        self.assertEqual(edited.requirements[1].client_answer, "Patients can request appointments online.")

    async def test_persisted_session_without_current_question_generates_brief(self):
        # Construct a raw persisted MongoDB document directly (matching create_clarification_session
        # + submit_clarification_answer storage without response-only current_question).
        persisted_doc = {
            "_id": SESSION_ID,
            "owner_id": TEST_CLIENT.id,
            "assigned_freelancer_ids": [],
            "session_id": SESSION_ID,
            "original_request": REQUEST,
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "A clinic website",
                    "status": "confirmed",
                    "reason": "The client requested a clinic website.",
                    "source_quote": "clinic website",
                    "evidence": {"verified": True, "method": "exact_substring"},
                    "client_answer": None,
                    "information_source": "original_request",
                    "active": True,
                },
                {
                    "id": "DEC-001",
                    "requirement": "Appointment request details",
                    "status": "confirmed",
                    "reason": "The client explicitly supplied this answer.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": "Patients can request appointments online.",
                    "information_source": "client_answer",
                    "active": True,
                },
            ],
            "_source_evidence_support": {"REQ-001": "supports_entire_requirement"},
            "questions": [
                {
                    "id": "Q-001",
                    "requirement_id": "DEC-001",
                    "question": "How should patients request appointments?",
                    "why_needed": "Defines appointment workflow.",
                    "suggested_options": ["Online form", "Phone", "Other"],
                    "required": True,
                    "answer": "Patients can request appointments online.",
                    "skipped": False,
                    "active": True,
                    "history": [],
                }
            ],
            "progress": {
                "total_questions": 1,
                "answered_questions": 1,
                "skipped_questions": 0,
                "remaining_questions": 0,
                "completion_status": "complete",
            },
            "status": "complete",
            "created_at": datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc),
            "updated_at": datetime(2026, 12, 7, 10, 5, tzinfo=timezone.utc),
            "revision": 1,
        }
        self.session_collection.documents[SESSION_ID] = persisted_doc

        generated = await generate_brief_from_clarification_session(UUID(SESSION_ID), TEST_CLIENT)
        self.assertEqual(generated.brief_id, f"BR-CS-{SESSION_ID.replace('-', '').upper()}-V001")
        self.assertEqual(generated.requirements[0].source_quote, "clinic website")
        self.assertTrue(generated.requirements[0].evidence["verified"])
        self.assertEqual(generated.requirements[1].client_answer, "Patients can request appointments online.")
        self.assertNotIn("current_question", self.session_collection.documents[SESSION_ID])


class TestClarificationBriefPrompt(unittest.IsolatedAsyncioTestCase):
    async def test_generation_prompt_uses_answers_and_keeps_unresolved_facts_separate(self):
        model_result = ClarificationProjectPlan(
            **plan(
                deliverables=[
                    "Clinic website",
                    " clinic Website ",
                    "Appointment request form",
                ],
                acceptance_criteria=[
                    "A patient can submit an appointment request.",
                    " A patient can submit an appointment request. ",
                ],
            )
        )
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=model_result))
        roles_model = SimpleNamespace(
            ainvoke=AsyncMock(return_value=ClarificationUserRolesDraft(user_roles=[]))
        )
        context = {
            "original_request": REQUEST,
            "requirements": [
                {
                    "id": "DEC-001",
                    "requirement": "Appointment request details",
                    "status": "confirmed",
                    "client_answer": "Patients can request appointments online.",
                    "information_source": "client_answer",
                }
            ],
            "questions": [
                {
                    "question": "Which payment provider?",
                    "answer": None,
                    "skipped": True,
                    "required": False,
                }
            ],
        }
        with patch(
            "ai_engine.app.nodes.analysis.structured_model",
            side_effect=[model, roles_model],
        ) as factory:
            result = await generate_clarification_project_plan(context)

        self.assertEqual(
            factory.call_args_list,
            [call(ClarificationProjectPlan), call(ClarificationUserRolesDraft)],
        )
        model.ainvoke.assert_awaited_once()
        roles_model.ainvoke.assert_awaited_once()
        prompt = model.ainvoke.await_args.args[0]
        self.assertIn("Only requirements already marked confirmed", prompt)
        self.assertIn("skipped questions", prompt)
        self.assertIn("Do not add technical suggestions", prompt)
        self.assertIn("Avoid repeating the original request across multiple sections", prompt)
        self.assertIn("draft awaiting client review", prompt)
        self.assertIn("Patients can request appointments online.", prompt)
        roles_prompt = roles_model.ainvoke.await_args.args[0]
        self.assertIn("Do not invent roles", roles_prompt)
        self.assertIn("exact evidence excerpt", roles_prompt)
        self.assertIn("Patients can request appointments online.", roles_prompt)
        self.assertEqual(result["title"], "Clinic Website")
        self.assertEqual(result["deliverables"], ["Clinic website", "Appointment request form"])
        self.assertEqual(
            result["acceptance_criteria"],
            ["A patient can submit an appointment request."],
        )


if __name__ == "__main__":
    unittest.main()
