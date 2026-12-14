from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from app.api.dependencies import require_csrf
from app.main import app
from app.schemas.auth_schema import AuthUser
from app.security.authentication import current_user
from app.services import (
    clarification_session_service,
    implementation_plan_service,
    project_deletion_service,
    project_progress_service,
)
from app.utils.exceptions import ConflictError, DatabaseError, ForbiddenError, NotFoundError
from tests.test_project_requests import MemoryCollection


class FullCursor:
    def __init__(self, docs: list[dict]):
        self._docs = list(docs)

    def sort(self, key_or_list, direction=1):
        if isinstance(key_or_list, list):
            for field, dir_val in reversed(key_or_list):
                self._docs.sort(
                    key=lambda d: d.get(field) or datetime.min.replace(tzinfo=timezone.utc),
                    reverse=(dir_val == -1),
                )
        else:
            self._docs.sort(
                key=lambda d: d.get(key_or_list) or datetime.min.replace(tzinfo=timezone.utc),
                reverse=(direction == -1),
            )
        return self

    def skip(self, n: int):
        self._docs = self._docs[n:]
        return self

    def limit(self, n: int):
        self._docs = self._docs[:n]
        return self

    def __iter__(self):
        return iter(self._docs)


class FullMemoryCollection(MemoryCollection):
    def find(self, query=None, projection=None):
        query = query or {}
        with self._lock:
            items = [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]
        return FullCursor(items)

    def count_documents(self, query=None) -> int:
        query = query or {}
        with self._lock:
            return sum(1 for doc in self.documents.values() if self._matches(doc, query))

    def delete_one(self, query):
        with self._lock:
            for key, doc in list(self.documents.items()):
                if self._matches(doc, query):
                    del self.documents[key]
                    return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)

    def delete_many(self, query):
        deleted = 0
        with self._lock:
            for key, doc in list(self.documents.items()):
                if self._matches(doc, query):
                    del self.documents[key]
                    deleted += 1
        return SimpleNamespace(deleted_count=deleted)

    def update_one(self, query, update, upsert: bool = False):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    if "$set" in update:
                        doc.update(deepcopy(update["$set"]))
                    if "$addToSet" in update:
                        for f, val in update["$addToSet"].items():
                            arr = list(doc.get(f) or [])
                            if val not in arr:
                                arr.append(val)
                            doc[f] = arr
                    if "$inc" in update:
                        for f, delta in update["$inc"].items():
                            doc[f] = int(doc.get(f, 0)) + delta
                    self.documents[key] = doc
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                new_doc = {k: v for k, v in query.items() if not isinstance(v, dict)}
                if "$setOnInsert" in update:
                    new_doc.update(deepcopy(update["$setOnInsert"]))
                if "$set" in update:
                    new_doc.update(deepcopy(update["$set"]))
                key = new_doc.get("_id") or new_doc.get("session_id") or new_doc.get("job_id") or "upsert-1"
                new_doc.setdefault("_id", key)
                self.documents[key] = new_doc
                return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=key)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def replace_one(self, query, replacement, upsert: bool = False):
        with self._lock:
            for key, doc in list(self.documents.items()):
                if self._matches(doc, query):
                    item = deepcopy(replacement)
                    item.setdefault("_id", doc["_id"])
                    self.documents[key] = item
                    return SimpleNamespace(matched_count=1, modified_count=1)
            if upsert:
                item = deepcopy(replacement)
                key = item.get("_id") or "replaced-1"
                item["_id"] = key
                self.documents[key] = item
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)


SESS_1 = "00000000-0000-0000-0000-000000000001"
SESS_2 = "00000000-0000-0000-0000-000000000002"


def _now():
    return datetime.now(timezone.utc)


