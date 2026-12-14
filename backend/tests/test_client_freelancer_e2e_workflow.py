"""End-to-end cookie-backed integration test for the Client-to-Freelancer BriefReady workflow.

Uses real HTTP cookie sessions, CSRF tokens, role checks, and FastAPI routes over isolated
in-memory collections with mocked AI engine responses and outbound email disabled.
"""

from copy import deepcopy
from datetime import datetime, timezone
import threading
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError
import pytest

from app.main import app
from app.security.authentication import SESSION_COOKIE
from app.security.rate_limit import reset_rate_limiters
from tests.test_clarification_sessions import evidence_checked, initial_analysis
from tests.test_feasibility_validation import _sample_raw_report


class _MemoryCursor:
    def __init__(self, rows: list[dict]):
        self._rows = list(rows)

    def sort(self, key_or_list, direction=None):
        specs = [(key_or_list, direction or 1)] if isinstance(key_or_list, str) else list(key_or_list)
        for field, dir_val in reversed(specs):
            self._rows.sort(
                key=lambda item: (item.get(field) is None, item.get(field) or ""),
                reverse=(int(dir_val) < 0),
            )
        return self

    def skip(self, count: int):
        if count > 0:
            self._rows = self._rows[count:]
        return self

    def limit(self, count: int):
        if count >= 0:
            self._rows = self._rows[:count]
        return self

    def count(self) -> int:
        return len(self._rows)

    def __iter__(self):
        return iter(self._rows)


class IsolatedCollection:
    """Thread-safe in-memory MongoDB-compatible test collection."""

    def __init__(self, documents=(), *, unique_tuples=()):
        self._lock = threading.Lock()
        self._unique_tuples = list(unique_tuples)
        self.documents: dict[str, dict] = {}
        for doc in documents:
            item = deepcopy(doc)
            key = str(item.get("_id") or uuid4())
            item.setdefault("_id", key)
            self.documents[key] = item

    @staticmethod
    def matches(doc: dict, query: dict) -> bool:
        if not query:
            return True
        if "$or" in query and not any(IsolatedCollection.matches(doc, part) for part in query["$or"]):
            return False
        for key, expected in query.items():
            if key == "$or":
                continue
            actual = doc.get(key)
            if isinstance(expected, dict):
                if "$elemMatch" in expected:
                    if not isinstance(actual, list) or not any(
                        isinstance(elem, dict) and IsolatedCollection.matches(elem, expected["$elemMatch"])
                        for elem in actual
                    ):
                        return False
                elif "$gt" in expected:
                    if actual is None or not (actual > expected["$gt"]):
                        return False
                elif "$in" in expected:
                    if isinstance(actual, list):
                        if not any(val in expected["$in"] for val in actual):
                            return False
                    elif actual not in expected["$in"]:
                        return False
                elif "$exists" in expected:
                    if (key in doc) != bool(expected["$exists"]):
                        return False
                elif "$ne" in expected:
                    if isinstance(actual, list):
                        if expected["$ne"] in actual:
                            return False
                    elif actual == expected["$ne"]:
                        return False
                else:
                    return False
            elif isinstance(actual, list) and not isinstance(expected, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True

    @staticmethod
    def _apply_update(doc: dict, update: dict, query: dict | None = None) -> None:
        if "$set" in update:
            elem_match_field = None
            elem_match_idx = None
            if query:
                for q_key, q_val in query.items():
                    if isinstance(q_val, dict) and "$elemMatch" in q_val and isinstance(doc.get(q_key), list):
                        for idx, elem in enumerate(doc[q_key]):
                            if isinstance(elem, dict) and IsolatedCollection.matches(elem, q_val["$elemMatch"]):
                                elem_match_field = q_key
                                elem_match_idx = idx
                                break
            for field, val in deepcopy(update["$set"]).items():
                if elem_match_field and elem_match_idx is not None and field.startswith(f"{elem_match_field}.$."):
                    sub_key = field.split(".$.", 1)[1]
                    doc[elem_match_field][elem_match_idx][sub_key] = val
                else:
                    doc[field] = val
        if "$inc" in update:
            for field, delta in update["$inc"].items():
                doc[field] = int(doc.get(field, 0)) + int(delta)
        if "$push" in update:
            for field, val in update["$push"].items():
                arr = list(doc.get(field) or [])
                if isinstance(val, dict) and "$each" in val:
                    arr.extend(deepcopy(val["$each"]))
                    if "$slice" in val and isinstance(val["$slice"], int) and val["$slice"] < 0:
                        arr = arr[val["$slice"]:]
                else:
                    arr.append(deepcopy(val))
                doc[field] = arr
        if "$addToSet" in update:
            for field, val in update["$addToSet"].items():
                arr = list(doc.get(field) or [])
                if val not in arr:
                    arr.append(deepcopy(val))
                doc[field] = arr

    def insert_one(self, document: dict):
        with self._lock:
            item = deepcopy(document)
            key = str(item.get("_id") or uuid4())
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

    @staticmethod
    def _project(row: dict, projection: dict | None) -> dict:
        if not projection:
            return row
        out = {key: value for key, value in row.items() if projection.get(key)}
        if "_id" in row and projection.get("_id") != 0:
            out["_id"] = row["_id"]
        return out

    def find_one(self, query: dict, projection: dict | None = None, **kwargs):
        with self._lock:
            matches = [deepcopy(row) for row in self.documents.values() if self.matches(row, query)]
            if not matches:
                return None
            sort = kwargs.get("sort")
            if sort:
                _MemoryCursor(matches).sort(sort)
            return self._project(matches[0], projection)

    def find(self, query: dict | None = None, projection: dict | None = None, **kwargs):
        with self._lock:
            values = [
                self._project(deepcopy(row), projection)
                for row in self.documents.values()
                if self.matches(row, query or {})
            ]
            return _MemoryCursor(values)

    def count_documents(self, query: dict) -> int:
        with self._lock:
            return sum(1 for row in self.documents.values() if self.matches(row, query))

    def aggregate(self, pipeline):
        match, group = pipeline
        fields = group["$group"]
        assert fields == {"_id": "$freelancer_id", "rating_average": {"$avg": "$rating"}, "rating_count": {"$sum": 1}}
        ratings = {}
        for row in self.find(match["$match"]):
            ratings.setdefault(row["freelancer_id"], []).append(row["rating"])
        return [
            {"_id": freelancer_id, "rating_average": sum(values) / len(values), "rating_count": len(values)}
            for freelancer_id, values in ratings.items()
        ]

    def replace_one(self, query: dict, document: dict, upsert: bool = False):
        with self._lock:
            for key, doc in list(self.documents.items()):
                if self.matches(doc, query):
                    self.documents[key] = deepcopy(document)
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                key = str(document.get("_id") or query.get("_id") or uuid4())
                item = deepcopy(document)
                item.setdefault("_id", key)
                self.documents[key] = item
                return SimpleNamespace(matched_count=1, modified_count=1)
            return SimpleNamespace(matched_count=0, modified_count=0)

    def update_one(self, query: dict, update: dict, upsert: bool = False):
        with self._lock:
            for key, doc in self.documents.items():
                if self.matches(doc, query):
                    self._apply_update(doc, update, query)
                    self.documents[key] = doc
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                new_doc = {k: v for k, v in query.items() if not isinstance(v, dict)}
                self._apply_update(new_doc, update, query)
                key = str(new_doc.get("_id") or uuid4())
                new_doc.setdefault("_id", key)
                self.documents[key] = new_doc
                return SimpleNamespace(matched_count=1, modified_count=1)
            return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, query: dict, update: dict):
        modified = 0
        with self._lock:
            for key, doc in self.documents.items():
                if self.matches(doc, query):
                    self._apply_update(doc, update, query)
                    self.documents[key] = doc
                    modified += 1
        return SimpleNamespace(matched_count=modified, modified_count=modified)

    def find_one_and_update(self, query: dict, update: dict, return_document=None, **kwargs):
        del return_document
        with self._lock:
            for key, doc in self.documents.items():
                if self.matches(doc, query):
                    self._apply_update(doc, update, query)
                    self.documents[key] = doc
                    return deepcopy(doc)
            return None


