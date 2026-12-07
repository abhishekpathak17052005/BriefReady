"""Phase 5 end-to-end HTTP security matrix across CLIENT A, CLIENT B, FREELANCER A, FREELANCER B, and ADMIN using real session cookies and CSRF binding."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import re
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.security import hash_password
from app.main import app
from app.security.rate_limit import reset_rate_limiters


class MemoryCursor(list):
    def sort(self, fields):
        for field, direction in reversed(fields):
            super().sort(key=lambda item: str(item.get(field, "")), reverse=direction < 0)
        return self

    def skip(self, offset):
        del self[:offset]
        return self

    def limit(self, count):
        del self[count:]
        return self


class MemoryCollection:
    def __init__(self, documents=()):
        self.documents = {doc["_id"]: deepcopy(doc) for doc in documents}

    @staticmethod
    def _matches(document, query):
        if "$or" in query and not any(MemoryCollection._matches(document, clause) for clause in query["$or"]):
            return False
        for key, expected in query.items():
            if key == "$or":
                continue
            actual = document.get(key)
            if isinstance(expected, dict):
                if "$gt" in expected:
                    if actual is None or actual <= expected["$gt"]:
                        return False
                if "$regex" in expected:
                    flags = re.IGNORECASE if "i" in str(expected.get("$options", "")) else 0
                    if not isinstance(actual, str) or not re.search(expected["$regex"], actual, flags):
                        return False
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$exists" in expected and (key in document) != expected["$exists"]:
                    return False
                if "$ne" in expected and actual == expected["$ne"]:
                    return False
            elif isinstance(actual, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True

    def find_one(self, query):
        return next((deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)), None)

    def find(self, query, projection=None):
        rows = []
        for doc in self.documents.values():
            if not self._matches(doc, query):
                continue
            if projection:
                rows.append({k: deepcopy(v) for k, v in doc.items() if projection.get(k)})
            else:
                rows.append(deepcopy(doc))
        return MemoryCursor(rows)

    def count_documents(self, query):
        return sum(self._matches(doc, query) for doc in self.documents.values())

    def insert_one(self, document):
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def update_one(self, query, update):
        document = next((doc for doc in self.documents.values() if self._matches(doc, query)), None)
        if document is None:
            return SimpleNamespace(matched_count=0, modified_count=0)
        document.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            document[key] = document.get(key, 0) + value
        return SimpleNamespace(matched_count=1, modified_count=1)

    def replace_one(self, query, document, upsert=False):
        existing = self.find_one(query)
        if existing is None:
            if upsert:
                self.insert_one(document)
                return SimpleNamespace(matched_count=1)
            return SimpleNamespace(matched_count=0)
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(matched_count=1)


def _csrf(client: TestClient) -> dict[str, str]:
    resp = client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200
    return {"X-CSRF-Token": resp.json()["csrf_token"]}


def _register_and_login(full_name: str, email: str, account_type: str) -> tuple[TestClient, str]:
    c = TestClient(app, raise_server_exceptions=False)
    reg = c.post(
        "/api/v1/auth/register",
        headers=_csrf(c),
        json={
            "full_name": full_name,
            "email": email,
            "password": "Strong-Password-123",
            "account_type": account_type,
        },
    )
    assert reg.status_code == 201
    user_id = reg.json()["user"]["id"]
    return c, user_id


def test_full_five_role_cookie_security_and_idor_matrix(monkeypatch):
    reset_rate_limiters()
    now = datetime.now(timezone.utc)
    admin_id = str(uuid4())
    users = MemoryCollection([
        {
            "_id": admin_id,
            "full_name": "Platform Admin",
            "email": "platform-admin@example.com",
            "password_hash": hash_password("Admin-Password-123"),
            "role": "ADMIN",
            "status": "ACTIVE",
            "created_at": now,
            "updated_at": now,
        }
    ])
    auth_sessions = MemoryCollection()
    legacy_id = "44444444-4444-4444-8444-444444444444"
    sessions = MemoryCollection([
        {
            "_id": legacy_id,
            "session_id": legacy_id,
            "original_request": "Legacy project without owner.",
            "requirements": [],
            "questions": [],
            "progress": {
                "total_questions": 0,
                "answered_questions": 0,
                "skipped_questions": 0,
                "remaining_questions": 0,
                "completion_status": "complete",
            },
            "status": "complete",
            "created_at": now,
            "updated_at": now,
            "revision": 0,
        }
    ])
    briefs = MemoryCollection()
    feasibility_reports = MemoryCollection()
    audit_logs = MemoryCollection()

    for mod in (
        "app.database.mongodb",
        "app.services.clarification_session_service",
        "app.services.clarification_brief_service",
        "app.services.feasibility_service",
        "app.services.freelancer_directory_service",
    ):
        for attr, col in (
            ("users_collection", users),
            ("auth_sessions_collection", auth_sessions),
            ("clarification_sessions_collection", sessions),
            ("briefs_collection", briefs),
            ("feasibility_reports_collection", feasibility_reports),
            ("assignment_audit_logs_collection", audit_logs),
        ):
            if hasattr(__import__(mod, fromlist=[attr]), attr):
                monkeypatch.setattr(f"{mod}.{attr}", lambda c=col: c)

    def _seed_project(session_id: str, owner_id: str, title: str):
        brief_id = f"BR-CS-{session_id.replace('-', '').upper()}-V001"
        report_id = f"FEAS-{session_id.replace('-', '').upper()}-V001"
        sessions.insert_one({
            "_id": session_id,
            "session_id": session_id,
            "owner_id": owner_id,
            "assigned_freelancer_ids": [],
            "authorization_revision": 0,
            "generated_brief_id": brief_id,
            "generated_brief_history": [],
            "original_request": f"{title} web platform.",
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Core portal",
                    "status": "confirmed",
                    "reason": "Stated in request.",
                    "source_quote": title,
                    "evidence": {"verified": True},
                    "client_answer": None,
                    "information_source": "original_request",
                    "active": True,
                }
            ],
            "questions": [
                {
                    "id": "Q-001",
                    "requirement_id": "REQ-001",
                    "question": "Preferred hosting?",
                    "why_needed": "Clarification",
                    "suggested_options": ["Managed cloud", "Other"],
                    "required": False,
                    "answer": "Managed cloud",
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
            "created_at": now,
            "updated_at": now,
            "revision": 0,
        })
        briefs.insert_one({
            "_id": f"clarification-session:{session_id}:brief:v1",
            "brief_id": brief_id,
            "brief_version": 1,
            "clarification_session_id": session_id,
            "draft_status": "draft_awaiting_client_review",
            "original_request": f"{title} web platform.",
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Core portal",
                    "status": "confirmed",
                    "reason": "Stated in request.",
                    "source_quote": title,
                    "evidence": {"verified": True},
                    "client_answer": None,
                    "information_source": "original_request",
                }
            ],
            "clarification_questions": [],
            "deliverables": [title],
            "out_of_scope": [],
            "unresolved_decisions": [],
            "missing_information": [],
            "technical_suggestions": [],
            "brief": {"title": title, "overview": "Overview", "scope": "Scope", "acceptance_criteria": []},
            "created_at": now,
            "updated_at": now,
        })
        feasibility_reports.insert_one({
            "_id": f"feasibility-session:{session_id}:v001",
            "report_id": report_id,
            "report_version": 1,
            "session_id": session_id,
            "session_revision": 0,
            "generated_brief_id": brief_id,
            "context_hash": "hash",
            "is_stale": False,
            "stale_reason": None,
            "overall_verdict": "insufficient_information",
            "verdict_summary": "Missing budget and deadline.",
            "information_gaps": ["Budget"],
            "technical_feasibility": {
                "status": "feasible",
                "complexity_level": "low",
                "summary": "Straightforward.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [],
            },
            "budget_feasibility": {
                "status": "insufficient_information",
                "budget_provided": False,
                "summary": "No budget.",
                "cost_drivers": [],
                "risks": [],
            },
            "timeline_feasibility": {
                "status": "insufficient_information",
                "deadline_provided": False,
                "summary": "No deadline.",
                "critical_path_risks": [],
            },
            "dependency_analysis": {"status": "feasible", "summary": "None", "dependencies": []},
            "conflict_detection": {"status": "feasible", "summary": "None", "conflicts": []},
            "recommendations": [],
            "created_at": now,
            "updated_at": now,
        })

    client_a, client_a_id = _register_and_login("Client A", "client-a@example.com", "CLIENT")
    client_b, client_b_id = _register_and_login("Client B", "client-b@example.com", "CLIENT")
    freelancer_a, freelancer_a_id = _register_and_login("Freelancer A", "free-a@example.com", "FREELANCER")
    freelancer_b, _ = _register_and_login("Freelancer B", "free-b@example.com", "FREELANCER")

    admin_client = TestClient(app, raise_server_exceptions=False)
    admin_login = admin_client.post(
        "/api/v1/auth/login",
        headers=_csrf(admin_client),
        json={"email": "platform-admin@example.com", "password": "Admin-Password-123"},
    )
    assert admin_login.status_code == 200

    session_a = str(uuid4())
    session_b = str(uuid4())
    _seed_project(session_a, client_a_id, "Project Alpha")
    _seed_project(session_b, client_b_id, "Project Beta")

    # Disallowed Origin header rejected even with valid CSRF token
    origin_reject = client_a.put(
        f"/api/v1/clarification-sessions/{session_a}/assignments",
        headers={**_csrf(client_a), "Origin": "https://evil.example"},
        json={"assigned_freelancer_ids": [freelancer_a_id]},
    )
    assert origin_reject.status_code == 403

    # Cross-client isolation (CLIENT A cannot access or mutate CLIENT B or legacy ownerless)
    for target in (session_b, legacy_id):
        assert client_a.get(f"/api/v1/clarification-sessions/{target}").status_code == 404
        assert client_a.get(f"/api/v1/clarification-sessions/{target}/brief").status_code == 404
        assert client_a.get(f"/api/v1/clarification-sessions/{target}/feasibility").status_code == 404
        csrf_a = _csrf(client_a)
        assert client_a.put(
            f"/api/v1/clarification-sessions/{target}/answers/Q-001",
            headers=csrf_a,
            json={"answer": "Hacked"},
        ).status_code == 404
        assert client_a.post(f"/api/v1/clarification-sessions/{target}/generate-brief", headers=csrf_a).status_code == 404
        assert client_a.put(
            f"/api/v1/clarification-sessions/{target}/brief",
            headers=csrf_a,
            json={"title": "x", "overview": "x", "scope": "x", "deliverables": [], "acceptance_criteria": [], "out_of_scope": []},
        ).status_code == 404
        assert client_a.put(
            f"/api/v1/clarification-sessions/{target}/assignments",
            headers=csrf_a,
            json={"assigned_freelancer_ids": [freelancer_a_id]},
        ).status_code == 404

    # Assign FREELANCER A to Project Alpha (CLIENT A)
    assert client_a.put(
        f"/api/v1/clarification-sessions/{session_a}/assignments",
        headers=_csrf(client_a),
        json={"assigned_freelancer_ids": [freelancer_a_id]},
    ).status_code == 200

    # FREELANCER A reads Project Alpha resources, fails writes and unassigned projects
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}").status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}/brief").status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}/feasibility").status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_b}").status_code == 404
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_b}/brief").status_code == 404
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_b}/feasibility").status_code == 404
    # Assigned FREELANCER A cannot mutate answers, assignments, brief, or feasibility
    fa_csrf = _csrf(freelancer_a)
    assert freelancer_a.put(f"/api/v1/clarification-sessions/{session_a}/answers/Q-001", headers=fa_csrf, json={"answer": "Override"}).status_code == 404
    assert freelancer_a.put(f"/api/v1/clarification-sessions/{session_a}/assignments", headers=fa_csrf, json={"assigned_freelancer_ids": []}).status_code == 404
    assert freelancer_a.post(f"/api/v1/clarification-sessions/{session_a}/generate-brief", headers=fa_csrf).status_code == 404
    assert freelancer_a.put(
        f"/api/v1/clarification-sessions/{session_a}/brief",
        headers=fa_csrf,
        json={"title": "x", "overview": "x", "scope": "x", "deliverables": [], "acceptance_criteria": [], "out_of_scope": []},
    ).status_code == 404
    assert freelancer_a.post(f"/api/v1/clarification-sessions/{session_a}/feasibility", headers=fa_csrf, json={}).status_code == 404

    # Unassigned FREELANCER B cannot access Project Alpha or Beta
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{session_a}").status_code == 404
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{session_a}/brief").status_code == 404
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{session_a}/feasibility").status_code == 404

    # ADMIN has global policy visibility across Alpha, Beta, and legacy ownerless
    assert admin_client.get(f"/api/v1/clarification-sessions/{session_a}/brief").status_code == 200
    assert admin_client.get(f"/api/v1/clarification-sessions/{session_b}/feasibility").status_code == 200
    assert admin_client.get(f"/api/v1/clarification-sessions/{legacy_id}").status_code == 200
    admin_list = admin_client.get("/api/v1/clarification-sessions?scope=legacy").json()
    assert [item["session_id"] for item in admin_list["items"]] == [legacy_id]

    # Revoke FREELANCER A and confirm immediate access loss
    assert client_a.put(
        f"/api/v1/clarification-sessions/{session_a}/assignments",
        headers=_csrf(client_a),
        json={"assigned_freelancer_ids": []},
    ).status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}").status_code == 404
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}/brief").status_code == 404
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{session_a}/feasibility").status_code == 404