def _wire_collections(monkeypatch, collections: dict[str, FullMemoryCollection]):
    """Wire all Mongo collection accessors used by deletion, execution, and resource access."""
    mapping = {
        "clarification_sessions_collection": "clarification_sessions",
        "briefs_collection": "briefs",
        "feasibility_reports_collection": "feasibility_reports",
        "implementation_plans_collection": "implementation_plans",
        "project_cost_proposals_collection": "project_cost_proposals",
        "project_milestone_proposals_collection": "project_milestone_proposals",
        "project_assignment_requests_collection": "project_assignment_requests",
        "project_request_offers_collection": "project_request_offers",
        "project_request_messages_collection": "project_request_messages",
        "project_request_meetings_collection": "project_request_meetings",
        "project_messages_collection": "project_messages",
        "project_reviews_collection": "project_reviews",
        "project_agreements_collection": "project_agreements",
        "project_agreement_versions_collection": "project_agreement_versions",
        "project_agreement_events_collection": "project_agreement_events",
        "project_agreement_signatures_collection": "project_agreement_signatures",
        "project_agreement_amendments_collection": "project_agreement_amendments",
        "project_activations_collection": "project_activations",
        "project_execution_records_collection": "project_execution_records",
        "project_execution_operations_collection": "project_execution_operations",
        "project_milestones_collection": "project_milestones",
        "project_payment_obligations_collection": "project_payment_obligations",
        "payment_transactions_collection": "payment_transactions",
        "payment_transfers_collection": "payment_transfers",
        "milestone_submissions_collection": "milestone_submissions",
        "milestone_change_requests_collection": "milestone_change_requests",
        "milestone_disputes_collection": "milestone_disputes",
        "project_deliverable_submissions_collection": "project_deliverable_submissions",
        "project_input_files_collection": "project_input_files",
        "project_deletion_jobs_collection": "project_deletion_jobs",
        "notifications_collection": "notifications",
        "assignment_audit_logs_collection": "assignment_audit_logs",
        "users_collection": "users",
        "freelancer_profiles_collection": "freelancer_profiles",
    }
    import app.database.mongodb as mongodb_mod
    import app.security.resource_access as ra_mod

    for fn_name, col_key in mapping.items():
        col = collections.setdefault(col_key, FullMemoryCollection())
        getter = (lambda c: (lambda: c))(col)
        for mod in (
            mongodb_mod,
            project_deletion_service,
            project_progress_service,
            implementation_plan_service,
            clarification_session_service,
            ra_mod,
        ):
            if hasattr(mod, fn_name):
                monkeypatch.setattr(mod, fn_name, getter)


def _client_user() -> AuthUser:
    return AuthUser(
        id="client-1",
        full_name="Rai Client",
        email="client@example.com",
        role="CLIENT",
        status="ACTIVE",
    )


def _other_client() -> AuthUser:
    return AuthUser(
        id="client-other",
        full_name="Other Client",
        email="other@example.com",
        role="CLIENT",
        status="ACTIVE",
    )


def _freelancer_user() -> AuthUser:
    return AuthUser(
        id="freelancer-1",
        full_name="Abhishek Builder",
        email="freelancer@example.com",
        role="FREELANCER",
        status="ACTIVE",
    )


def _admin_user() -> AuthUser:
    return AuthUser(
        id="admin-1",
        full_name="Admin User",
        email="admin@example.com",
        role="ADMIN",
        status="ACTIVE",
    )


