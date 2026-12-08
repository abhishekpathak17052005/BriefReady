"""Phase 3 tests for project invitations, acceptance/decline/cancel flows, concurrency, and notifications."""

from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timezone
import os
import re
import sys
import threading
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT
from tests.test_feasibility_validation import _sample_raw_report

SESSION_OWNED = "11111111-1111-4111-8111-111111111111"
FREELANCER_B_ID = "freelancer-b-1"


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
        self._lock = threading.Lock()
        self.documents = {}
        for doc in documents:
            item = deepcopy(doc)
            key = item.get("_id") or item.get("user_id") or str(uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item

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

    def find_one(self, query, projection=None):
        with self._lock:
            return next(
                (deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)),
                None,
            )

    def find(self, query, projection=None):
        with self._lock:
            rows = [
                deepcopy(doc)
                for doc in self.documents.values()
                if self._matches(doc, query)
            ]
        return MemoryCursor(rows)

    def insert_one(self, document):
        with self._lock:
            doc = deepcopy(document)
            key = doc.get("_id") or doc.get("user_id") or str(uuid4())
            doc.setdefault("_id", key)
            self.documents[key] = doc
            return SimpleNamespace(inserted_id=key)

    def delete_one(self, query):
        with self._lock:
            for key, document in list(self.documents.items()):
                if self._matches(document, query):
                    del self.documents[key]
                    return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def update_one(self, query, update, upsert=False):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    for field, value in update.get("$set", {}).items():
                        doc[field] = deepcopy(value)
                    for field, delta in update.get("$inc", {}).items():
                        current = doc.get(field)
                        doc[field] = (current if isinstance(current, (int, float)) else 0) + delta
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                created = {k: deepcopy(v) for k, v in query.items() if not isinstance(v, dict)}
                created.update(deepcopy(update.get("$set", {})))
                for field, delta in update.get("$inc", {}).items():
                    created[field] = delta
                doc = deepcopy(created)
                key = doc.get("_id") or doc.get("user_id") or str(uuid4())
                doc.setdefault("_id", key)
                self.documents[key] = doc
                return SimpleNamespace(matched_count=1, modified_count=1)
            return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, query, update):
        modified = 0
        with self._lock:
            for doc in self.documents.values():
                if self._matches(doc, query):
                    for field, value in update.get("$set", {}).items():
                        doc[field] = deepcopy(value)
                    modified += 1
        return SimpleNamespace(matched_count=modified, modified_count=modified)

    def find_one_and_update(self, query, update, return_document=None):
        with self._lock:
            for doc in self.documents.values():
                if self._matches(doc, query):
                    for field, value in update.get("$set", {}).items():
                        doc[field] = deepcopy(value)
                    return deepcopy(doc)
        return None

    def count_documents(self, query):
        with self._lock:
            return sum(1 for doc in self.documents.values() if self._matches(doc, query))


def _make_client(actor=None):
    overrides = {current_user: (lambda: actor)} if actor is not None else {}
    return patch.dict(app.dependency_overrides, overrides), TestClient(app, raise_server_exceptions=False)


