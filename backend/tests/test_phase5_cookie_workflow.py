"""Cookie-backed authorization integration test over isolated in-memory collections."""

from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import pytest

from app.core.security import hash_password
from app.main import app
from app.security.authentication import SESSION_COOKIE
from app.security.rate_limit import reset_rate_limiters
from tests.test_freelancer_assignments import _brief_doc, _session_doc
from tests.test_clarification_sessions import evidence_checked, initial_analysis


class IsolatedCollection:
    def __init__(self, documents=()):
        self.documents = {doc["_id"]: deepcopy(doc) for doc in documents}

    @staticmethod
    def matches(document, query):
        if "$or" in query and not any(IsolatedCollection.matches(document, part) for part in query["$or"]):
            return False
        for key, expected in query.items():
            if key == "$or":
                continue
            actual = document.get(key)
            if isinstance(expected, dict):
                if "$gt" in expected and not (actual is not None and actual > expected["$gt"]):
                    return False
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$exists" in expected and ((key in document) != expected["$exists"]):
                    return False
                if "$ne" in expected and actual == expected["$ne"]:
                    return False
            elif isinstance(actual, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True

    def insert_one(self, document):
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query, projection=None):
        row = next((deepcopy(row) for row in self.documents.values() if self.matches(row, query)), None)
        if row is not None and projection:
            row = {key: value for key, value in row.items() if projection.get(key)}
        return row

    def find_one_and_update(self, query, update, return_document=None):
        row = next((value for value in self.documents.values() if self.matches(value, query)), None)
        if row is None:
            return None
        row.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            row[key] = row.get(key, 0) + value
        return deepcopy(row)

    def find(self, query, projection=None):
        values = [deepcopy(row) for row in self.documents.values() if self.matches(row, query)]
        if projection:
            values = [{key: value for key, value in row.items() if projection.get(key)} for row in values]
        return values

    def update_one(self, query, update):
        row = next((value for value in self.documents.values() if self.matches(value, query)), None)
        if row is None:
            return SimpleNamespace(matched_count=0, modified_count=0)
        row.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            row[key] = row.get(key, 0) + value
        return SimpleNamespace(matched_count=1, modified_count=1)


def _csrf(client):
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def _register_and_login(client, *, full_name, email, password, role):
    registered = client.post(
        "/api/v1/auth/register",
        headers=_csrf(client),
        json={"full_name": full_name, "email": email, "password": password, "account_type": role},
    )
    assert registered.status_code == 201
    assert registered.json()["user"]["role"] == role
    client.post("/api/v1/auth/logout", headers=_csrf(client))
    logged_in = client.post(
        "/api/v1/auth/login",
        headers=_csrf(client),
        json={"email": email, "password": password},
    )
    assert logged_in.status_code == 200
    assert logged_in.cookies.get(SESSION_COOKIE)
    assert client.get("/api/v1/auth/me").json()["user"]["email"] == email
    return logged_in.json()["user"]


@pytest.fixture(autouse=True)
def _isolated_rate_limits():
    reset_rate_limiters()
    yield
    reset_rate_limiters()