def _seed_project(collections: dict[str, FullMemoryCollection], tmp_path: Path):
    upload_root = tmp_path / "uploads"
    upload_root.mkdir(parents=True, exist_ok=True)
    exclusive_file = upload_root / "exclusive.txt"
    exclusive_file.write_text("exclusive attachment")
    shared_file = upload_root / "shared.txt"
    shared_file.write_text("shared attachment")

    collections["clarification_sessions"] = FullMemoryCollection(
        [
            {
                "_id": SESS_1,
                "owner_id": "client-1",
                "original_request": "Build an online clinic booking portal with calendar and reminders.",
                "assigned_freelancer_ids": ["freelancer-1"],
                "input_file_ids": ["file-excl", "file-shared"],
                "created_at": _now(),
                "updated_at": _now(),
            },
            {
                "_id": SESS_2,
                "owner_id": "client-1",
                "original_request": "Second project sharing one upload",
                "assigned_freelancer_ids": [],
                "input_file_ids": ["file-shared"],
                "created_at": _now(),
                "updated_at": _now(),
            },
        ]
    )
    collections["project_input_files"] = FullMemoryCollection(
        [
            {
                "_id": "file-excl",
                "file_id": "file-excl",
                "session_id": SESS_1,
                "storage_path": str(exclusive_file),
            },
            {
                "_id": "file-shared",
                "file_id": "file-shared",
                "session_id": SESS_1,
                "storage_path": str(shared_file),
            },
        ]
    )
    collections["briefs"] = FullMemoryCollection(
        [{"_id": "brief-1", "brief_id": "brief-1", "clarification_session_id": SESS_1, "summary": "Clinic portal"}]
    )
    collections["feasibility_reports"] = FullMemoryCollection(
        [
            {
                "_id": "feas-1",
                "session_id": SESS_1,
                "status": "complete",
                "report": {
                    "feasibility": "high",
                    "architecture_overview": "FastAPI + React",
                    "delivery_milestones": [{"title": "Setup", "deliverables": ["Repo setup"]}],
                    "technical_stack": ["FastAPI", "React"],
                },
            }
        ]
    )
    collections["project_assignment_requests"] = FullMemoryCollection(
        [
            {
                "_id": "req-1",
                "request_id": "req-1",
                "session_id": SESS_1,
                "client_id": "client-1",
                "freelancer_id": "freelancer-1",
                "status": "ACCEPTED",
            }
        ]
    )
    collections["project_request_offers"] = FullMemoryCollection(
        [{"_id": "offer-1", "offer_id": "offer-1", "request_id": "req-1", "total_amount": 50000}]
    )
    collections["project_messages"] = FullMemoryCollection(
        [{"_id": "msg-1", "session_id": SESS_1, "body": "Hello"}]
    )
    collections["notifications"] = FullMemoryCollection(
        [{"_id": "notif-1", "related_session_id": SESS_1, "title": "Ping"}]
    )
    collections["users"] = FullMemoryCollection(
        [
            {"_id": "client-1", "full_name": "Rai Client", "role": "CLIENT"},
            {"_id": "freelancer-1", "full_name": "Abhishek Builder", "role": "FREELANCER"},
        ]
    )
    return upload_root, exclusive_file, shared_file


def test_delete_project_authorization_cascade_and_file_sharing(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {}
    upload_root, exclusive_file, shared_file = _seed_project(collections, tmp_path)
    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_deletion_service, "UPLOAD_ROOT", upload_root)

    # Unauthorized non-owner client and assigned freelancer must be rejected cleanly
    with pytest.raises(NotFoundError):
        project_deletion_service.delete_project_session(SESS_1, _other_client())
    with pytest.raises(NotFoundError):
        project_deletion_service.delete_project_session(SESS_1, _freelancer_user())

    # Owner deletes SESS_1 cleanly
    result = project_deletion_service.delete_project_session(SESS_1, _client_user())
    assert result.status == "COMPLETED"
    assert result.deleted_counts["clarification_sessions"] == 1
    assert result.deleted_counts["briefs"] == 1
    assert result.deleted_counts["feasibility_reports"] == 1
    assert result.deleted_counts["project_assignment_requests"] == 1
    assert result.deleted_counts["project_request_offers"] == 1
    assert result.deleted_counts["project_messages"] == 1
    assert result.deleted_counts["notifications"] == 1
    assert result.deleted_files_count == 1

    # Root session removed, second session untouched
    assert collections["clarification_sessions"].find_one({"_id": SESS_1}) is None
    assert collections["clarification_sessions"].find_one({"_id": SESS_2}) is not None

    # Exclusive file removed from disk & collection; shared file preserved!
    assert not exclusive_file.exists()
    assert shared_file.exists()
    assert collections["project_input_files"].find_one({"file_id": "file-excl"}) is None
    assert collections["project_input_files"].find_one({"file_id": "file-shared"}) is not None

    # Idempotent repeated delete returns COMPLETED instead of failing
    repeat = project_deletion_service.delete_project_session(SESS_1, _client_user())
    assert repeat.status == "COMPLETED"
    assert repeat.job_id == result.job_id


