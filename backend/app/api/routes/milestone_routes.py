"""Routes for Phase 1 Milestone Negotiation, Phase 2 Lifecycle & Change Requests, and Phase 3 Disputes."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.milestone_schema import (
    AddDisputeEvidencePayload,
    ApproveMilestonePayload,
    CreateMilestoneChangeRequestPayload,
    CreateMilestoneDisputePayload,
    CreateMilestoneProposalPayload,
    MilestoneChangeRequestDecisionPayload,
    MilestoneChangeRequestResponse,
    MilestoneDisputeResponse,
    MilestoneExecutionItem,
    MilestoneProposalDecisionPayload,
    MilestoneProposalResponse,
    RequestMilestoneRevisionPayload,
    ResolveDisputePayload,
    SubmitMilestoneWorkPayload,
)
from app.security.authentication import current_user
from app.security.resource_access import SessionIdentifier
from app.services.milestone_lifecycle_service import (
    add_dispute_evidence,
    approve_milestone_work,
    create_milestone_change_request,
    decide_dispute,
    decide_milestone_change_request,
    get_session_milestone,
    list_milestone_change_requests,
    list_milestone_disputes,
    list_session_milestones,
    open_milestone_dispute,
    request_milestone_revision,
    start_milestone,
    submit_milestone_work,
)
from app.services.milestone_proposal_service import (
    create_milestone_proposal,
    decide_milestone_proposal,
    get_milestone_proposal,
    list_milestone_proposals,
)

router = APIRouter(tags=["milestones"])


# --- Phase 1: Milestone Negotiation Proposals ---


@router.post(
    "/project-requests/{request_id}/milestone-proposals",
    response_model=MilestoneProposalResponse,
)
def create_milestone_proposal_route(
    request_id: str,
    payload: CreateMilestoneProposalPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneProposalResponse:
    return create_milestone_proposal(request_id, payload, actor)


@router.get(
    "/project-requests/{request_id}/milestone-proposals",
    response_model=list[MilestoneProposalResponse],
)
def list_milestone_proposals_route(
    request_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[MilestoneProposalResponse]:
    return list_milestone_proposals(request_id, actor)


@router.get(
    "/project-requests/{request_id}/milestone-proposals/{proposal_id}",
    response_model=MilestoneProposalResponse,
)
def get_milestone_proposal_route(
    request_id: str,
    proposal_id: str,
    actor: AuthUser = Depends(current_user),
) -> MilestoneProposalResponse:
    return get_milestone_proposal(request_id, proposal_id, actor)


@router.post(
    "/project-requests/{request_id}/milestone-proposals/{proposal_id}/decision",
    response_model=MilestoneProposalResponse,
)
def decide_milestone_proposal_route(
    request_id: str,
    proposal_id: str,
    payload: MilestoneProposalDecisionPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneProposalResponse:
    return decide_milestone_proposal(request_id, proposal_id, payload, actor)


# --- Phase 2: Execution Milestones ---


@router.get(
    "/clarification-sessions/{session_id}/milestones",
    response_model=list[MilestoneExecutionItem],
)
def list_session_milestones_route(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> list[MilestoneExecutionItem]:
    return list_session_milestones(session_id, actor)


@router.get(
    "/clarification-sessions/{session_id}/milestones/{milestone_id}",
    response_model=MilestoneExecutionItem,
)
def get_session_milestone_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
) -> MilestoneExecutionItem:
    return get_session_milestone(session_id, milestone_id, actor)


@router.post(
    "/clarification-sessions/{session_id}/milestones/{milestone_id}/start",
    response_model=MilestoneExecutionItem,
)
def start_milestone_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneExecutionItem:
    return start_milestone(session_id, milestone_id, actor)


@router.post(
    "/clarification-sessions/{session_id}/milestones/{milestone_id}/submit",
    response_model=MilestoneExecutionItem,
)
def submit_milestone_work_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: SubmitMilestoneWorkPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneExecutionItem:
    return submit_milestone_work(session_id, milestone_id, payload, actor)


@router.post(
    "/clarification-sessions/{session_id}/milestones/{milestone_id}/approve",
    response_model=MilestoneExecutionItem,
)
def approve_milestone_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: ApproveMilestonePayload = Body(default_factory=ApproveMilestonePayload),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneExecutionItem:
    return approve_milestone_work(session_id, milestone_id, payload, actor)


@router.post(
    "/clarification-sessions/{session_id}/milestones/{milestone_id}/request-revision",
    response_model=MilestoneExecutionItem,
)
def request_milestone_revision_route(
    session_id: SessionIdentifier,
    milestone_id: str,
    payload: RequestMilestoneRevisionPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneExecutionItem:
    return request_milestone_revision(session_id, milestone_id, payload, actor)


# --- Phase 2: Milestone Change Requests ---


@router.post(
    "/milestones/{milestone_id}/change-requests",
    response_model=MilestoneChangeRequestResponse,
)
def create_milestone_change_request_route(
    milestone_id: str,
    payload: CreateMilestoneChangeRequestPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneChangeRequestResponse:
    return create_milestone_change_request(milestone_id, payload, actor)


@router.get(
    "/milestones/{milestone_id}/change-requests",
    response_model=list[MilestoneChangeRequestResponse],
)
def list_milestone_change_requests_route(
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[MilestoneChangeRequestResponse]:
    return list_milestone_change_requests(milestone_id, actor)


@router.post(
    "/milestones/change-requests/{change_request_id}/decision",
    response_model=MilestoneChangeRequestResponse,
)
def decide_milestone_change_request_route(
    change_request_id: str,
    payload: MilestoneChangeRequestDecisionPayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneChangeRequestResponse:
    return decide_milestone_change_request(change_request_id, payload, actor)


# --- Phase 3: Milestone Disputes ---


@router.post(
    "/milestones/{milestone_id}/disputes",
    response_model=MilestoneDisputeResponse,
)
def open_milestone_dispute_route(
    milestone_id: str,
    payload: CreateMilestoneDisputePayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneDisputeResponse:
    return open_milestone_dispute(milestone_id, payload, actor)


@router.get(
    "/milestones/{milestone_id}/disputes",
    response_model=list[MilestoneDisputeResponse],
)
def list_milestone_disputes_route(
    milestone_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[MilestoneDisputeResponse]:
    return list_milestone_disputes(milestone_id, actor)


@router.post(
    "/milestones/disputes/{dispute_id}/evidence",
    response_model=MilestoneDisputeResponse,
)
def add_dispute_evidence_route(
    dispute_id: str,
    payload: AddDisputeEvidencePayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneDisputeResponse:
    return add_dispute_evidence(dispute_id, payload, actor)


@router.post(
    "/milestones/disputes/{dispute_id}/decision",
    response_model=MilestoneDisputeResponse,
)
def decide_dispute_route(
    dispute_id: str,
    payload: ResolveDisputePayload = Body(...),
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> MilestoneDisputeResponse:
    return decide_dispute(dispute_id, payload, actor)