def _csrf_headers(client):
    res = client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def _seed_store(*, freelancer_profiles_docs=(), client_profiles_docs=(), assigned_ids=()):
    now = datetime(2026, 12, 8, 10, 0, tzinfo=timezone.utc)
    users = MemoryCollection([
        {
            "_id": TEST_CLIENT.id,
            "full_name": TEST_CLIENT.full_name,
            "email": TEST_CLIENT.email,
            "password_hash": "$argon2id$secret-client",
            "role": "CLIENT",
            "status": "ACTIVE",
        },
        {
            "_id": TEST_OTHER_CLIENT.id,
            "full_name": TEST_OTHER_CLIENT.full_name,
            "email": TEST_OTHER_CLIENT.email,
            "password_hash": "$argon2id$secret-other",
            "role": "CLIENT",
            "status": "ACTIVE",
        },
        {
            "_id": TEST_FREELANCER.id,
            "full_name": TEST_FREELANCER.full_name,
            "email": TEST_FREELANCER.email,
            "password_hash": "$argon2id$secret-free",
            "role": "FREELANCER",
            "status": "ACTIVE",
        },
        {
            "_id": FREELANCER_B_ID,
            "full_name": "Dana Specialist",
            "email": "dana@example.com",
            "password_hash": "$argon2id$secret-dana",
            "role": "FREELANCER",
            "status": "ACTIVE",
        },
        {
            "_id": TEST_ADMIN.id,
            "full_name": TEST_ADMIN.full_name,
            "email": TEST_ADMIN.email,
            "password_hash": "$argon2id$secret-admin",
            "role": "ADMIN",
            "status": "ACTIVE",
        },
    ])
    sessions = MemoryCollection([
        {
            "_id": SESSION_OWNED,
            "session_id": SESSION_OWNED,
            "owner_id": TEST_CLIENT.id,
            "assigned_freelancer_ids": list(assigned_ids),
            "authorization_revision": 0,
            "generated_brief_id": "BR-INV-1",
            "original_request": "Build a multi-tenant patient appointment and billing workspace.",
            "status": "complete",
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Patient appointment calendar",
                    "status": "confirmed",
                    "reason": "Stated in request.",
                    "source_quote": "Build a multi-tenant patient appointment and billing workspace.",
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
            "revision": 0,
            "created_at": now,
            "updated_at": now,
        }
    ])
    briefs = MemoryCollection([
        {
            "_id": "brief-doc-1",
            "brief_id": "BR-INV-1",
            "clarification_session_id": SESSION_OWNED,
            "brief": {
                "title": "CareFlow Clinic Portal",
                "overview": "Multi-tenant clinic scheduling and billing workspace for outpatient care.",
            },
        }
    ])
    reports = MemoryCollection()
    freelancer_profiles = MemoryCollection(freelancer_profiles_docs)
    client_profiles = MemoryCollection(client_profiles_docs)
    invitations = MemoryCollection()
    notifications = MemoryCollection()
    audit_logs = MemoryCollection()
    return {
        "users": users,
        "sessions": sessions,
        "briefs": briefs,
        "reports": reports,
        "freelancer_profiles": freelancer_profiles,
        "client_profiles": client_profiles,
        "invitations": invitations,
        "notifications": notifications,
        "audit_logs": audit_logs,
    }


def _patch_all(monkeypatch, store):
    for mod in (
        "app.database.mongodb",
        "app.services.invitation_service",
        "app.services.notification_service",
        "app.services.profile_service",
        "app.services.clarification_session_service",
        "app.security.resource_access",
    ):
        monkeypatch.setattr(f"{mod}.users_collection", lambda: store["users"], raising=False)
        monkeypatch.setattr(f"{mod}.clarification_sessions_collection", lambda: store["sessions"], raising=False)
        monkeypatch.setattr(f"{mod}.briefs_collection", lambda: store["briefs"], raising=False)
        monkeypatch.setattr(f"{mod}.feasibility_reports_collection", lambda: store["reports"], raising=False)
        monkeypatch.setattr(f"{mod}.freelancer_profiles_collection", lambda: store["freelancer_profiles"], raising=False)
        monkeypatch.setattr(f"{mod}.client_profiles_collection", lambda: store["client_profiles"], raising=False)
        monkeypatch.setattr(f"{mod}.project_invitations_collection", lambda: store["invitations"], raising=False)
        monkeypatch.setattr(f"{mod}.notifications_collection", lambda: store["notifications"], raising=False)
        monkeypatch.setattr(f"{mod}.assignment_audit_logs_collection", lambda: store["audit_logs"], raising=False)