def test_five_account_cookie_backed_project_ownership_assignment_and_admin_workflow(monkeypatch):
    users = IsolatedCollection()
    auth_sessions = IsolatedCollection()
    audit_logs = IsolatedCollection()
    legacy_id = "c3c3c3c3-3333-4333-8333-333333333333"
    projects = IsolatedCollection()
    briefs = IsolatedCollection()
    invitations = IsolatedCollection()
    notifications = IsolatedCollection()

    monkeypatch.setattr("app.database.mongodb.users_collection", lambda: users)
    monkeypatch.setattr("app.database.mongodb.auth_sessions_collection", lambda: auth_sessions)
    for target in (
        "app.database.mongodb.clarification_sessions_collection",
        "app.services.clarification_session_service.clarification_sessions_collection",
        "app.services.clarification_brief_service.clarification_sessions_collection",
        "app.services.feasibility_service.clarification_sessions_collection",
    ):
        monkeypatch.setattr(target, lambda: projects)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.clarification_session_service.assignment_audit_logs_collection", lambda: audit_logs)
    monkeypatch.setattr("app.services.clarification_brief_service.briefs_collection", lambda: briefs)
    for target in (
        "app.database.mongodb.project_invitations_collection",
        "app.services.invitation_service.project_invitations_collection",
    ):
        monkeypatch.setattr(target, lambda: invitations)
    for target in (
        "app.database.mongodb.notifications_collection",
        "app.services.notification_service.notifications_collection",
    ):
        monkeypatch.setattr(target, lambda: notifications)
    for target in (
        "app.database.mongodb.briefs_collection",
        "app.services.invitation_service.briefs_collection",
    ):
        monkeypatch.setattr(target, lambda: briefs)
    for target in (
        "app.database.mongodb.users_collection",
        "app.services.invitation_service.users_collection",
        "app.services.notification_service.users_collection",
    ):
        monkeypatch.setattr(target, lambda: users)
    for target in (
        "app.database.mongodb.freelancer_profiles_collection",
        "app.services.invitation_service.freelancer_profiles_collection",
    ):
        monkeypatch.setattr(target, lambda: None)
    monkeypatch.setattr("app.services.invitation_service.clarification_sessions_collection", lambda: projects)
    monkeypatch.setattr("app.services.invitation_service.feasibility_reports_collection", lambda: None)
    monkeypatch.setattr("app.services.notification_service.email_delivery_configured", lambda: False)

    password = "isolated-cookie-test-password-53"
    client_a = TestClient(app, raise_server_exceptions=False)
    client_b = TestClient(app, raise_server_exceptions=False)
    freelancer_a = TestClient(app, raise_server_exceptions=False)
    freelancer_b = TestClient(app, raise_server_exceptions=False)
    admin = TestClient(app, raise_server_exceptions=False)
    client_a_user = _register_and_login(client_a, full_name="Client A", email="client-a@example.com", password=password, role="CLIENT")
    client_b_user = _register_and_login(client_b, full_name="Client B", email="client-b@example.com", password=password, role="CLIENT")
    freelancer_a_user = _register_and_login(freelancer_a, full_name="Freelancer A", email="freelancer-a@example.com", password=password, role="FREELANCER")
    freelancer_b_user = _register_and_login(freelancer_b, full_name="Freelancer B", email="freelancer-b@example.com", password=password, role="FREELANCER")

    # ADMIN provisioning is a trusted server-side fixture; only login uses the public HTTP API.
    admin_doc = {
        "_id": "isolated-admin-id",
        "full_name": "Test Admin",
        "email": "admin.phase5@example.com",
        "password_hash": hash_password(password),
        "role": "ADMIN",
        "status": "ACTIVE",
        "created_at": datetime.now(timezone.utc),
    }
    users.insert_one(admin_doc)
    admin_login = admin.post(
        "/api/v1/auth/login",
        headers=_csrf(admin),
        json={"email": admin_doc["email"], "password": password},
    )
    assert admin_login.status_code == 200
    assert admin.get("/api/v1/auth/me").json()["user"]["role"] == "ADMIN"
    assert admin.post(
        "/api/v1/auth/register",
        headers=_csrf(admin),
        json={"full_name": "Escalation", "email": "escalation.phase5@example.com", "password": password, "account_type": "ADMIN"},
    ).status_code == 422

    analysis = initial_analysis()
    with (
        patch(
            "app.services.clarification_session_service.analyze_clarification_session",
            new=AsyncMock(return_value=analysis),
        ),
        patch(
            "app.services.clarification_session_service.validate_requirements",
            new=AsyncMock(side_effect=evidence_checked),
        ),
    ):
        project_a_response = client_a.post(
            "/api/v1/clarification-sessions",
            headers=_csrf(client_a),
            json={"project_description": analysis["project_description"]},
        )
        project_b_response = client_b.post(
            "/api/v1/clarification-sessions",
            headers=_csrf(client_b),
            json={"project_description": analysis["project_description"]},
        )
    assert project_a_response.status_code == project_b_response.status_code == 201
    project_a_id = project_a_response.json()["session_id"]
    project_b_id = project_b_response.json()["session_id"]
    projects.documents[project_a_id]["generated_brief_id"] = "BR-CS-TEST-V001"
    projects.documents[project_a_id]["generated_brief_history"] = ["BR-CS-TEST-V001"]
    briefs.insert_one(_brief_doc(project_a_id))
    projects.insert_one(_session_doc(legacy_id))
    projects.insert_one(_session_doc(legacy_id))

    assert client_a.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 200
    assert client_a.get(f"/api/v1/clarification-sessions/{project_b_id}").status_code == 404
    assert client_b.get(f"/api/v1/clarification-sessions/{project_b_id}").status_code == 200
    assert client_b.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 404

    assert freelancer_a.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 404
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 404
    csrf_a = _csrf(client_a)
    direct_assignment = client_a.put(
        f"/api/v1/clarification-sessions/{project_a_id}/assignments",
        headers=csrf_a,
        json={"assigned_freelancer_ids": [freelancer_a_user["id"]]},
    )
    assert direct_assignment.status_code == 422
    invitation = client_a.post(
        f"/api/v1/clarification-sessions/{project_a_id}/invitations",
        headers=csrf_a,
        json={"freelancer_id": freelancer_a_user["id"], "message": "Please review the BriefReady project and feasibility."},
    )
    assert invitation.status_code == 201
    invitation_id = invitation.json()["id"]
    project_review = freelancer_a.get(f"/api/v1/invitations/{invitation_id}/project-review")
    assert project_review.status_code == 200
    assert project_review.json()["session"]["original_request"]
    assert project_review.json()["brief"]["title"] == "Clinic Booking Portal"
    assert freelancer_a.post(
        f"/api/v1/invitations/{invitation_id}/accept",
        headers=_csrf(freelancer_a),
        json={},
    ).status_code == 200
    assert client_a.put(
        f"/api/v1/clarification-sessions/{project_b_id}/assignments",
        headers=csrf_a,
        json={"assigned_freelancer_ids": [freelancer_a_user["id"]]},
    ).status_code == 404
    assert client_a.get(f"/api/v1/clarification-sessions/{project_a_id}/assignments").status_code == 200
    assert client_b.get(f"/api/v1/clarification-sessions/{project_a_id}/assignments").status_code == 404
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{project_a_id}/brief").status_code == 200
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{project_a_id}/brief").status_code == 404
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{project_a_id}/feasibility").status_code == 404

    freelancer_a_csrf = _csrf(freelancer_a)
    assert freelancer_a.put(
        f"/api/v1/clarification-sessions/{project_a_id}/answers/REQ-001",
        headers=freelancer_a_csrf,
        json={"answer": "unauthorized answer"},
    ).status_code == 404
    assert freelancer_a.put(
        f"/api/v1/clarification-sessions/{project_a_id}/assignments",
        headers=freelancer_a_csrf,
        json={"assigned_freelancer_ids": [freelancer_b_user["id"]]},
    ).status_code == 404
    assert freelancer_a.put(
        f"/api/v1/clarification-sessions/{project_a_id}/brief",
        headers=freelancer_a_csrf,
        json={"title": "x", "overview": "x", "scope": "x", "deliverables": [], "acceptance_criteria": [], "out_of_scope": []},
    ).status_code == 404
    assert freelancer_a.post(
        f"/api/v1/clarification-sessions/{project_a_id}/feasibility",
        headers=freelancer_a_csrf,
        json={},
    ).status_code == 404

    assert admin.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 200
    assert admin.get(f"/api/v1/clarification-sessions/{legacy_id}").status_code == 200
    assert admin.get(f"/api/v1/clarification-sessions/{project_a_id}/assignments").status_code == 200
    admin_csrf = _csrf(admin)
    assert admin.put(
        f"/api/v1/clarification-sessions/{project_a_id}/assignments",
        headers=admin_csrf,
        json={"assigned_freelancer_ids": [freelancer_b_user["id"]]},
    ).status_code == 200
    assert freelancer_a.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 404
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 200

    assert client_a.put(
        f"/api/v1/clarification-sessions/{project_a_id}/assignments",
        headers=_csrf(client_a),
        json={"assigned_freelancer_ids": []},
    ).status_code == 200
    assert freelancer_b.get(f"/api/v1/clarification-sessions/{project_a_id}").status_code == 404

    assert len(auth_sessions.documents) >= 9
    assert all("password" not in session and "token" not in session for session in auth_sessions.documents.values())
