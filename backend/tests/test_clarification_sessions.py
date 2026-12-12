"""Backend session tests with Gemini and MongoDB fully mocked."""

import os
import sys
import unittest
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from tests.auth_test_helpers import TEST_CLIENT, clear_route_auth_overrides, override_route_auth
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
    SubmitClarificationAnswerRequest,
)
from app.services.clarification_session_service import (
    create_clarification_session,
    get_clarification_session,
    submit_clarification_answer,
)
from app.utils.exceptions import DatabaseError, InvalidInputError, NotFoundError, StructuredOutputError
from ai_engine.app.nodes.analysis import (
    deduplicate_extracted_requirements,
    generate_clarification_followups,
    identify_unresolved_decisions,
    validate_clarification_questions,
    validate_clarification_decisions,
)
from ai_engine.app.schemas import (
    ClassifiedRequirement,
    ClarificationQuestion,
    ClarificationDecisionDraft,
    ClarificationDecisionResult,
    GeminiClarificationDecisionDraft,
    GeminiClarificationDecisionResult,
    ExtractedRequirement,
)

client = TestClient(app, raise_server_exceptions=False)

PROJECT_DESCRIPTION = "The request describes an online store."


def decision(
    text: str = "Product category",
    question: str = "What type of products will the store sell?",
    *,
    required: bool = True,
    related_requirement_id: str | None = "REQ-001",
) -> dict:
    return {
        "decision": text,
        "reason": "The product range affects the store structure.",
        "question": question,
        "why_needed": "This helps organize the product listings.",
        "suggested_options": ["Clothing", "Electronics"],
        "required": required,
        "related_requirement_id": related_requirement_id,
    }


def initial_analysis(decisions: list[dict] | None = None) -> dict:
    return {
        "project_description": PROJECT_DESCRIPTION,
        "extracted_requirements": [
            {"id": "REQ-001", "requirement": "An online store", "source_quote": "online store"}
        ],
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "An online store",
                "status": "confirmed",
                "reason": "The client named an online store.",
                "source_quote": "online store",
                "evidence_support": "supports_entire_requirement",
            }
        ],
        "decisions": [decision()] if decisions is None else decisions,
    }


def evidence_checked(_project_description: str, requirements: list[dict]) -> list[dict]:
    result = deepcopy(requirements)
    for item in result:
        item.pop("evidence_support", None)
        item["evidence"] = {"verified": True, "method": "exact_substring"}
    return result


class FakeCollection:
    def __init__(self) -> None:
        self.documents: dict[str, dict] = {}

    def insert_one(self, document: dict):
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query: dict) -> dict | None:
        document = self.documents.get(query["_id"])
        if document is None or any(
            key != "_id" and document.get(key) != value
            and not (isinstance(document.get(key), list) and value in document.get(key, []))
            for key, value in query.items()
        ):
            return None
        return deepcopy(document)

    def replace_one(self, query: dict, document: dict, upsert: bool = False):
        current = self.documents.get(query["_id"])
        if current is None or current.get("revision", 0) != query["revision"] or any(
            key not in {"_id", "revision"} and current.get(key) != value
            for key, value in query.items()
        ):
            return SimpleNamespace(matched_count=0)
        self.documents[query["_id"]] = deepcopy(document)
        return SimpleNamespace(matched_count=1)


