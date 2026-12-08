"""Phase 1 tests for two-sided Freelancer/Client profiles, availability, and access rules."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import re
import sys
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import app
from app.security.authentication import current_user
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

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
        return next(
            (deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)),
            None,
        )

    def find(self, query, projection=None):
        rows = [
            deepcopy(doc)
            for doc in self.documents.values()
            if self._matches(doc, query)
        ]
        return MemoryCursor(rows)

    def insert_one(self, document):
        doc = deepcopy(document)
        key = doc.get("_id") or doc.get("user_id") or str(uuid4())
        doc.setdefault("_id", key)
        self.documents[key] = doc
        return SimpleNamespace(inserted_id=key)

    def update_one(self, query, update, upsert=False):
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
            self.insert_one(created)
            return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def find_one_and_update(self, query, update, return_document=None):
        for doc in self.documents.values():
            if self._matches(doc, query):
                for field, value in update.get("$set", {}).items():
                    doc[field] = deepcopy(value)
                return deepcopy(doc)
        return None

    def count_documents(self, query):
        return sum(1 for doc in self.documents.values() if self._matches(doc, query))


def _make_client(actor=None):
    overrides = {current_user: (lambda: actor)} if actor is not None else {}
    return patch.dict(app.dependency_overrides, overrides), TestClient(app, raise_server_exceptions=False)


def _csrf_headers(client):
    res = client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def _seed_store(assigned_ids=None, freelancer_profiles_docs=(), client_profiles_docs=()):
    now = datetime(2026, 12, 8, 9, 0, tzinfo=timezone.utc)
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
    freelancer_profiles = MemoryCollection(freelancer_profiles_docs)
    client_profiles = MemoryCollection(client_profiles_docs)
    sessions = MemoryCollection([
        {
            "_id": SESSION_OWNED,
            "session_id": SESSION_OWNED,
            "owner_id": TEST_CLIENT.id,
            "assigned_freelancer_ids": list(assigned_ids or []),
            "authorization_revision": 0,
            "original_request": "Build an analytics workspace",
            "status": "complete",
            "requirements": [
                {
                    "id": "REQ-001",
                    "requirement": "Analytics dashboard",
                    "status": "confirmed",
                    "reason": "Stated in request.",
                    "source_quote": "Build an analytics workspace",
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
    return users, freelancer_profiles, client_profiles, sessions


def _patch_collections(monkeypatch, users, freelancer_profiles, client_profiles, sessions, audit_logs=None):
    audit = audit_logs if audit_logs is not None else MemoryCollection()
    for mod in (
        "app.database.mongodb",
        "app.services.profile_service",
        "app.services.freelancer_directory_service",
        "app.services.clarification_session_service",
        "app.security.resource_access",
    ):
        monkeypatch.setattr(f"{mod}.users_collection", lambda: users, raising=False)
        monkeypatch.setattr(f"{mod}.freelancer_profiles_collection", lambda: freelancer_profiles, raising=False)
        monkeypatch.setattr(f"{mod}.client_profiles_collection", lambda: client_profiles, raising=False)
        monkeypatch.setattr(f"{mod}.clarification_sessions_collection", lambda: sessions, raising=False)
        monkeypatch.setattr(f"{mod}.assignment_audit_logs_collection", lambda: audit, raising=False)


def test_freelancer_registration_creates_default_active_profile(monkeypatch):
    users = MemoryCollection()
    auth_sessions = MemoryCollection()
    freelancer_profiles = MemoryCollection()
    monkeypatch.setattr("app.database.mongodb.users_collection", lambda: users)
    monkeypatch.setattr("app.database.mongodb.auth_sessions_collection", lambda: auth_sessions)
    monkeypatch.setattr("app.database.mongodb.freelancer_profiles_collection", lambda: freelancer_profiles)
    monkeypatch.setattr("app.services.profile_service.freelancer_profiles_collection", lambda: freelancer_profiles)

    client = TestClient(app, raise_server_exceptions=False)
    res = client.post(
        "/api/v1/auth/register",
        headers=_csrf_headers(client),
        json={
            "full_name": "New Freelancer",
            "email": "new.freelancer@example.com",
            "password": "StrongPassword123!",
            "account_type": "FREELANCER",
        },
    )
    assert res.status_code == 201
    user_id = res.json()["user"]["id"]
    profile_doc = freelancer_profiles.find_one({"user_id": user_id})
    assert profile_doc is not None
    assert profile_doc["availability_status"] == "ACTIVE"
    assert profile_doc["availability_updated_at"] is not None


def test_freelancer_and_client_profile_crud_and_validation(monkeypatch):
    users, freelancer_profiles, client_profiles, sessions = _seed_store()
    _patch_collections(monkeypatch, users, freelancer_profiles, client_profiles, sessions)

    # Freelancer reads default profile
    f_scope, f_client = _make_client(TEST_FREELANCER)
    with f_scope:
        me = f_client.get("/api/v1/profiles/me")
        assert me.status_code == 200
        data = me.json()
        assert data["role"] == "FREELANCER"
        assert data["freelancer_profile"]["availability_status"] == "ACTIVE"
        assert data["freelancer_profile"]["completion_percentage"] < 100

        csrf = _csrf_headers(f_client)
        # XSS URL rejected
        bad_url = f_client.put(
            "/api/v1/profiles/me",
            json={"photo_url": "javascript:alert(1)"},
            headers=csrf,
        )
        assert bad_url.status_code == 422

        # Extra unallowed keys rejected
        extra_field = f_client.put(
            "/api/v1/profiles/me",
            json={"user_id": "hijack", "headline": "Architect"},
            headers=csrf,
        )
        assert extra_field.status_code == 422

        # Complete freelancer profile update
        saved = f_client.put(
            "/api/v1/profiles/me",
            json={
                "photo_url": "https://cdn.example.com/avatar.png",
                "headline": "Full-Stack Product Engineer",
                "about_me": "Building SaaS workflows and analytics tools.",
                "location": "Remote, India",
                "primary_domains": ["SaaS", "FinTech"],
                "secondary_domains": ["Developer Tools"],
                "skills": ["System Architecture", "API Design"],
                "technologies_and_tools": ["FastAPI", "React", "MongoDB"],
                "years_of_experience": 6,
                "preferred_project_types": ["MVP Build", "Product Architecture"],
                "portfolio": [
                    {
                        "title": "Invoice Engine",
                        "description": "Multi-tenant billing platform",
                        "domain": "FinTech",
                        "technologies": ["FastAPI", "React"],
                        "project_url": "https://example.com/invoice",
                        "role_and_contribution": "Lead backend & frontend engineer",
                    }
                ],
                "preferred_budget_range": "$5k–$15k",
                "preferred_project_duration": "1–3 months",
                "weekly_capacity": "30 hrs/week",
            },
            headers=csrf,
        )
        assert saved.status_code == 200
        fp = saved.json()["freelancer_profile"]
        assert fp["completion_percentage"] == 100
        assert fp["missing_required_fields"] == []
        assert len(fp["portfolio"]) == 1
        assert "ratings" not in fp and "reviews" not in fp and "email" not in fp

    # Client reads & saves profile
    c_scope, c_client = _make_client(TEST_CLIENT)
    with c_scope:
        csrf = _csrf_headers(c_client)
        saved_client = c_client.put(
            "/api/v1/profiles/me",
            json={
                "photo_url": "https://cdn.example.com/client.png",
                "headline": "Product Director at Acme Health",
                "about": "Launching a clinic scheduling and telemetry product.",
                "organization_name": "Acme Health",
                "industry": "Healthcare",
                "location": "Bengaluru",
                "website": "https://acme.example.com",
                "preferred_project_categories": ["Web App", "Workflow Automation"],
            },
            headers=csrf,
        )
        assert saved_client.status_code == 200
        cp = saved_client.json()["client_profile"]
        assert cp["completion_percentage"] == 100
        assert cp["organization_name"] == "Acme Health"
        assert "email" not in cp and "password_hash" not in cp

    # Admin cannot save client/freelancer profile via /profiles/me
    a_scope, a_client = _make_client(TEST_ADMIN)
    with a_scope:
        csrf = _csrf_headers(a_client)
        res = a_client.put("/api/v1/profiles/me", json={"headline": "Admin"}, headers=csrf)
        assert res.status_code == 403


def test_availability_controls_discovery_and_preserves_existing_assignments(monkeypatch):
    users, freelancer_profiles, client_profiles, sessions = _seed_store(
        assigned_ids=[TEST_FREELANCER.id],
    )
    _patch_collections(monkeypatch, users, freelancer_profiles, client_profiles, sessions)

    # Freelancer requires CSRF for availability toggle
    f_scope, f_client = _make_client(TEST_FREELANCER)
    with f_scope:
        no_csrf = f_client.patch(
            "/api/v1/freelancers/me/availability",
            json={"availability_status": "INACTIVE"},
        )
        assert no_csrf.status_code == 403

        csrf = _csrf_headers(f_client)
        toggled = f_client.patch(
            "/api/v1/freelancers/me/availability",
            json={"availability_status": "INACTIVE"},
            headers=csrf,
        )
        assert toggled.status_code == 200
        assert toggled.json()["availability_status"] == "INACTIVE"
        assert toggled.json()["availability_updated_at"] is not None

        # Freelancer cannot toggle another freelancer's availability
        cross_toggle = f_client.patch(
            f"/api/v1/freelancers/{FREELANCER_B_ID}/availability",
            json={"availability_status": "INACTIVE"},
            headers=csrf,
        )
        assert cross_toggle.status_code == 404

    # Client cannot call availability endpoints
    c_scope, c_client = _make_client(TEST_CLIENT)
    with c_scope:
        csrf = _csrf_headers(c_client)
        assert c_client.patch(
            "/api/v1/freelancers/me/availability",
            json={"availability_status": "ACTIVE"},
            headers=csrf,
        ).status_code == 403
        assert c_client.patch(
            f"/api/v1/freelancers/{TEST_FREELANCER.id}/availability",
            json={"availability_status": "ACTIVE"},
            headers=csrf,
        ).status_code == 403

        # Discovery excludes INACTIVE freelancer, keeps Dana (no profile doc => ACTIVE)
        directory = c_client.get("/api/v1/freelancers")
        assert directory.status_code == 200
        assert directory.json()["items"] == [{"id": FREELANCER_B_ID, "full_name": "Dana Specialist"}]

        # Client can add newly active Dana while keeping existing INACTIVE TEST_FREELANCER assigned
        keep_and_add = c_client.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id, FREELANCER_B_ID]},
            headers=csrf,
        )
        assert keep_and_add.status_code == 200
        fetched_assignments = c_client.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments")
        assert fetched_assignments.status_code == 200
        assert {item["id"] for item in fetched_assignments.json()["assigned_freelancers"]} == {
            TEST_FREELANCER.id,
            FREELANCER_B_ID,
        }

    # Unassigned inactive freelancer cannot receive a NEW assignment
    f_b_scope, f_b_client = _make_client(
        SimpleNamespace(
            id=FREELANCER_B_ID,
            full_name="Dana Specialist",
            email="dana@example.com",
            role="FREELANCER",
            status="ACTIVE",
        )
    )
    # Use ADMIN to flip Dana to INACTIVE, remove Dana from session, then try assigning Dana
    a_scope, a_client = _make_client(TEST_ADMIN)
    with a_scope:
        csrf = _csrf_headers(a_client)
        admin_flip = a_client.patch(
            f"/api/v1/freelancers/{FREELANCER_B_ID}/availability",
            json={"availability_status": "INACTIVE"},
            headers=csrf,
        )
        assert admin_flip.status_code == 200
        assert admin_flip.json()["availability_status"] == "INACTIVE"

    with c_scope:
        csrf = _csrf_headers(c_client)
        removed = c_client.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
            headers=csrf,
        )
        assert removed.status_code == 200

        blocked_new_assign = c_client.put(
            f"/api/v1/clarification-sessions/{SESSION_OWNED}/assignments",
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id, FREELANCER_B_ID]},
            headers=csrf,
        )
        assert blocked_new_assign.status_code == 422

    # Inactive TEST_FREELANCER still has full read access to their assigned project & client profile
    with f_scope:
        assigned_list = f_client.get("/api/v1/clarification-sessions")
        assert assigned_list.status_code == 200
        assert [item["session_id"] for item in assigned_list.json()["items"]] == [SESSION_OWNED]

        project_detail = f_client.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}")
        assert project_detail.status_code == 200

        client_prof = f_client.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/client-profile")
        assert client_prof.status_code == 200
        assert client_prof.json()["user_id"] == TEST_CLIENT.id


def test_public_profile_visibility_and_isolation(monkeypatch):
    users, freelancer_profiles, client_profiles, sessions = _seed_store(
        assigned_ids=[TEST_FREELANCER.id],
        freelancer_profiles_docs=[
            {
                "_id": "fp-1",
                "user_id": TEST_FREELANCER.id,
                "availability_status": "INACTIVE",
                "headline": "Backend Lead",
            },
            {
                "_id": "fp-2",
                "user_id": FREELANCER_B_ID,
                "availability_status": "ACTIVE",
                "headline": "Frontend Lead",
            },
        ],
        client_profiles_docs=[
            {
                "_id": "cp-1",
                "user_id": TEST_CLIENT.id,
                "headline": "Clinic Founder",
                "organization_name": "HealCo",
            }
        ],
    )
    _patch_collections(monkeypatch, users, freelancer_profiles, client_profiles, sessions)

    # Assigned client can view INACTIVE assigned freelancer; other client gets 404
    c_scope, c_client = _make_client(TEST_CLIENT)
    with c_scope:
        assert c_client.get(f"/api/v1/freelancers/{TEST_FREELANCER.id}/profile").status_code == 200
        assert c_client.get(f"/api/v1/freelancers/{FREELANCER_B_ID}/profile").status_code == 200

    other_c_scope, other_c_client = _make_client(TEST_OTHER_CLIENT)
    with other_c_scope:
        assert other_c_client.get(f"/api/v1/freelancers/{TEST_FREELANCER.id}/profile").status_code == 404
        assert other_c_client.get(f"/api/v1/freelancers/{FREELANCER_B_ID}/profile").status_code == 200
        assert other_c_client.get(f"/api/v1/clients/{TEST_CLIENT.id}/profile").status_code == 404

    # Assigned freelancer can view client profile; unassigned freelancer gets 404
    f_scope, f_client = _make_client(TEST_FREELANCER)
    with f_scope:
        client_pub = f_client.get(f"/api/v1/clients/{TEST_CLIENT.id}/profile")
        assert client_pub.status_code == 200
        assert client_pub.json()["organization_name"] == "HealCo"
        # Freelancer cannot browse other freelancers' profiles
        assert f_client.get(f"/api/v1/freelancers/{FREELANCER_B_ID}/profile").status_code == 404

    dana_actor = SimpleNamespace(
        id=FREELANCER_B_ID,
        full_name="Dana Specialist",
        email="dana@example.com",
        role="FREELANCER",
        status="ACTIVE",
    )
    d_scope, d_client = _make_client(dana_actor)
    with d_scope:
        assert d_client.get(f"/api/v1/clients/{TEST_CLIENT.id}/profile").status_code == 404
        assert d_client.get(f"/api/v1/clarification-sessions/{SESSION_OWNED}/client-profile").status_code == 404
