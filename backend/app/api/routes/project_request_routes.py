"""FastAPI routes for Client-to-Freelancer Project Requests, Negotiation Offers, and Request Chat."""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status

from app.api.dependencies import (
    current_user,
    require_client_or_admin,
    require_csrf,
    require_roles,
)
from app.schemas.auth_schema import AuthUser
from app.schemas.project_request_schema import (
    ChangeFreelancerPayload,
    ClientProjectRequestListResponse,
    ClientProposalListResponse,
    CreateProjectRequestOfferPayload,
    CreateProjectRequestPayload,
    CreateProposalDraftPayload,
    FreelancerProjectRequestListResponse,
    OfferDecisionPayload,
    ProjectRequestDetailResponse,
    ProjectRequestMessageListResponse,
    ProjectRequestMessageResponse,
    ProjectRequestOfferListResponse,
    ProjectRequestOfferResponse,
    ProposalDraftPayload,
    ProposalWorkflowStateResponse,
    RejectProjectRequestPayload,
    SendProjectRequestMessagePayload,
    WithdrawProjectRequestPayload,
    WorkflowStateUpdatePayload,
)
from app.security.rate_limit import enforce_messaging_rate_limit
from app.services.project_request_service import (
    accept_project_request,
    change_freelancer_for_request,
    create_or_resume_proposal_draft,
    create_project_request,
    decide_project_request_offer,
    get_project_request_detail,
    get_proposal_workflow_state,
    list_client_project_requests,
    list_client_proposals,
    list_freelancer_project_requests,
    list_project_request_offers,
    list_request_messages,
    mark_request_messages_read,
    reject_project_request,
    save_proposal_draft,
    send_request_message,
    submit_project_request_offer,
    submit_proposal_draft,
    update_proposal_workflow_state,
    withdraw_project_request,
)

router = APIRouter(tags=["Project Requests"])


@router.post(
    "/clarification-sessions/{session_id}/project-requests",
    response_model=ProjectRequestDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def send_project_request_endpoint(
    session_id: UUID,
    payload: CreateProjectRequestPayload,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await create_project_request(session_id, payload, actor)


@router.get(
    "/clarification-sessions/{session_id}/project-requests",
    response_model=ClientProjectRequestListResponse,
)
def list_session_project_requests_endpoint(
    session_id: UUID,
    actor: AuthUser = Depends(require_client_or_admin),
) -> ClientProjectRequestListResponse:
    return list_client_project_requests(session_id, actor)


@router.get(
    "/freelancer/project-requests",
    response_model=FreelancerProjectRequestListResponse,
)
def list_freelancer_requests_endpoint(
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None, max_length=120),
    actor: AuthUser = Depends(require_roles("FREELANCER", "ADMIN")),
) -> FreelancerProjectRequestListResponse:
    return list_freelancer_project_requests(actor, status_filter=status_filter, search=search)


@router.get(
    "/freelancer/project-requests/{request_id}",
    response_model=ProjectRequestDetailResponse,
)
async def get_freelancer_request_detail_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(require_roles("FREELANCER", "ADMIN")),
) -> ProjectRequestDetailResponse:
    return await get_project_request_detail(str(request_id), actor)


@router.get(
    "/project-requests/{request_id}",
    response_model=ProjectRequestDetailResponse,
)
async def get_project_request_detail_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProjectRequestDetailResponse:
    return await get_project_request_detail(str(request_id), actor)