class TestClarificationSessionService(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.collection = FakeCollection()
        self.collection_patch = patch(
            "app.services.clarification_session_service.clarification_sessions_collection",
            return_value=self.collection,
        )
        self.collection_patch.start()
        self.addCleanup(self.collection_patch.stop)

    def _initial_ai_patches(self, result: dict):
        return (
            patch(
                "app.services.clarification_session_service.analyze_clarification_session",
                new=AsyncMock(return_value=result),
            ),
            patch(
                "app.services.clarification_session_service.validate_requirements",
                new=AsyncMock(side_effect=evidence_checked),
            ),
        )

    async def _create(self, proposals: list[dict] | None = None) -> ClarificationSessionResponse:
        ai_patch, evidence_patch = self._initial_ai_patches(initial_analysis(proposals))
        with ai_patch, evidence_patch:
            return await create_clarification_session(PROJECT_DESCRIPTION, TEST_CLIENT)

    async def _submit(self, session_id, question_id, submission):
        return await submit_clarification_answer(session_id, question_id, submission, TEST_CLIENT)

    async def test_session_creation_assigns_deterministic_ids_and_progress(self) -> None:
        first = await self._create()
        second = await self._create()

        self.assertTrue(UUID(first.session_id))
        self.assertTrue(UUID(second.session_id))
        self.assertEqual([item.id for item in first.requirements], ["REQ-001", "DEC-001"])
        self.assertEqual([item.id for item in first.questions], ["Q-001"])
        self.assertEqual(first.questions[0].requirement_id, "DEC-001")
        self.assertEqual(first.questions[0].suggested_options, ["Clothing", "Electronics", "Other"])
        self.assertEqual(first.original_request, PROJECT_DESCRIPTION)
        self.assertEqual(first.requirements[0].source_quote, "online store")
        self.assertEqual(first.requirements[0].priority, "important")
        self.assertIsNone(first.requirements[1].source_quote)
        self.assertEqual(first.requirements[1].status, "missing")
        self.assertEqual(first.requirements[1].priority, "required")
        self.assertEqual(first.questions[0].priority, "required")
        self.assertEqual(first.progress, SessionProgress(
            total_questions=1,
            answered_questions=0,
            skipped_questions=0,
            remaining_questions=1,
            completion_status="in_progress",
            required_total=1,
            required_remaining=1,
        ))
        self.assertEqual(first.requirements[1].id, second.requirements[1].id)
        self.assertEqual(first.questions[0].id, second.questions[0].id)

    async def test_semantic_evidence_assessment_is_private_session_metadata(self) -> None:
        response = await self._create()
        stored = self.collection.find_one({"_id": response.session_id})

        self.assertEqual(
            stored["_source_evidence_support"],
            {"REQ-001": "supports_entire_requirement"},
        )
        self.assertNotIn("_source_evidence_support", response.model_dump())
        self.assertEqual(stored["owner_id"], TEST_CLIENT.id)
        self.assertEqual(stored["assigned_freelancer_ids"], [])
        self.assertNotIn("owner_id", response.model_dump())
        self.assertNotIn("assigned_freelancer_ids", response.model_dump())

    async def test_answer_is_preserved_and_followup_decision_is_created(self) -> None:
        session = await self._create()
        exact_answer = "  Clothing and shoes  "
        followup = decision(
            "Size and colour choices",
            "Will customers choose sizes and colours?",
            required=False,
            related_requirement_id="DEC-001",
        )
        followup_patch = patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(return_value=[followup]),
        )
        with followup_patch as generate_followups:
            updated = await self._submit(
                UUID(session.session_id),
                "Q-001",
                SubmitClarificationAnswerRequest(answer=exact_answer),
            )

        self.assertEqual(updated.requirements[1].client_answer, exact_answer)
        self.assertEqual(updated.requirements[1].information_source, "client_answer")
        self.assertEqual(updated.requirements[1].status, "confirmed")
        self.assertIsNone(updated.requirements[1].source_quote)
        self.assertEqual(updated.requirements[2].id, "DEC-002")
        self.assertEqual(updated.questions[1].id, "Q-002")
        self.assertEqual(updated.questions[1].parent_question_id, "Q-001")
        self.assertEqual(updated.progress.total_questions, 2)
        self.assertEqual(updated.progress.answered_questions, 1)
        self.assertEqual(updated.progress.remaining_questions, 1)
        self.assertEqual(updated.status, "in_progress")
        generate_followups.assert_awaited_once()
        self.assertEqual(generate_followups.await_args.args[0]["answer"], exact_answer)

    async def test_editing_answer_keeps_history_and_supersedes_old_followups(self) -> None:
        session = await self._create()
        first_followup = decision(
            "Size selection", "Will customers select sizes?", required=False,
            related_requirement_id="DEC-001",
        )
        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(return_value=[first_followup]),
        ):
            await self._submit(
                UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(answer="Clothing")
            )

        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(return_value=[]),
        ):
            edited = await self._submit(
                UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(answer="Footwear")
            )

        self.assertEqual(edited.requirements[1].client_answer, "Footwear")
        self.assertEqual(len(edited.questions[0].history), 2)
        self.assertEqual(edited.questions[0].history[1].previous_answer, "Clothing")
        self.assertEqual(edited.questions[0].history[1].answer, "Footwear")
        self.assertFalse(edited.questions[1].active)
        self.assertFalse(edited.requirements[2].active)
        self.assertEqual(edited.progress.total_questions, 1)
        self.assertEqual(edited.progress.completion_status, "complete")
        self.assertEqual(edited.revision, 2)

    async def test_optional_question_can_be_skipped_without_confirmation(self) -> None:
        session = await self._create([decision(required=False)])
        generate_followups = AsyncMock()
        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=generate_followups,
        ):
            result = await self._submit(
                UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(skipped=True)
            )

        self.assertTrue(result.questions[0].skipped)
        self.assertEqual(result.requirements[1].status, "missing")
        self.assertIsNone(result.requirements[1].client_answer)
        self.assertEqual(result.progress.skipped_questions, 1)
        self.assertEqual(result.progress.completion_status, "complete")
        generate_followups.assert_not_awaited()

    async def test_important_question_is_skippable_and_priority_is_preserved(self) -> None:
        proposal = {
            **decision("Content maintenance", "Who will update the studio blog?", required=False),
            "required": None,
            "priority": "important",
        }
        session = await self._create([proposal])
        result = await self._submit(
            UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(skipped=True)
        )

        self.assertEqual(result.questions[0].priority, "important")
        self.assertFalse(result.questions[0].required)
        self.assertTrue(result.questions[0].skipped)
        self.assertEqual(result.requirements[1].priority, "important")
        self.assertEqual(result.requirements[1].status, "missing")

    async def test_followups_cannot_exceed_session_question_capacity(self) -> None:
        proposals = [
            decision(
                f"Decision {index}",
                f"Which option should decision {index} use?",
                required=False,
            )
            for index in range(1, 13)
        ]
        session = await self._create(proposals)
        generate_followups = AsyncMock(return_value=[decision("Extra", "Should there be an extra option?", required=False)])

        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=generate_followups,
        ):
            result = await self._submit(
                UUID(session.session_id),
                "Q-001",
                SubmitClarificationAnswerRequest(answer="Option one"),
            )

        self.assertEqual(len(result.questions), 12)
        generate_followups.assert_not_awaited()

    async def test_required_question_cannot_be_skipped(self) -> None:
        session = await self._create()
        with self.assertRaisesRegex(InvalidInputError, "cannot be skipped"):
            await self._submit(
                UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(skipped=True)
            )
        stored = self.collection.find_one({"_id": session.session_id})
        self.assertIsNone(stored["questions"][0]["answer"])

    async def test_unknown_session_and_question_are_rejected(self) -> None:
        with self.assertRaises(NotFoundError):
            await get_clarification_session(UUID("00000000-0000-0000-0000-000000000001"), TEST_CLIENT)
        session = await self._create()
        with self.assertRaises(NotFoundError):
            await self._submit(
                UUID(session.session_id), "Q-999", SubmitClarificationAnswerRequest(answer="Clothing")
            )

    async def test_malformed_ai_output_is_rejected_without_persisting(self) -> None:
        malformed = initial_analysis([{"decision": "incomplete"}])
        ai_patch, evidence_patch = self._initial_ai_patches(malformed)
        with ai_patch, evidence_patch:
            with self.assertRaises(StructuredOutputError):
                await create_clarification_session(PROJECT_DESCRIPTION, TEST_CLIENT)
        self.assertEqual(self.collection.documents, {})

    async def test_ai_cannot_replace_the_original_project_description(self) -> None:
        changed_request = initial_analysis()
        changed_request["project_description"] = "A changed project description."
        ai_patch, evidence_patch = self._initial_ai_patches(changed_request)
        with ai_patch, evidence_patch:
            with self.assertRaises(StructuredOutputError):
                await create_clarification_session(PROJECT_DESCRIPTION, TEST_CLIENT)
        self.assertEqual(self.collection.documents, {})

    async def test_mongodb_unavailable_prevents_session_ai_generation(self) -> None:
        with (
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=None),
            patch("app.services.clarification_session_service.analyze_clarification_session", new=AsyncMock()) as analyze,
        ):
            with self.assertRaises(DatabaseError):
                await create_clarification_session(PROJECT_DESCRIPTION, TEST_CLIENT)
        analyze.assert_not_awaited()