def test_delete_project_admin_override_and_concurrent_or_retry_recovery(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {}
    upload_root, _, _ = _seed_project(collections, tmp_path)
    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_deletion_service, "UPLOAD_ROOT", upload_root)

    # Concurrent deletion in progress is blocked cleanly
    collections["project_deletion_jobs"].insert_one(
        {"_id": "job-running", "job_id": "DEL-RUN", "session_id": SESS_1, "status": "PROCESSING"}
    )
    with pytest.raises(ConflictError, match="already running"):
        project_deletion_service.delete_project_session(SESS_1, _admin_user())

    # Simulated prior partial failure: job status is FAILED and session is DELETION_PENDING
    collections["project_deletion_jobs"].update_one(
        {"session_id": SESS_1},
        {"$set": {"status": "FAILED", "error_code": "DatabaseError"}},
    )
    collections["clarification_sessions"].update_one(
        {"_id": SESS_1},
        {"$set": {"deletion_status": "DELETION_PENDING"}},
    )

    # Normal list hides DELETION_PENDING project
    listed = clarification_session_service.list_clarification_sessions(_client_user())
    assert [item.session_id for item in listed.items] == [SESS_2]

    # Admin retries deletion and completes recovery
    res = project_deletion_service.delete_project_session(SESS_1, _admin_user())
    assert res.status == "COMPLETED"
    assert collections["clarification_sessions"].find_one({"_id": SESS_1}) is None


@pytest.mark.parametrize(
    "blocker_collection,doc",
    [
        ("project_agreements", {"_id": "agr-1", "session_id": SESS_1, "workflow_state": "EXECUTED"}),
        ("project_agreement_signatures", {"_id": "sig-1", "agreement_id": "agr-1", "signer_id": "client-1"}),
        (
            "payment_transactions",
            {"_id": "txn-1", "internal_transaction_id": "TXN-1", "payment_obligation_id": "obl-1", "payment_status": "PAID"},
        ),
        ("milestone_disputes", {"_id": "disp-1", "session_id": SESS_1, "status": "OPEN"}),
    ],
)
def test_delete_project_blocks_legal_and_financial_retention(monkeypatch, tmp_path, blocker_collection, doc):
    collections: dict[str, FullMemoryCollection] = {}
    upload_root, exclusive_file, _ = _seed_project(collections, tmp_path)
    if blocker_collection == "project_agreement_signatures":
        collections["project_agreements"] = FullMemoryCollection(
            [{"_id": "agr-1", "session_id": SESS_1, "workflow_state": "READY_FOR_SIGNATURE"}]
        )
    if blocker_collection == "payment_transactions":
        collections["project_payment_obligations"] = FullMemoryCollection(
            [{"_id": "obl-1", "payment_obligation_id": "obl-1", "session_id": SESS_1}]
        )
    collections[blocker_collection] = FullMemoryCollection([doc])
    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_deletion_service, "UPLOAD_ROOT", upload_root)

    with pytest.raises(ConflictError, match="legally retained"):
        project_deletion_service.delete_project_session(SESS_1, _client_user())

    # Nothing mutated when blocked
    session_row = collections["clarification_sessions"].find_one({"_id": SESS_1})
    assert session_row is not None
    assert session_row.get("deletion_status") is None
    assert exclusive_file.exists()


