from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.security.authentication import current_user
from app.services.clarification_brief_service import _without_mongo_id
from app.services.feasibility_service import _without_internal_fields
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

SESSION_A = "b3152411-686f-4b11-a5a8-9b924f55ab7e"
SESSION_B = "c4263522-797a-4c22-b6b9-0c035a66bc8f"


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
        return next(
            (deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)),
            None,
        )

    def find(self, query, projection=None):
        matches = [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]
        if projection:
            matches = [
                {key: value for key, value in doc.items() if projection.get(key)}
                for doc in matches
            ]
        return MemoryCursor(matches)

    def count_documents(self, query):
        return sum(self._matches(doc, query) for doc in self.documents.values())

    def insert_one(self, document):
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def update_one(self, query, update):
        document = next((doc for doc in self.documents.values() if self._matches(doc, query)), None)
        if document is None:
            return SimpleNamespace(matched_count=0)
        document.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            document[key] = document.get(key, 0) + value
        return SimpleNamespace(matched_count=1)

    def replace_one(self, query, document, upsert=False):
        existing = self.find_one(query)
        if existing is None:
            if upsert:
                self.insert_one(document)
                return SimpleNamespace(matched_count=1)
            return SimpleNamespace(matched_count=0)
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(matched_count=1)


class MemoryCursor(list):
    def sort(self, fields):
        for field, direction in reversed(fields):
            super().sort(key=lambda item: item.get(field), reverse=direction < 0)
        return self

    def skip(self, offset):
        del self[:offset]
        return self

    def limit(self, count):
        del self[count:]
        return self


