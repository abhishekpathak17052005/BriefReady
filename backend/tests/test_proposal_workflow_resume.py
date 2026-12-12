"""Tests for Client Proposal Draft Persistence, Smart Resume, Negotiation UX, and Security."""

from contextlib import ExitStack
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
from tests.test_project_requests import (
    FREELANCER_2,
    MemoryCollection,
    SESSION_ID,
    _build_env,
    _patches,
)


def test_draft_persistence_resume_negotiation_and_chat_lifecycle():
    reset_rate_limiters()
    env = _build_env()
    actor_holder = {"user": TEST_CLIENT}
    app.dependency_overrides[current_user] = lambda: actor_holder["user"]
    app.dependency_overrides[require_csrf] = lambda: None
    client = TestClient(app)

    patches = [
        *_patches(env),
        patch(
            "app.services.project_request_service.project_agreements_collection",
            return_value=MemoryCollection(),
        ),
    ]

    with ExitStack() as stack:
        for p in patches:
            stack.enter_context(p)
        try:
            # 1. Client starts a proposal draft
            res = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ID}/proposals/draft",
                json={"freelancer_id": TEST_FREELANCER.id},
            )
            assert res.status_code == 201, res.text
            draft_req = res.json()
            request_id = draft_req["request_id"]
            assert draft_req["status"] == "DRAFT"
            assert draft_req["current_step"] == "proposal_details"

            # Freelancer must NOT see unsubmitted DRAFT requests
            actor_holder["user"] = TEST_FREELANCER
            fl_list = client.get("/api/v1/freelancer/project-requests")
            assert fl_list.status_code == 200
            assert fl_list.json()["total"] == 0
            fl_detail = client.get(f"/api/v1/freelancer/project-requests/{request_id}")
            assert fl_detail.status_code == 404

            # 2. Client cannot skip to review_proposal before completing required fields
            actor_holder["user"] = TEST_CLIENT
            skip_res = client.patch(
                f"/api/v1/project-requests/{request_id}/workflow",
                json={"current_step": "review_proposal"},
            )
            assert skip_res.status_code == 422

            # 3. Autosave scope & budget
            save_1 = client.put(
                f"/api/v1/project-requests/{request_id}/draft",
                json={
                    "scope_reviewed": True,
                    "budget_amount": 85000,
                    "currency": "INR",
                    "payment_type": "MILESTONE",
                    "selected_section": "budget",
                    "expected_version": 1,
                },
            )
            assert save_1.status_code == 200, save_1.text
            wf_1 = save_1.json()
            assert wf_1["first_incomplete_section"] == "timeline"
            assert wf_1["version"] == 2

            # 4. Stale expected_version fails with 409 Conflict without overwriting
            stale_save = client.put(
                f"/api/v1/project-requests/{request_id}/draft",
                json={"budget_amount": 1000, "expected_version": 1},
            )
            assert stale_save.status_code == 409

            # 5. Complete timeline & conditions -> ready to review
            save_2 = client.put(
                f"/api/v1/project-requests/{request_id}/draft",
                json={
                    "estimated_duration": 6,
                    "duration_unit": "weeks",
                    "message": "Excited to work together on this portal.",
                    "selected_section": "review",
                    "expected_version": 2,
                },
            )
            assert save_2.status_code == 200, save_2.text
            wf_2 = save_2.json()
            assert wf_2["current_step"] == "review_proposal"
            assert wf_2["workflow_status"] == "READY_TO_SUBMIT"

            # 6. Calling create_or_resume_proposal_draft again returns existing draft without resetting
            resumed_draft = client.post(
                f"/api/v1/clarification-sessions/{SESSION_ID}/proposals/draft",
                json={"freelancer_id": TEST_FREELANCER.id},
            )
            assert resumed_draft.status_code == 201
            assert resumed_draft.json()["request_id"] == request_id
            assert resumed_draft.json()["proposal_draft"]["budget_amount"] == 85000

            # 7. Submit draft (and verify idempotency)
            submit_1 = client.post(f"/api/v1/project-requests/{request_id}/submit")
            assert submit_1.status_code == 200, submit_1.text
            assert submit_1.json()["status"] == "PENDING"
            assert submit_1.json()["current_step"] == "freelancer_response"

            submit_2 = client.post(f"/api/v1/project-requests/{request_id}/submit")
            assert submit_2.status_code == 200
            assert submit_2.json()["status"] == "PENDING"

            # 8. Client dashboard lists the proposal with resume_target
            dash = client.get("/api/v1/client/project-requests")
            assert dash.status_code == 200
            assert dash.json()["total"] == 1
            assert dash.json()["items"][0]["resume_target"]["step"] == "freelancer_response"

            # 9. Freelancer submits a counter-offer & chat message
            actor_holder["user"] = TEST_FREELANCER
            counter = client.post(
                f"/api/v1/project-requests/{request_id}/offers",
                json={
                    "proposed_budget": 95000,
                    "currency": "INR",
                    "proposed_duration": 7,
                    "proposed_duration_unit": "weeks",
                    "message": "Added buffer for webhook retries.",
                },
            )
            assert counter.status_code == 201, counter.text
            counter_offer_id = counter.json()["offer_id"]

            chat_fl = client.post(
                f"/api/v1/project-requests/{request_id}/messages",
                json={"content": "Can we discuss the webhook milestone?", "idempotency_key": "k1"},
            )
            assert chat_fl.status_code == 201

            # 10. Client returns -> resume endpoint points straight to negotiation + counter-offer
            actor_holder["user"] = TEST_CLIENT
            resume_res = client.get(f"/api/v1/project-requests/{request_id}/resume")
            assert resume_res.status_code == 200
            resume_data = resume_res.json()
            assert resume_data["current_step"] == "negotiation"
            assert resume_data["workflow_status"] == "COUNTER_OFFER_RECEIVED"
            assert resume_data["unread_messages_count"] == 1
            assert "step=negotiation" in resume_data["resume_target"]["path"]

            # 11. Client rejects counter-offer -> request stays NEGOTIATING, client can counter again
            rej = client.post(
                f"/api/v1/project-requests/{request_id}/offers/{counter_offer_id}/reject",
                json={"note": "Let's meet at 90k"},
            )
            assert rej.status_code == 200
            client_counter = client.post(
                f"/api/v1/project-requests/{request_id}/offers",
                json={
                    "proposed_budget": 90000,
                    "currency": "INR",
                    "proposed_duration": 7,
                    "proposed_duration_unit": "weeks",
                    "message": "90k works for 7 weeks.",
                },
            )
            assert client_counter.status_code == 201
            offer_v3_id = client_counter.json()["offer_id"]

            # 12. Freelancer accepts v3 -> READY_FOR_AGREEMENT -> resume points to final_terms
            actor_holder["user"] = TEST_FREELANCER
            acc = client.post(f"/api/v1/project-requests/{request_id}/offers/{offer_v3_id}/accept")
            assert acc.status_code == 200

            actor_holder["user"] = TEST_CLIENT
            final_resume = client.get(f"/api/v1/project-requests/{request_id}/resume")
            assert final_resume.status_code == 200
            assert final_resume.json()["status"] == "READY_FOR_AGREEMENT"
            assert final_resume.json()["current_step"] == "final_terms"

            # 13. Security: other client & other freelancer cannot access workflow or chat
            actor_holder["user"] = TEST_OTHER_CLIENT
            assert client.get(f"/api/v1/project-requests/{request_id}/resume").status_code == 404
            assert client.get(f"/api/v1/project-requests/{request_id}/messages").status_code == 404
            actor_holder["user"] = FREELANCER_2
            assert client.get(f"/api/v1/project-requests/{request_id}/resume").status_code == 404
        finally:
            app.dependency_overrides.clear()
