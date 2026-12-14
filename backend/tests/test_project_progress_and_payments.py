"""Tests for Project Progress Dashboard, Deliverable Submissions, and Milestone-Based Payments."""

from datetime import datetime, timezone
from contextlib import ExitStack
import hashlib
import hmac
import json
import os
import sys
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.integrations.ai_integration import IntegrationUnavailable
from app.database import mongodb
from app.main import app
from app.integrations.payment_gateway import (
    GatewayOrderResult,
    GatewayRefundResult,
    GatewayTransferResult,
    PaymentGatewayAdapter,
)
from app.schemas.implementation_plan_schema import ProjectReviewRequest
from app.schemas.project_progress_schema import (
    DeliverableReviewRequest,
    DeliverableSubmissionRequest,
    FreelancerPayoutAccountPayload,
    RefundPaymentPayload,
    VerifyPaymentPayload,
)
from app.services import implementation_plan_service as plan_service
from app.services import payment_service as pay_service
from app.services import project_progress_service as prog_service
from app.security.authentication import current_user
from app.utils.exceptions import ConflictError, ForbiddenError
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT
from tests.test_project_requests import MemoryCollection, SESSION_ID
from tests.test_workflow_corrections import _SortLimitCollection, _make_feasibility_doc, _make_session_doc


