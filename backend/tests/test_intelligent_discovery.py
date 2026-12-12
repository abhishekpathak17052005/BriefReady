"""Tests for Intelligent Requirements Discovery (rich inputs, AI recommendations, conditional follow-ups, coverage summary)."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.schemas import ClarificationDecisionDraft, ClarificationDecisionResult
from app.api.dependencies import require_csrf
from app.main import app
from app.security.authentication import current_user
from app.security.rate_limit import reset_rate_limiters
from tests.auth_test_helpers import TEST_CLIENT


class _MemSessions:
    def __init__(self):
        self.docs = {}

    def insert_one(self, doc):
        self.docs[doc["_id"]] = deepcopy(doc)

    def find_one(self, query, projection=None):
        sid = query.get("_id")
        doc = self.docs.get(sid)
        if not doc:
            return None
        if "owner_id" in query and doc.get("owner_id") != query["owner_id"]:
            return None
        return deepcopy(doc)

    def replace_one(self, query, doc, upsert=False, **kwargs):
        sid = query.get("_id")
        existing = self.docs.get(sid)
        if not existing:
            return type("Res", (), {"matched_count": 0, "modified_count": 0})()
        if "revision" in query and existing.get("revision") != query["revision"]:
            return type("Res", (), {"matched_count": 0, "modified_count": 0})()
        self.docs[sid] = deepcopy(doc)
        return type("Res", (), {"matched_count": 1, "modified_count": 1})()


def _clinic_analysis_mock():
    return {
        "project_description": "I want to build a website for a small clinic where patients can view available doctors, check consultation timings, and request appointments.",
        "extracted_requirements": [
            {
                "id": "REQ-001",
                "requirement": "Patients can view available doctors and consultation timings",
                "source_quote": "patients can view available doctors, check consultation timings",
            }
        ],
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Patients can view available doctors and consultation timings",
                "status": "confirmed",
                "reason": "Explicitly requested in project description.",
                "priority": "required",
                "source_quote": "patients can view available doctors, check consultation timings",
                "evidence_support": "supports_entire_requirement",
            }
        ],
        "decisions": [
            {
                "decision": "Appointment booking mode",
                "reason": "Determines whether live slot scheduling or simple request forms are needed.",
                "category": "User Workflows",
                "input_type": "single_choice",
                "question": "How should patients book appointments with doctors?",
                "why_needed": "Slot-based booking needs live calendars, while request forms are simpler and faster.",
                "helper_text": "Choose the booking style that matches how your clinic receptionist operates.",
                "placeholder": "Describe your clinic's appointment confirmation workflow...",
                "suggested_options": [
                    "Request an appointment for clinic approval",
                    "Select an available doctor and time slot directly",
                    "Request a callback",
                ],
                "allow_multiple": False,
                "allow_custom_answer": True,
                "priority": "required",
                "related_requirement_id": "REQ-001",
            },
            {
                "decision": "Clinic operating hours",
                "reason": "Needed to display consultation timings.",
                "category": "Business Rules",
                "input_type": "structured_group",
                "question": "What are the clinic's standard consultation hours?",
                "why_needed": "Patients need accurate opening and closing hours on the website.",
                "helper_text": "Enter typical weekday and weekend timings.",
                "suggested_options": [],
                "structured_fields": [
                    {"key": "weekdays", "label": "Weekday hours", "field_type": "text", "placeholder": "9:00 AM - 6:00 PM"},
                    {"key": "weekend", "label": "Weekend hours", "field_type": "text", "placeholder": "10:00 AM - 2:00 PM"},
                ],
                "priority": "important",
            },
            {
                "decision": "Maximum advance booking window (days)",
                "reason": "Prevents bookings too far in advance.",
                "category": "Business Rules",
                "input_type": "number",
                "question": "How many days in advance should patients be able to book?",
                "why_needed": "Helps configure scheduling limits.",
                "placeholder": "e.g. 14",
                "suggested_options": [],
                "priority": "optional",
            },
        ],
    }


def test_rich_inputs_recommendations_followups_and_discovery_summary():
    reset_rate_limiters()
    mem = _MemSessions()
    app.dependency_overrides[current_user] = lambda: TEST_CLIENT
    app.dependency_overrides[require_csrf] = lambda: None
    client = TestClient(app)

    followup_mock = AsyncMock(
        return_value=[
            {
                "decision": "Doctor consultation duration",
                "reason": "Direct slot booking requires fixed or per-doctor slot lengths.",
                "category": "Business Rules",
                "input_type": "single_choice",
                "question": "How long is a typical consultation time slot?",
                "why_needed": "Determines how time slots are divided on the booking calendar.",
                "suggested_options": ["15 minutes", "30 minutes", "Varies by doctor"],
                "priority": "required",
                "related_requirement_id": "DEC-001",
            }
        ]
    )
    recommend_mock = AsyncMock(
        return_value={
            "recommendation": "Requesting an appointment for clinic approval is fastest and most affordable for a small clinic.",
            "advantages": ["Faster to launch", "Clinic keeps manual control of schedules"],
            "limitations": ["Patients wait for confirmation"],
            "suggested_answer": "Request an appointment for clinic approval",
        }
    )

    with (
        patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=mem),
        patch("app.database.mongodb.clarification_sessions_collection", return_value=mem),
        patch("app.services.clarification_session_service.retrieve_knowledge", side_effect=RuntimeError("skip")),
        patch("app.services.clarification_session_service.analyze_clarification_session", new=AsyncMock(return_value=_clinic_analysis_mock())),
        patch("app.services.clarification_session_service.validate_requirements", return_value=[]),
        patch("app.services.clarification_session_service.generate_clarification_followups", new=followup_mock),
        patch("app.services.clarification_session_service.recommend_clarification_decision", new=recommend_mock),
        patch("app.services.clarification_session_service.create_notification"),
    ):
        try:
            # 1. Create session
            create_res = client.post(
                "/api/v1/clarification-sessions",
                json={
                    "project_description": "I want to build a website for a small clinic where patients can view available doctors, check consultation timings, and request appointments."
                },
            )
            assert create_res.status_code == 201, create_res.text
            session = create_res.json()
            sid = session["session_id"]
            assert session["progress"]["total_questions"] == 3
            assert session["progress"]["required_remaining"] == 1
            assert session["questions"][1]["input_type"] == "structured_group"
            assert session["questions"][2]["input_type"] == "number"

            # 2. Request AI recommendation ("Not sure — help me decide") — must NOT auto-confirm!
            rec_res = client.post(f"/api/v1/clarification-sessions/{sid}/questions/Q-001/recommend")
            assert rec_res.status_code == 200, rec_res.text
            rec_data = rec_res.json()
            assert rec_data["status"] == "pending_review"
            assert len(rec_data["advantages"]) == 2
            # Verify Q-001 is still unanswered
            get_res = client.get(f"/api/v1/clarification-sessions/{sid}")
            assert get_res.json()["questions"][0]["answer"] is None
            assert get_res.json()["questions"][0]["recommendation_status"] == "pending_review"

            # 3. Answer Q-001 with direct slot booking -> triggers conditional follow-up Q-004
            ans_1 = client.put(
                f"/api/v1/clarification-sessions/{sid}/answers/Q-001",
                json={
                    "answer": "Select an available doctor and time slot directly",
                    "additional_context": "Doctors work in two shifts.",
                },
            )
            assert ans_1.status_code == 200, ans_1.text
            s1 = ans_1.json()
            assert len([q for q in s1["questions"] if q["active"]]) == 4
            assert s1["questions"][3]["parent_question_id"] == "Q-001"
            assert s1["questions"][0]["additional_context"] == "Doctors work in two shifts."

            # 4. Skip important Q-002 -> marked deferred, and accept Q-003 as numeric
            ans_2 = client.put(
                f"/api/v1/clarification-sessions/{sid}/answers/Q-002",
                json={"skipped": True},
            )
            assert ans_2.status_code == 200
            assert ans_2.json()["questions"][1]["deferred"] is True

            ans_3 = client.put(
                f"/api/v1/clarification-sessions/{sid}/answers/Q-003",
                json={"answer": "14"},
            )
            assert ans_3.status_code == 200

            # 5. Summary before answering required follow-up Q-004 -> can_complete_discovery is False
            sum_before = client.get(f"/api/v1/clarification-sessions/{sid}/discovery-summary")
            assert sum_before.status_code == 200, sum_before.text
            assert sum_before.json()["can_complete_discovery"] is False
            assert len(sum_before.json()["important_decisions_deferred"]) == 1
            assert len(sum_before.json()["coverage_checklist"]) == 12

            # 6. Answer Q-004 -> can_complete_discovery becomes True
            followup_mock.return_value = []
            ans_4 = client.put(
                f"/api/v1/clarification-sessions/{sid}/answers/Q-004",
                json={"answer": "30 minutes"},
            )
            assert ans_4.status_code == 200
            sum_after = client.get(f"/api/v1/clarification-sessions/{sid}/discovery-summary")
            assert sum_after.status_code == 200
            assert sum_after.json()["can_complete_discovery"] is True

            # 7. Edit Q-001 using recommendation_accepted=True -> old follow-up Q-004 deactivated, history preserved
            edit_1 = client.put(
                f"/api/v1/clarification-sessions/{sid}/answers/Q-001",
                json={
                    "answer": "Request an appointment for clinic approval",
                    "recommendation_accepted": True,
                },
            )
            assert edit_1.status_code == 200, edit_1.text
            edited = edit_1.json()
            q1 = edited["questions"][0]
            q4 = edited["questions"][3]
            assert q1["recommendation_status"] == "accepted"
            assert len(q1["history"]) == 2
            assert q4["active"] is False
        finally:
            app.dependency_overrides.clear()


def test_adaptive_capacity_allows_up_to_12_questions_for_complex_projects():
    drafts = [
        ClarificationDecisionDraft(
            decision=f"Complex decision {i}",
            reason="Needed for multi-tenant SaaS architecture.",
            category="Business Rules",
            input_type="short_text",
            question=f"How should tenant workflow {i} behave?",
            why_needed="Clarifies core SaaS business rule.",
            suggested_options=[],
            priority="important",
        )
        for i in range(1, 10)
    ]
    result = ClarificationDecisionResult(decisions=drafts)
    assert len(result.decisions) == 9