def test_invitation_creation_duplicate_prevention_authorization_and_inactive_rejection(monkeypatch):
    store = _seed_store(
        freelancer_profiles_docs=[
            {"_id": "fp-a", "user_id": TEST_FREELANCER.id, "availability_status": "ACTIVE"},
            {"_id": "fp-b", "user_id": FREELANCER_B_ID, "availability_status": "INACTIVE"},
        ],
        client_profiles_docs=[
            {
                "_id": "cp-1",
                "user_id": TEST_CLIENT.id,
                "headline": "Clinic Operations Lead",
                "organization_name": "CareFlow Health",
            }
        ],
    )
    _patch_all(monkeypatch, store)

    # Unauthorized other client gets 404; freelancer gets 403
    other_scope, other_client = _make_client(TEST_OTHER_CLIENT)
    with other_scope:
        csrf = _csrf_headers(other_client)
        unauth_create = other_client.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": TEST_FREELANCER.id, "message": "Join us"},
        )
        assert unauth_create.status_code == 404

    free_scope, free_client = _make_client(TEST_FREELANCER)
    with free_scope:
        csrf = _csrf_headers(free_client)
        forbidden = free_client.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": TEST_FREELANCER.id, "message": "Self invite"},
        )
        assert forbidden.status_code == 403

    # Project owner invites active freelancer cleanly; rejects inactive freelancer & duplicate pending invite
    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        csrf = _csrf_headers(owner)
        inactive_res = owner.post(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/invitations",
            headers=csrf,
            json={"freelancer_id": FREELANCER_B_ID, "message": "Please collaborate"},
        )
        assert inactive_res.status_code == 422

        created = owner.post(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/invitations",
            headers=csrf,
            json={"freelancer_id": TEST_FREELANCER.id, "message": "We would love your help on CareFlow."},
        )
        assert created.status_code == 201
        body = created.json()
        assert body["status"] == "PENDING"
        assert body["project_title"] == "CareFlow Clinic Portal"
        assert "clinic scheduling" in body["project_summary"]
        assert body["client_id"] == TEST_CLIENT.id
        assert body["freelancer_id"] == TEST_FREELANCER.id
        assert "email" not in created.text and "password_hash" not in created.text

        duplicate = owner.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": TEST_FREELANCER.id, "message": "Duplicate"},
        )
        assert duplicate.status_code == 409

        session_list = owner.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/invitations")
        assert session_list.status_code == 200
        assert session_list.json()["total"] == 1


def test_invitation_is_rolled_back_when_recipient_notification_cannot_be_saved(monkeypatch):
    store = _seed_store()
    _patch_all(monkeypatch, store)
    monkeypatch.setattr("app.services.invitation_service.create_notification", lambda **_kwargs: None)

    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        response = owner.post(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/invitations",
            headers=_csrf_headers(owner),
            json={"freelancer_id": TEST_FREELANCER.id, "message": "Please review this project."},
        )

    assert response.status_code == 503
    assert store["invitations"].count_documents({}) == 0