class TestClarificationSessionRoutes(unittest.TestCase):
    def setUp(self) -> None:
        override_route_auth(TEST_CLIENT)

    def tearDown(self) -> None:
        clear_route_auth_overrides()

    def test_create_session_api_returns_the_session_shape(self) -> None:
        response_model = ClarificationSessionResponse(
            session_id="00000000-0000-0000-0000-000000000001",
            original_request=PROJECT_DESCRIPTION,
            requirements=[
                SessionRequirement(
                    id="DEC-001", requirement="Product category", status="missing",
                    reason="Not specified.", information_source="none",
                )
            ],
            questions=[
                SessionQuestion(
                    id="Q-001", requirement_id="DEC-001", question="What products?",
                    why_needed="Plan listings.", suggested_options=["Other"], required=True,
                )
            ],
            current_question=SessionQuestion(
                id="Q-001", requirement_id="DEC-001", question="What products?",
                why_needed="Plan listings.", suggested_options=["Other"], required=True,
            ),
            progress=SessionProgress(
                total_questions=1, answered_questions=0, skipped_questions=0,
                remaining_questions=1, completion_status="in_progress",
            ),
            status="in_progress",
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        with patch(
            "app.api.routes.clarification_session_routes.create_clarification_session",
            new=AsyncMock(return_value=response_model),
        ):
            response = client.post(
                "/api/v1/clarification-sessions",
                json={"project_description": PROJECT_DESCRIPTION},
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["session_id"], response_model.session_id)
        self.assertEqual(response.json()["current_question"]["id"], "Q-001")

    def test_answer_and_get_routes_use_session_and_question_ids(self) -> None:
        session_id = "00000000-0000-0000-0000-000000000001"
        response_model = ClarificationSessionResponse(
            session_id=session_id,
            original_request=PROJECT_DESCRIPTION,
            requirements=[],
            questions=[],
            current_question=None,
            progress=SessionProgress(
                total_questions=0, answered_questions=0, skipped_questions=0,
                remaining_questions=0, completion_status="complete",
            ),
            status="complete",
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        with (
            patch(
                "app.api.routes.clarification_session_routes.submit_clarification_answer",
                new=AsyncMock(return_value=response_model),
            ) as submit,
            patch(
                "app.api.routes.clarification_session_routes.get_clarification_session",
                new=AsyncMock(return_value=response_model),
            ) as retrieve,
        ):
            answer_response = client.put(
                f"/api/v1/clarification-sessions/{session_id}/answers/Q-001",
                json={"answer": "Clothing"},
            )
            get_response = client.get(f"/api/v1/clarification-sessions/{session_id}")

        self.assertEqual(answer_response.status_code, 200)
        self.assertEqual(get_response.status_code, 200)
        self.assertEqual(submit.await_args.args[0], UUID(session_id))
        self.assertEqual(submit.await_args.args[1], "Q-001")
        self.assertEqual(retrieve.await_args.args[0], UUID(session_id))


class TestClarificationDecisionGeneration(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.requirement = ClassifiedRequirement(
            id="REQ-001",
            requirement="An online store",
            status="confirmed",
            reason="The client requested a store.",
            source_quote="online store",
            evidence_support="supports_entire_requirement",
        )

    def test_duplicate_questions_and_unknown_links_are_rejected(self) -> None:
        proposal = ClarificationDecisionDraft(**decision())
        duplicate = ClarificationDecisionDraft(
            **decision("Product category two", " WHAT type of products will the store sell? ")
        )
        with self.assertRaisesRegex(ValueError, "Duplicate clarification question"):
            validate_clarification_decisions([proposal, duplicate], {"REQ-001"})

        invalid_link = ClarificationDecisionDraft(**decision(related_requirement_id="REQ-999"))
        with self.assertRaisesRegex(ValueError, "unknown requirement"):
            validate_clarification_decisions([invalid_link], {"REQ-001"})

    def test_architecture_studio_near_duplicate_requirements_are_deduplicated(self) -> None:
        extracted = [
            ExtractedRequirement(
                requirement="Project case studies and a gallery for each project",
                source_quote="project case studies, a gallery for each project",
            ),
            ExtractedRequirement(
                requirement="A gallery for each project and project case studies",
                source_quote="a gallery for each project, project case studies",
            ),
            ExtractedRequirement(
                requirement="A blog for the architecture studio",
                source_quote="a blog",
            ),
        ]

        deduplicated = deduplicate_extracted_requirements(extracted)

        self.assertEqual(len(deduplicated), 2)
        self.assertEqual(
            deduplicated[0]["source_quote"],
            "project case studies, a gallery for each project",
        )

    def test_unrequested_technical_question_is_rejected_but_business_question_is_allowed(self) -> None:
        architecture_request = (
            "Build a clean website for our architecture studio with project case studies, "
            "a gallery for each project, a blog, and a contact form."
        )
        technical = ClarificationDecisionDraft(
            **{
                **decision("Database choice", "Which database should the website use?", required=False),
                "required": None,
                "priority": "important",
            }
        )
        with self.assertRaisesRegex(ValueError, "technical choices"):
            validate_clarification_decisions(
                [technical], {"REQ-001"}, original_request=architecture_request
            )
        unresolved = ClassifiedRequirement(
            id="REQ-001",
            requirement="Content updates need a decision",
            status="missing",
            reason="The content editor is not specified.",
            source_quote=None,
            evidence_support=None,
        )
        with self.assertRaisesRegex(ValueError, "technical choices"):
            validate_clarification_questions(
                [ClarificationQuestion(
                    question="Which database should the website use?",
                    related_requirement_id="REQ-001",
                )],
                [unresolved],
                architecture_request,
            )

        business = ClarificationDecisionDraft(
            **{
                **decision(
                    "Content updates",
                    "Who will update the project case studies and blog after launch?",
                    required=False,
                ),
                "required": None,
                "priority": "important",
            }
        )
        validate_clarification_decisions(
            [business], {"REQ-001"}, original_request=architecture_request
        )
        self.assertFalse(business.required)
        self.assertEqual(business.priority, "important")

        explicitly_controlled_stack = (
            "Build the site, and we must choose the database technology ourselves."
        )
        validate_clarification_decisions(
            [technical], {"REQ-001"}, original_request=explicitly_controlled_stack
        )

    def test_question_priority_controls_required_compatibility_and_unknown_is_rejected(self) -> None:
        important = ClarificationDecisionDraft(
            **{
                **decision(required=False),
                "required": None,
                "priority": "important",
            }
        )
        self.assertFalse(important.required)
        self.assertEqual(important.priority, "important")

        with self.assertRaises(ValidationError):
            ClarificationDecisionDraft(
                **{
                    **decision(required=False),
                    "required": None,
                    "priority": "urgent",
                }
            )

    async def test_initial_ai_stage_returns_separate_proposals_without_ids_or_status(self) -> None:
        d = decision()
        gemini_result = GeminiClarificationDecisionResult(
            decisions=[GeminiClarificationDecisionDraft(
                decision=d["decision"], reason=d["reason"], question=d["question"],
                why_needed=d["why_needed"], suggested_options=d["suggested_options"],
                priority="required", related_requirement_id=d["related_requirement_id"],
            )]
        )
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=gemini_result))
        state = {
            "project_description": PROJECT_DESCRIPTION,
            "requirements": [self.requirement],
        }
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model) as factory:
            output = await identify_unresolved_decisions(state)

        factory.assert_called_once_with(GeminiClarificationDecisionResult)
        model.ainvoke.assert_awaited_once()
        prompt = model.ainvoke.await_args.args[0]
        self.assertIn("Prioritize", prompt)
        self.assertIn("Adaptive Question Quantity", prompt)
        self.assertIn("Do not ask about database", prompt)
        self.assertIn("Do not include IDs or status values", prompt)
        self.assertIn("online store", prompt)
        self.assertEqual(output["clarification_decisions"][0]["decision"], "Product category")
        self.assertNotIn("id", output["clarification_decisions"][0])
        self.assertNotIn("status", output["clarification_decisions"][0])

    async def test_followup_prompt_uses_exact_answer_and_returns_only_new_decisions(self) -> None:
        d = decision("Size and colour choices", "Will customers choose sizes and colours?",
                     related_requirement_id="DEC-001")
        gemini_result = GeminiClarificationDecisionResult(
            decisions=[GeminiClarificationDecisionDraft(
                decision=d["decision"], reason=d["reason"], question=d["question"],
                why_needed=d["why_needed"], suggested_options=d["suggested_options"],
                priority="required", related_requirement_id=d["related_requirement_id"],
            )]
        )
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=gemini_result))
        context = {
            "original_request": PROJECT_DESCRIPTION,
            "requirements": [],
            "requirement_ids": ["REQ-001"],
            "decision_ids": ["DEC-001"],
            "active_questions": [{"id": "Q-001", "question": "What products?"}],
            "answered_question": {"id": "Q-001", "question": "What products?"},
            "answer": "Clothing",
        }
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model) as factory:
            followups = await generate_clarification_followups(context)

        factory.assert_called_once_with(GeminiClarificationDecisionResult)
        model.ainvoke.assert_awaited_once()
        prompt = model.ainvoke.await_args.args[0]
        self.assertIn('"Clothing"', prompt)
        self.assertIn("only important new decisions", prompt.casefold())
        self.assertEqual(len(followups), 1)
        self.assertEqual(followups[0]["decision"], "Size and colour choices")

    async def test_duplicate_and_unknown_id_followups_are_sanitized_instead_of_failing(self) -> None:
        dup_proposal = ClarificationDecisionDraft(
            **decision("Dup", "What products?", related_requirement_id="REQ-999")
        )
        valid_proposal = ClarificationDecisionDraft(
            **decision(
                "Size and colour choices",
                "Will customers choose sizes and colours?",
                related_requirement_id="REQ-999",
            )
        )
        result = ClarificationDecisionResult(decisions=[dup_proposal, valid_proposal])
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=result))
        context = {
            "original_request": PROJECT_DESCRIPTION,
            "requirements": [],
            "requirement_ids": ["REQ-001"],
            "decision_ids": ["DEC-001"],
            "active_questions": [{"id": "Q-001", "question": "What products?"}],
            "answered_question": {"id": "Q-001", "question": "What products?"},
            "answer": "Clothing",
        }
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model):
            followups = await generate_clarification_followups(context)

        self.assertEqual(len(followups), 1)
        self.assertEqual(followups[0]["decision"], "Size and colour choices")
        self.assertIsNone(followups[0]["related_requirement_id"])


class TestClarificationFollowupResilience(TestClarificationSessionService):
    async def test_answer_is_persisted_when_followup_generation_fails(self) -> None:
        session = await self._create()
        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(side_effect=RuntimeError("Gemini 503")),
        ):
            updated = await self._submit(
                UUID(session.session_id), "Q-001", SubmitClarificationAnswerRequest(answer="Clothing")
            )
        self.assertEqual(updated.questions[0].answer, "Clothing")
        self.assertEqual(updated.requirements[1].status, "confirmed")
        self.assertEqual(updated.requirements[1].client_answer, "Clothing")
        self.assertEqual(updated.progress.completion_status, "complete")


if __name__ == "__main__":
    unittest.main()