def _csrf(client: TestClient) -> dict[str, str]:
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def _register_and_login(client: TestClient, *, full_name: str, email: str, password: str, role: str) -> dict:
    reg = client.post(
        "/api/v1/auth/register",
        headers=_csrf(client),
        json={"full_name": full_name, "email": email, "password": password, "account_type": role},
    )
    assert reg.status_code == 201, reg.text
    client.post("/api/v1/auth/logout", headers=_csrf(client))
    login = client.post(
        "/api/v1/auth/login",
        headers=_csrf(client),
        json={"email": email, "password": password},
    )
    assert login.status_code == 200, login.text
    assert login.cookies.get(SESSION_COOKIE)
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == email
    return me.json()["user"]


def _patch_all_collections(monkeypatch) -> dict[str, IsolatedCollection]:
    cols = {
        "users": IsolatedCollection(),
        "auth_sessions": IsolatedCollection(),
        "sessions": IsolatedCollection(),
        "briefs": IsolatedCollection(),
        "feasibility": IsolatedCollection(),
        "requests": IsolatedCollection(unique_tuples=[("request_id",)]),
        "offers": IsolatedCollection(unique_tuples=[("request_id", "version")]),
        "req_messages": IsolatedCollection(unique_tuples=[("request_id", "idempotency_key")]),
        "agreements": IsolatedCollection(),
        "agr_versions": IsolatedCollection(unique_tuples=[("agreement_id", "version")]),
        "agr_signatures": IsolatedCollection(unique_tuples=[("agreement_id", "agreement_version", "signer_id")]),
        "agr_events": IsolatedCollection(),
        "agr_amendments": IsolatedCollection(unique_tuples=[("original_agreement_id", "amendment_version")]),
        "activations": IsolatedCollection(unique_tuples=[("session_id",)]),
        "plans": IsolatedCollection(),
        "execution_records": IsolatedCollection(unique_tuples=[("session_id",)]),
        "execution_operations": IsolatedCollection(unique_tuples=[("session_id",)]),
        "execution_milestones": IsolatedCollection(),
        "payment_obligations": IsolatedCollection(),
        "deliverable_submissions": IsolatedCollection(),
        "reviews": IsolatedCollection(unique_tuples=[("session_id", "client_id")]),
        "chat_messages": IsolatedCollection(),
        "notifications": IsolatedCollection(),
        "audit_logs": IsolatedCollection(),
        "freelancer_profiles": IsolatedCollection(),
        "client_profiles": IsolatedCollection(),
    }

    def bind(targets, col):
        for target in targets:
            monkeypatch.setattr(target, lambda c=col: c)

    bind(
        [
            "app.database.mongodb.users_collection",
            "app.services.clarification_session_service.users_collection",
            "app.services.freelancer_directory_service.users_collection",
            "app.services.project_request_service.users_collection",
            "app.services.project_agreement_service.users_collection",
            "app.services.project_progress_service.users_collection",
            "app.services.project_chat_service.users_collection",
            "app.services.implementation_plan_service.users_collection",
            "app.services.notification_service.users_collection",
            "app.services.profile_service.users_collection",
        ],
        cols["users"],
    )
    bind(["app.database.mongodb.auth_sessions_collection"], cols["auth_sessions"])
    bind(
        [
            "app.database.mongodb.clarification_sessions_collection",
            "app.services.clarification_session_service.clarification_sessions_collection",
            "app.services.clarification_brief_service.clarification_sessions_collection",
            "app.services.feasibility_service.clarification_sessions_collection",
            "app.services.project_request_service.clarification_sessions_collection",
            "app.services.project_agreement_service.clarification_sessions_collection",
            "app.services.agreement_execution_service.clarification_sessions_collection",
            "app.services.implementation_plan_service.clarification_sessions_collection",
            "app.services.project_chat_service.clarification_sessions_collection",
        ],
        cols["sessions"],
    )
    bind(
        [
            "app.database.mongodb.briefs_collection",
            "app.services.clarification_brief_service.briefs_collection",
            "app.services.feasibility_service.briefs_collection",
            "app.services.project_request_service.briefs_collection",
            "app.services.project_chat_service.briefs_collection",
            "app.services.implementation_plan_service.briefs_collection",
        ],
        cols["briefs"],
    )
    bind(
        [
            "app.database.mongodb.feasibility_reports_collection",
            "app.services.feasibility_service.feasibility_reports_collection",
            "app.services.project_request_service.feasibility_reports_collection",
            "app.services.implementation_plan_service.feasibility_reports_collection",
        ],
        cols["feasibility"],
    )
    bind(
        [
            "app.database.mongodb.project_assignment_requests_collection",
            "app.services.project_request_service.project_assignment_requests_collection",
            "app.services.project_agreement_service.project_assignment_requests_collection",
            "app.services.agreement_execution_service.project_assignment_requests_collection",
        ],
        cols["requests"],
    )
    bind(
        [
            "app.database.mongodb.project_request_offers_collection",
            "app.services.project_request_service.project_request_offers_collection",
            "app.services.agreement_execution_service.project_request_offers_collection",
        ],
        cols["offers"],
    )
    bind(
        [
            "app.database.mongodb.project_request_messages_collection",
            "app.services.project_request_service.project_request_messages_collection",
        ],
        cols["req_messages"],
    )
    bind(
        [
            "app.database.mongodb.project_agreements_collection",
            "app.services.project_request_service.project_agreements_collection",
            "app.services.project_agreement_service.project_agreements_collection",
            "app.services.agreement_execution_service.project_agreements_collection",
            "app.services.project_progress_service.project_agreements_collection",
        ],
        cols["agreements"],
    )
    bind(["app.services.agreement_execution_service.project_agreement_versions_collection"], cols["agr_versions"])
    bind(["app.services.agreement_execution_service.project_agreement_signatures_collection"], cols["agr_signatures"])
    bind(["app.services.agreement_execution_service.project_agreement_events_collection"], cols["agr_events"])
    bind(["app.services.agreement_execution_service.project_agreement_amendments_collection"], cols["agr_amendments"])
    bind(["app.services.agreement_execution_service.project_activations_collection"], cols["activations"])
    bind(
        [
            "app.services.implementation_plan_service.implementation_plans_collection",
            "app.services.project_progress_service.implementation_plans_collection",
        ],
        cols["plans"],
    )
    for accessor, key in (
        ("project_execution_records_collection", "execution_records"),
        ("project_execution_operations_collection", "execution_operations"),
        ("project_milestones_collection", "execution_milestones"),
        ("project_payment_obligations_collection", "payment_obligations"),
        ("project_deliverable_submissions_collection", "deliverable_submissions"),
        ("project_messages_collection", "chat_messages"),
    ):
        bind([f"app.services.project_progress_service.{accessor}"], cols[key])
    bind([
        "app.services.implementation_plan_service.project_reviews_collection",
        "app.services.freelancer_directory_service.project_reviews_collection",
    ], cols["reviews"])
    bind(["app.services.project_chat_service.project_messages_collection"], cols["chat_messages"])
    bind(
        [
            "app.database.mongodb.notifications_collection",
            "app.services.notification_service.notifications_collection",
        ],
        cols["notifications"],
    )
    bind(
        [
            "app.services.clarification_session_service.assignment_audit_logs_collection",
            "app.services.agreement_execution_service.assignment_audit_logs_collection",
        ],
        cols["audit_logs"],
    )
    bind(
        [
            "app.database.mongodb.freelancer_profiles_collection",
            "app.services.freelancer_directory_service.freelancer_profiles_collection",
            "app.services.project_request_service.freelancer_profiles_collection",
            "app.services.clarification_session_service.freelancer_profiles_collection",
            "app.services.profile_service.freelancer_profiles_collection",
        ],
        cols["freelancer_profiles"],
    )
    bind(["app.services.project_request_service.client_profiles_collection"], cols["client_profiles"])
    monkeypatch.setattr("app.services.notification_service.email_delivery_configured", lambda: False)
    return cols