def test_freelancer_privacy_client_profile_access_accept_assignment_and_notifications(monkeypatch):
    store = _seed_store(
        freelancer_profiles_docs=[
            {"_id": "fp-a", "user_id": TEST_FREELANCER.id, "availability_status": "ACTIVE"},
        ],
        client_profiles_docs=[
            {
                "_id": "cp-1",
                "user_id": TEST_CLIENT.id,
                "headline": "Clinic Founder",
                "organization_name": "CareFlow Health",
            }
        ],
    )
    saved_report = {
        **_sample_raw_report(),
        "_id": f"feasibility-session:{SESSION_OWNED}:v001",
        "report_id": "FEAS-INVITATION-V001",
        "report_version": 1,
        "session_id": SESSION_OWNED,
        "session_revision": 0,
        "generated_brief_id": "BR-INV-1",
        "context_hash": "saved-project-context",
        "created_at": datetime(2026, 12, 8, tzinfo=timezone.utc),
        "updated_at": datetime(2026, 12, 8, tzinfo=timezone.utc),
    }
    saved_report["recommendations"][0]["id"] = "REC-INVITATION-1"
    store["reports"].insert_one(saved_report)
    _patch_all(monkeypatch, store)

    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        csrf = _csrf_headers(owner)
        created = owner.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": TEST_FREELANCER.id, "message": "Ready to start Monday."},
        )
        assert created.status_code == 201
        inv_id = created.json()["id"]

    # Uninvited Freelancer B cannot see invitation, accept it, decline it, or view client profile
    dana_actor = SimpleNamespace(
        id=FREELANCER_B_ID,
        full_name="Dana Specialist",
        email="dana@example.com",
        role="FREELANCER",
        status="ACTIVE",
    )
    b_scope, b_client = _make_client(dana_actor)
    with b_scope:
        csrf_b = _csrf_headers(b_client)
        assert b_client.get("/api/v1/invitations").json()["items"] == []
        assert b_client.get(f"/api/v1/invitations/{inv_id}").status_code == 404
        assert b_client.get(f"/api/v1/invitations/{inv_id}/project-review").status_code == 404
        assert b_client.post(f"/api/v1/invitations/{inv_id}/accept", headers=csrf_b).status_code == 404
        assert b_client.post(f"/api/v1/invitations/{inv_id}/decline", headers=csrf_b).status_code == 404
        assert b_client.get(f"/api/v1/clients/{TEST_CLIENT.id}/profile").status_code == 404

    # Invited freelancer can view client profile, gets notification, accepts when active (blocked while inactive)
    f_scope, f_client = _make_client(TEST_FREELANCER)
    with f_scope:
        csrf_f = _csrf_headers(f_client)
        notifs = f_client.get("/api/v1/notifications")
        assert notifs.status_code == 200
        assert notifs.json()["unread_count"] == 1
        notif_id = notifs.json()["items"][0]["id"]
        assert notifs.json()["items"][0]["type"] == "INVITATION_RECEIVED"
        assert notifs.json()["items"][0]["link"] == f"/dashboard/invitations/{inv_id}"

        project_review = f_client.get(f"/api/v1/invitations/{inv_id}/project-review")
        assert project_review.status_code == 200
        review_body = project_review.json()
        assert review_body["session"]["original_request"] == "Build a multi-tenant patient appointment and billing workspace."
        assert review_body["session"]["requirements"][0]["requirement"] == "Patient appointment calendar"
        assert review_body["brief"]["title"] == "CareFlow Clinic Portal"
        assert review_body["feasibility_report"]["report_id"] == "FEAS-INVITATION-V001"
        assert review_body["feasibility_report"]["session_id"] == SESSION_OWNED
        assert "owner_id" not in project_review.text
        assert "assigned_freelancer_ids" not in project_review.text
        assert "password_hash" not in project_review.text

        # Mark notification read
        read_res = f_client.patch(f"/api/v1/notifications/{notif_id}/read", headers=csrf_f)
        assert read_res.status_code == 200
        assert read_res.json()["is_read"] is True
        assert f_client.get("/api/v1/notifications?unread_only=true").json()["unread_count"] == 0

        # Invited freelancer can inspect client's public profile before accepting
        client_prof = f_client.get(f"/api/v1/clients/{TEST_CLIENT.id}/profile")
        assert client_prof.status_code == 200
        assert client_prof.json()["organization_name"] == "CareFlow Health"

        # Switching availability to INACTIVE blocks acceptance cleanly without losing PENDING invite
        assert f_client.patch(
            "/api/v1/freelancers/me/availability",
            json={"availability_status": "INACTIVE"},
            headers=csrf_f,
        ).status_code == 200
        blocked_accept = f_client.post(f"/api/v1/invitations/{inv_id}/accept", headers=csrf_f)
        assert blocked_accept.status_code == 422
        assert f_client.get(f"/api/v1/invitations/{inv_id}").json()["status"] == "PENDING"

        # Switching back to ACTIVE allows acceptance -> assigns freelancer & audits
        assert f_client.patch(
            "/api/v1/freelancers/me/availability",
            json={"availability_status": "ACTIVE"},
            headers=csrf_f,
        ).status_code == 200
        accepted = f_client.post(f"/api/v1/invitations/{inv_id}/accept", headers=csrf_f)
        assert accepted.status_code == 200
        assert accepted.json()["status"] == "ACCEPTED"
        assert accepted.json()["responded_at"] is not None

        # Double acceptance blocked cleanly
        second = f_client.post(f"/api/v1/invitations/{inv_id}/accept", headers=csrf_f)
        assert second.status_code == 409

        # Assignment was created and project detail is now readable
        assert f_client.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}").status_code == 200

    session_doc = store["sessions"].find_one({"_id": SESSION_OWNED})
    assert session_doc["assigned_freelancer_ids"] == [TEST_FREELANCER.id]
    audit_entries = list(store["audit_logs"].documents.values())
    assert len(audit_entries) == 1
    assert audit_entries[0]["event"] == "project_freelancer_assignment_accepted_via_invitation"
    assert audit_entries[0]["invitation_id"] == inv_id
    assert audit_entries[0]["outcome"] == "committed"

    # Client received acceptance notification and can mark all read; cancelling accepted invite fails with 409 and keeps assignment
    with owner_scope:
        csrf = _csrf_headers(owner)
        client_notifs = owner.get("/api/v1/notifications")
        assert client_notifs.status_code == 200
        assert client_notifs.json()["unread_count"] == 1
        assert client_notifs.json()["items"][0]["type"] == "INVITATION_ACCEPTED"

        mark_all = owner.post("/api/v1/notifications/read-all", headers=csrf)
        assert mark_all.status_code == 200
        assert owner.get("/api/v1/notifications").json()["unread_count"] == 0

        cancel_accepted = owner.post(f"/api/v1/invitations/{inv_id}/cancel", headers=csrf)
        assert cancel_accepted.status_code == 409

    # Assignment remains undisturbed
    assert store["sessions"].find_one({"_id": SESSION_OWNED})["assigned_freelancer_ids"] == [TEST_FREELANCER.id]


