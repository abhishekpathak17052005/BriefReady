"""API routes for per-project Client-Freelancer Project Services Agreements."""

from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status

from app.api.dependencies import require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.project_agreement_schema import (
    AgreementRevisionRequestPayload,
    AgreementSignatureDetail,
    AgreementSigningSessionPayload,
    AgreementVersionDetail,
    CreateFormalAmendmentPayload,
    ExecutionStatusResponse,
    FormalAmendmentDetail,
    ProjectAgreementAcceptRequest,
    ProjectAgreementAmendmentRequest,
    ProjectAgreementResponse,
    ProjectAgreementUpdateRequest,
)
from app.integrations.signature_provider import verify_provider_webhook_signature
from app.security.authentication import current_user
from app.security.rate_limit import enforce_messaging_rate_limit
from app.security.resource_access import SessionIdentifier
from app.services.agreement_execution_service import (
    activate_project_from_agreement,
    add_agreement_revision_request,
    create_agreement_revision_version,
    create_formal_amendment,
    freeze_agreement_for_signing,
    generate_agreement_from_request,
    get_agreement_by_id,
    get_session_execution_status,
    initiate_signing_session,
    list_agreement_signatures,
    list_agreement_versions,
    list_formal_amendments,
    mark_agreement_reviewed,
    sign_formal_amendment,
)
from app.services.project_agreement_service import (
    accept_project_agreement,
    get_project_agreement,
    update_project_agreement,
)

router = APIRouter(tags=["project agreement"])


@router.get("/clarification-sessions/{session_id}/agreement", response_model=ProjectAgreementResponse)
def retrieve_project_agreement(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ProjectAgreementResponse:
    return get_project_agreement(session_id, actor)


@router.put("/clarification-sessions/{session_id}/agreement", response_model=ProjectAgreementResponse)
def save_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementUpdateRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return update_project_agreement(session_id, payload, actor)


@router.post("/clarification-sessions/{session_id}/agreement/accept", response_model=ProjectAgreementResponse)
def execute_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementAcceptRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return accept_project_agreement(session_id, payload.signature_name, actor)


@router.post("/clarification-sessions/{session_id}/agreement/amendment", response_model=ProjectAgreementResponse)
def amend_project_agreement(
    session_id: SessionIdentifier,
    payload: ProjectAgreementAmendmentRequest,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return update_project_agreement(
        session_id,
        payload.agreement,
        actor,
        amendment_reason=payload.reason,
    )


@router.post(
    "/project-requests/{request_id}/agreement",
    response_model=ProjectAgreementResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_request_agreement_endpoint(
    request_id: UUID,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return generate_agreement_from_request(str(request_id), actor)


@router.get("/agreements/{agreement_id}", response_model=ProjectAgreementResponse)
def get_agreement_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
) -> ProjectAgreementResponse:
    return get_agreement_by_id(agreement_id, actor)


@router.get("/agreements/{agreement_id}/versions", response_model=list[AgreementVersionDetail])
def list_agreement_versions_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[AgreementVersionDetail]:
    return list_agreement_versions(agreement_id, actor)


@router.post("/agreements/{agreement_id}/review", response_model=ProjectAgreementResponse)
def mark_agreement_reviewed_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    return mark_agreement_reviewed(agreement_id, actor)


@router.post("/agreements/{agreement_id}/revision-requests", response_model=ProjectAgreementResponse)
def request_agreement_revision_endpoint(
    agreement_id: str,
    payload: AgreementRevisionRequestPayload,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    return add_agreement_revision_request(agreement_id, payload, actor)


@router.post("/agreements/{agreement_id}/revisions", response_model=ProjectAgreementResponse)
def create_agreement_revision_endpoint(
    agreement_id: str,
    payload: ProjectAgreementAmendmentRequest,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    return create_agreement_revision_version(agreement_id, payload.reason, payload.agreement, actor)


@router.post("/agreements/{agreement_id}/freeze", response_model=ProjectAgreementResponse)
def freeze_agreement_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    return freeze_agreement_for_signing(agreement_id, actor)


@router.post("/agreements/{agreement_id}/signing-session", response_model=ProjectAgreementResponse)
def signing_session_endpoint(
    agreement_id: str,
    payload: AgreementSigningSessionPayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectAgreementResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return initiate_signing_session(agreement_id, payload, actor)


@router.get("/agreements/{agreement_id}/signatures", response_model=list[AgreementSignatureDetail])
def list_agreement_signatures_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[AgreementSignatureDetail]:
    return list_agreement_signatures(agreement_id, actor)


@router.post("/agreements/{agreement_id}/activate-project", response_model=ExecutionStatusResponse)
def activate_project_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ExecutionStatusResponse:
    return activate_project_from_agreement(agreement_id, actor)


@router.get("/clarification-sessions/{session_id}/execution-status", response_model=ExecutionStatusResponse)
def execution_status_endpoint(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(current_user),
) -> ExecutionStatusResponse:
    return get_session_execution_status(session_id, actor)


@router.post("/agreements/{agreement_id}/amendments", response_model=FormalAmendmentDetail, status_code=status.HTTP_201_CREATED)
def create_amendment_endpoint(
    agreement_id: str,
    payload: CreateFormalAmendmentPayload,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> FormalAmendmentDetail:
    return create_formal_amendment(agreement_id, payload, actor)


@router.get("/agreements/{agreement_id}/amendments", response_model=list[FormalAmendmentDetail])
def list_amendments_endpoint(
    agreement_id: str,
    actor: AuthUser = Depends(current_user),
) -> list[FormalAmendmentDetail]:
    return list_formal_amendments(agreement_id, actor)


@router.post("/amendments/{amendment_id}/signing-session", response_model=FormalAmendmentDetail)
def sign_amendment_endpoint(
    amendment_id: str,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> FormalAmendmentDetail:
    return sign_formal_amendment(amendment_id, actor)


@router.post("/signature-providers/{provider}/webhook")
async def signature_provider_webhook_endpoint(
    provider: str,
    request: Request,
    x_signature_sha256: str | None = Header(default=None),
) -> dict[str, str]:
    import os

    raw_body = await request.body()
    secret = os.getenv("SIGNATURE_WEBHOOK_SECRET")
    if not verify_provider_webhook_signature(
        raw_body=raw_body,
        signature_header=x_signature_sha256,
        secret=secret,
    ):
        raise HTTPException(status_code=401, detail="Invalid signature provider webhook")
    return {"status": "accepted", "provider": provider}
