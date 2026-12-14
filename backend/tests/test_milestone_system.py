"""Tests for Phase 1-3 Milestone-Based Project Management, Change Requests & Disputes."""

import os
import sys
from unittest.mock import patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.schemas.milestone_schema import (
    AddDisputeEvidencePayload,
    ApproveMilestonePayload,
    CreateMilestoneChangeRequestPayload,
    CreateMilestoneDisputePayload,
    CreateMilestoneProposalPayload,
    MilestoneChangeRequestDecisionPayload,
    MilestoneProposalDecisionPayload,
    MilestoneProposalItemInput,
    RequestMilestoneRevisionPayload,
    ResolveDisputePayload,
    SubmitMilestoneWorkPayload,
)
from app.services import milestone_lifecycle_service as ms_life
from app.services import milestone_proposal_service as ms_prop
from app.services import project_progress_service as prog_service
from app.utils.exceptions import ConflictError, ForbiddenError, InvalidInputError
from tests.auth_test_helpers import TEST_ADMIN, TEST_CLIENT, TEST_FREELANCER
from tests.test_project_progress_and_payments import _SortLimitCollection, _setup_env
from tests.test_project_requests import SESSION_ID


def _make_req_doc():
    return {
        "_id": "req-ms-1",
        "request_id": "req-ms-1",
        "session_id": SESSION_ID,
        "client_id": TEST_CLIENT.id,
        "freelancer_id": TEST_FREELANCER.id,
        "status": "NEGOTIATING",
    }


def test_phase1_milestone_proposal_decimal_validation_and_mutual_acceptance():
    env = _setup_env()
    req_col = _SortLimitCollection([_make_req_doc()])
    mp_col = _SortLimitCollection()

    with (
        patch.object(ms_prop, "project_assignment_requests_collection", return_value=req_col),
        patch.object(ms_prop, "project_milestone_proposals_collection", return_value=mp_col),
        patch.object(ms_prop, "users_collection", return_value=env["users"]),
        patch.object(ms_prop, "create_notification", lambda **kwargs: None),
    ):
        # Sum mismatch rejected cleanly
        with pytest.raises(InvalidInputError):
            ms_prop.create_milestone_proposal(
                "req-ms-1",
                CreateMilestoneProposalPayload(
                    total_amount="60000.00",
                    currency="INR",
                    milestones=[
                        MilestoneProposalItemInput(
                            title="M1",
                            description="First milestone",
                            deliverables=["Setup"],
                            amount="10000.00",
                        )
                    ],
                ),
                TEST_FREELANCER,
            )

        # Invalid date order rejected
        with pytest.raises(InvalidInputError):
            ms_prop.create_milestone_proposal(
                "req-ms-1",
                CreateMilestoneProposalPayload(
                    total_amount="60000.00",
                    currency="INR",
                    milestones=[
                        MilestoneProposalItemInput(
                            title="M1",
                            description="First milestone",
                            deliverables=["Setup"],
                            amount="60000.00",
                            start_date="2026-12-20",
                            due_date="2026-12-10",
                        )
                    ],
                ),
                TEST_FREELANCER,
            )

        # Valid v1 submitted by freelancer
        v1 = ms_prop.create_milestone_proposal(
            "req-ms-1",
            CreateMilestoneProposalPayload(
                total_amount="60000.00",
                currency="INR",
                milestones=[
                    MilestoneProposalItemInput(
                        title="Setup & Design",
                        description="Architecture and wireframes",
                        deliverables=["Wireframes"],
                        amount="20000.00",
                        revision_allowance=1,
                    ),
                    MilestoneProposalItemInput(
                        title="Build & Handover",
                        description="Full app delivery",
                        deliverables=["Production build"],
                        amount="40000.00",
                        revision_allowance=2,
                    ),
                ],
            ),
            TEST_FREELANCER,
        )
        assert v1.version == 1
        assert v1.status == "SUBMITTED"
        assert v1.milestones[0].percentage == "33.33"
        assert v1.milestones[1].percentage == "66.67"

        # Freelancer cannot accept own proposal
        with pytest.raises(ForbiddenError):
            ms_prop.decide_milestone_proposal(
                "req-ms-1",
                v1.proposal_id,
                MilestoneProposalDecisionPayload(decision="ACCEPT"),
                TEST_FREELANCER,
            )

        # Client accepts v1
        accepted = ms_prop.decide_milestone_proposal(
            "req-ms-1",
            v1.proposal_id,
            MilestoneProposalDecisionPayload(decision="ACCEPT", comment="Agreed"),
            TEST_CLIENT,
        )
        assert accepted.status == "ACCEPTED"

        # Cannot propose another version once accepted
        with pytest.raises(ConflictError):
            ms_prop.create_milestone_proposal(
                "req-ms-1",
                CreateMilestoneProposalPayload(
                    total_amount="60000.00",
                    currency="INR",
                    milestones=[
                        MilestoneProposalItemInput(
                            title="Only",
                            description="Single milestone",
                            deliverables=["App"],
                            amount="60000.00",
                        )
                    ],
                ),
                TEST_CLIENT,
            )


