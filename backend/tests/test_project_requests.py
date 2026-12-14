"""Tests for Client-to-Freelancer Project Requests, Negotiation Offers, Request Chat, and Security."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
import threading
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_csrf
from app.main import app
from app.schemas.auth_schema import AuthUser
from app.security.authentication import current_user
from app.security.rate_limit import reset_rate_limiters
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT

SESSION_ID = "11111111-1111-4111-8111-111111111111"
FREELANCER_2 = AuthUser(
    id="freelancer-2",
    email="freelancer2@example.com",
    full_name="Second Freelancer",
    role="FREELANCER",
    status="ACTIVE",
)


class MemoryCursor:
    def __init__(self, items):
        self._items = list(items)

    def sort(self, field, direction=1):
        self._items.sort(
            key=lambda d: d.get(field) or datetime.min.replace(tzinfo=timezone.utc),
            reverse=(direction == -1),
        )
        return self

    def __iter__(self):
        return iter(self._items)


class MemoryCollection:
    def __init__(self, documents=(), unique_tuples=()):
        self._lock = threading.Lock()
        self._unique_tuples = list(unique_tuples)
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
                if "$in" in expected:
                    if isinstance(actual, list):
                        if not any(v in expected["$in"] for v in actual):
                            return False
                    elif actual not in expected["$in"]:
                        return False
                if "$ne" in expected:
                    if isinstance(actual, list):
                        if expected["$ne"] in actual:
                            return False
                    elif actual == expected["$ne"]:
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

    def find_one(self, query, projection=None, sort=None):
        with self._lock:
            matches = [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]
            if sort:
                for field, direction in reversed(sort):
                    matches.sort(
                        key=lambda d: d.get(field) or datetime.min.replace(tzinfo=timezone.utc),
                        reverse=(direction == -1),
                    )
            return matches[0] if matches else None

    def find(self, query=None, projection=None, **kwargs):
        with self._lock:
            q = query or {}
            return MemoryCursor([deepcopy(doc) for doc in self.documents.values() if self._matches(doc, q)])

    def count_documents(self, query):
        with self._lock:
            return sum(1 for doc in self.documents.values() if self._matches(doc, query))

    def insert_one(self, document, **kwargs):
        with self._lock:
            item = deepcopy(document)
            key = item.get("_id") or str(uuid4())
            item.setdefault("_id", key)
            for fields in self._unique_tuples:
                vals = tuple(item.get(f) for f in fields)
                if any(v is None for v in vals):
                    continue
                for existing in self.documents.values():
                    if tuple(existing.get(f) for f in fields) == vals:
                        raise DuplicateKeyError("Duplicate key")
            self.documents[key] = item
            return SimpleNamespace(inserted_id=key)

    def update_one(self, query, update, upsert=False, **kwargs):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    if "$set" in update:
                        doc.update(deepcopy(update["$set"]))
                    if "$push" in update:
                        for f, val in update["$push"].items():
                            arr = list(doc.get(f) or [])
                            if isinstance(val, dict) and "$each" in val:
                                arr.extend(deepcopy(val["$each"]))
                                if "$slice" in val and isinstance(val["$slice"], int) and val["$slice"] < 0:
                                    arr = arr[val["$slice"]:]
                            else:
                                arr.append(deepcopy(val))
                            doc[f] = arr
                    if "$inc" in update:
                        for f, delta in update["$inc"].items():
                            doc[f] = int(doc.get(f, 0)) + delta
                    if "$addToSet" in update:
                        for f, val in update["$addToSet"].items():
                            arr = list(doc.get(f) or [])
                            if val not in arr:
                                arr.append(val)
                            doc[f] = arr
                    self.documents[key] = doc
                    return SimpleNamespace(matched_count=1, modified_count=1)
            return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, query, update, **kwargs):
        modified = 0
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    if "$addToSet" in update:
                        for f, val in update["$addToSet"].items():
                            arr = list(doc.get(f) or [])
                            if val not in arr:
                                arr.append(val)
                            doc[f] = arr
                    self.documents[key] = doc
                    modified += 1
        return SimpleNamespace(matched_count=modified, modified_count=modified)

    def find_one_and_update(self, query, update, return_document=None, **kwargs):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    if "$set" in update:
                        doc.update(deepcopy(update["$set"]))
                    if "$push" in update:
                        for f, val in update["$push"].items():
                            arr = list(doc.get(f) or [])
                            if isinstance(val, dict) and "$each" in val:
                                arr.extend(deepcopy(val["$each"]))
                                if "$slice" in val and isinstance(val["$slice"], int) and val["$slice"] < 0:
                                    arr = arr[val["$slice"]:]
                            else:
                                arr.append(deepcopy(val))
                            doc[f] = arr
                    if "$inc" in update:
                        for f, delta in update["$inc"].items():
                            doc[f] = int(doc.get(f, 0)) + delta
                    self.documents[key] = doc
                    return deepcopy(doc)
            return None


def _build_env():
    now = datetime.now(timezone.utc)
    sessions = MemoryCollection([
        {
            "_id": SESSION_ID,
            "session_id": SESSION_ID,
            "owner_id": TEST_CLIENT.id,
            "original_request": "Build an e-commerce store for handmade ceramics with cart and checkout.",
            "requirements": [
                {"id": "req-1", "text": "Product catalog and shopping cart", "status": "confirmed"},
                {"id": "req-2", "text": "Payment gateway selection", "status": "unclear"},
            ],
            "assigned_freelancer_ids": [],
            "authorization_revision": 0,
            "revision": 2,
            "generated_brief_id": "brief-1",
            "created_at": now,
            "updated_at": now,
        }
    ])
    briefs = MemoryCollection([
        {
            "brief_id": "brief-1",
            "title": "Handmade Ceramics E-Commerce Store",
            "deliverables": ["Responsive Storefront", "Cart & Checkout"],
            "acceptance_criteria": ["Mobile-friendly checkout"],
            "technical_stack": ["React", "FastAPI", "MongoDB"],
            "exclusions": ["Native iOS app"],
            "dependencies": ["Stripe merchant account"],
        }
    ])
    users = MemoryCollection([
        {"_id": TEST_CLIENT.id, "full_name": TEST_CLIENT.full_name, "email": TEST_CLIENT.email, "role": "CLIENT", "status": "ACTIVE"},
        {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "email": TEST_FREELANCER.email, "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": FREELANCER_2.id, "full_name": FREELANCER_2.full_name, "email": FREELANCER_2.email, "role": "FREELANCER", "status": "ACTIVE"},
    ])
    freelancer_profiles = MemoryCollection([
        {"_id": "fp-1", "user_id": TEST_FREELANCER.id, "availability_status": "AVAILABLE"},
        {"_id": "fp-2", "user_id": FREELANCER_2.id, "availability_status": "AVAILABLE"},
    ])
    client_profiles = MemoryCollection([
        {"_id": "cp-1", "user_id": TEST_CLIENT.id, "organization_name": "Clay Studio", "headline": "Founder", "city": "Pune", "country": "India"}
    ])
    feasibility_reports = MemoryCollection([
        {"_id": "rep-1", "report_id": "rep-1", "session_id": SESSION_ID, "created_at": now}
    ])
    requests_col = MemoryCollection(unique_tuples=[("request_id",)])
    offers_col = MemoryCollection(unique_tuples=[("request_id", "version")])
    messages_col = MemoryCollection(unique_tuples=[("request_id", "idempotency_key")])
    audit_logs = MemoryCollection()
    notifications = MemoryCollection()

    return {
        "sessions": sessions,
        "briefs": briefs,
        "users": users,
        "freelancer_profiles": freelancer_profiles,
        "client_profiles": client_profiles,
        "feasibility_reports": feasibility_reports,
        "requests": requests_col,
        "offers": offers_col,
        "messages": messages_col,
        "audit_logs": audit_logs,
        "notifications": notifications,
    }


def _client_for(actor: AuthUser, env: dict):
    app.dependency_overrides[current_user] = lambda: actor
    app.dependency_overrides[require_csrf] = lambda: None
    return TestClient(app)


def _fake_feasibility(is_stale=False):
    return SimpleNamespace(
        report_id="rep-1",
        overall_verdict="FEASIBLE",
        technical_feasibility={"status": "SUPPORTED"},
        budget_assessment={"summary": "INR 45,000 - 65,000"},
        timeline_assessment={"summary": "25-35 days"},
        risks=[{"description": "Payment gateway approval lead time"}],
        recommendations=["Start with MVP catalog"],
        dependencies=["Merchant KYC"],
        is_stale=is_stale,
        model_dump=lambda mode=None: {
            "report_id": "rep-1",
            "overall_verdict": "FEASIBLE",
            "technical_feasibility": {"status": "SUPPORTED"},
            "project_intelligence": {
                "cost_estimate": {"min_cost": 45000, "max_cost": 65000, "currency": "INR"},
                "timeline_estimate": {"min_days": 25, "max_days": 35, "estimated_hours": 140},
            },
            "risks": ["Payment gateway approval lead time"],
            "recommendations": ["Start with MVP catalog"],
            "dependencies": ["Merchant KYC"],
            "is_stale": is_stale,
        },
    )


def _patches(env, is_stale=False):
    return [
        patch("app.services.project_request_service.clarification_sessions_collection", return_value=env["sessions"]),
        patch("app.services.project_request_service.briefs_collection", return_value=env["briefs"]),
        patch("app.services.project_request_service.users_collection", return_value=env["users"]),
        patch("app.services.project_request_service.freelancer_profiles_collection", return_value=env["freelancer_profiles"]),
        patch("app.services.project_request_service.client_profiles_collection", return_value=env["client_profiles"]),
        patch("app.services.project_request_service.feasibility_reports_collection", return_value=env["feasibility_reports"]),
        patch("app.services.project_request_service.project_assignment_requests_collection", return_value=env["requests"]),
        patch("app.services.project_request_service.project_request_offers_collection", return_value=env["offers"]),
        patch("app.services.project_request_service.project_request_messages_collection", return_value=env["messages"]),
        patch("app.services.project_request_service.assignment_audit_logs_collection", return_value=env["audit_logs"]),
        patch("app.services.project_request_service.get_clarification_session_feasibility", new=AsyncMock(return_value=_fake_feasibility(is_stale=is_stale))),
        patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=env["sessions"]),
        patch("app.database.mongodb.clarification_sessions_collection", return_value=env["sessions"]),
        patch("app.services.clarification_session_service.users_collection", return_value=env["users"]),
        patch("app.services.clarification_session_service.assignment_audit_logs_collection", return_value=env["audit_logs"]),
        patch("app.services.clarification_session_service.freelancer_profiles_collection", return_value=env["freelancer_profiles"]),
        patch("app.services.notification_service.notifications_collection", return_value=env["notifications"]),
        patch("app.services.notification_service.users_collection", return_value=env["users"]),
        patch("app.services.notification_service.email_delivery_configured", return_value=False),
    ]


def test_full_request_negotiation_chat_and_acceptance_lifecycle():
    reset_rate_limiters()
    env = _build_env()
    ps = _patches(env)
    for p in ps:
        p.start()
    try:
        # 1. Direct client assignment bypass is blocked
        client_http = _client_for(TEST_CLIENT, env)
        bypass = client_http.put(
            f"/api/v1/clarification-sessions/{SESSION_ID}/assignments",
            json={"assigned_freelancer_ids": [TEST_FREELANCER.id]},
        )
        assert bypass.status_code == 422

        # 2. Client sends project request -> PENDING, not assigned yet
        created = client_http.post(
            f"/api/v1/clarification-sessions/{SESSION_ID}/project-requests",
            json={
                "freelancer_id": TEST_FREELANCER.id,
                "client_budget": {"amount": 55000, "currency": "INR"},
                "client_target_timeline": {"duration": 30, "unit": "days"},
                "project_category": "E-Commerce",
                "message": "Would you like to collaborate on this store?",
            },
        )
        assert created.status_code == 201, created.text
        req_data = created.json()
        request_id = req_data["request_id"]
        assert req_data["status"] == "PENDING"
        assert env["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == []
        assert len(env["notifications"].documents) == 1

        # 3. Uninvited freelancer cannot view request, chat, or offers
        other_http = _client_for(FREELANCER_2, env)
        assert other_http.get(f"/api/v1/freelancer/project-requests/{request_id}").status_code == 404
        assert other_http.get(f"/api/v1/project-requests/{request_id}/messages").status_code == 404
        assert other_http.get(f"/api/v1/project-requests/{request_id}/offers").status_code == 404

        # 4. Invited freelancer sees pending_count=1 and client preview + feasibility
        fl_http = _client_for(TEST_FREELANCER, env)
        inbox = fl_http.get("/api/v1/freelancer/project-requests")
        assert inbox.status_code == 200
        assert inbox.json()["pending_count"] == 1
        assert inbox.json()["items"][0]["client"]["organization_name"] == "Clay Studio"

        # 5. Request chat works between client and invited freelancer
        msg_res = fl_http.post(
            f"/api/v1/project-requests/{request_id}/messages",
            json={"content": "Happy to review! Does checkout need UPI?", "idempotency_key": "k1"},
        )
        assert msg_res.status_code == 201
        assert fl_http.post(f"/api/v1/project-requests/{request_id}/messages/read").status_code == 200

        # 6. Freelancer submits counter-offer v2 (superseding initial v1) -> status becomes NEGOTIATING
        offer1 = fl_http.post(
            f"/api/v1/project-requests/{request_id}/offers",
            json={
                "proposed_budget": 62000,
                "currency": "INR",
                "proposed_duration": 35,
                "proposed_duration_unit": "days",
                "scope_adjustments": "Includes Razorpay UPI integration",
                "message": "Adding 5 days for UPI setup and QA.",
            },
        )
        assert offer1.status_code == 201
        assert offer1.json()["version"] == 2

        inbox_after_offer = fl_http.get("/api/v1/freelancer/project-requests").json()
        assert inbox_after_offer["pending_count"] == 0
        assert inbox_after_offer["negotiating_count"] == 1

        # Freelancer cannot accept own offer
        self_accept = fl_http.patch(
            f"/api/v1/project-requests/{request_id}/offers/{offer1.json()['offer_id']}/decision",
            json={"decision": "ACCEPTED"},
        )
        assert self_accept.status_code == 422

        # 7. Client rejects v1 (request remains NEGOTIATING), then freelancer sends v2, client accepts v2
        client_http = _client_for(TEST_CLIENT, env)
        rej_v1 = client_http.patch(
            f"/api/v1/project-requests/{request_id}/offers/{offer1.json()['offer_id']}/decision",
            json={"decision": "REJECTED", "note": "Can we keep budget at 58,000?"},
        )
        assert rej_v1.status_code == 200
        assert rej_v1.json()["decision_status"] == "REJECTED"
        assert env["requests"].documents[request_id]["status"] == "NEGOTIATING"

        fl_http = _client_for(TEST_FREELANCER, env)
        offer2 = fl_http.post(
            f"/api/v1/project-requests/{request_id}/offers",
            json={
                "proposed_budget": 58000,
                "currency": "INR",
                "proposed_duration": 32,
                "proposed_duration_unit": "days",
                "message": "Agreed on 58,000 INR for 32 days.",
            },
        )
        assert offer2.status_code == 201
        assert offer2.json()["version"] == 3

        client_http = _client_for(TEST_CLIENT, env)
        acc_v2 = client_http.post(
            f"/api/v1/project-requests/{request_id}/offers/{offer2.json()['offer_id']}/accept",
        )
        assert acc_v2.status_code == 200
        assert acc_v2.json()["decision_status"] == "ACCEPTED"

        # 8. Request is now READY_FOR_AGREEMENT (and freelancer is NOT yet in assigned_freelancer_ids before Phase 3)
        req_after = client_http.get(f"/api/v1/project-requests/{request_id}").json()
        assert req_after["status"] == "READY_FOR_AGREEMENT"
        assert req_after["agreed_offer_id"] == offer2.json()["offer_id"]
        assert env["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == []

        # Repeated accept fails with 409 Conflict
        fl_http = _client_for(TEST_FREELANCER, env)
        dup_accept = fl_http.post(f"/api/v1/project-requests/{request_id}/accept")
        assert dup_accept.status_code == 409
    finally:
        app.dependency_overrides.clear()
        for p in ps:
            p.stop()


def test_stale_feasibility_and_withdraw_and_reject_guards():
    reset_rate_limiters()
    env = _build_env()
    ps = _patches(env, is_stale=True)
    for p in ps:
        p.start()
    try:
        client_http = _client_for(TEST_CLIENT, env)
        stale_res = client_http.post(
            f"/api/v1/clarification-sessions/{SESSION_ID}/project-requests",
            json={"freelancer_id": TEST_FREELANCER.id},
        )
        assert stale_res.status_code == 409
    finally:
        app.dependency_overrides.clear()
        for p in ps:
            p.stop()

    # Now test withdraw and reject guards with fresh feasibility
    env2 = _build_env()
    ps2 = _patches(env2, is_stale=False)
    for p in ps2:
        p.start()
    try:
        client_http = _client_for(TEST_CLIENT, env2)
        created = client_http.post(
            f"/api/v1/clarification-sessions/{SESSION_ID}/project-requests",
            json={"freelancer_id": TEST_FREELANCER.id},
        )
        req_id = created.json()["request_id"]

        withdrawn = client_http.post(
            f"/api/v1/project-requests/{req_id}/withdraw",
            json={"reason": "Scope postponed"},
        )
        assert withdrawn.status_code == 200
        assert withdrawn.json()["status"] == "WITHDRAWN_BY_CLIENT"
        assert env2["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == []

        fl_http = _client_for(TEST_FREELANCER, env2)
        assert fl_http.post(f"/api/v1/project-requests/{req_id}/accept").status_code == 409

        # Other client cannot view or withdraw
        other_client_http = _client_for(TEST_OTHER_CLIENT, env2)
        assert other_client_http.get(f"/api/v1/project-requests/{req_id}").status_code == 404
    finally:
        app.dependency_overrides.clear()
        for p in ps2:
            p.stop()
