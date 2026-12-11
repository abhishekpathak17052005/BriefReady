"""Tests for per-project Client-Freelancer Project Services Agreement & electronic acceptance."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
import threading
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_csrf
from app.main import app
from app.security.authentication import current_user
from app.security.rate_limit import reset_rate_limiters
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

SESSION_ASSIGNED = "11111111-1111-4111-8111-111111111111"
SESSION_UNASSIGNED = "22222222-2222-4222-8222-222222222222"


class MemoryCollection:
    def __init__(self, documents=()):
        self._lock = threading.Lock()
        self.documents = {}
        for doc in documents:
            item = deepcopy(doc)
            key = item.get("_id") or str(uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item

    @staticmethod
    def _matches(document, query):
        for key, expected in query.items():
            actual = document.get(key)
            if isinstance(expected, dict):
                if "$in" in expected and actual not in expected["$in"]:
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
            return [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]

    def insert_one(self, document):
        with self._lock:
            item = deepcopy(document)
            key = item.get("_id") or str(uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item
            return SimpleNamespace(inserted_id=key)

    def update_one(self, query, update, upsert=False):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    self.documents[key] = {**doc, **deepcopy(update.get("$set", {}))}
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                new_doc = deepcopy(update.get("$set", {}))
                key = new_doc.get("_id") or str(uuid4())
                new_doc.setdefault("_id", key)
                self.documents[key] = new_doc
                return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=key)
            return SimpleNamespace(matched_count=0, modified_count=0)


def _seed():
    now = datetime.now(timezone.utc)
    sessions = MemoryCollection(
        [
            {
                "_id": SESSION_ASSIGNED,
                "session_id": SESSION_ASSIGNED,
                "owner_id": TEST_CLIENT.id,
                "assigned_freelancer_ids": [TEST_FREELANCER.id],
                "original_request": "Build a secure SaaS invoicing dashboard.",
                "requirements": [{"requirement": "Invoice PDF export", "status": "confirmed", "active": True}],
                "created_at": now,
                "updated_at": now,
            },
            {
                "_id": SESSION_UNASSIGNED,
                "session_id": SESSION_UNASSIGNED,
                "owner_id": TEST_CLIENT.id,
                "assigned_freelancer_ids": [],
                "original_request": "Unassigned project.",
                "created_at": now,
                "updated_at": now,
            },
        ]
    )
    users = MemoryCollection(
        [
            {"_id": TEST_CLIENT.id, "full_name": TEST_CLIENT.full_name, "role": "CLIENT"},
            {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "role": "FREELANCER"},
        ]
    )
    agreements = MemoryCollection()
    notifications = MemoryCollection()
    briefs = MemoryCollection()
    return sessions, users, agreements, notifications, briefs


def _patch_env(sessions, users, agreements, notifications, briefs):
    return (
        patch("app.database.mongodb.clarification_sessions_collection", return_value=sessions),
        patch("app.services.project_agreement_service.project_agreements_collection", return_value=agreements),
        patch("app.services.project_agreement_service.users_collection", return_value=users),
        patch("app.services.project_chat_service.briefs_collection", return_value=briefs),
        patch("app.services.notification_service.notifications_collection", return_value=notifications),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=False),
    )


def test_agreement_lifecycle_editing_amendment_reset_and_dual_acceptance():
    reset_rate_limiters()
    sessions, users, agreements, notifications, briefs = _seed()
    patches = _patch_env(sessions, users, agreements, notifications, briefs)
    client = TestClient(app)

    actor_holder = {"user": TEST_CLIENT}
    app.dependency_overrides[current_user] = lambda: actor_holder["user"]
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
            # Initial GET returns pre-populated draft
            res = client.get(f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement")
            assert res.status_code == 200
            initial = res.json()
            assert initial["status"] == "PENDING"
            assert initial["version"] == 1
            assert "Invoice PDF export" in initial["schedule_a"]["client_requirements"]

            # Client accepts v1
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement/accept",
                json={"signature_name": "Test Client", "declared_accepted": True},
            )
            assert res.status_code == 200
            assert res.json()["status"] == "ACCEPTED_BY_CLIENT"

            # Freelancer accepts v1 -> FULLY_EXECUTED
            actor_holder["user"] = TEST_FREELANCER
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement/accept",
                json={"signature_name": "Test Freelancer", "declared_accepted": True},
            )
            assert res.status_code == 200
            assert res.json()["status"] == "FULLY_EXECUTED"

            # Updating terms creates v2 and resets acceptances (Section 20.4)
            res = client.put(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement",
                json={
                    "project_type": "SOFTWARE",
                    "city_state": "Pune, Maharashtra",
                    "quotation": {
                        "total_fee": "₹60,000",
                        "pricing_method": "FIXED_PRICE",
                        "advance_payment": "40%",
                        "milestone_payments": "30%",
                        "final_payment": "30%",
                        "estimated_duration": "3 weeks",
                        "revisions_included": 2,
                        "additional_hourly_rate": "₹1,500",
                        "applicable_taxes": "GST extra as applicable",
                        "quotation_validity_days": 14,
                        "included_expenses": "Staging deployment",
                        "excluded_expenses": "Production cloud hosting",
                        "payment_method": "Bank Transfer",
                        "payment_beneficiary": "Verified account",
                        "cancellation_amount": "",
                    },
                    "schedule_a": {
                        "project_title": "Invoice Dashboard",
                        "project_description": "SaaS invoicing dashboard",
                        "client_requirements": "Invoice PDF export",
                        "deliverables": "React UI + FastAPI API",
                        "tech_stack": "React, FastAPI, MongoDB",
                        "exclusions": "Mobile native app",
                        "start_date": "2026-12-15",
                        "estimated_completion": "2027-01-05",
                        "warranty_days": 14,
                        "maintenance_included": False,
                        "client_dependencies": "Brand logo and test account",
                    },
                    "milestones": [
                        {"code": "M1", "trigger": "Advance", "fee": "₹24,000", "due_date": "2026-12-15"},
                        {"code": "M2", "trigger": "Staging", "fee": "₹18,000", "due_date": "2026-12-28"},
                        {"code": "M3", "trigger": "Handover", "fee": "₹18,000", "due_date": "2027-01-05"},
                    ],
                    "schedule_c": {
                        "identified_work": "Invoice Dashboard codebase",
                        "rights_assigned": "Full commercial use upon payment",
                        "territory": "Worldwide",
                        "duration": "Full copyright term",
                        "consideration": "₹60,000",
                        "effective_date": "Upon full payment",
                        "excluded_background_materials": "Reusable UI utilities",
                        "third_party_materials": "MIT open-source dependencies",
                    },
                },
            )
            assert res.status_code == 200
            amended = res.json()
            assert amended["version"] == 2
            assert amended["status"] == "PENDING"
            assert amended["client_acceptance"] is None
            assert amended["freelancer_acceptance"] is None
    finally:
        app.dependency_overrides.clear()


def test_agreement_access_control_and_unassigned_guards():
    reset_rate_limiters()
    sessions, users, agreements, notifications, briefs = _seed()
    patches = _patch_env(sessions, users, agreements, notifications, briefs)
    client = TestClient(app)

    actor_holder = {"user": TEST_CLIENT}
    app.dependency_overrides[current_user] = lambda: actor_holder["user"]
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        with patches[0], patches[1], patches[2], patches[3], patches[4], patches[5], patches[6]:
            # Unassigned project cannot be executed
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_UNASSIGNED}/agreement/accept",
                json={"signature_name": "Test Client", "declared_accepted": True},
            )
            assert res.status_code == 422

            # Admin cannot forge party acceptance
            actor_holder["user"] = TEST_ADMIN
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement/accept",
                json={"signature_name": "Admin", "declared_accepted": True},
            )
            assert res.status_code == 403

            # Unrelated client is denied (404)
            actor_holder["user"] = TEST_OTHER_CLIENT
            assert client.get(f"/api/v1/clarification-sessions/{SESSION_ASSIGNED}/agreement").status_code == 404
    finally:
        app.dependency_overrides.clear()