def test_phase2_and_3_milestone_lifecycle_change_requests_and_disputes():
    env = _setup_env()
    ms_subs = _SortLimitCollection()
    ms_crs = _SortLimitCollection()
    ms_disputes = _SortLimitCollection()

    with (
        patch.object(prog_service, "require_project_document", return_value=env["session_doc"]),
        patch.object(prog_service, "implementation_plans_collection", return_value=env["plans"]),
        patch.object(prog_service, "project_execution_records_collection", return_value=env["exec"]),
        patch.object(prog_service, "project_milestones_collection", return_value=env["ms"]),
        patch.object(prog_service, "project_payment_obligations_collection", return_value=env["obl"]),
        patch.object(prog_service, "users_collection", return_value=env["users"]),
        patch.object(prog_service, "create_notification", lambda **kwargs: None),
        patch.object(ms_life, "require_project_document", return_value=env["session_doc"]),
        patch.object(ms_life, "project_execution_records_collection", return_value=env["exec"]),
        patch.object(ms_life, "project_milestones_collection", return_value=env["ms"]),
        patch.object(ms_life, "project_payment_obligations_collection", return_value=env["obl"]),
        patch.object(ms_life, "milestone_submissions_collection", return_value=ms_subs),
        patch.object(ms_life, "milestone_change_requests_collection", return_value=ms_crs),
        patch.object(ms_life, "milestone_disputes_collection", return_value=ms_disputes),
        patch.object(ms_life, "users_collection", return_value=env["users"]),
        patch.object(ms_life, "create_notification", lambda **kwargs: None),
    ):
        prog_service.initialize_project_execution_from_agreement(
            env["agreement_doc"], env["session_doc"], TEST_CLIENT
        )

        # Sequential dependency: cannot start MS-02 before MS-01 is completed
        with pytest.raises(ConflictError):
            ms_life.start_milestone(SESSION_ID, "MS-02", TEST_FREELANCER)

        # Freelancer starts MS-01 -> submits -> cannot self-approve
        started = ms_life.start_milestone(SESSION_ID, "MS-01", TEST_FREELANCER)
        assert started.status == "IN_PROGRESS"

        submitted = ms_life.submit_milestone_work(
            SESSION_ID,
            "MS-01",
            SubmitMilestoneWorkPayload(description="Deliverables ready", links=["https://staging.example.com"]),
            TEST_FREELANCER,
        )
        assert submitted.status == "SUBMITTED"
        assert submitted.submissions[0].version == 1

        with pytest.raises(ForbiddenError):
            ms_life.approve_milestone_work(SESSION_ID, "MS-01", ApproveMilestonePayload(), TEST_FREELANCER)

        # Client requests revision -> Freelancer resubmits -> Client approves -> MS-02 READY_TO_START
        rev = ms_life.request_milestone_revision(
            SESSION_ID,
            "MS-01",
            RequestMilestoneRevisionPayload(reason="Please add responsive header."),
            TEST_CLIENT,
        )
        assert rev.status == "REVISION_REQUESTED"
        assert rev.revision_count == 1

        ms_life.submit_milestone_work(
            SESSION_ID,
            "MS-01",
            SubmitMilestoneWorkPayload(description="Added responsive header"),
            TEST_FREELANCER,
        )
        approved = ms_life.approve_milestone_work(
            SESSION_ID, "MS-01", ApproveMilestonePayload(comment="Looks great"), TEST_CLIENT
        )
        assert approved.status == "COMPLETED"
        ms2 = ms_life.get_session_milestone(SESSION_ID, "MS-02", TEST_CLIENT)
        assert ms2.status == "READY_TO_START"

        # Change request workflow
        cr = ms_life.create_milestone_change_request(
            "MS-02",
            CreateMilestoneChangeRequestPayload(
                proposed_changes={"due_date": "2027-01-10"},
                reason="Extend final deadline by 6 days for UAT.",
            ),
            TEST_FREELANCER,
        )
        cr_approved = ms_life.decide_milestone_change_request(
            cr.change_request_id,
            MilestoneChangeRequestDecisionPayload(decision="APPROVE", comment="Approved"),
            TEST_CLIENT,
        )
        assert cr_approved.status == "APPROVED"
        assert ms_life.get_session_milestone(SESSION_ID, "MS-02", TEST_CLIENT).due_date == "2027-01-10"

        # Dispute workflow: freezes payment release; only human admin resolves
        dispute = ms_life.open_milestone_dispute(
            "MS-02",
            CreateMilestoneDisputePayload(
                category="SCOPE_MISMATCH",
                description="Disagreement on third-party SMS integration scope.",
            ),
            TEST_CLIENT,
        )
        assert dispute.status == "OPEN"
        assert ms_life.get_session_milestone(SESSION_ID, "MS-02", TEST_CLIENT).payment_status == "DISPUTED"

        ms_life.add_dispute_evidence(
            dispute.dispute_id,
            AddDisputeEvidencePayload(note="Attaching signed Schedule A"),
            TEST_FREELANCER,
        )
        with pytest.raises(ForbiddenError):
            ms_life.decide_dispute(
                dispute.dispute_id,
                ResolveDisputePayload(status="RESOLVED", resolution_note="Self resolve"),
                TEST_CLIENT,
            )
        resolved = ms_life.decide_dispute(
            dispute.dispute_id,
            ResolveDisputePayload(status="RESOLVED", resolution_note="Resolved per signed Schedule A."),
            TEST_ADMIN,
        )
        assert resolved.status == "RESOLVED"