def test_complete_client_to_freelancer_cookie_backed_workflow_and_failure_guards(monkeypatch):
    reset_rate_limiters()
    _patch_all_collections(monkeypatch)

    password = "e2e-test-password-strong-2026!"
    client_http = TestClient(app, raise_server_exceptions=False)
    freelancer_http = TestClient(app, raise_server_exceptions=False)
    other_client_http = TestClient(app, raise_server_exceptions=False)
    other_freelancer_http = TestClient(app, raise_server_exceptions=False)

    client_user = _register_and_login(
        client_http, full_name="Aria Client", email="aria.e2e@example.com", password=password, role="CLIENT"
    )
    freelancer_user = _register_and_login(
        freelancer_http, full_name="Maya Builder", email="maya.e2e@example.com", password=password, role="FREELANCER"
    )
    team_listing = {"name": "Clinic Builders", "size": 3, "summary": "Healthcare web development"}
    profile_input = {
        "team": team_listing, "primary_domains": ["Healthcare"], "skills": ["React"], "years_of_experience": 5,
    }
    assert freelancer_http.put(
        "/api/v1/profiles/me", headers=_csrf(freelancer_http), json={**profile_input, "team": {**team_listing, "size": 1}},
    ).status_code == 422
    assert freelancer_http.put(
        "/api/v1/profiles/me", headers=_csrf(freelancer_http), json=profile_input,
    ).status_code == 200
    assert freelancer_http.get("/api/v1/profiles/me").json()["freelancer_profile"]["team"] == team_listing
    assert freelancer_http.put(
        "/api/v1/profiles/me", headers=_csrf(freelancer_http),
        json={key: value for key, value in profile_input.items() if key != "team"},
    ).json()["freelancer_profile"]["team"] == team_listing
    _register_and_login(
        other_client_http, full_name="Other Client", email="other.client@example.com", password=password, role="CLIENT"
    )
    _register_and_login(
        other_freelancer_http, full_name="Other Free", email="other.free@example.com", password=password, role="FREELANCER"
    )

    # Step 8 (Empty lists & malformed / wrong-role checks upfront)
    assert client_http.get("/api/v1/clarification-sessions").json()["total"] == 0
    assert client_http.get("/api/v1/client/project-requests").json()["total"] == 0
    assert freelancer_http.get("/api/v1/clarification-sessions").json()["total"] == 0
    assert freelancer_http.get("/api/v1/freelancer/project-requests").json()["total"] == 0
    assert client_http.get("/api/v1/chats").json()["total_unread"] == 0
    assert client_http.get("/api/v1/notifications").json()["unread_count"] == 0

    assert client_http.post(
        "/api/v1/clarification-sessions",
        headers=_csrf(client_http),
        json={"project_description": "short"},
    ).status_code == 422
    assert freelancer_http.post(
        "/api/v1/clarification-sessions",
        headers=_csrf(freelancer_http),
        json={"project_description": "Build a clinic website with online appointment booking."},
    ).status_code == 403

    # Step 1: Client creates session, completes scope/brief/feasibility, browses freelancer directory,
    # creates draft project request with milestones, saves, refreshes, and submits.
    clinic_desc = (
        "Build a clinic appointment website where patients view doctor listings, "
        "consultation timings, and submit appointment requests. Keep it affordable and complete it quickly."
    )
    analysis = {
        "project_description": clinic_desc,
        "extracted_requirements": [
            {"id": "REQ-001", "requirement": "Display doctor listings and consultation timings", "source_quote": "doctor listings, consultation timings"},
            {"id": "REQ-002", "requirement": "Online appointment request form", "source_quote": "submit appointment requests"},
        ],
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Display doctor listings and consultation timings",
                "status": "confirmed",
                "reason": "Explicitly requested.",
                "source_quote": "doctor listings, consultation timings",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002",
                "requirement": "Online appointment request form",
                "status": "confirmed",
                "reason": "Explicitly requested.",
                "source_quote": "submit appointment requests",
                "evidence_support": "supports_entire_requirement",
            },
        ],
        "decisions": [
            {
                "decision": "Target project budget",
                "reason": "Budget decision.",
                "question": "What budget range do you have for this project?",
                "why_needed": "Helps match scope to spending limits.",
                "suggested_options": ["Under $1,000", "$1,000 - $5,000", "I don't know yet"],
                "required": False,
                "related_requirement_id": "REQ-001",
            }
        ],
    }
    brief_ai = {
        "title": "Clinic Appointment Portal",
        "overview": "A clinic appointment booking website with doctor listings.",
        "scope": "Confirmed scope covering doctor listings, consultation timings, and appointment requests.",
        "deliverables": ["Doctor directory UI", "Appointment booking workflow"],
        "acceptance_criteria": ["Patients can submit appointment requests with validation."],
        "out_of_scope": ["Native mobile apps"],
    }
    plan_ai = {
        "summary": "Sequential two-phase clinic portal rollout.",
        "phases": [
            {
                "id": "PHASE-01",
                "order": 1,
                "name": "UI & Doctor Directory Setup",
                "objective": "Establish responsive layout and doctor consultation timings.",
                "tasks": ["Build layout", "Render doctor schedule"],
                "deliverables": ["Doctor directory UI"],
                "acceptance_criteria": ["Doctor timings display clearly on mobile and desktop."],
                "depends_on": [],
                "related_requirement_ids": ["REQ-001"],
            },
            {
                "id": "PHASE-02",
                "order": 2,
                "name": "Appointment Booking Workflow",
                "objective": "Implement validated appointment submissions.",
                "tasks": ["Build form API integration", "Add client validation"],
                "deliverables": ["Appointment booking workflow"],
                "acceptance_criteria": ["Patients can submit appointment requests cleanly."],
                "depends_on": ["PHASE-01"],
                "related_requirement_ids": ["REQ-002"],
            },
        ],
        "scope_change_requests": [],
    }
    feas_raw = _sample_raw_report()

    with (
        patch("app.services.clarification_session_service.analyze_clarification_session", new=AsyncMock(return_value=analysis)),
        patch("app.services.clarification_session_service.generate_clarification_followups", new=AsyncMock(return_value={"decisions": []})),
        patch("app.services.clarification_session_service.validate_requirements", new=AsyncMock(side_effect=evidence_checked)),
        patch("app.services.clarification_brief_service.generate_clarification_project_brief", new=AsyncMock(return_value=brief_ai)),
        patch("app.services.clarification_brief_service.validate_requirements", new=AsyncMock(side_effect=evidence_checked)),
        patch("app.services.feasibility_service.assess_project_feasibility", new=AsyncMock(return_value=feas_raw)),
        patch("app.services.implementation_plan_service.generate_implementation_plan", new=AsyncMock(return_value=plan_ai)),
    ):
        sess_res = client_http.post(
            "/api/v1/clarification-sessions",
            headers=_csrf(client_http),
            json={"project_description": analysis["project_description"]},
        )
        assert sess_res.status_code == 201, sess_res.text
        session_id = sess_res.json()["session_id"]

        for q in sess_res.json().get("questions", []):
            ans_res = client_http.put(
                f"/api/v1/clarification-sessions/{session_id}/answers/{q['id']}",
                headers=_csrf(client_http),
                json={"answer": "I don't know yet"},
            )
            assert ans_res.status_code == 200, ans_res.text

        brief_res = client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/generate-brief",
            headers=_csrf(client_http),
        )
        assert brief_res.status_code == 200, brief_res.text

        feas_res = client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/feasibility",
            headers=_csrf(client_http),
        )
        assert feas_res.status_code == 200, feas_res.text

        # Client discovers active freelancers
        dir_res = client_http.get("/api/v1/freelancers")
        assert dir_res.status_code == 200
        assert any(item["id"] == freelancer_user["id"] for item in dir_res.json()["items"])
        assert freelancer_http.get("/api/v1/freelancers").status_code == 403
        filtered = client_http.get("/api/v1/users/freelancers", params={
            "search": "clinic builders", "provider_type": "team", "skills": "React", "min_experience": 5,
        })
        assert filtered.status_code == 200, filtered.text
        assert filtered.json()["total"] == 1
        listed = filtered.json()["items"][0]
        assert listed["id"] == freelancer_user["id"]
        assert listed["team"] == team_listing
        assert "email" not in listed
        assert client_http.get("/api/v1/freelancers", params={"min_rating": 1}).json()["total"] == 0
        assert client_http.get("/api/v1/freelancers", params={"min_rating": 6}).status_code == 422
        assert client_http.get("/api/v1/freelancers", params={"provider_type": "invalid"}).status_code == 422
        profile_url = f"/api/v1/freelancers/{freelancer_user['id']}/profile"
        assert client_http.get(profile_url).json()["team"] == team_listing
        def offline_matcher(_):
            raise RuntimeError("Gemini is disabled in the isolated workflow test")

        monkeypatch.setattr("app.services.freelancer_matching_service.structured_model", offline_matcher)
        matches = client_http.post(
            "/api/v1/freelancers/recommendations", headers=_csrf(client_http),
            json={"project_description": "Build a healthcare appointment portal with React."},
        )
        assert matches.status_code == 200, matches.text
        assert matches.json()["extraction_method"] == "deterministic_fallback"
        assert matches.json()["recommendations"][0]["freelancer"]["team"] == team_listing

        # Wrong role cannot create proposal draft; malformed negative budget rejected
        assert freelancer_http.post(
            f"/api/v1/clarification-sessions/{session_id}/proposals/draft",
            headers=_csrf(freelancer_http),
            json={"freelancer_id": freelancer_user["id"]},
        ).status_code == 403

        def set_availability(availability_status):
            response = freelancer_http.patch(
                "/api/v1/freelancers/me/availability", headers=_csrf(freelancer_http),
                json={"availability_status": availability_status},
            )
            assert response.status_code == 200, response.text

        set_availability("INACTIVE")
        assert client_http.get("/api/v1/freelancers", params={"provider_type": "team"}).json()["total"] == 0
        assert client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/proposals/draft",
            headers=_csrf(client_http), json={"freelancer_id": freelancer_user["id"]},
        ).status_code == 409
        set_availability("ACTIVE")
        draft_res = client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/proposals/draft",
            headers=_csrf(client_http),
            json={"freelancer_id": freelancer_user["id"]},
        )
        assert draft_res.status_code == 201, draft_res.text
        request_id = draft_res.json()["request_id"]
        draft_version = draft_res.json()["version"]

        assert client_http.put(
            f"/api/v1/project-requests/{request_id}/draft",
            headers=_csrf(client_http),
            json={"budget_amount": -50},
        ).status_code == 422

        # Submitting empty draft without budget/duration rejected
        assert client_http.post(
            f"/api/v1/project-requests/{request_id}/submit",
            headers=_csrf(client_http),
        ).status_code == 422

        saved_draft = client_http.put(
            f"/api/v1/project-requests/{request_id}/draft",
            headers=_csrf(client_http),
            json={
                "selected_section": "budget",
                "completed_sections": ["scope", "budget"],
                "scope_reviewed": True,
                "budget_amount": 58000,
                "currency": "INR",
                "payment_type": "MILESTONE",
                "estimated_duration": 30,
                "duration_unit": "days",
                "project_category": "Healthcare Web",
                "project_location": "Bengaluru, India",
                "message": "Scope, milestones, and timeline attached.",
                "milestones": [
                    {"title": "Phase 1 Directory", "amount": 28000, "duration_days": 14, "deliverables": "Doctor directory UI"},
                    {"title": "Phase 2 Booking", "amount": 30000, "duration_days": 16, "deliverables": "Booking workflow"},
                ],
                "expected_version": draft_version,
            },
        )
        assert saved_draft.status_code == 200, saved_draft.text
        assert saved_draft.json()["version"] == draft_version + 1

        # Simulate page refresh: reload client request detail & proposal list
        reloaded_req = client_http.get(f"/api/v1/project-requests/{request_id}")
        assert reloaded_req.status_code == 200
        assert reloaded_req.json()["status"] == "DRAFT"
        assert reloaded_req.json()["client_budget"]["amount"] == 58000
        assert len(reloaded_req.json()["proposal_draft"]["milestones"]) == 2
        assert client_http.get("/api/v1/client/project-requests").json()["total"] == 1

        # Submit proposal -> PENDING
        set_availability("INACTIVE")
        assert client_http.post(
            f"/api/v1/project-requests/{request_id}/submit", headers=_csrf(client_http),
        ).status_code == 409
        assert client_http.get(f"/api/v1/project-requests/{request_id}").json()["status"] == "DRAFT"
        set_availability("ACTIVE")
        submitted = client_http.post(
            f"/api/v1/project-requests/{request_id}/submit",
            headers=_csrf(client_http),
        )
        assert submitted.status_code == 200, submitted.text
        assert submitted.json()["status"] == "PENDING"
        # Repeat submit stays idempotent
        assert client_http.post(f"/api/v1/project-requests/{request_id}/submit", headers=_csrf(client_http)).status_code == 200

        # Step 2: Freelancer lists received requests, views detail, sends offer
        assert client_http.get("/api/v1/freelancer/project-requests").status_code == 403
        fl_inbox = freelancer_http.get("/api/v1/freelancer/project-requests")
        assert fl_inbox.status_code == 200
        assert fl_inbox.json()["pending_count"] == 1
        assert fl_inbox.json()["items"][0]["request_id"] == request_id

        fl_detail = freelancer_http.get(f"/api/v1/freelancer/project-requests/{request_id}")
        assert fl_detail.status_code == 200
        assert fl_detail.json()["project_title"]
        assert fl_detail.json()["status"] == "PENDING"

        # Request chat message & read persistence
        assert freelancer_http.post(
            f"/api/v1/project-requests/{request_id}/messages",
            headers=_csrf(freelancer_http),
            json={"content": "Reviewing scope now—will share milestone terms.", "idempotency_key": "req-msg-1"},
        ).status_code == 201
        assert client_http.post(
            f"/api/v1/project-requests/{request_id}/messages/read",
            headers=_csrf(client_http),
        ).status_code == 200
        req_msgs = client_http.get(f"/api/v1/project-requests/{request_id}/messages").json()["items"]
        assert any("Reviewing scope now" in m["content"] and client_user["id"] in m["read_by_user_ids"] for m in req_msgs)

        # Malformed offer (budget <= 0) rejected with 422
        assert freelancer_http.post(
            f"/api/v1/project-requests/{request_id}/offers",
            headers=_csrf(freelancer_http),
            json={
                "proposed_budget": 0,
                "currency": "INR",
                "proposed_duration": 30,
                "proposed_duration_unit": "days",
                "message": "Invalid zero budget",
            },
        ).status_code == 422

        fl_offer = freelancer_http.post(
            f"/api/v1/project-requests/{request_id}/offers",
            headers=_csrf(freelancer_http),
            json={
                "proposed_budget": 60000,
                "currency": "INR",
                "proposed_duration": 30,
                "proposed_duration_unit": "days",
                "scope_adjustments": "Includes mobile appointment SMS validation.",
                "milestones": [
                    {"title": "M1 Setup & Directory", "amount": 30000, "duration_days": 15, "deliverables": "Directory UI"},
                    {"title": "M2 Booking & QA", "amount": 30000, "duration_days": 15, "deliverables": "Booking flow"},
                ],
                "message": "Ready to deliver cleanly in 30 days for INR 60,000.",
            },
        )
        assert fl_offer.status_code == 201, fl_offer.text
        offer_id = fl_offer.json()["offer_id"]
        # Freelancer cannot self-accept their own counter-offer
        assert freelancer_http.post(
            f"/api/v1/project-requests/{request_id}/offers/{offer_id}/accept",
            headers=_csrf(freelancer_http),
        ).status_code == 422

        # Step 3: Client reviews offer & accepts it; confirm unrelated users blocked
        offers_list = client_http.get(f"/api/v1/project-requests/{request_id}/offers")
        assert offers_list.status_code == 200
        assert offers_list.json()["items"][0]["offer_id"] == offer_id

        assert other_client_http.get(f"/api/v1/project-requests/{request_id}").status_code == 404
        assert other_freelancer_http.get(f"/api/v1/freelancer/project-requests/{request_id}").status_code == 404
        assert other_freelancer_http.post(
            f"/api/v1/project-requests/{request_id}/offers/{offer_id}/accept",
            headers=_csrf(other_freelancer_http),
        ).status_code == 404

        acc_offer = client_http.post(
            f"/api/v1/project-requests/{request_id}/offers/{offer_id}/accept",
            headers=_csrf(client_http),
        )
        assert acc_offer.status_code == 200, acc_offer.text
        assert acc_offer.json()["decision_status"] == "ACCEPTED"
        # Repeat offer acceptance fails cleanly
        assert client_http.post(
            f"/api/v1/project-requests/{request_id}/offers/{offer_id}/accept",
            headers=_csrf(client_http),
        ).status_code == 409

        # Refresh request: status is READY_FOR_AGREEMENT (freelancer workspace session access awaits executed agreement)
        req_agreed = client_http.get(f"/api/v1/project-requests/{request_id}").json()
        assert req_agreed["status"] == "READY_FOR_AGREEMENT"
        assert freelancer_http.get(f"/api/v1/clarification-sessions/{session_id}").status_code == 404

        # Step 4: Generate agreement, review v1, revise to v2, test outdated v1 signing rejection,
        # check 1 signature != EXECUTED, dual signature -> EXECUTED & activated
        agr_v1 = client_http.post(f"/api/v1/project-requests/{request_id}/agreement", headers=_csrf(client_http))
        assert agr_v1.status_code == 201, agr_v1.text
        agreement_id = agr_v1.json()["agreement_id"]
        assert agr_v1.json()["version"] == 1
        assert agr_v1.json()["quotation"]["total_fee"] == "INR 60,000"

        # Both review same v1
        assert freelancer_http.get(f"/api/v1/agreements/{agreement_id}").json()["version"] == 1
        assert freelancer_http.post(f"/api/v1/agreements/{agreement_id}/review", headers=_csrf(freelancer_http)).status_code == 200
        assert client_http.post(f"/api/v1/agreements/{agreement_id}/review", headers=_csrf(client_http)).status_code == 200

        # Client revises agreement to v2 and freezes v2 for signing
        v1_body = agr_v1.json()
        rev2 = client_http.post(
            f"/api/v1/agreements/{agreement_id}/revisions",
            headers=_csrf(client_http),
            json={
                "reason": "Clarify warranty period before signing",
                "agreement": {
                    "project_type": v1_body["project_type"],
                    "city_state": "Bengaluru, Karnataka",
                    "quotation": v1_body["quotation"],
                    "schedule_a": v1_body["schedule_a"],
                    "milestones": v1_body["milestones"],
                    "schedule_c": v1_body["schedule_c"],
                },
            },
        )
        assert rev2.status_code == 200, rev2.text
        assert rev2.json()["version"] == 2
        assert client_http.post(f"/api/v1/agreements/{agreement_id}/freeze", headers=_csrf(client_http)).status_code == 200

        # Step 8 defect check: Freelancer trying to sign outdated agreement v1 must be rejected with 409!
        outdated_sign = freelancer_http.post(
            f"/api/v1/agreements/{agreement_id}/signing-session",
            headers=_csrf(freelancer_http),
            json={
                "signature_name": "Maya Builder",
                "declared_accepted": True,
                "expected_version": 1,
            },
        )
        assert outdated_sign.status_code == 409, outdated_sign.text

        # Freelancer reloads v2 and signs alone -> PARTIALLY_SIGNED, NOT activated yet
        fl_agr_v2 = freelancer_http.get(f"/api/v1/agreements/{agreement_id}").json()
        assert fl_agr_v2["version"] == 2
        half_signed = freelancer_http.post(
            f"/api/v1/agreements/{agreement_id}/signing-session",
            headers=_csrf(freelancer_http),
            json={
                "signature_name": "Maya Builder",
                "declared_accepted": True,
                "expected_version": 2,
                "idempotency_key": "e2e-fl-v2",
            },
        )
        assert half_signed.status_code == 200, half_signed.text
        assert half_signed.json()["workflow_state"] == "PARTIALLY_SIGNED"
        assert half_signed.json()["execution_locked"] is False
        assert freelancer_http.get(f"/api/v1/clarification-sessions/{session_id}").status_code == 404

        # Client signs v2 -> EXECUTED & Project Activated!
        fully_signed = client_http.post(
            f"/api/v1/agreements/{agreement_id}/signing-session",
            headers=_csrf(client_http),
            json={
                "signature_name": "Aria Client",
                "declared_accepted": True,
                "expected_version": 2,
                "idempotency_key": "e2e-cl-v2",
            },
        )
        assert fully_signed.status_code == 200, fully_signed.text
        assert fully_signed.json()["workflow_state"] == "EXECUTED"
        assert fully_signed.json()["status"] == "FULLY_EXECUTED"
        assert fully_signed.json()["execution_locked"] is True

        exec_status = client_http.get(f"/api/v1/clarification-sessions/{session_id}/execution-status")
        assert exec_status.status_code == 200
        assert exec_status.json()["activation_status"] == "ACTIVE"
        assert exec_status.json()["assigned_freelancer_ids"] == [freelancer_user["id"]]

        # Only the assigned freelancer can generate a timeline, and execution already created one.
        assert client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/implementation-plan",
            headers=_csrf(client_http),
        ).status_code == 404
        assert freelancer_http.post(
            f"/api/v1/clarification-sessions/{session_id}/implementation-plan",
            headers=_csrf(freelancer_http),
        ).status_code == 409

        # Step 5: Workspace visibility + timeline, phases, sequential progress, client approval & review
        assert client_http.get("/api/v1/clarification-sessions").json()["total"] == 1
        fl_projects = freelancer_http.get("/api/v1/clarification-sessions")
        assert fl_projects.status_code == 200
        assert fl_projects.json()["total"] == 1
        assert fl_projects.json()["items"][0]["session_id"] == session_id
        assert other_client_http.get("/api/v1/clarification-sessions").json()["total"] == 0
        assert other_freelancer_http.get("/api/v1/clarification-sessions").json()["total"] == 0

        progress_url = f"/api/v1/project-progress/{session_id}"
        for participant in (client_http, freelancer_http):
            listing = participant.get("/api/v1/project-progress")
            assert listing.status_code == 200, listing.text
            assert listing.json()["total"] == 1
        assert other_freelancer_http.get(progress_url).status_code == 404

        plan_url = f"/api/v1/clarification-sessions/{session_id}/implementation-plan"
        plan = freelancer_http.get(plan_url).json()
        assert plan["status"] == "approved"
        assert client_http.get(plan_url).json()["plan_id"] == plan["plan_id"]
        phase_urls = [f"{plan_url}/phases/{phase['id']}" for phase in plan["phases"]]
        assert len(phase_urls) == 2
        version = {"expected_version": plan["version"]}
        assert freelancer_http.post(
            f"{phase_urls[1]}/submit-review", headers=_csrf(freelancer_http), json=version,
        ).status_code == 409
        assert client_http.post(
            f"{phase_urls[0]}/submit-review", headers=_csrf(client_http), json=version,
        ).status_code == 403

        for phase_url in phase_urls:
            submitted = freelancer_http.post(
                f"{phase_url}/submit-review", headers=_csrf(freelancer_http), json=version,
            )
            assert submitted.status_code == 200, submitted.text
            assert client_http.get(progress_url).json()["status"] == "UNDER_REVIEW"
            assert freelancer_http.post(
                f"{phase_url}/client-approve", headers=_csrf(freelancer_http), json=version,
            ).status_code == 403
            approved = client_http.post(
                f"{phase_url}/client-approve", headers=_csrf(client_http), json=version,
            )
            assert approved.status_code == 200, approved.text

        finished = client_http.get(progress_url).json()
        assert finished["status"] == "COMPLETED"
        assert finished["total_progress"] == 100
        assert len(finished["submissions"]) == len(phase_urls)
        assert all(item["review_status"] == "APPROVED" for item in finished["submissions"])

        # Client submits delivery review & rating; both reload and confirm persistence
        assert freelancer_http.post(
            f"/api/v1/clarification-sessions/{session_id}/implementation-plan/review",
            headers=_csrf(freelancer_http),
            json={"rating": 5, "comment": "Self review"},
        ).status_code == 403
        rev_submit = client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/implementation-plan/review",
            headers=_csrf(client_http),
            json={"rating": 5, "comment": "Delivered cleanly on schedule."},
        )
        assert rev_submit.status_code == 200
        assert freelancer_http.get(
            f"/api/v1/clarification-sessions/{session_id}/implementation-plan/review"
        ).json()["rating"] == 5
        rated = client_http.get("/api/v1/freelancers", params={
            "provider_type": "team", "min_rating": 5, "sort_by": "rating",
        }).json()["items"]
        assert [item["id"] for item in rated] == [freelancer_user["id"]]
        assert rated[0]["rating_average"] == 5
        assert rated[0]["rating_count"] == 1
        assert "Delivered cleanly on schedule." not in str(rated)
        assert client_http.get(profile_url).json()["rating_count"] == 1
        assert freelancer_http.get("/api/v1/profiles/me").json()["freelancer_profile"]["rating_average"] == 5
        removed = freelancer_http.put(
            "/api/v1/profiles/me", headers=_csrf(freelancer_http), json={**profile_input, "team": None},
        )
        assert removed.status_code == 200, removed.text
        assert client_http.get("/api/v1/freelancers", params={"provider_type": "team"}).json()["total"] == 0
        assert client_http.get(profile_url).json()["rating_count"] == 1

        # Step 6: Project chat messages + notifications + read persistence across refresh + cross-project isolation
        assert client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/messages",
            headers=_csrf(client_http),
            json={"content": "   "},
        ).status_code == 422

        msg_res = client_http.post(
            f"/api/v1/clarification-sessions/{session_id}/messages",
            headers=_csrf(client_http),
            json={"content": "Great job wrapping Phase 2! Sharing launch checklist."},
        )
        assert msg_res.status_code == 201

        assert freelancer_http.get("/api/v1/chats").json()["total_unread"] == 1
        assert freelancer_http.post(
            f"/api/v1/clarification-sessions/{session_id}/messages/read",
            headers=_csrf(freelancer_http),
        ).status_code == 200
        # Refresh /chats & messages: read state persists
        assert freelancer_http.get("/api/v1/chats").json()["total_unread"] == 0
        assert freelancer_http.get(f"/api/v1/clarification-sessions/{session_id}/messages").json()["unread_count"] == 0

        # Notifications check + mark-read persistence across refresh
        fl_notifs = freelancer_http.get("/api/v1/notifications").json()
        assert fl_notifs["unread_count"] >= 1
        first_notif_id = fl_notifs["items"][0]["id"]
        assert freelancer_http.patch(
            f"/api/v1/notifications/{first_notif_id}/read",
            headers=_csrf(freelancer_http),
        ).json()["is_read"] is True
        assert freelancer_http.post("/api/v1/notifications/read-all", headers=_csrf(freelancer_http)).status_code == 200
        assert freelancer_http.get("/api/v1/notifications").json()["unread_count"] == 0

        # Cross-project isolation check on another client's project
        sess2_res = other_client_http.post(
            "/api/v1/clarification-sessions",
            headers=_csrf(other_client_http),
            json={"project_description": analysis["project_description"]},
        )
        assert sess2_res.status_code == 201
        session2_id = sess2_res.json()["session_id"]
        assert client_http.get(f"/api/v1/clarification-sessions/{session2_id}/messages").status_code == 404
        assert freelancer_http.get(f"/api/v1/clarification-sessions/{session2_id}/messages").status_code == 404
        assert other_client_http.get(f"/api/v1/clarification-sessions/{session_id}/messages").status_code == 404
        assert other_freelancer_http.get(f"/api/v1/clarification-sessions/{session_id}/messages").status_code == 404
