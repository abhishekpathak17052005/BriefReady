"""Tests for Agent 1 requirements intelligence, multi-select, approvals, change history, and Agent 2 contract."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT


class MemoryCollection:
    def __init__(self, documents=()):
        self.documents = {}
        for doc in documents:
            item = deepcopy(doc)
            self.documents[item["_id"]] = item

    @staticmethod
    def _matches(document, query):
        for key, expected in query.items():
            actual = document.get(key)
            if isinstance(expected, list):
                if actual != expected and not (isinstance(actual, list) and all(x in actual for x in expected)):
                    return False
            elif isinstance(actual, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True

    def find_one(self, query, projection=None):
        return next(
            (deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)),
            None,
        )

    def insert_one(self, document):
        doc = deepcopy(document)
        self.documents[doc["_id"]] = doc

    def replace_one(self, query, document, upsert=False):
        for key, doc in self.documents.items():
            if self._matches(doc, query):
                self.documents[key] = deepcopy(document)
                return type("Result", (), {"matched_count": 1})()
        if upsert:
            self.documents[document["_id"]] = deepcopy(document)
            return type("Result", (), {"matched_count": 1})()
        return type("Result", (), {"matched_count": 0})()

    def delete_one(self, query):
        for key, doc in list(self.documents.items()):
            if self._matches(doc, query):
                del self.documents[key]
                return type("Result", (), {"deleted_count": 1})()
        return type("Result", (), {"deleted_count": 0})()


def _csrf_headers(client: TestClient) -> dict[str, str]:
    res = client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def test_multiselect_clarification_proceed_unresolved_spec_approvals_history_and_contract(monkeypatch):
    sessions = MemoryCollection()
    briefs = MemoryCollection()
    for mod in (
        "app.database.mongodb",
        "app.services.clarification_session_service",
        "app.services.clarification_brief_service",
        "app.security.resource_access",
    ):
        monkeypatch.setattr(f"{mod}.clarification_sessions_collection", lambda: sessions, raising=False)
        monkeypatch.setattr(f"{mod}.briefs_collection", lambda: briefs, raising=False)

    request_text = "Build a customer portal for patients with online booking."
    mock_initial = {
        "project_description": request_text,
        "extracted_requirements": [
            {"id": "REQ-001", "requirement": "Customer portal with online booking", "source_quote": "customer portal for patients with online booking"},
            {"id": "REQ-002", "requirement": "Fast modern experience", "source_quote": "Build a customer portal"},
        ],
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Customer portal with online booking",
                "status": "confirmed",
                "reason": "Explicitly requested by the client.",
                "source_quote": "customer portal for patients with online booking",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002",
                "requirement": "Fast modern experience",
                "status": "unclear",
                "reason": "Performance expectation is vague and needs detail.",
                "source_quote": "Build a customer portal",
                "evidence_support": "too_vague",
            },
        ],
        "decisions": [
            {
                "decision": "Supported notification channels",
                "reason": "Need to know which channels patients receive.",
                "question": "Which booking notification channels do you need?",
                "why_needed": "Defines messaging integrations.",
                "suggested_options": ["Email", "SMS", "In-app"],
                "allow_multiple": True,
                "required": True,
                "related_requirement_id": "REQ-001",
            },
            {
                "decision": "Calendar sync preference",
                "reason": "Optional calendar sync wasn't specified.",
                "question": "Do you want external calendar sync?",
                "why_needed": "Helps plan optional integration.",
                "suggested_options": ["Google Calendar", "No sync needed"],
                "allow_multiple": False,
                "required": False,
                "related_requirement_id": "REQ-001",
            },
        ],
    }

    async def fake_validate(_req, items):
        out = deepcopy(items)
        for item in out:
            item.pop("evidence_support", None)
            item["evidence"] = {"verified": item["status"] == "confirmed"}
        return out

    mock_plan = {
        "title": "Patient Portal PRD",
        "overview": "Draft awaiting client review for online booking portal.",
        "scope": "Patient portal with confirmed notification channels.",
        "problem_statement": "Patients lack online self-service scheduling.",
        "objectives": ["Enable online appointment requests"],
        "target_users": ["Patients", "Clinic reception staff"],
        "user_roles_and_permissions": ["Patient: request & view appointments"],
        "features_and_modules": ["Booking scheduler", "Notification sender"],
        "non_functional_requirements": ["Responsive web interface"],
        "technical_requirements": ["Authenticated portal session"],
        "dependencies": ["Email/SMS notification delivery provider"],
        "assumptions": ["Clinic hours follow a single local timezone unless clarified."],
        "deliverables": ["Patient booking web portal"],
        "acceptance_criteria": ["Patients can submit online booking requests."],
        "out_of_scope": [],
    }

    with (
        patch.dict(app.dependency_overrides, {current_user: (lambda: TEST_CLIENT)}),
        patch("app.services.clarification_session_service.analyze_clarification_session", new=AsyncMock(return_value=mock_initial)),
        patch("app.services.clarification_session_service.validate_requirements", new=AsyncMock(side_effect=fake_validate)),
        patch("app.services.clarification_session_service.generate_clarification_followups", new=AsyncMock(return_value=[])),
        patch("app.services.clarification_brief_service.generate_clarification_project_brief", new=AsyncMock(return_value=mock_plan)),
        patch("app.services.clarification_brief_service.validate_requirements", new=AsyncMock(side_effect=fake_validate)),
    ):
        client = TestClient(app, raise_server_exceptions=False)
        csrf = _csrf_headers(client)

        created = client.post(
            "/api/v1/clarification-sessions",
            headers=csrf,
            json={"project_description": request_text},
        )
        assert created.status_code == 201
        session = created.json()
        session_id = session["session_id"]
        assert session["questions"][0]["allow_multiple"] is True

        # Cannot proceed before answering required Q-001
        blocked = client.post(
            f"/api/v1/clarification-sessions/{session_id}/generate-brief?allow_unresolved=true",
            headers=csrf,
        )
        assert blocked.status_code == 422

        # Answer multi-select Q-001 cleanly
        answered = client.put(
            f"/api/v1/clarification-sessions/{session_id}/answers/Q-001",
            headers=csrf,
            json={"selected_options": ["Email", "SMS"]},
        )
        assert answered.status_code == 200
        ans_body = answered.json()
        assert ans_body["questions"][0]["selected_options"] == ["Email", "SMS"]
        assert ans_body["questions"][0]["answer"] == "Email, SMS"
        dec_001 = next(r for r in ans_body["requirements"] if r["id"] == "DEC-001")
        assert dec_001["status"] == "confirmed"
        assert dec_001["information_source"] == "client_answer"

        # Now client can proceed to generate brief while Q-002 (optional) remains unresolved
        generated = client.post(
            f"/api/v1/clarification-sessions/{session_id}/generate-brief?allow_unresolved=true",
            headers=csrf,
        )
        assert generated.status_code == 200
        brief = generated.json()
        assert brief["proceeded_with_unresolved"] is True
        assert brief["design_parameters"] == []
        assert brief["problem_statement"] == "Patients lack online self-service scheduling."
        assert brief["assumptions"] == ["Clinic hours follow a single local timezone unless clarified."]
        assert any(u["requirement_id"] == "DEC-002" for u in brief["unresolved_decisions"])
        assert len(brief["change_history"]) == 1
        assert brief["change_history"][0]["action"] == "generated"
        assert brief["change_history"][0]["actor_id"] == TEST_CLIENT.id

        # Approve individual sections and verify change history & overall draft_status
        partial_approve = client.patch(
            f"/api/v1/clarification-sessions/{session_id}/brief/approvals",
            headers=csrf,
            json={"section_approvals": {"overview": "approved", "scope": "approved"}, "note": "Looks great"},
        )
        assert partial_approve.status_code == 200
        assert partial_approve.json()["section_approvals"]["overview"]["status"] == "approved"
        assert partial_approve.json()["draft_status"] == "draft_awaiting_client_review"

        full_approve = client.patch(
            f"/api/v1/clarification-sessions/{session_id}/brief/approvals",
            headers=csrf,
            json={
                "section_approvals": {
                    "requirements": "approved",
                    "deliverables": "approved",
                    "acceptance_criteria": "approved",
                    "technical_spec": "approved",
                }
            },
        )
        assert full_approve.status_code == 200
        assert full_approve.json()["draft_status"] == "approved"

        # Editing an approved section records change history and resets that section's approval to draft
        edited = client.put(
            f"/api/v1/clarification-sessions/{session_id}/brief",
            headers=csrf,
            json={
                "title": "Patient Portal PRD (Revised)",
                "overview": brief["brief"]["overview"],
                "scope": brief["brief"]["scope"],
                "deliverables": brief["deliverables"],
                "acceptance_criteria": brief["brief"]["acceptance_criteria"],
                "out_of_scope": [],
                "assumptions": ["Clinic hours follow EST only."],
            },
        )
        assert edited.status_code == 200
        edited_body = edited.json()
        assert edited_body["draft_status"] == "draft_awaiting_client_review"
        assert edited_body["section_approvals"]["overview"]["status"] == "draft"
        assert edited_body["section_approvals"]["technical_spec"]["status"] == "draft"
        assert edited_body["change_history"][-1]["action"] == "updated"
        assert "title" in edited_body["change_history"][-1]["sections_changed"]
        assert "assumptions" in edited_body["change_history"][-1]["sections_changed"]

        # Test Agent 2 Requirements Output Contract
        contract_res = client.get(f"/api/v1/clarification-sessions/{session_id}/requirements-contract")
        assert contract_res.status_code == 200
        contract = contract_res.json()
        assert contract["contract_version"] == "1.0"
        assert [r["id"] for r in contract["confirmed_requirements"]] == ["REQ-001", "DEC-001"]
        assert [r["id"] for r in contract["unclear_requirements"]] == ["REQ-002"]
        assert [r["id"] for r in contract["missing_requirements"]] == ["DEC-002"]
        assert [r["id"] for r in contract["client_approved_decisions"]] == ["DEC-001"]
        assert [q["id"] for q in contract["unresolved_questions"]] == ["Q-002"]
        assert contract["project_scope_and_deliverables"]["deliverables"] == ["Patient booking web portal"]
        assert contract["project_scope_and_deliverables"]["assumptions"] == ["Clinic hours follow EST only."]
        assert "owner_id" not in contract_res.text
        assert "_source_evidence_support" not in contract_res.text

    # Re-approve overview, then regenerate after answering Q-002: approved overview must not be overwritten silently
    with patch.dict(app.dependency_overrides, {current_user: (lambda: TEST_CLIENT)}):
        client.patch(
            f"/api/v1/clarification-sessions/{session_id}/brief/approvals",
            headers=csrf,
            json={"section_approvals": {"overview": "approved"}},
        )
        with (
            patch("app.services.clarification_session_service.generate_clarification_followups", new=AsyncMock(return_value=[])),
            patch(
                "app.services.clarification_brief_service.generate_clarification_project_brief",
                new=AsyncMock(return_value={**mock_plan, "title": "AI Overwritten Title"}),
            ),
            patch("app.services.clarification_brief_service.validate_requirements", new=AsyncMock(side_effect=fake_validate)),
        ):
            client.put(
                f"/api/v1/clarification-sessions/{session_id}/answers/Q-002",
                headers=csrf,
                json={"answer": "Google Calendar"},
            )
            regen = client.post(
                f"/api/v1/clarification-sessions/{session_id}/generate-brief",
                headers=csrf,
            )
            assert regen.status_code == 200
            assert regen.json()["brief"]["title"] == "Patient Portal PRD (Revised)"

    # Assigned freelancer can read requirements contract (read-only), cannot mutate approvals; foreign client gets 404
    sessions.documents[session_id]["assigned_freelancer_ids"] = [TEST_FREELANCER.id]
    with patch.dict(app.dependency_overrides, {current_user: (lambda: TEST_FREELANCER)}):
        f_client = TestClient(app, raise_server_exceptions=False)
        f_csrf = _csrf_headers(f_client)
        assert f_client.get(f"/api/v1/clarification-sessions/{session_id}/requirements-contract").status_code == 200
        assert f_client.patch(
            f"/api/v1/clarification-sessions/{session_id}/brief/approvals",
            headers=f_csrf,
            json={"section_approvals": {"overview": "approved"}},
        ).status_code == 404

    with patch.dict(app.dependency_overrides, {current_user: (lambda: TEST_OTHER_CLIENT)}):
        o_client = TestClient(app, raise_server_exceptions=False)
        assert o_client.get(f"/api/v1/clarification-sessions/{session_id}/requirements-contract").status_code == 404


def test_unspecified_visual_choices_are_optional_and_do_not_create_quiz_questions():
    from ai_engine.app.nodes.design_parameters import (
        append_missing_design_decisions,
        evaluate_design_parameters,
    )
    # A basic website can proceed without forcing clients to choose colors, fonts, or motion.
    state = append_missing_design_decisions(
        {
            "project_description": "Build a clean architecture studio website with case studies and a contact form.",
            "requirements": [],
            "clarification_decisions": [],
        }
    )
    assert state == {}

    # 2. Request that already specifies theme colors, fonts, and 3D website skips redundant questions.
    explicit_state = append_missing_design_decisions(
        {
            "project_description": (
                "Build a dark theme studio website using Playfair Display font and interactive 3D Three.js animations."
            ),
            "requirements": [],
            "clarification_decisions": [],
        }
    )
    assert explicit_state == {}

    # Omitted styling remains visible as optional context, not as missing project scope.
    rollback_eval = evaluate_design_parameters(
        "Build a clean website for our architecture studio.",
        [],
    )
    assert len(rollback_eval) == 3
    assert all(item["status"] == "not_specified" for item in rollback_eval)
    assert all("optional design-stage choice" in item["note"] for item in rollback_eval)