def test_delete_route_and_activation_routes_end_to_end(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {}
    upload_root, _, _ = _seed_project(collections, tmp_path)

    # Seed an executed agreement with 2 signed milestones + approved brief BEFORE wiring getters
    collections["project_agreements"] = FullMemoryCollection(
        [
            {
                "_id": "agr-exec",
                "agreement_reference": "BR-AGR-1",
                "session_id": SESS_1,
                "brief_id": "brief-1",
                "client_id": "client-1",
                "freelancer_id": "freelancer-1",
                "workflow_state": "EXECUTED",
                "version": 1,
                "executed_at": _now(),
                "schedule_b": {
                    "milestones": [
                        {
                            "milestone_id": "ms-1",
                            "sequence": 1,
                            "title": "Architecture & Core API",
                            "description": "API foundation and schema setup",
                            "deliverables": ["API routes", "Database schema"],
                            "amount": 20000,
                            "due_date": "2027-01-15",
                        },
                        {
                            "milestone_id": "ms-2",
                            "sequence": 2,
                            "title": "Booking UI & Handover",
                            "description": "Booking frontend and QA handover",
                            "deliverables": ["Booking flow", "Deployment"],
                            "amount": 30000,
                            "due_date": "2027-02-01",
                        },
                    ]
                },
            }
        ]
    )

    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_deletion_service, "UPLOAD_ROOT", upload_root)

    # Disable real AI draft calls so signed milestone synthesis path is exercised fast & deterministically
    async def _fail_if_called(*args, **kwargs):
        raise AssertionError("Slow AI generation should not run when signed agreement milestones exist")

    monkeypatch.setattr(implementation_plan_service, "_generate_draft", _fail_if_called)

    active_user = _freelancer_user()
    app.dependency_overrides[current_user] = lambda: active_user
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        client = TestClient(app)

        # 1. Start working activates project and creates COMPLETED operation cleanly
        start_resp = client.post(f"/api/v1/project-progress/{SESS_1}/start-working", json={})
        assert start_resp.status_code == 200, start_resp.text
        assert start_resp.json()["status"] in {"IN_PROGRESS", "ACTIVE"}

        status_resp = client.get(f"/api/v1/project-progress/{SESS_1}/activation-status")
        assert status_resp.status_code == 200
        status_payload = status_resp.json()
        assert status_payload["project_activated"] is True
        assert status_payload["timeline_operation_status"] == "COMPLETED"
        assert status_payload["plan_id"] is not None

        # 2. Simulate stale (>90s) stuck PROCESSING operation without plan and confirm recovery -> FAILED -> retry -> COMPLETED
        collections["implementation_plans"].delete_many({"session_id": SESS_1})
        stale_time = _now() - timedelta(seconds=120)
        collections["project_execution_operations"].update_one(
            {"session_id": SESS_1},
            {"$set": {"status": "PROCESSING", "updated_at": stale_time}},
        )

        recovered_status = client.get(f"/api/v1/project-progress/{SESS_1}/activation-status").json()
        assert recovered_status["timeline_operation_status"] == "FAILED"
        assert recovered_status["error_code"] == "TIMELINE_TIMEOUT"

        retry_resp = client.post(f"/api/v1/project-progress/{SESS_1}/retry-timeline", json={})
        assert retry_resp.status_code == 200, retry_resp.text
        assert retry_resp.json()["timeline_operation_status"] == "COMPLETED"
        assert retry_resp.json()["plan_id"] is not None

        # 3. Outsider client gets 403/404 on activation status
        active_user = _other_client()
        denied_resp = client.get(f"/api/v1/project-progress/{SESS_1}/activation-status")
        assert denied_resp.status_code in {403, 404}

        # 4. Owner attempts DELETE on SESS_1 -> blocked 409 because EXECUTED agreement exists
        active_user = _client_user()
        blocked_del = client.delete(f"/api/v1/clarification-sessions/{SESS_1}")
        assert blocked_del.status_code == 409

        # 5. Owner deletes eligible un-contracted SESS_2 via HTTP DELETE -> 200
        ok_del = client.delete(f"/api/v1/clarification-sessions/{SESS_2}")
        assert ok_del.status_code == 200
        assert ok_del.json()["status"] == "COMPLETED"
    finally:
        app.dependency_overrides.clear()


