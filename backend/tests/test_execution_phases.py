"""Tests for AI-generated serial execution phases, strict sequential completion, and freelancer emails."""

import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from app.main import app
from app.schemas.auth_schema import AuthUser
from ai_engine.app.nodes.execution_phases import _deterministic_fallback_phases
from app.services.clarification_session_service import session_response_from_document
from app.services.execution_phase_service import _build_phase_context
from tests.auth_test_helpers import (
    TEST_CLIENT,
    TEST_FREELANCER,
    clear_route_auth_overrides,
    override_route_auth,
)
from tests.test_feasibility_service import FakeCollection, make_session_document


class _ReplaceAwareCollection(FakeCollection):
    def find_one(self, query: dict) -> dict | None:
        for doc in self.documents.values():
            matched = True
            for key, value in query.items():
                doc_val = doc.get(key)
                if isinstance(doc_val, list) and not isinstance(value, list):
                    if value not in doc_val:
                        matched = False
                        break
                elif doc_val != value:
                    matched = False
                    break
            if matched:
                return doc
        return None

    def replace_one(self, query: dict, replacement: dict, upsert: bool = False):
        key = query.get("_id")
        if key in self.documents or upsert:
            self.documents[key] = replacement
        return type("Result", (), {"matched_count": 1 if key in self.documents else 0})()


client = TestClient(app, raise_server_exceptions=False)