class _TestGatewayAdapter(PaymentGatewayAdapter):
    """Test-mode Razorpay adapter using real HMAC-SHA256 verification."""

    KEY_ID = "rzp_test_briefready"
    KEY_SECRET = "test_secret_key_123"
    WEBHOOK_SECRET = "test_webhook_secret_456"

    @property
    def provider_name(self) -> str:
        return "razorpay"

    def create_payment_order(self, *, amount_minor, currency, receipt, notes=None):
        return GatewayOrderResult(
            gateway_name="razorpay",
            gateway_order_id=f"order_{receipt[-8:]}",
            amount_minor=amount_minor,
            currency=currency,
            status="created",
            key_id=self.KEY_ID,
            raw_response={"id": f"order_{receipt[-8:]}", "amount": amount_minor},
        )

    def verify_payment(self, *, gateway_order_id, gateway_payment_id, gateway_signature):
        expected = hmac.new(
            self.KEY_SECRET.encode("utf-8"),
            f"{gateway_order_id}|{gateway_payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(expected, gateway_signature)

    def create_transfer(self, *, gateway_payment_id, linked_account_id, amount_minor, currency, notes=None):
        return GatewayTransferResult(
            gateway_transfer_id=f"trf_{gateway_payment_id[-6:]}",
            status="processed",
            amount_minor=amount_minor,
            currency=currency,
            settlement_reference="settle_001",
            raw_response={"id": f"trf_{gateway_payment_id[-6:]}"},
        )

    def get_payment_status(self, gateway_payment_id):
        return {"id": gateway_payment_id, "status": "captured"}

    def get_transfer_status(self, gateway_transfer_id):
        return {"id": gateway_transfer_id, "status": "processed"}

    def create_refund(self, *, gateway_payment_id, amount_minor, notes=None):
        return GatewayRefundResult(
            gateway_refund_id=f"rfnd_{gateway_payment_id[-6:]}",
            status="processed",
            amount_minor=amount_minor,
            currency="INR",
            raw_response={"id": f"rfnd_{gateway_payment_id[-6:]}"},
        )

    def verify_webhook(self, *, raw_body, signature):
        expected = hmac.new(self.WEBHOOK_SECRET.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)

    def get_receipt(self, *, internal_transaction_id, gateway_order_id, gateway_payment_id, amount_minor, currency, status):
        return {
            "receipt_number": internal_transaction_id,
            "gateway_order_id": gateway_order_id,
            "gateway_payment_id": gateway_payment_id,
            "amount": round(amount_minor / 100.0, 2),
            "currency": currency,
            "status": status,
        }


def _setup_env():
    session_doc = _make_session_doc()
    session_doc["requirements"][0]["status"] = "confirmed"
    session_doc["requirements"][0]["information_source"] = "client_answer"
    session_doc["requirements"][0]["client_answer"] = "Email confirmation link"
    session_doc["questions"][0]["answer"] = "Email confirmation link"

    sessions_col = _SortLimitCollection([session_doc])
    feas_col = _SortLimitCollection([_make_feasibility_doc()])
    plans_col = _SortLimitCollection()
    exec_col = _SortLimitCollection()
    ms_col = _SortLimitCollection()
    obl_col = _SortLimitCollection()
    sub_col = _SortLimitCollection()
    txn_col = _SortLimitCollection()
    trf_col = _SortLimitCollection()
    events_col = _SortLimitCollection(unique_tuples=[("provider", "provider_event_id")])
    payout_col = _SortLimitCollection()
    msgs_col = _SortLimitCollection()
    users_col = _SortLimitCollection([
        {"_id": TEST_CLIENT.id, "full_name": TEST_CLIENT.full_name, "email": TEST_CLIENT.email, "role": "CLIENT", "status": "ACTIVE"},
        {"_id": TEST_FREELANCER.id, "full_name": TEST_FREELANCER.full_name, "email": TEST_FREELANCER.email, "role": "FREELANCER", "status": "ACTIVE"},
    ])

    agreement_doc = {
        "_id": "agr-pp-1",
        "agreement_reference": "AGR-PP-2026",
        "version": 1,
        "workflow_state": "EXECUTED",
        "client_id": TEST_CLIENT.id,
        "freelancer_id": TEST_FREELANCER.id,
        "effective_date": "2026-12-15",
        "schedule_a": {
            "project_title": "Clinic Appointment Portal",
            "deliverables": ["Doctor Directory", "Booking & Email Alerts"],
        },
        "schedule_b": {
            "total_fee": 60000,
            "currency": "INR",
            "advance_percentage": 20,
            "estimated_duration": 21,
            "duration_unit": "days",
            "proposed_start_date": "2026-12-15",
            "proposed_completion_date": "2027-01-04",
            "milestones": [
                {"title": "Initial Advance", "amount": 12000, "deliverables": "Project kickoff"},
                {"title": "Final Delivery", "amount": 48000, "deliverables": "Booking flow & handover"},
            ],
        },
    }

    return {
        "session_doc": session_doc,
        "agreement_doc": agreement_doc,
        "sessions": sessions_col,
        "feas": feas_col,
        "plans": plans_col,
        "exec": exec_col,
        "ms": ms_col,
        "obl": obl_col,
        "sub": sub_col,
        "txn": txn_col,
        "trf": trf_col,
        "events": events_col,
        "payout": payout_col,
        "msgs": msgs_col,
        "users": users_col,
    }


def _apply_patches(env, adapter):
    return [
        patch.object(plan_service, "clarification_sessions_collection", return_value=env["sessions"]),
        patch.object(plan_service, "feasibility_reports_collection", return_value=env["feas"]),
        patch.object(plan_service, "implementation_plans_collection", return_value=env["plans"]),
        patch.object(plan_service, "users_collection", return_value=env["users"]),
        patch.object(plan_service, "generate_implementation_plan", new=AsyncMock(side_effect=IntegrationUnavailable("offline"))),
        patch.object(plan_service, "create_notification", lambda **kwargs: None),
        patch.object(prog_service, "require_project_document", return_value=env["session_doc"]),
        patch.object(prog_service, "feasibility_reports_collection", return_value=env["feas"]),
        patch.object(prog_service, "project_agreements_collection", return_value=None),
        patch.object(prog_service, "implementation_plans_collection", return_value=env["plans"]),
        patch.object(prog_service, "project_execution_records_collection", return_value=env["exec"]),
        patch.object(prog_service, "project_milestones_collection", return_value=env["ms"]),
        patch.object(prog_service, "project_payment_obligations_collection", return_value=env["obl"]),
        patch.object(prog_service, "project_deliverable_submissions_collection", return_value=env["sub"]),
        patch.object(prog_service, "project_messages_collection", return_value=env["msgs"]),
        patch.object(prog_service, "users_collection", return_value=env["users"]),
        patch.object(prog_service, "create_notification", lambda **kwargs: None),
        patch.object(pay_service, "project_payment_obligations_collection", return_value=env["obl"]),
        patch.object(pay_service, "project_milestones_collection", return_value=env["ms"]),
        patch.object(pay_service, "payment_transactions_collection", return_value=env["txn"]),
        patch.object(pay_service, "payment_transfers_collection", return_value=env["trf"]),
        patch.object(pay_service, "payment_gateway_events_collection", return_value=env["events"]),
        patch.object(pay_service, "freelancer_payout_accounts_collection", return_value=env["payout"]),
        patch.object(pay_service, "create_notification", lambda **kwargs: None),
        patch.object(pay_service, "get_payment_gateway_adapter", return_value=adapter),
    ]


async def test_project_progress_lifecycle_deliverables_and_milestone_payments():
    env = _setup_env()
    adapter = _TestGatewayAdapter()
    patches = _apply_patches(env, adapter)
    for p in patches:
        p.start()
    try:
        # 1. Generate timeline + initialize execution idempotently
        timeline = await plan_service.generate_timeline_from_executed_agreement(
            env["agreement_doc"], env["session_doc"], TEST_CLIENT
        )
        summary_1 = prog_service.initialize_project_execution_from_agreement(
            env["agreement_doc"],
            env["session_doc"],
            TEST_CLIENT,
            plan_doc={"phases": [p.model_dump() for p in timeline.phases]},
        )
        summary_2 = prog_service.initialize_project_execution_from_agreement(
            env["agreement_doc"],
            env["session_doc"],
            TEST_CLIENT,
        )
        assert summary_1.execution_id == summary_2.execution_id
        assert len(env["ms"].documents) == 2
        assert len(env["obl"].documents) == 2

        # 2. Both client and freelancer see the project; unauthorized client is blocked
        client_list = prog_service.list_project_progress(TEST_CLIENT)
        freelancer_list = prog_service.list_project_progress(TEST_FREELANCER)
        other_list = prog_service.list_project_progress(TEST_OTHER_CLIENT)
        assert client_list.total == 1
        assert freelancer_list.total == 1
        assert other_list.total == 0

        with pytest.raises(ForbiddenError):
            prog_service.get_project_progress_detail(SESSION_ID, TEST_OTHER_CLIENT)

        # 3. Advance milestone (MS-01) is immediately DUE; Final milestone (MS-02) is NOT_DUE
        pay_overview = pay_service.get_project_payments_overview(SESSION_ID, TEST_CLIENT)
        assert pay_overview.total_agreed_amount == 60000.0
        assert pay_overview.obligations[0].status == "DUE"
        assert pay_overview.obligations[1].status == "NOT_DUE"

        # Cannot pay NOT_DUE milestone; freelancer cannot initiate checkout
        with pytest.raises(ConflictError):
            pay_service.create_milestone_checkout(SESSION_ID, "MS-02", TEST_CLIENT)
        with pytest.raises(ForbiddenError):
            pay_service.create_milestone_checkout(SESSION_ID, "MS-01", TEST_FREELANCER)

        # 4. Freelancer configures linked payout account + Client pays MS-01 with verified HMAC
        pa = pay_service.upsert_freelancer_payout_account(
            FreelancerPayoutAccountPayload(linked_account_id="acc_test_123", account_label="Primary Bank"),
            TEST_FREELANCER,
        )
        assert pa.kyc_status == "ACTIVE"

        checkout = pay_service.create_milestone_checkout(SESSION_ID, "MS-01", TEST_CLIENT)
        assert checkout.amount == 12000.0

        # Invalid signature fails verification
        with pytest.raises(ConflictError):
            pay_service.verify_milestone_payment(
                VerifyPaymentPayload(
                    internal_transaction_id=checkout.internal_transaction_id,
                    gateway_order_id=checkout.gateway_order_id,
                    gateway_payment_id="pay_abc123",
                    gateway_signature="invalid_sig",
                ),
                TEST_CLIENT,
            )

        # Valid signature succeeds and tracks transfer separately
        valid_sig = hmac.new(
            adapter.KEY_SECRET.encode("utf-8"),
            f"{checkout.gateway_order_id}|pay_abc123".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        verified = pay_service.verify_milestone_payment(
            VerifyPaymentPayload(
                internal_transaction_id=checkout.internal_transaction_id,
                gateway_order_id=checkout.gateway_order_id,
                gateway_payment_id="pay_abc123",
                gateway_signature=valid_sig,
            ),
            TEST_CLIENT,
        )
        assert verified.payment_status == "PAID"

        # 5. Webhook idempotency: duplicate event_id is ignored
        wh_body = json.dumps({"id": "evt_1", "event": "payment.captured", "payload": {}}).encode("utf-8")
        wh_sig = hmac.new(adapter.WEBHOOK_SECRET.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
        r1 = pay_service.process_gateway_webhook("razorpay", wh_body, wh_sig, "evt_1", {"event": "payment.captured"})
        r2 = pay_service.process_gateway_webhook("razorpay", wh_body, wh_sig, "evt_1", {"event": "payment.captured"})
        assert r1["status"] == "processed"
        assert r2["status"] == "ignored_duplicate"

        # 6. Refund updates ledger cleanly
        refunded = pay_service.refund_payment(
            checkout.internal_transaction_id,
            RefundPaymentPayload(reason="Scope adjustment"),
            TEST_CLIENT,
        )
        assert refunded.payment_status == "REFUNDED"

        # 7. Deliverables submission -> revision -> approval -> completion unlocks MS-02
        sub1 = prog_service.submit_phase_deliverables(
            SESSION_ID,
            "PHASE-01",
            DeliverableSubmissionRequest(description="Initial doctor directory staging build", links=["https://staging.example.com"]),
            TEST_FREELANCER,
        )
        assert sub1.version == 1

        # Freelancer cannot approve own submission
        with pytest.raises(ForbiddenError):
            prog_service.review_deliverable_submission(
                SESSION_ID,
                sub1.submission_id,
                DeliverableReviewRequest(decision="APPROVED"),
                TEST_FREELANCER,
            )

        # Client requests revision -> REVISION_REQUIRED
        rev = prog_service.review_deliverable_submission(
            SESSION_ID,
            sub1.submission_id,
            DeliverableReviewRequest(decision="REVISION_REQUIRED", feedback="Add consultation timings column."),
            TEST_CLIENT,
        )
        assert rev.review_status == "REVISION_REQUIRED"

        # Freelancer submits v2 -> Client approves Phase 1 & Phase 2 -> Project COMPLETED & MS-02 DUE
        sub2 = prog_service.submit_phase_deliverables(
            SESSION_ID,
            "PHASE-01",
            DeliverableSubmissionRequest(description="Added consultation timings column"),
            TEST_FREELANCER,
        )
        assert sub2.version == 2
        prog_service.review_deliverable_submission(
            SESSION_ID, sub2.submission_id, DeliverableReviewRequest(decision="APPROVED"), TEST_CLIENT
        )

        sub_p2 = prog_service.submit_phase_deliverables(
            SESSION_ID,
            "PHASE-02",
            DeliverableSubmissionRequest(description="Completed appointment booking & final handover"),
            TEST_FREELANCER,
        )
        prog_service.review_deliverable_submission(
            SESSION_ID, sub_p2.submission_id, DeliverableReviewRequest(decision="APPROVED"), TEST_CLIENT
        )

        final_detail = prog_service.get_project_progress_detail(SESSION_ID, TEST_CLIENT)
        assert final_detail.status == "COMPLETED"
        assert final_detail.total_progress == 100
        assert final_detail.milestones[1].status == "DUE"

        reviews = _SortLimitCollection()
        with patch.object(plan_service, "project_reviews_collection", return_value=reviews):
            rating = plan_service.submit_project_review(
                SESSION_ID, ProjectReviewRequest(rating=5), TEST_CLIENT
            )
            assert rating.freelancer_id == TEST_FREELANCER.id
            assert plan_service.get_project_review(SESSION_ID, TEST_FREELANCER).rating == 5
    finally:
        for p in patches:
            p.stop()


async def test_start_working_on_assigned_project_activates_timeline_and_progress():
    env = _setup_env()
    adapter = _TestGatewayAdapter()
    patches = _apply_patches(env, adapter)
    for p in patches:
        p.start()
    try:
        # Before Start Working, Project Progress is empty
        assert prog_service.list_project_progress(TEST_FREELANCER).total == 0

        # Non-assigned user cannot start working
        with pytest.raises(ForbiddenError):
            await prog_service.start_working_on_assigned_project(SESSION_ID, TEST_CLIENT)

        # Assigned freelancer clicks Start Working -> activates timeline & moves to Project Progress
        summary = await prog_service.start_working_on_assigned_project(SESSION_ID, TEST_FREELANCER)
        assert summary.status == "IN_PROGRESS"
        assert summary.total_phases >= 3

        detail = prog_service.get_project_progress_detail(SESSION_ID, TEST_FREELANCER)
        assert detail.phases[0]["status"] == "IN_PROGRESS"
        assert detail.phases[1]["status"] == "UPCOMING"
        assert prog_service.list_project_progress(TEST_FREELANCER).total == 1
        assert prog_service.list_project_progress(TEST_CLIENT).total == 1
    finally:
        for p in patches:
            p.stop()


async def test_timeline_review_routes_share_deliverables_and_project_progress(monkeypatch):
    env = _setup_env()
    actors = {"freelancer": TEST_FREELANCER, "client": TEST_CLIENT}
    monkeypatch.setattr(mongodb, "clarification_sessions_collection", lambda: env["sessions"])
    with ExitStack() as stack:
        for patcher in _apply_patches(env, _TestGatewayAdapter()):
            stack.enter_context(patcher)
        timeline = await plan_service.generate_timeline_from_executed_agreement(
            env["agreement_doc"], env["session_doc"], TEST_CLIENT,
        )
        prog_service.initialize_project_execution_from_agreement(
            env["agreement_doc"], env["session_doc"], TEST_CLIENT,
            plan_doc={"phases": [phase.model_dump() for phase in timeline.phases]},
        )
        browser = TestClient(app)
        csrf = browser.get("/api/v1/auth/csrf").json()["csrf_token"]
        monkeypatch.setitem(app.dependency_overrides, current_user, lambda: actors[role])
        role = "freelancer"

        headers = {"X-CSRF-Token": csrf}
        timeline_url = f"/api/v1/clarification-sessions/{SESSION_ID}/implementation-plan/phases"
        progress_url = f"/api/v1/project-progress/{SESSION_ID}"
        payload = {"expected_version": timeline.version}

        first = f"{timeline_url}/PHASE-01"
        assert browser.post(f"{first}/submit-review", json=payload).status_code == 403
        assert browser.post(
            f"{first}/submit-review", headers=headers, json={**payload, "note": "v1"},
        ).status_code == 200
        assert browser.post(f"{first}/submit-review", headers=headers, json=payload).status_code == 409
        assert browser.post(f"{first}/client-approve", headers=headers, json=payload).status_code == 403

        role = "client"
        detail = browser.get(progress_url).json()
        assert detail["status"] == "UNDER_REVIEW"
        submission, = detail["submissions"]
        assert submission["description"] == "v1"
        assert submission["review_status"] == "PENDING_REVIEW"
        assert browser.post(
            f"{first}/request-revision", headers=headers,
            json={**payload, "reason": "Please include the handoff notes."},
        ).status_code == 200
        assert browser.get(progress_url).json()["submissions"][0]["review_status"] == "REVISION_REQUIRED"

        role = "freelancer"
        assert browser.post(f"{first}/submit-review", headers=headers, json=payload).status_code == 200
        role = "client"
        submissions = browser.get(progress_url).json()["submissions"]
        assert [item["version"] for item in submissions] == [2, 1]
        old_review = browser.post(
            f"{progress_url}/submissions/{submission['submission_id']}/review",
            headers=headers, json={"decision": "APPROVED"},
        )
        assert old_review.status_code == 409
        assert browser.post(f"{first}/client-approve", headers=headers, json=payload).status_code == 200

        second = f"{timeline_url}/PHASE-02"
        role = "freelancer"
        assert browser.post(f"{second}/submit-review", headers=headers, json=payload).status_code == 200
        role = "client"
        assert browser.post(f"{second}/client-approve", headers=headers, json=payload).status_code == 200
        detail = browser.get(progress_url).json()
        assert detail["status"] == "COMPLETED"
        assert detail["total_progress"] == 100
        assert detail["milestones"][1]["status"] == "DUE"
        assert [item["review_status"] for item in detail["submissions"]] == [
            "APPROVED", "APPROVED", "REVISION_REQUIRED",
        ]