def test_retry_finishes_activation_when_approved_plan_was_already_saved(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {}
    _seed_project(collections, tmp_path)
    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_progress_service, "create_notification", lambda **kwargs: None)
    monkeypatch.setitem(app.dependency_overrides, current_user, _freelancer_user)
    with TestClient(app) as client:
        csrf = client.get("/api/v1/auth/csrf").json()["csrf_token"]
        headers = {"X-CSRF-Token": csrf}
        path = f"/api/v1/project-progress/{SESS_1}"
        started = client.post(f"{path}/start-working", headers=headers)
        assert started.status_code == 200, started.text
        original = client.get(f"{path}/activation-status").json()
        plans = collections["implementation_plans"]
        existing_plan = plans.find_one({"session_id": SESS_1})
        assert existing_plan["status"] == "approved"
        records = collections["project_execution_records"]
        records.delete_many({"session_id": SESS_1})
        collections["project_execution_operations"].update_one(
            {"session_id": SESS_1},
            {"$set": {"status": "FAILED", "safe_error": "Activation interrupted"}},
        )

        retried = client.post(f"{path}/retry-timeline", headers=headers)
        assert retried.status_code == 200, retried.text
        recovered = retried.json()
        assert recovered["project_activated"] is True, recovered
        assert recovered["timeline_operation_status"] == "COMPLETED"
        assert recovered["plan_id"] == original["plan_id"]
        assert plans.find_one({"session_id": SESS_1}) == existing_plan

        second_retry = client.post(f"{path}/retry-timeline", headers=headers)
        assert second_retry.json()["execution_id"] == recovered["execution_id"]
        assert records.count_documents({"session_id": SESS_1}) == 1
        assert plans.count_documents({"session_id": SESS_1}) == 1

        records.delete_many({"session_id": SESS_1})
        plans.update_one({"session_id": SESS_1}, {"$set": {"status": "client_review"}})
        draft_retry = client.post(f"{path}/retry-timeline", headers=headers)
        assert draft_retry.status_code == 200, draft_retry.text
        assert draft_retry.json()["project_activated"] is False
        assert draft_retry.json()["plan_status"] == "client_review"
        blocked = client.post(f"{path}/start-working", headers=headers)
        assert blocked.status_code == 409, blocked.text
        assert records.count_documents({"session_id": SESS_1}) == 0

        upcoming = [{**phase, "status": "UPCOMING"} for phase in existing_plan["phases"]]
        plans.update_one(
            {"session_id": SESS_1},
            {"$set": {"status": "approved", "phases": upcoming}},
        )
        restarted = client.post(f"{path}/start-working", headers=headers)
        assert restarted.status_code == 200, restarted.text
        active_plan = plans.find_one({"session_id": SESS_1})
        assert active_plan["phases"][0]["status"] == "IN_PROGRESS"
        assert active_plan["phases"][0]["start_date"] == upcoming[0]["start_date"]


