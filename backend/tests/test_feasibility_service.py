"""Stage 2 tests for feasibility API endpoints, persistence, freshness, and error handling."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from uuid import UUID

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from app.api.dependencies import require_csrf
from app.integrations.ai_integration import IntegrationUnavailable
from tests.auth_test_helpers import TEST_CLIENT, clear_route_auth_overrides, override_route_auth
from app.main import app
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
    SubmitClarificationAnswerRequest,
)
from app.services.clarification_session_service import submit_clarification_answer
from tests.test_feasibility_validation import _sample_raw_report

client = TestClient(app, raise_server_exceptions=False)

SESSION_ID = "b3152411-686f-4b11-a5a8-9b924f55ab7e"
OTHER_SESSION_ID = "c4263522-797a-4c22-b6b9-0c035a66bc8f"
ORIGINAL_REQUEST = (
    "Build a clinic appointment website where patients view doctor listings, "
    "consultation timings, and submit appointment requests. Keep it affordable and complete it quickly."
)


class FakeCollection:
    def __init__(self, *, fail_find: bool = False, fail_insert: bool = False) -> None:
        self.documents: dict[str, dict] = {}
        self.fail_find = fail_find
        self.fail_insert = fail_insert

    def insert_one(self, document: dict):
        if self.fail_insert:
            raise RuntimeError("mongo insert failure: mongodb+srv://user:secret@cluster")
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query: dict) -> dict | None:
        if self.fail_find:
            raise RuntimeError("mongo find failure: mongodb+srv://user:secret@cluster")
        if "_id" in query:
            doc = self.documents.get(query["_id"])
            return deepcopy(doc) if doc is not None else None
        for doc in self.documents.values():
            if all(doc.get(key) == value for key, value in query.items()):
                return deepcopy(doc)
        return None

    def find(self, query: dict) -> list[dict]:
        if self.fail_find:
            raise RuntimeError("mongo query failure: mongodb+srv://user:secret@cluster")
        return [
            deepcopy(doc)
            for doc in self.documents.values()
            if all(doc.get(key) == value for key, value in query.items())
        ]

    def replace_one(self, query: dict, document: dict, upsert: bool = False):
        if self.fail_insert:
            raise RuntimeError("mongo replace failure: mongodb+srv://user:secret@cluster")
        current = self.documents.get(query["_id"])
        if current is None:
            if upsert:
                self.documents[query["_id"]] = deepcopy(document)
                return SimpleNamespace(matched_count=1)
            return SimpleNamespace(matched_count=0)
        if "revision" in query and current.get("revision", 0) != query["revision"]:
            return SimpleNamespace(matched_count=0)
        self.documents[query["_id"]] = deepcopy(document)
        return SimpleNamespace(matched_count=1)


def make_session_document(
    *,
    session_id: str = SESSION_ID,
    revision: int = 1,
    answer: str = "I don't know yet",
    skipped: bool = False,
    generated_brief_id: str | None = None,
) -> dict:
    now = datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc)
    requirements = [
        SessionRequirement(
            id="REQ-001",
            requirement="Display doctor listings and consultation timings",
            status="confirmed",
            reason="Explicitly requested.",
            source_quote="doctor listings, consultation timings",
            evidence={"verified": True, "method": "exact_substring"},
            information_source="original_request",
        ).model_dump(),
        SessionRequirement(
            id="REQ-002",
            requirement="Online appointment request form",
            status="confirmed",
            reason="Explicitly requested.",
            source_quote="submit appointment requests",
            evidence={"verified": True, "method": "exact_substring"},
            information_source="original_request",
        ).model_dump(),
        SessionRequirement(
            id="DEC-001",
            requirement="Target project budget",
            status="missing" if skipped else "confirmed",
            reason="Budget decision.",
            client_answer=None if skipped else answer,
            information_source="none" if skipped else "client_answer",
        ).model_dump(),
    ]
    questions = [
        SessionQuestion(
            id="Q-001",
            requirement_id="DEC-001",
            question="What budget range do you have for this project?",
            why_needed="Helps match scope to spending limits.",
            suggested_options=["₹20,000", "₹50,000", "I don't know yet"],
            required=False,
            answer=None if skipped else answer,
            skipped=skipped,
        ).model_dump()
    ]
    remaining = 0 if (skipped or answer) else 1
    doc = ClarificationSessionResponse(
        session_id=session_id,
        generated_brief_id=generated_brief_id,
        original_request=ORIGINAL_REQUEST,
        requirements=requirements,
        questions=questions,
        current_question=None,
        progress=SessionProgress(
            total_questions=1,
            answered_questions=0 if skipped else 1,
            skipped_questions=1 if skipped else 0,
            remaining_questions=remaining,
            completion_status="complete" if remaining == 0 else "in_progress",
        ),
        status="complete" if remaining == 0 else "in_progress",
        created_at=now,
        updated_at=now,
        revision=revision,
    ).model_dump()
    # MongoDB stores the session document, not API-only derived fields.
    doc.pop("current_question")
    doc["_id"] = session_id
    doc["owner_id"] = TEST_CLIENT.id
    doc["assigned_freelancer_ids"] = []
    doc["_source_evidence_support"] = {"REQ-001": "supports_entire_requirement"}
    return doc


class TestFeasibilityRoutesAndPersistence(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        override_route_auth(TEST_CLIENT)
        self.addCleanup(clear_route_auth_overrides)
        self.sessions = FakeCollection()
        self.reports = FakeCollection()
        self.briefs = FakeCollection()
        self.sessions.insert_one(make_session_document())

        self.patches = [
            patch(
                "app.services.feasibility_service.clarification_sessions_collection",
                return_value=self.sessions,
            ),
            patch(
                "app.services.feasibility_service.feasibility_reports_collection",
                return_value=self.reports,
            ),
            patch(
                "app.services.feasibility_service.briefs_collection",
                return_value=self.briefs,
            ),
            patch(
                "app.services.clarification_session_service.clarification_sessions_collection",
                return_value=self.sessions,
            ),
        ]
        for active_patch in self.patches:
            active_patch.start()
            self.addCleanup(active_patch.stop)

    def test_plan_approval_update_requires_csrf(self) -> None:
        app.dependency_overrides.pop(require_csrf, None)
        response = client.patch(
            f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility/approvals",
            json={"approve_plan": True},
        )
        self.assertEqual(response.status_code, 403)

    def test_post_assesses_validates_and_persists_report_with_session_revision(self) -> None:
        session_before = deepcopy(self.sessions.documents[SESSION_ID])
        ai_mock = AsyncMock(return_value=_sample_raw_report())

        with patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock):
            response = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["session_id"], SESSION_ID)
        self.assertEqual(body["session_revision"], 1)
        self.assertEqual(body["report_version"], 1)
        self.assertEqual(body["requirements_contract_version"], "1.0")
        self.assertTrue(body["report_id"].startswith("FEAS-"))
        self.assertFalse(body["is_stale"])
        self.assertIsNone(body["stale_reason"])
        self.assertEqual(body["overall_verdict"], "insufficient_information")
        self.assertEqual(body["technical_feasibility"]["status"], "feasible")
        self.assertEqual(body["recommendations"][0]["origin"], "ai_recommendation")
        self.assertFalse(body["recommendations"][0]["approved_by_client"])
        self.assertIn("created_at", body)
        self.assertIn("updated_at", body)

        # Stored in MongoDB without mutating session data or leaking internal fields.
        stored_id = f"feasibility-session:{SESSION_ID}:v001"
        self.assertIn(stored_id, self.reports.documents)
        self.assertEqual(self.sessions.documents[SESSION_ID], session_before)
        sent_context = ai_mock.await_args.args[0]
        self.assertNotIn("_source_evidence_support", sent_context)
        self.assertIn("constraint_facts", sent_context)
        self.assertEqual(sent_context["original_request"], ORIGINAL_REQUEST)
        approved_decision = next(
            item for item in sent_context["requirements"] if item["id"] == "DEC-001"
        )
        self.assertEqual(approved_decision["information_source"], "client_answer")
        self.assertEqual(approved_decision["client_answer"], "I don't know yet")
        self.assertFalse(sent_context["constraint_facts"]["budget_provided"])

    def test_get_returns_latest_report_and_404_when_none_exists(self) -> None:
        self.assertNotIn("current_question", self.sessions.documents[SESSION_ID])
        missing_report = client.get(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(missing_report.status_code, 404)
        self.assertEqual(missing_report.json()["error"]["code"], "NOT_FOUND")

        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(return_value=_sample_raw_report()),
        ):
            created_v1 = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility").json()
            created_v2 = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility",
                json={"force_refresh": True},
            ).json()

        self.assertEqual(created_v1["report_version"], 1)
        self.assertEqual(created_v2["report_version"], 2)
        self.assertEqual(len(self.reports.documents), 2)

        fetched = client.get(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.json()["report_id"], created_v2["report_id"])
        self.assertEqual(fetched.json()["report_version"], 2)

    def test_invalid_or_missing_session_returns_clean_errors(self) -> None:
        invalid_uuid = client.post("/api/v1/clarification-sessions/not-a-uuid/feasibility")
        self.assertEqual(invalid_uuid.status_code, 422)
        self.assertEqual(invalid_uuid.json()["error"]["code"], "VALIDATION_ERROR")

        missing_post = client.post(f"/api/v1/clarification-sessions/{OTHER_SESSION_ID}/feasibility")
        self.assertEqual(missing_post.status_code, 404)
        self.assertEqual(missing_post.json()["error"]["code"], "NOT_FOUND")

        missing_get = client.get(f"/api/v1/clarification-sessions/{OTHER_SESSION_ID}/feasibility")
        self.assertEqual(missing_get.status_code, 404)
        self.assertEqual(missing_get.json()["error"]["code"], "NOT_FOUND")

    def test_ai_and_provider_failures_redacted_cleanly(self) -> None:
        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(side_effect=IntegrationUnavailable("secret module path should stay hidden")),
        ):
            unavailable = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(unavailable.status_code, 503)
        self.assertEqual(unavailable.json()["error"]["message"], "AI feasibility service is unavailable")
        self.assertNotIn("secret module path", unavailable.text)

        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(side_effect=RuntimeError("GEMINI_API_KEY=leak-token provider timeout")),
        ):
            provider_err = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(provider_err.status_code, 502)
        self.assertEqual(provider_err.json()["error"]["code"], "AI_PROCESSING_ERROR")
        self.assertNotIn("leak-token", provider_err.text)

        # Invalid schema from AI also becomes 502 AI_PROCESSING_ERROR without persisting anything.
        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(return_value={"overall_verdict": "feasible"}),
        ):
            malformed = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(malformed.status_code, 502)
        self.assertEqual(malformed.json()["error"]["code"], "AI_PROCESSING_ERROR")
        self.assertEqual(self.reports.documents, {})

    def test_qdrant_unavailable_does_not_block_feasibility_assessment(self) -> None:
        session_before = deepcopy(self.sessions.documents[SESSION_ID])
        ai_mock = AsyncMock(return_value=_sample_raw_report())
        with (
            patch(
                "app.services.feasibility_service.retrieve_knowledge",
                side_effect=RuntimeError("Qdrant connection unavailable"),
            ),
            patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock),
        ):
            response = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["knowledge_retrieval_status"], "error")
        self.assertNotIn("reference_knowledge", ai_mock.await_args.args[0])
        self.assertEqual(self.sessions.documents[SESSION_ID], session_before)

    def test_database_failures_return_503_without_leaking_credentials(self) -> None:
        with patch("app.services.feasibility_service.feasibility_reports_collection", return_value=None):
            disconnected = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(disconnected.status_code, 503)
        self.assertEqual(disconnected.json()["error"]["code"], "DATABASE_ERROR")

        failing_reports = FakeCollection(fail_insert=True)
        with (
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=failing_reports),
            patch(
                "app.services.feasibility_service.assess_project_feasibility",
                new=AsyncMock(return_value=_sample_raw_report()),
            ),
        ):
            insert_err = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(insert_err.status_code, 503)
        self.assertEqual(insert_err.json()["error"]["code"], "DATABASE_ERROR")
        self.assertNotIn("mongodb+srv", insert_err.text)

        failing_read = FakeCollection(fail_find=True)
        with patch("app.services.feasibility_service.feasibility_reports_collection", return_value=failing_read):
            read_err = client.get(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(read_err.status_code, 503)
        self.assertEqual(read_err.json()["error"]["code"], "DATABASE_ERROR")
        self.assertNotIn("mongodb+srv", read_err.text)

    async def test_answer_edit_marks_existing_report_stale_and_preserves_history(self) -> None:
        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(return_value=_sample_raw_report()),
        ):
            v1 = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility").json()
        self.assertFalse(v1["is_stale"])
        self.assertEqual(v1["session_revision"], 1)

        # Client edits Q-001 answer using the real clarification session service.
        with patch(
            "app.services.clarification_session_service.generate_clarification_followups",
            new=AsyncMock(return_value=[]),
        ):
            updated_session = await submit_clarification_answer(
                UUID(SESSION_ID),
                "Q-001",
                SubmitClarificationAnswerRequest(answer="₹20,000"),
                TEST_CLIENT,
            )
        self.assertEqual(updated_session.revision, 2)

        # GET must return v1 marked stale rather than presenting it as current.
        stale_get = client.get(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(stale_get.status_code, 200)
        stale_body = stale_get.json()
        self.assertTrue(stale_body["is_stale"])
        self.assertIsNotNone(stale_body["stale_reason"])
        self.assertEqual(stale_body["report_version"], 1)
        self.assertEqual(stale_body["session_revision"], 1)

        # Re-evaluating creates v2 for revision 2 while keeping v1 in history.
        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(return_value=_sample_raw_report()),
        ):
            v2_resp = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
        self.assertEqual(v2_resp.status_code, 200)
        v2 = v2_resp.json()
        self.assertEqual(v2["report_version"], 2)
        self.assertEqual(v2["session_revision"], 2)
        self.assertFalse(v2["is_stale"])
        self.assertTrue(v2["budget_feasibility"]["budget_provided"])
        self.assertEqual(v2["budget_feasibility"]["stated_budget"], "₹20,000")
        self.assertEqual(len(self.reports.documents), 2)

    def test_repeated_requests_reuse_cached_report_without_extra_ai_calls(self) -> None:
        ai_mock = AsyncMock(return_value=_sample_raw_report())
        with patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock):
            first = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")
            second = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.json()["report_id"], second.json()["report_id"])
        self.assertEqual(first.json()["context_hash"], second.json()["context_hash"])
        self.assertEqual(ai_mock.await_count, 1)
        self.assertEqual(len(self.reports.documents), 1)

        # Explicit constraint override changes context_hash and produces a new version.
        with patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock):
            third = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility",
                json={"stated_budget": "₹20,000"},
            )
        self.assertEqual(third.status_code, 200)
        self.assertEqual(third.json()["report_version"], 2)
        self.assertEqual(ai_mock.await_count, 2)
        self.assertEqual(len(self.reports.documents), 2)

    def test_concurrent_session_change_during_assessment_returns_409_and_does_not_save(self) -> None:
        async def mutate_session_midflight(_context: dict) -> dict:
            self.sessions.documents[SESSION_ID]["revision"] = 99
            return _sample_raw_report()

        with patch(
            "app.services.feasibility_service.assess_project_feasibility",
            new=AsyncMock(side_effect=mutate_session_midflight),
        ):
            conflict = client.post(f"/api/v1/clarification-sessions/{SESSION_ID}/feasibility")

        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(self.reports.documents, {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