class TestSerialExecutionPhases(unittest.TestCase):
    def setUp(self) -> None:
        self.sessions = _ReplaceAwareCollection()
        self.phases = _ReplaceAwareCollection()
        self.session_doc = make_session_document(answer="Need admin CMS and Stripe billing.")
        self.session_doc["assigned_freelancer_ids"] = [TEST_FREELANCER.id]
        self.sessions.insert_one(self.session_doc)
        self.session_id = self.session_doc["session_id"]

    def tearDown(self) -> None:
        clear_route_auth_overrides()

    def test_fallback_phases_use_only_brief_scope(self) -> None:
        phases = _deterministic_fallback_phases(
            {
                "project_title": "Clinic appointment portal",
                "original_request": "Build a clinic appointment website.",
                "project_brief": {
                    "requirements": [
                        {
                            "requirement": "Patients can filter doctors by specialty",
                            "status": "confirmed",
                        }
                    ],
                    "deliverables": [
                        "Doctor profile pages",
                        "Appointment request confirmation",
                    ],
                    "out_of_scope": ["Online payments"],
                },
            }
        )

        self.assertGreaterEqual(len(phases), 5)
        self.assertLessEqual(len(phases), 10)
        planned_scope = " ".join(
            [phase["title"] + " " + phase["description"] + " " + " ".join(phase["deliverables"])
             for phase in phases]
        ).lower()
        self.assertIn("filter doctors by specialty", planned_scope)
        self.assertIn("doctor profile pages", planned_scope)
        self.assertIn("appointment request confirmation", planned_scope)
        self.assertNotIn("online payments", planned_scope)
        self.assertTrue(
            all(phase["estimated_duration"] == "Needs project-specific estimate" for phase in phases)
        )

    def test_phase_context_includes_structured_project_brief(self) -> None:
        raw_session = make_session_document(generated_brief_id="brief-123")
        session_model = session_response_from_document(raw_session)
        briefs = _ReplaceAwareCollection()
        briefs.documents["brief-123"] = {
            "brief_id": "brief-123",
            "brief_version": 2,
            "brief": {
                "title": "Clinic appointment portal",
                "overview": "Help patients find doctors.",
                "scope": "Patients can browse and request appointments.",
                "acceptance_criteria": ["A patient can submit an appointment request."],
            },
            "requirements": [
                {
                    "requirement": "Filter doctors by specialty",
                    "status": "confirmed",
                }
            ],
            "deliverables": ["Doctor directory", "Appointment request form"],
            "out_of_scope": ["Online payments"],
            "technical_requirements": ["Use the existing clinic directory API"],
        }
        with patch(
            "app.services.execution_phase_service.briefs_collection",
            return_value=briefs,
        ):
            context = _build_phase_context(raw_session, session_model)

        self.assertEqual(context["project_title"], "Clinic appointment portal")
        self.assertEqual(context["project_brief"]["brief_version"], 2)
        self.assertEqual(
            context["project_brief"]["requirements"][0]["requirement"],
            "Filter doctors by specialty",
        )
        self.assertEqual(
            context["project_brief"]["acceptance_criteria"],
            ["A patient can submit an appointment request."],
        )
        self.assertEqual(context["project_brief"]["out_of_scope"], ["Online payments"])
        self.assertEqual(
            context["project_brief"]["technical_requirements"],
            ["Use the existing clinic directory API"],
        )

    def test_serial_order_ai_phases_and_completion_email_to_freelancer(self) -> None:
        unassigned = AuthUser(
            id="freelancer-unassigned",
            full_name="Unassigned Dev",
            email="unassigned@example.com",
            role="FREELANCER",
            status="ACTIVE",
        )
        override_route_auth(TEST_FREELANCER)
        project_phases = [
            {
                "order": 1,
                "title": "Doctor directory and consultation hours",
                "description": "Deliver the clinic's doctor listings and consultation timings.",
                "deliverables": ["Doctor directory", "Consultation timings"],
                "estimated_duration": "Needs project-specific estimate",
            },
            {
                "order": 2,
                "title": "Patient appointment requests",
                "description": "Implement the appointment request flow specified in the project brief.",
                "deliverables": ["Appointment request form"],
                "estimated_duration": "Needs project-specific estimate",
            },
        ]
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.execution_phase_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.execution_phase_service.project_execution_phases_collection", return_value=self.phases),
            patch("app.services.execution_phase_service.briefs_collection", return_value=None),
            patch(
                "app.services.execution_phase_service._generate_ai_execution_phases",
                return_value={"phases": project_phases, "generation_source": "gemini_ai"},
            ),
            patch("app.services.execution_phase_service.queue_transactional_email", return_value=True) as mock_email,
            patch("app.services.execution_phase_service.notify_project_participants") as mock_notify,
        ):
            # 1. GET generates phases based on this project's clinic and appointment scope.
            plan_res = client.get(f"/api/v1/clarification-sessions/{self.session_id}/phases")
            self.assertEqual(plan_res.status_code, 200, plan_res.text)
            plan = plan_res.json()
            self.assertEqual(plan["total_count"], 2)
            self.assertEqual(plan["completed_count"], 0)
            self.assertEqual(plan["current_phase_order"], 1)
            titles = [p["title"].lower() for p in plan["phases"]]
            self.assertIn("doctor", titles[0])
            self.assertIn("appointment", titles[1])
            self.assertEqual(plan["phases"][0]["status"], "in_progress")
            self.assertEqual(plan["phases"][1]["status"], "pending")

            # 2. Skipping ahead to Phase 2 before Phase 1 is rejected with 409 Conflict.
            skip_res = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-2/complete",
                json={"completion_note": "Trying out of order"},
            )
            self.assertEqual(skip_res.status_code, 409, skip_res.text)

            # 3. Unassigned freelancer gets 404; client owner gets 403 when trying to complete freelancer phase.
            override_route_auth(unassigned)
            self.assertEqual(
                client.post(f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-1/complete", json={}).status_code,
                404,
            )
            override_route_auth(TEST_CLIENT)
            self.assertEqual(
                client.post(f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-1/complete", json={}).status_code,
                403,
            )

            # 4. Assigned freelancer marks Phase 1 complete -> Phase 2 unlocks and email is sent to freelancer.
            override_route_auth(TEST_FREELANCER)
            done1 = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-1/complete",
                json={"completion_note": "OpenAPI and DB schemas finalized."},
            )
            self.assertEqual(done1.status_code, 200, done1.text)
            updated = done1.json()
            self.assertEqual(updated["completed_count"], 1)
            self.assertEqual(updated["current_phase_order"], 2)
            self.assertEqual(updated["phases"][0]["status"], "completed")
            self.assertTrue(updated["phases"][0]["email_sent"])
            self.assertEqual(updated["phases"][0]["email_recipient"], TEST_FREELANCER.email)
            self.assertEqual(updated["phases"][1]["status"], "in_progress")

            mock_email.assert_called_once()
            email_kwargs = mock_email.call_args.kwargs
            self.assertEqual(email_kwargs["recipient"], TEST_FREELANCER.email)
            self.assertIn("Phase 1", email_kwargs["subject"])
            self.assertIn("Phase 1", email_kwargs["text"])
            mock_notify.assert_called_once()

            # 5. Completing Phase 1 again fails cleanly with 409; Phase 2 can now be completed.
            dup_res = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-1/complete",
                json={},
            )
            self.assertEqual(dup_res.status_code, 409)
            done2 = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/phases/PHASE-2/complete",
                json={"completion_note": "Frontend routes and state wired."},
            )
            self.assertEqual(done2.status_code, 200, done2.text)
            self.assertEqual(done2.json()["completed_count"], 2)
            self.assertIsNone(done2.json()["current_phase_order"])

    def test_get_regenerates_unstarted_legacy_plan(self) -> None:
        self.phases.insert_one(
            {
                "_id": self.session_id,
                "session_id": self.session_id,
                "project_title": "Assigned Project",
                "generation_source": "deterministic_fallback",
                "phases": [
                    {
                        "phase_id": "PHASE-1",
                        "order": 1,
                        "title": "API & Data Architecture Design",
                        "description": "Old generic phase",
                        "deliverables": ["Generic API specification"],
                        "estimated_duration": "1 week",
                        "status": "in_progress",
                    }
                ],
                "created_at": self.session_doc["created_at"],
                "updated_at": self.session_doc["updated_at"],
            }
        )
        override_route_auth(TEST_FREELANCER)
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.execution_phase_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.execution_phase_service.project_execution_phases_collection", return_value=self.phases),
            patch("app.services.execution_phase_service.briefs_collection", return_value=None),
            patch(
                "app.services.execution_phase_service._generate_ai_execution_phases",
                return_value={
                    "phases": [
                        {
                            "order": 1,
                            "title": "Clinic doctor listings",
                            "description": "Implement the requested doctor listings.",
                            "deliverables": ["Doctor directory"],
                            "estimated_duration": "Needs project-specific estimate",
                        }
                    ],
                    "generation_source": "deterministic_fallback",
                },
            ) as mock_generate,
        ):
            response = client.get(f"/api/v1/clarification-sessions/{self.session_id}/phases")

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["phases"][0]["title"], "Clinic doctor listings")
        self.assertTrue(self.phases.documents[self.session_id].get("scope_fingerprint"))
        mock_generate.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