def test_decline_and_cancel_permissions_and_concurrent_accept(monkeypatch):
    store = _seed_store(
        freelancer_profiles_docs=[
            {"_id": "fp-a", "user_id": TEST_FREELANCER.id, "availability_status": "ACTIVE"},
            {"_id": "fp-b", "user_id": FREELANCER_B_ID, "availability_status": "ACTIVE"},
        ],
    )
    _patch_all(monkeypatch, store)

    # Create two invitations: one for FREELANCER_B (decline flow), one for TEST_FREELANCER (concurrent accept flow)
    owner_scope, owner = _make_client(TEST_CLIENT)
    with owner_scope:
        csrf = _csrf_headers(owner)
        inv_b = owner.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": FREELANCER_B_ID, "message": "Help on UI"},
        ).json()["id"]
        inv_a = owner.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": TEST_FREELANCER.id, "message": "Help on backend"},
        ).json()["id"]

    # Decline leaves assignment untouched and notifies client
    dana_actor = SimpleNamespace(
        id=FREELANCER_B_ID,
        full_name="Dana Specialist",
        email="dana@example.com",
        role="FREELANCER",
        status="ACTIVE",
    )
    b_scope, b_client = _make_client(dana_actor)
    with b_scope:
        csrf_b = _csrf_headers(b_client)
        declined = b_client.post(f"/api/v1/invitations/{inv_b}/decline", headers=csrf_b)
        assert declined.status_code == 200
        assert declined.json()["status"] == "DECLINED"
        assert declined.json()["responded_at"] is not None
        assert b_client.post(f"/api/v1/invitations/{inv_b}/accept", headers=csrf_b).status_code == 409

    assert store["sessions"].find_one({"_id": SESSION_OWNED})["assigned_freelancer_ids"] == []

    # Concurrent accept attempts on inv_a: strictly 1 succeeds, others get 409, zero duplicates in assigned_freelancer_ids
    def attempt_accept():
        c = TestClient(app, raise_server_exceptions=False)
        hdrs = _csrf_headers(c)
        return c.post(f"/api/v1/invitations/{inv_a}/accept", headers=hdrs).status_code

    with patch.dict(app.dependency_overrides, {current_user: (lambda: TEST_FREELANCER)}):
        with ThreadPoolExecutor(max_workers=4) as pool:
            statuses = list(pool.map(lambda _: attempt_accept(), range(4)))

    assert statuses.count(200) == 1
    assert statuses.count(409) == 3
    assert store["sessions"].find_one({"_id": SESSION_OWNED})["assigned_freelancer_ids"] == [TEST_FREELANCER.id]

    # Cancel permissions: freelancer forbidden (403), unrelated client 404, owner cancels new pending invite cleanly
    with owner_scope:
        csrf = _csrf_headers(owner)
        inv_b2 = owner.post(
            "/api/v1/invitations",
            headers=csrf,
            json={"session_id": SESSION_OWNED, "freelancer_id": FREELANCER_B_ID, "message": "Second invite"},
        ).json()["id"]

    with b_scope:
        assert b_client.post(f"/api/v1/invitations/{inv_b2}/cancel", headers=csrf_b).status_code == 403

    other_scope, other_client = _make_client(TEST_OTHER_CLIENT)
    with other_scope:
        csrf_o = _csrf_headers(other_client)
        assert other_client.post(f"/api/v1/invitations/{inv_b2}/cancel", headers=csrf_o).status_code == 404
        assert other_client.patch(
            f"/api/v1/notifications/{next(iter(store['notifications'].documents))}/read",
            headers=csrf_o,
        ).status_code == 404

    with owner_scope:
        cancelled = owner.post(f"/api/v1/invitations/{inv_b2}/cancel", headers=csrf)
        assert cancelled.status_code == 200
        assert cancelled.json()["status"] == "CANCELLED"
        assert cancelled.json()["cancelled_at"] is not None