@router.post(
    "/project-requests/{request_id}/accept",
    response_model=ProjectRequestDetailResponse,
)
async def accept_project_request_endpoint(
    request_id: UUID,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await accept_project_request(str(request_id), actor)


@router.post(
    "/project-requests/{request_id}/reject",
    response_model=ProjectRequestDetailResponse,
)
async def reject_project_request_endpoint(
    request_id: UUID,
    request: Request,
    payload: RejectProjectRequestPayload | None = None,
    actor: AuthUser = Depends(require_roles("FREELANCER", "ADMIN")),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await reject_project_request(str(request_id), payload or RejectProjectRequestPayload(), actor)


@router.post(
    "/project-requests/{request_id}/withdraw",
    response_model=ProjectRequestDetailResponse,
)
async def withdraw_project_request_endpoint(
    request_id: UUID,
    request: Request,
    payload: WithdrawProjectRequestPayload | None = None,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await withdraw_project_request(str(request_id), payload or WithdrawProjectRequestPayload(), actor)


@router.post(
    "/project-requests/{request_id}/change-freelancer",
    response_model=ProjectRequestDetailResponse,
)
async def change_freelancer_endpoint(
    request_id: UUID,
    request: Request,
    payload: ChangeFreelancerPayload | None = None,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await change_freelancer_for_request(str(request_id), payload or ChangeFreelancerPayload(), actor)


@router.get(
    "/project-requests/{request_id}/offers",
    response_model=ProjectRequestOfferListResponse,
)
def list_offers_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProjectRequestOfferListResponse:
    return list_project_request_offers(str(request_id), actor)


@router.post(
    "/project-requests/{request_id}/offers",
    response_model=ProjectRequestOfferResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_offer_endpoint(
    request_id: UUID,
    payload: CreateProjectRequestOfferPayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestOfferResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await submit_project_request_offer(str(request_id), payload, actor)


@router.patch(
    "/project-requests/{request_id}/offers/{offer_id}/decision",
    response_model=ProjectRequestOfferResponse,
)
async def decide_offer_endpoint(
    request_id: UUID,
    offer_id: UUID,
    payload: OfferDecisionPayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestOfferResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await decide_project_request_offer(str(request_id), str(offer_id), payload, actor)


@router.post(
    "/project-requests/{request_id}/offers/{offer_id}/accept",
    response_model=ProjectRequestOfferResponse,
)
async def accept_offer_endpoint(
    request_id: UUID,
    offer_id: UUID,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestOfferResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await decide_project_request_offer(
        str(request_id), str(offer_id), OfferDecisionPayload(decision="ACCEPTED"), actor
    )


@router.post(
    "/project-requests/{request_id}/offers/{offer_id}/reject",
    response_model=ProjectRequestOfferResponse,
)
async def reject_offer_endpoint(
    request_id: UUID,
    offer_id: UUID,
    request: Request,
    payload: RejectProjectRequestPayload | None = None,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestOfferResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await decide_project_request_offer(
        str(request_id),
        str(offer_id),
        OfferDecisionPayload(decision="REJECTED", note=payload.reason if payload else None),
        actor,
    )


@router.get(
    "/project-requests/{request_id}/messages",
    response_model=ProjectRequestMessageListResponse,
)
def list_request_messages_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProjectRequestMessageListResponse:
    return list_request_messages(str(request_id), actor)


@router.post(
    "/project-requests/{request_id}/messages",
    response_model=ProjectRequestMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def send_request_message_endpoint(
    request_id: UUID,
    payload: SendProjectRequestMessagePayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectRequestMessageResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return send_request_message(str(request_id), payload, actor)


@router.post("/project-requests/{request_id}/messages/read")
def mark_request_messages_read_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict[str, int]:
    return mark_request_messages_read(str(request_id), actor)


@router.get(
    "/client/project-requests",
    response_model=ClientProposalListResponse,
)
def list_client_proposals_endpoint(
    session_id: UUID | None = Query(default=None),
    actor: AuthUser = Depends(require_client_or_admin),
) -> ClientProposalListResponse:
    return list_client_proposals(actor, session_id=session_id)


@router.post(
    "/clarification-sessions/{session_id}/proposals/draft",
    response_model=ProjectRequestDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_or_resume_proposal_draft_endpoint(
    session_id: UUID,
    payload: CreateProposalDraftPayload,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await create_or_resume_proposal_draft(session_id, payload, actor)


@router.get(
    "/project-requests/{request_id}/workflow",
    response_model=ProposalWorkflowStateResponse,
)
def get_proposal_workflow_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProposalWorkflowStateResponse:
    return get_proposal_workflow_state(str(request_id), actor)


@router.patch(
    "/project-requests/{request_id}/workflow",
    response_model=ProposalWorkflowStateResponse,
)
def update_proposal_workflow_endpoint(
    request_id: UUID,
    payload: WorkflowStateUpdatePayload,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProposalWorkflowStateResponse:
    return update_proposal_workflow_state(str(request_id), payload, actor)


@router.put(
    "/project-requests/{request_id}/draft",
    response_model=ProposalWorkflowStateResponse,
)
def save_proposal_draft_endpoint(
    request_id: UUID,
    payload: ProposalDraftPayload,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProposalWorkflowStateResponse:
    return save_proposal_draft(str(request_id), payload, actor)


@router.post(
    "/project-requests/{request_id}/submit",
    response_model=ProjectRequestDetailResponse,
)
async def submit_proposal_draft_endpoint(
    request_id: UUID,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectRequestDetailResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await submit_proposal_draft(str(request_id), actor)


@router.get(
    "/project-requests/{request_id}/resume",
    response_model=ProposalWorkflowStateResponse,
)
def get_proposal_resume_endpoint(
    request_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> ProposalWorkflowStateResponse:
    return get_proposal_workflow_state(str(request_id), actor)
