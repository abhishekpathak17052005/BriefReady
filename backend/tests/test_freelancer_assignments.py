"""Phase 4 tests for freelancer discovery, project assignment workflows, audit trail, and role boundaries."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import re
import sys
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

SESSION_OWNED = "11111111-1111-4111-8111-111111111111"
SESSION_OTHER = "22222222-2222-4222-8222-222222222222"
SESSION_LEGACY = "33333333-3333-4333-8333-333333333333"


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
                if isinstance(expected, list):
                    if expected != actual:
                        return False
                elif expected not in actual:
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
            return SimpleNamespace(matched_count=0)
        document.update(deepcopy(update.get("$set", {})))
        for key, value in update.get("$inc", {}).items():
            document[key] = document.get(key, 0) + value
        return SimpleNamespace(matched_count=1)


def _session_doc(session_id, *, owner_id=None, assigned=(), brief_id=None):
    now = datetime.now(timezone.utc)
    doc = {
        "_id": session_id,
        "session_id": session_id,
        "assigned_freelancer_ids": list(assigned),
        "authorization_revision": 0,
        "generated_brief_id": brief_id,
        "generated_brief_history": [brief_id] if brief_id else [],
        "original_request": "Build an online clinic booking portal with calendar management.",
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Online appointment booking",
                "status": "confirmed",
                "reason": "Stated in request.",
                "source_quote": "Build an online clinic booking portal",
                "evidence": {"verified": True},
                "client_answer": None,
                "information_source": "original_request",
                "active": True,
            }
        ],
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
        doc["owner_id"] = owner_id
    return doc


def _brief_doc(session_id, brief_id="BR-CS-TEST-V001"):
    now = datetime.now(timezone.utc)
    return {
        "_id": f"clarification-session:{session_id}:brief:v1",
        "brief_id": brief_id,
        "brief_version": 1,
        "clarification_session_id": session_id,
        "draft_status": "draft_awaiting_client_review",
        "original_request": "Build an online clinic booking portal with calendar management.",
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Online appointment booking",
                "status": "confirmed",
                "reason": "Stated in request.",
                "source_quote": "Build an online clinic booking portal",
                "evidence": {"verified": True},
                "client_answer": None,
                "information_source": "original_request",
            }
        ],
        "clarification_questions": [],
        "deliverables": ["Clinic portal"],
        "out_of_scope": [],
        "unresolved_decisions": [],
        "missing_information": [],
        "technical_suggestions": [],
        "brief": {
            "title": "Clinic Booking Portal",
            "overview": "Online portal.",
            "scope": "Online booking.",
            "acceptance_criteria": ["Patient can book online."],
        },
        "created_at": now,
        "updated_at": now,
    }


def _make_client(actor=None):
    overrides = {current_user: (lambda: actor)} if actor is not None else {}
    return patch.dict(app.dependency_overrides, overrides), TestClient(app, raise_server_exceptions=False)


def _csrf_headers(client):
    res = client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def test_users_freelancers_endpoint_lists_only_active_freelancers_with_search_and_safe_fields(monkeypatch):
    users = MemoryCollection([
        {
            "_id": "free-1",
            "full_name": "Alice Builder",
            "email": "alice@example.com",
            "password_hash": "$argon2id$secret",
            "role": "FREELANCER",
            "status": "ACTIVE",
        },
        {
            "_id": "free-2",
            "full_name": "Bob Designer",
            "email": "bob@example.com",
            "password_hash": "$argon2id$secret",
            "role": "FREELANCER",
            "status": "ACTIVE",
        },
        {
            "_id": "free-inactive",
            "full_name": "Charlie Inactive",
            "email": "charlie@example.com",
            "password_hash": "$argon2id$secret",
            "role": "FREELANCER",
            "status": "INACTIVE",
        },
        {
            "_id": TEST_CLIENT.id,
            "full_name": "Client User",
            "email": TEST_CLIENT.email,
            "password_hash": "$argon2id$secret",
            "role": "CLIENT",
            "status": "ACTIVE",
        },
        {
            "_id": TEST_ADMIN.id,
            "full_name": "Admin User",
            "email": TEST_ADMIN.email,
            "password_hash": "$argon2id$secret",
            "role": "ADMIN",
            "status": "ACTIVE",
        },
    ])
    monkeypatch.setattr("app.services.freelancer_directory_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.freelancer_directory_service.freelancer_profiles_collection", lambda: None)

    unauth_scope, unauth = _make_client()
    with unauth_scope:
        assert unauth.get("/api/v1/users/freelancers").status_code == 401

    freelancer_scope, freelancer = _make_client(TEST_FREELANCER)
    with freelancer_scope:
        assert freelancer.get("/api/v1/users/freelancers").status_code == 403

    client_scope, client = _make_client(TEST_CLIENT)
    with client_scope:
        all_active = client.get("/api/v1/users/freelancers?offset=0&limit=10")
        searched = client.get("/api/v1/users/freelancers?search=alice")
        alias = client.get("/api/v1/freelancers?search=bob")

    assert all_active.status_code == 200
    assert all_active.json()["total"] == 2
    assert all_active.json()["items"] == [
        {"id": "free-1", "full_name": "Alice Builder"},
        {"id": "free-2", "full_name": "Bob Designer"},
    ]
    assert "password_hash" not in all_active.text
    assert "email" not in all_active.text
    assert searched.json()["items"] == [{"id": "free-1", "full_name": "Alice Builder"}]
    assert alias.status_code == 200
    assert alias.json()["items"] == [{"id": "free-2", "full_name": "Bob Designer"}]


def test_assignment_lifecycle_audit_log_and_freelancer_read_only_brief_access(monkeypatch):
    brief_id = "BR-CS-TEST-V001"
    sessions = MemoryCollection([
        _session_doc(SESSION_OWNED, owner_id=TEST_CLIENT.id, brief_id=brief_id),
        _session_doc(SESSION_OTHER, owner_id=TEST_OTHER_CLIENT.id),
        _session_doc(SESSION_LEGACY),
    ])
    briefs = MemoryCollection([_brief_doc(SESSION_OWNED, brief_id=brief_id)])
    audit_logs = MemoryCollection()
    users = MemoryCollection([
        {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "inactive-free", "full_name": "Disabled User", "role": "FREELANCER", "status": "INACTIVE"},
    ])

    for target in (
        "app.database.mongodb.clarification_sessions_collection",
        "app.services.clarification_session_service.clarification_sessions_collection",
        "app.services.clarification_brief_service.clarification_sessions_collection",
        "app.services.feasibility_service.clarification_sessions_collection",
    ):
        monkeypatch.setattr(target, lambda: sessions)
    monkeypatch.setattr("app.services.clarification_brief_service.briefs_collection", lambda: briefs)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.clarification_session_service.assignment_audit_logs_collection", lambda: audit_logs)

    # Inactive freelancer rejected
    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        headers = _csrf_headers(owner)
        inactive_resp = owner.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": ["inactive-free"]},
        )
        assert inactive_resp.status_code == 422

        # A client cannot grant access without the freelancer's explicit acceptance.
        assigned_resp = owner.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
        assert assigned_resp.status_code == 422
        assert "invitation" in assigned_resp.json()["error"]["message"].lower()

    admin_scope, admin = _make_client(TEST_ADMIN)
    with admin_scope:
        assigned_resp = admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=_csrf_headers(admin),
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
        assert assigned_resp.status_code == 200

    assert len(audit_logs.documents) == 1
    first_audit = next(iter(audit_logs.documents.values()))
    assert first_audit["actor_id"] == TEST_ADMIN.id
    assert first_audit["session_id"] == SESSION_OWNED
    assert first_audit["previous_assigned_freelancer_ids"] == []
    assert first_audit["new_assigned_freelancer_ids"] == [TEST_FREELANCER.id]

    # Assigned freelancer can read session and read brief, but cannot mutate brief, answers, feasibility, or assignments
    free_scope, freelancer = _make_client(TEST_FREELANCER)
    with free_scope:
        assert freelancer.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}").status_code == 200
        brief_read = freelancer.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/brief")
        assert brief_read.status_code == 200
        assert brief_read.json()["brief_id"] == brief_id

        f_headers = _csrf_headers(freelancer)
        assert freelancer.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/brief",
            headers=f_headers,
            json={
                "title": "Tampered",
                "overview": "Tampered",
                "scope": "Tampered",
                "deliverables": [],
                "acceptance_criteria": [],
                "out_of_scope": [],
            },
        ).status_code == 404
        assert freelancer.post(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/generate-brief",
            headers=f_headers,
        ).status_code == 404
        assert freelancer.post(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/feasibility",
            headers=f_headers,
            json={},
        ).status_code == 404

        # Legacy ownerless and other client's project stay hidden
        assert freelancer.get(f"/api/v1/clarification-sessions/{SESSION_LEGACY}/brief").status_code == 404
        assert freelancer.get(f"/api/v1/clarification-sessions/{SESSION_OTHER}").status_code == 404

    # Owner revokes assignments -> audit records transition and freelancer immediately loses access
    with owner_scope:
        headers = _csrf_headers(owner)
        revoked = owner.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": []},
        )
        assert revoked.status_code == 200

    assert len(audit_logs.documents) == 2
    audits = sorted(audit_logs.documents.values(), key=lambda d: d["timestamp"])
    assert audits[1]["previous_assigned_freelancer_ids"] == [TEST_FREELANCER.id]
    assert audits[1]["new_assigned_freelancer_ids"] == []

    with free_scope:
        assert freelancer.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}").status_code == 404
        assert freelancer.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/brief").status_code == 404


def test_admin_assignment_access_and_assignment_payload_boundaries(monkeypatch):
    freelancer_ids = [f"eligible-freelancer-{index}" for index in range(20)]
    sessions = MemoryCollection([
        _session_doc(SESSION_OWNED, owner_id=TEST_CLIENT.id),
        _session_doc(SESSION_OTHER, owner_id=TEST_OTHER_CLIENT.id),
        _session_doc(SESSION_LEGACY),
    ])
    users = MemoryCollection([
        {"_id": user_id, "full_name": f"Freelancer {index}", "role": "FREELANCER", "status": "ACTIVE"}
        for index, user_id in enumerate(freelancer_ids)
    ] + [
        {"_id": "inactive-freelancer", "full_name": "Inactive", "role": "FREELANCER", "status": "INACTIVE"},
        {"_id": TEST_CLIENT.id, "full_name": TEST_CLIENT.full_name, "role": "CLIENT", "status": "ACTIVE"},
        {"_id": TEST_ADMIN.id, "full_name": TEST_ADMIN.full_name, "role": "ADMIN", "status": "ACTIVE"},
    ])
    audits = MemoryCollection()
    for target in (
        "app.database.mongodb.clarification_sessions_collection",
        "app.services.clarification_session_service.clarification_sessions_collection",
    ):
        monkeypatch.setattr(target, lambda: sessions)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.clarification_session_service.assignment_audit_logs_collection", lambda: audits)

    admin_scope, admin = _make_client(TEST_ADMIN)
    with admin_scope:
        assert admin.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments").json() == {
            "assigned_freelancers": []
        }
        headers = _csrf_headers(admin)
        maximum = admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": freelancer_ids},
        )
        assert maximum.status_code == 200
        assert admin.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments").status_code == 200
        assert admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": freelancer_ids + ["extra-id"]},
        ).status_code == 422
        for invalid_id in ("random-id", TEST_CLIENT.id, TEST_ADMIN.id, "inactive-freelancer"):
            invalid = admin.put(
                f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
                headers=headers,
                json={"assigned_freelancer_ids": [invalid_id]},
            )
            assert invalid.status_code == 422
        duplicate = admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": [freelancer_ids[0], freelancer_ids[0]]},
        )
        assert duplicate.status_code == 422
        assert admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=headers,
            json={"assigned_freelancer_ids": []},
        ).status_code == 200
    assert sessions.documents[SESSION_OWNED]["assigned_freelancer_ids"] == []

    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        assert owner.get(f"/api/v1/clarification-sessions/{SESSION_OTHER}/assignments").status_code == 404
        denied = owner.put(
            f"/api/v1/clarification-sessions/{SESSION_OTHER}/assignments",
            headers=_csrf_headers(owner),
            json={"assigned_freelancer_ids": []},
        )
        assert denied.status_code == 404


def test_assignment_audit_insert_failure_leaves_assignments_unchanged(monkeypatch):
    class FailingAuditCollection(MemoryCollection):
        def insert_one(self, document):
            raise RuntimeError("simulated audit store failure")

    sessions = MemoryCollection([
        _session_doc(SESSION_OWNED, owner_id=TEST_CLIENT.id, assigned=["previous-freelancer"]),
    ])
    users = MemoryCollection([
        {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "role": "FREELANCER", "status": "ACTIVE"},
    ])
    for target in (
        "app.database.mongodb.clarification_sessions_collection",
        "app.services.clarification_session_service.clarification_sessions_collection",
    ):
        monkeypatch.setattr(target, lambda: sessions)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr(
        "app.services.clarification_session_service.assignment_audit_logs_collection",
        lambda: FailingAuditCollection(),
    )

    admin_scope, admin = _make_client(TEST_ADMIN)
    with admin_scope:
        response = admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=_csrf_headers(admin),
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DATABASE_ERROR"
    assert sessions.documents[SESSION_OWNED]["assigned_freelancer_ids"] == ["previous-freelancer"]
    assert sessions.documents[SESSION_OWNED]["authorization_revision"] == 0


def test_assignment_audit_finalize_failure_rolls_back_assignment(monkeypatch):
    class FailingFinalizeCollection(MemoryCollection):
        def update_one(self, query, update):
            if update.get("$set", {}).get("outcome") == "committed":
                raise RuntimeError("simulated audit finalization failure")
            return super().update_one(query, update)

    sessions = MemoryCollection([
        _session_doc(SESSION_OWNED, owner_id=TEST_CLIENT.id, assigned=["previous-freelancer"]),
    ])
    users = MemoryCollection([
        {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "role": "FREELANCER", "status": "ACTIVE"},
    ])
    audits = FailingFinalizeCollection()
    for target in (
        "app.database.mongodb.clarification_sessions_collection",
        "app.services.clarification_session_service.clarification_sessions_collection",
    ):
        monkeypatch.setattr(target, lambda: sessions)
    monkeypatch.setattr("app.services.clarification_session_service.users_collection", lambda: users)
    monkeypatch.setattr("app.services.clarification_session_service.assignment_audit_logs_collection", lambda: audits)

    admin_scope, admin = _make_client(TEST_ADMIN)
    with admin_scope:
        response = admin.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            headers=_csrf_headers(admin),
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DATABASE_ERROR"
    assert sessions.documents[SESSION_OWNED]["assigned_freelancer_ids"] == ["previous-freelancer"]
    assert sessions.documents[SESSION_OWNED]["authorization_revision"] == 2
    assert next(iter(audits.documents.values()))["outcome"] == "rolled_back"