def session_document(session_id, *, owner_id=None, assigned=()):
    now = datetime.now(timezone.utc)
    document = {
        "_id": session_id,
        "session_id": session_id,
        "assigned_freelancer_ids": list(assigned),
        "authorization_revision": 0,
        "original_request": "A project description with enough detail.",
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
    if owner_id is not None:
        document["owner_id"] = owner_id
    return document


def make_client(actor=None):
    overrides = {current_user: (lambda: actor)} if actor is not None else {}
    return patch.dict(app.dependency_overrides, overrides), TestClient(app, raise_server_exceptions=False)


def csrf_headers(client):
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def test_business_routes_reject_unauthenticated_and_cross_client_access(monkeypatch):
    sessions = MemoryCollection([
        session_document(SESSION_A, owner_id=TEST_CLIENT.id),
        session_document(SESSION_B, owner_id=TEST_OTHER_CLIENT.id),
    ])
    monkeypatch.setattr("app.database.mongodb.clarification_sessions_collection", lambda: sessions)
    unauth_overrides, unauth_client = make_client()
    with unauth_overrides:
        assert unauth_client.get(f"/api/v1/clarification-sessions/{SESSION_A}").status_code == 401

    auth_overrides, client = make_client(TEST_CLIENT)
    with auth_overrides, patch(
        "app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions
    ):
        assert client.get(f"/api/v1/clarification-sessions/{SESSION_B}").status_code == 404
        assert client.put(
            f"/api/v1/clarification-sessions/{SESSION_A}/answers/Q-001",
            json={"answer": "missing csrf"},
        ).status_code == 403
        headers = csrf_headers(client)
        assert client.put(
            f"/api/v1/clarification-sessions/{SESSION_B}/answers/Q-001",
            headers=headers,
            json={"answer": "not authorized"},
        ).status_code == 404
        assert client.post(
            f"/api/v1/clarification-sessions/{SESSION_B}/generate-brief", headers=headers
        ).status_code == 404
        assert client.put(
            f"/api/v1/clarification-sessions/{SESSION_B}/brief",
            headers=headers,
            json={"title": "x", "overview": "x", "scope": "x", "deliverables": [], "acceptance_criteria": [], "out_of_scope": []},
        ).status_code == 404
        assert client.get(f"/api/v1/clarification-sessions/{SESSION_B}/feasibility").status_code == 404


def test_freelancer_access_requires_explicit_assignment_and_never_exposes_metadata(monkeypatch):
    sessions = MemoryCollection([
        session_document(SESSION_A, owner_id=TEST_CLIENT.id),
        session_document(SESSION_B, owner_id=TEST_OTHER_CLIENT.id, assigned=[TEST_FREELANCER.id]),
    ])
    monkeypatch.setattr("app.database.mongodb.clarification_sessions_collection", lambda: sessions)
    monkeypatch.setattr(
        "app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions
    )
    unassigned_scope, unassigned = make_client(TEST_FREELANCER)
    with unassigned_scope:
        assert unassigned.get(f"/api/v1/clarification-sessions/{SESSION_A}").status_code == 404
        assert unassigned.post(
            "/api/v1/briefs/generate",
            json={"project_description": "A new project description for a client."},
        ).status_code == 403
        assert unassigned.post(
            "/api/v1/clarification-sessions",
            json={"project_description": "A new project description for a client."},
        ).status_code == 403

    assigned_scope, assigned = make_client(TEST_FREELANCER)
    with assigned_scope:
        response = assigned.get(f"/api/v1/clarification-sessions/{SESSION_B}")
        assert response.status_code == 200
        assert "owner_id" not in response.json()
        assert "assigned_freelancer_ids" not in response.json()
        headers = csrf_headers(assigned)
        assert assigned.put(
            f"/api/v1/clarification-sessions/{SESSION_B}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        ).status_code == 404
        assert assigned.put(
            f"/api/v1/clarification-sessions/{SESSION_B}/brief",
            headers=headers,
            json={
                "title": "Edited by freelancer",
                "overview": "Not allowed",
                "scope": "Not allowed",
                "deliverables": [],
                "acceptance_criteria": [],
                "out_of_scope": [],
                "user_roles": [],
            },
        ).status_code == 404


def test_client_owner_can_assign_freelancers_and_cross_owner_access_is_denied(monkeypatch):
    sessions = MemoryCollection([
        session_document(SESSION_A, owner_id=TEST_CLIENT.id),
        session_document(SESSION_B, owner_id=TEST_OTHER_CLIENT.id),
    ])
    users = MemoryCollection([{
        "_id": TEST_FREELANCER.id,
        "role": "FREELANCER",
        "status": "ACTIVE",
    }])
    audit_logs = MemoryCollection()
    monkeypatch.setattr("app.database.mongodb.clarification_sessions_collection", lambda: sessions)
    monkeypatch.setattr("app.database.mongodb.users_collection", lambda: users)
    monkeypatch.setattr(
        "app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions
    )
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.clarification_session_service.assignment_audit_logs_collection", lambda: audit_logs)

    client_scope, client = make_client(TEST_CLIENT)
    with client_scope:
        headers = csrf_headers(client)
        denied = client.put(
            f"/api/v1/clarification-sessions/{SESSION_B}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
        assert denied.status_code == 404
        direct_assignment = client.put(
            f"/api/v1/clarification-sessions/{SESSION_A}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
        assert direct_assignment.status_code == 200
        assert sessions.documents[SESSION_A]["assigned_freelancer_ids"] == [TEST_FREELANCER.id]

    freelancer_scope, freelancer = make_client(TEST_FREELANCER)
    with freelancer_scope:
        headers = csrf_headers(freelancer)
        assert freelancer.put(
            f"/api/v1/clarification-sessions/{SESSION_A}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        ).status_code == 404


def test_admin_can_review_legacy_ownerless_session(monkeypatch):
    sessions = MemoryCollection([session_document(SESSION_A)])
    monkeypatch.setattr("app.database.mongodb.clarification_sessions_collection", lambda: sessions)
    monkeypatch.setattr(
        "app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions
    )
    client_scope, client = make_client(TEST_CLIENT)
    with client_scope:
        assert client.get(f"/api/v1/clarification-sessions/{SESSION_A}").status_code == 404
    admin_scope, admin = make_client(TEST_ADMIN)
    with admin_scope:
        response = admin.get(f"/api/v1/clarification-sessions/{SESSION_A}")
    assert response.status_code == 200
    assert "owner_id" not in response.json()
    assert "assigned_freelancer_ids" not in response.json()


def test_project_listing_is_role_scoped_paginated_and_admin_can_filter_legacy(monkeypatch):
    sessions = MemoryCollection([
        session_document(SESSION_A, owner_id=TEST_CLIENT.id),
        session_document(SESSION_B, owner_id=TEST_OTHER_CLIENT.id, assigned=[TEST_FREELANCER.id]),
        session_document("d5263522-797a-4c22-b6b9-0c035a66bc8f"),
    ])
    monkeypatch.setattr(
        "app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions
    )

    client_scope, client = make_client(TEST_CLIENT)
    with client_scope:
        page = client.get(
            "/api/v1/clarification-sessions?offset=0&limit=1"
            f"&owner_id={TEST_OTHER_CLIENT.id}"
        )
    assert page.status_code == 200
    assert page.json()["total"] == 1
    assert len(page.json()["items"]) == 1
    assert page.json()["items"][0]["session_id"] == SESSION_A
    assert "owner_id" not in page.json()["items"][0]
    assert "assigned_freelancer_ids" not in page.json()["items"][0]

    freelancer_scope, freelancer = make_client(TEST_FREELANCER)
    with freelancer_scope:
        page = freelancer.get("/api/v1/clarification-sessions?limit=10")
    assert page.status_code == 200
    assert page.json()["total"] == 1
    assert [item["session_id"] for item in page.json()["items"]] == [SESSION_B]

    admin_scope, admin = make_client(TEST_ADMIN)
    with admin_scope:
        all_projects = admin.get("/api/v1/clarification-sessions?limit=2")
        legacy_projects = admin.get("/api/v1/clarification-sessions?scope=legacy")
        second_page = admin.get("/api/v1/clarification-sessions?offset=2&limit=2")
    assert all_projects.status_code == legacy_projects.status_code == second_page.status_code == 200
    assert all_projects.json()["total"] == 3
    assert len(all_projects.json()["items"]) == 2
    assert len(second_page.json()["items"]) == 1
    assert legacy_projects.json()["total"] == 1
    assert legacy_projects.json()["items"][0]["session_id"] == "d5263522-797a-4c22-b6b9-0c035a66bc8f"


def test_client_can_list_safe_active_freelancers_but_other_roles_cannot(monkeypatch):
    users = MemoryCollection([
        {"_id": "active-freelancer", "full_name": "Active Builder", "email": "active@example.com", "role": "FREELANCER", "status": "ACTIVE", "password_hash": "private"},
        {"_id": "inactive-freelancer", "full_name": "Inactive Builder", "role": "FREELANCER", "status": "INACTIVE", "password_hash": "private"},
        {"_id": "client-user", "full_name": "Other Client", "role": "CLIENT", "status": "ACTIVE", "password_hash": "private"},
    ])
    monkeypatch.setattr("app.services.freelancer_directory_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.freelancer_directory_service.freelancer_profiles_collection", lambda: None)
    unauth_scope, unauth = make_client()
    with unauth_scope:
        assert unauth.get("/api/v1/freelancers").status_code == 401
    client_scope, client = make_client(TEST_CLIENT)
    with client_scope:
        response = client.get("/api/v1/freelancers?offset=0&limit=10")
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"] == [{"id": "active-freelancer", "full_name": "Active Builder"}]
    freelancer_scope, freelancer = make_client(TEST_FREELANCER)
    with freelancer_scope:
        assert freelancer.get("/api/v1/freelancers").status_code == 403


def test_project_owner_can_read_safe_assignment_profiles_and_foreign_project_is_hidden(monkeypatch):
    sessions = MemoryCollection([
        session_document(SESSION_A, owner_id=TEST_CLIENT.id, assigned=[TEST_FREELANCER.id]),
        session_document(SESSION_B, owner_id=TEST_OTHER_CLIENT.id),
    ])
    users = MemoryCollection([{
        "_id": TEST_FREELANCER.id,
        "full_name": TEST_FREELANCER.full_name,
        "role": "FREELANCER",
        "status": "ACTIVE",
        "email": TEST_FREELANCER.email,
        "password_hash": "private",
    }])
    monkeypatch.setattr("app.database.mongodb.clarification_sessions_collection", lambda: sessions)
    monkeypatch.setattr("app.services.clarification_session_service.clarification_sessions_collection", lambda: sessions)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    owner_scope, owner = make_client(TEST_CLIENT)
    with owner_scope:
        response = owner.get(f"/api/v1/clarification-sessions/{SESSION_A}/assignments")
        hidden = owner.get(f"/api/v1/clarification-sessions/{SESSION_B}/assignments")
    assert response.status_code == 200
    assert response.json() == {"assigned_freelancers": [{"id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "active": True}]}
    assert hidden.status_code == 404
    assert "email" not in response.text
    assert "password_hash" not in response.text


def test_brief_and_feasibility_serialization_removes_internal_access_fields():
    raw = {
        "_id": "internal-id",
        "owner_id": TEST_CLIENT.id,
        "assigned_freelancer_ids": [TEST_FREELANCER.id],
        "authorization_revision": 2,
        "brief_id": "brief-1",
        "session_id": SESSION_A,
    }
    brief = _without_mongo_id(raw)
    report = _without_internal_fields(raw)
    for serialized in (brief, report):
        assert "owner_id" not in serialized
        assert "assigned_freelancer_ids" not in serialized
        assert "authorization_revision" not in serialized
