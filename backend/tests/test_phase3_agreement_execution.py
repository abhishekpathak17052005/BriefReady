"""Tests for Phase 3 Official Agreement Generation, Versioning, Dual Signatures, Activation & Amendments."""

import os
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_csrf
from app.main import app
from app.security.authentication import current_user
from app.security.rate_limit import reset_rate_limiters
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT
from tests.test_project_requests import MemoryCollection, _build_env, _patches

SESSION_ID = "11111111-1111-4111-8111-111111111111"


def test_phase3_agreement_generation_versioning_dual_signing_activation_and_amendments():
    reset_rate_limiters()
    env = _build_env()
    agreements_col = MemoryCollection()
    versions_col = MemoryCollection(unique_tuples=[("agreement_id", "version")])
    sigs_col = MemoryCollection(unique_tuples=[("agreement_id", "agreement_version", "signer_id")])
    events_col = MemoryCollection()
    amendments_col = MemoryCollection(unique_tuples=[("original_agreement_id", "amendment_version")])
    activations_col = MemoryCollection(unique_tuples=[("session_id",)])

    ps = _patches(env) + [
        patch("app.services.agreement_execution_service.project_agreements_collection", return_value=agreements_col),
        patch("app.services.agreement_execution_service.project_agreement_versions_collection", return_value=versions_col),
        patch("app.services.agreement_execution_service.project_agreement_signatures_collection", return_value=sigs_col),
        patch("app.services.agreement_execution_service.project_agreement_events_collection", return_value=events_col),
        patch("app.services.agreement_execution_service.project_agreement_amendments_collection", return_value=amendments_col),
        patch("app.services.agreement_execution_service.project_activations_collection", return_value=activations_col),
        patch("app.services.agreement_execution_service.clarification_sessions_collection", return_value=env["sessions"]),
        patch("app.services.agreement_execution_service.assignment_audit_logs_collection", return_value=env["audit_logs"]),
        patch("app.services.agreement_execution_service.project_assignment_requests_collection", return_value=env["requests"]),
        patch("app.services.agreement_execution_service.project_request_offers_collection", return_value=env["offers"]),
        patch("app.services.project_agreement_service.project_agreements_collection", return_value=agreements_col),
        patch("app.services.project_agreement_service.users_collection", return_value=env["users"]),
    ]
    for p in ps:
        p.start()

    try:
        app.dependency_overrides[require_csrf] = lambda: None
        http = TestClient(app)

        # 1. Client creates proposal -> PENDING (cannot generate agreement yet)
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        req_res = http.post(
            f"/api/v1/clarification-sessions/{SESSION_ID}/project-requests",
            json={
                "freelancer_id": TEST_FREELANCER.id,
                "client_budget": {"amount": 58000, "currency": "INR"},
                "client_target_timeline": {"duration": 32, "unit": "days"},
                "message": "Formal proposal",
            },
        )
        assert req_res.status_code == 201
        req_id = req_res.json()["request_id"]

        blocked_gen = http.post(f"/api/v1/project-requests/{req_id}/agreement")
        assert blocked_gen.status_code == 409

        # 2. Freelancer accepts proposal -> READY_FOR_AGREEMENT (still unassigned!)
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        acc_req = http.post(f"/api/v1/project-requests/{req_id}/accept")
        assert acc_req.status_code == 200
        assert acc_req.json()["status"] == "READY_FOR_AGREEMENT"
        assert env["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == []

        # 3. Client generates agreement v1 from READY_FOR_AGREEMENT
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        gen = http.post(f"/api/v1/project-requests/{req_id}/agreement")
        assert gen.status_code == 201, gen.text
        agr = gen.json()
        agr_id = agr["agreement_id"]
        assert agr["version"] == 1
        assert agr["workflow_state"] == "DRAFT"
        assert agr["quotation"]["total_fee"] == "INR 58,000"
        assert agr["quotation"]["estimated_duration"] == "32 days"

        # 4. Freelancer requests a revision, Client creates v2, both review & freeze v2
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        rev_req = http.post(
            f"/api/v1/agreements/{agr_id}/revision-requests",
            json={"section": "Schedule A", "description": "Clarify city", "requested_correction": "Set Pune, MH"},
        )
        assert rev_req.status_code == 200
        assert rev_req.json()["workflow_state"] == "REVISION_REQUESTED"

        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        rev2 = http.post(
            f"/api/v1/agreements/{agr_id}/revisions",
            json={
                "reason": "Added city/state",
                "agreement": {
                    "project_type": agr["project_type"],
                    "city_state": "Pune, Maharashtra",
                    "quotation": agr["quotation"],
                    "schedule_a": agr["schedule_a"],
                    "milestones": agr["milestones"],
                    "schedule_c": agr["schedule_c"],
                },
            },
        )
        assert rev2.status_code == 200
        assert rev2.json()["version"] == 2
        assert len(http.get(f"/api/v1/agreements/{agr_id}/versions").json()) == 2

        freeze = http.post(f"/api/v1/agreements/{agr_id}/freeze")
        assert freeze.status_code == 200
        assert freeze.json()["workflow_state"] == "READY_TO_SIGN"
        assert freeze.json()["frozen_at"] is not None

        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        signing_path = f"/api/v1/agreements/{agr_id}/signing-session"
        acceptance = {"signature_name": "Test Freelancer", "declared_accepted": True}
        assert http.post(signing_path, json=acceptance).status_code == 422
        stale = http.post(signing_path, json={**acceptance, "expected_version": 1})
        assert stale.status_code == 409, stale.text
        assert http.get(f"/api/v1/agreements/{agr_id}/signatures").json() == []

        # 5. Client signs v2 -> PARTIALLY_SIGNED (still NOT active!)
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        sign_c = http.post(
            f"/api/v1/agreements/{agr_id}/signing-session",
            json={"signature_name": "Test Client", "declared_accepted": True, "expected_version": 2, "idempotency_key": "sig-c-v2"},
        )
        assert sign_c.status_code == 200
        assert sign_c.json()["workflow_state"] == "PARTIALLY_SIGNED"
        assert env["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == []

        # 6. Freelancer signs v2 -> EXECUTED + Project Activated + Assigned!
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        sign_f = http.post(
            f"/api/v1/agreements/{agr_id}/signing-session",
            json={"signature_name": "Test Freelancer", "declared_accepted": True, "expected_version": 2, "idempotency_key": "sig-f-v2"},
        )
        assert sign_f.status_code == 200
        assert sign_f.json()["workflow_state"] == "EXECUTED"
        assert sign_f.json()["status"] == "FULLY_EXECUTED"
        assert env["sessions"].documents[SESSION_ID]["assigned_freelancer_ids"] == [TEST_FREELANCER.id]
        assert env["sessions"].documents[SESSION_ID]["execution_locked"] is True

        # Idempotent activation check
        exec_status = http.get(f"/api/v1/clarification-sessions/{SESSION_ID}/execution-status")
        assert exec_status.status_code == 200
        assert exec_status.json()["activation_status"] == "ACTIVE"
        assert exec_status.json()["execution_locked"] is True

        # 7. Formal post-execution amendment requires both signatures
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        amd = http.post(
            f"/api/v1/agreements/{agr_id}/amendments",
            json={
                "proposed_changes": "Add multi-currency checkout",
                "affected_sections": ["Schedule A", "Schedule B"],
                "cost_impact": "+INR 10,000",
                "timeline_impact": "+7 days",
            },
        )
        assert amd.status_code == 201
        amd_id = amd.json()["amendment_id"]
        assert amd.json()["status"] == "PENDING_SIGNATURES"

        assert http.post(f"/api/v1/amendments/{amd_id}/signing-session").json()["status"] == "PENDING_SIGNATURES"
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        assert http.post(f"/api/v1/amendments/{amd_id}/signing-session").json()["status"] == "EXECUTED"

        # 8. Unauthorized user & invalid webhook blocked
        app.dependency_overrides[current_user] = lambda: TEST_OTHER_CLIENT
        assert http.get(f"/api/v1/agreements/{agr_id}").status_code == 404
        assert http.post("/api/v1/signature-providers/esign/webhook", content=b"{}").status_code == 401
    finally:
        app.dependency_overrides.clear()
        for p in ps:
            p.stop()