def test_ai_timeline_failure_preserves_activation_and_recovers_on_retry(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {}
    upload_root, _, _ = _seed_project(collections, tmp_path)
    # Executed agreement WITHOUT signed schedule_b milestones so timeline generation invokes AI draft
    collections["project_agreements"] = FullMemoryCollection(
        [
            {
                "_id": "agr-no-ms",
                "agreement_reference": "BR-AGR-2",
                "session_id": SESS_1,
                "brief_id": "brief-1",
                "client_id": "client-1",
                "freelancer_id": "freelancer-1",
                "workflow_state": "EXECUTED",
                "version": 1,
                "executed_at": _now(),
                "schedule_b": {"milestones": []},
            }
        ]
    )
    _wire_collections(monkeypatch, collections)
    monkeypatch.setattr(project_deletion_service, "UPLOAD_ROOT", upload_root)

    should_fail = {"flag": True}

    async def _fake_generate_timeline(agr_doc, session_doc, actor):
        if should_fail["flag"]:
            raise RuntimeError("Gemini/Groq upstream timed out")
        plan_payload = {
            "_id": "plan-recovered-1",
            "plan_id": "plan-recovered-1",
            "session_id": SESS_1,
            "version": 1,
            "status": "freelancer_review",
            "phases": [
                {
                    "id": "PHASE-01",
                    "phase_number": 1,
                    "name": "Recovered Phase",
                    "objective": "Ship core booking workflow",
                    "tasks": ["Build API"],
                    "deliverables": ["API"],
                    "acceptance_criteria": ["Verified"],
                    "depends_on": [],
                    "related_requirement_ids": [],
                    "estimated_duration_days": 5,
                }
            ],
            "planned_start_date": "2027-01-01",
            "planned_completion_date": "2027-01-10",
        }
        collections["implementation_plans"].insert_one(plan_payload)
        return SimpleNamespace(
            plan_id="plan-recovered-1",
            version=1,
            phases=[SimpleNamespace(model_dump=lambda p=p: p) for p in plan_payload["phases"]],
            planned_start_date="2027-01-01",
            planned_completion_date="2027-01-10",
        )

    monkeypatch.setattr(project_progress_service, "generate_timeline_from_executed_agreement", _fake_generate_timeline)

    active_user = _freelancer_user()
    app.dependency_overrides[current_user] = lambda: active_user
    app.dependency_overrides[require_csrf] = lambda: None
    try:
        client = TestClient(app)
        start_resp = client.post(f"/api/v1/project-progress/{SESS_1}/start-working", json={})
        assert start_resp.status_code == 200, start_resp.text

        # Activation is preserved even though timeline AI failed
        status_after_fail = client.get(f"/api/v1/project-progress/{SESS_1}/activation-status").json()
        assert status_after_fail["project_activated"] is True
        assert status_after_fail["timeline_operation_status"] == "FAILED"
        assert status_after_fail["error_code"] == "RuntimeError"
        assert "retry timeline generation" in (status_after_fail["safe_error"] or "").lower()
        assert collections["project_execution_records"].find_one({"session_id": SESS_1}) is not None

        # Retry after AI recovers -> regenerates plan via recovery path and marks COMPLETED
        should_fail["flag"] = False
        retry_resp = client.post(f"/api/v1/project-progress/{SESS_1}/retry-timeline", json={})
        assert retry_resp.status_code == 200, retry_resp.text
        assert retry_resp.json()["timeline_operation_status"] == "COMPLETED"
        assert retry_resp.json()["plan_id"] == "plan-recovered-1"
    finally:
        app.dependency_overrides.clear()


def test_normalize_plan_output_coerces_relaxed_gemini_payload_to_strict_draft():
    from ai_engine.app.nodes.implementation_plan import _normalize_plan_output
    from app.schemas.implementation_plan_schema import GeminiImplementationPhaseDraft, GeminiImplementationPlanDraft

    relaxed = GeminiImplementationPlanDraft(
        summary="Build clinic portal safely.",
        phases=[
            GeminiImplementationPhaseDraft(
                id="p1",
                order=9,
                name="API Setup",
                objective="Create FastAPI endpoints and schemas.",
                tasks=["Create routes"],
                deliverables=["OpenAPI spec"],
                acceptance_criteria=["Health check passes"],
                depends_on=[],
                related_requirement_ids=["INVALID-999"],
            ),
            GeminiImplementationPhaseDraft(
                id="p2",
                order=2,
                name="Frontend Integration",
                objective="Connect booking UI to backend API.",
                tasks=["Wire booking form"],
                deliverables=["Booking page"],
                acceptance_criteria=["Booking submits cleanly"],
                depends_on=["p1", "p999"],
                related_requirement_ids=["REQ-001", "REQ-001"],
            ),
        ],
    )
    ctx = {"confirmed_requirements": [{"id": "REQ-001"}, {"id": "REQ-002"}]}
    strict = _normalize_plan_output(relaxed, ctx)
    assert [p.id for p in strict.phases] == ["PHASE-01", "PHASE-02"]
    assert strict.phases[0].related_requirement_ids == ["REQ-001"]
    assert strict.phases[1].depends_on == ["PHASE-01"]
    assert strict.phases[1].related_requirement_ids == ["REQ-001"]
