from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.services.project_deletion_service import ProjectDeletionResponse, delete_project_session
from app.security.rate_limit import enforce_ai_rate_limit
from typing import Literal

from app.security.resource_access import SessionIdentifier

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    CreateClarificationSessionRequest,
    ExplainClarificationRequest,
    PlainLanguageExplanation,
    RequirementsOutputContract,
    SubmitClarificationAnswerRequest,
    UpdateClarificationBriefRequest,
    DiscoveryRecommendationResponse,
    DiscoverySummaryResponse,
    ProjectListResponse,
)
from app.schemas.clarification_brief_schema import (
    ClarificationBriefResponse,
    UpdateBriefSectionApprovalsRequest,
)
from app.services.clarification_brief_service import (
    generate_brief_technology_suggestions,
    generate_brief_from_clarification_session,
    get_generated_clarification_brief,
    update_clarification_brief_approvals,
    update_generated_clarification_brief,
)
from app.services.clarification_session_service import (
    SessionConflictError,
    create_clarification_session,
    get_clarification_session,
    get_discovery_summary,
    get_requirements_output_contract,
    request_ai_decision_recommendation,
    submit_clarification_answer,
    list_clarification_sessions,
)
from app.services.clarification_explanation_service import explain_session_term
from app.api.dependencies import (
    require_csrf,
    require_client_or_admin,
    require_project_owner_or_admin,
    require_project_read_access,
)
from app.schemas.auth_schema import (
    AuthUser,
    FreelancerAssignmentsRequest,
    MessageResponse,
    ProjectAssignmentsResponse,
)
from app.services.clarification_session_service import (
    get_session_freelancer_assignments,
    update_session_freelancer_assignments,
)
from app.security.authentication import current_user

router = APIRouter(prefix="/clarification-sessions", tags=["clarification sessions"])


@router.get("", response_model=ProjectListResponse)
def list_sessions(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=20, ge=1, le=100),
    project_status: Literal["in_progress", "complete"] | None = Query(default=None, alias="status"),
    scope: Literal["all", "legacy", "owned"] = "all",
    actor: AuthUser = Depends(current_user),
) -> ProjectListResponse:
    return list_clarification_sessions(
        actor,
        offset=offset,
        limit=limit,
        status_filter=project_status,
        scope=scope,
    )


@router.post("", response_model=ClarificationSessionResponse, status_code=status.HTTP_201_CREATED)
async def create_session(
    payload: CreateClarificationSessionRequest,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationSessionResponse:
    enforce_ai_rate_limit(request, actor.id)
    sections = [payload.project_description.strip()]
    if payload.structured_inputs:
        si = payload.structured_inputs
        for label, val in (
            ("Objectives", si.objectives),
            ("Expected Functionalities", si.expected_functionalities),
            ("Target Audience", si.target_audience),
            ("Business Requirements", si.business_requirements),
            ("Additional Instructions", si.additional_instructions),
        ):
            if val and val.strip():
                sections.append(f"[{label}]\n{val.strip()}")
    if payload.voice_transcript and payload.voice_transcript.strip():
        sections.append(f"[Voice Transcript]\n{payload.voice_transcript.strip()}")
    for ref in payload.website_references:
        ref_parts = [f"URL: {ref.url}"]
        if ref.title:
            ref_parts.append(f"Title: {ref.title}")
        if ref.typography:
            ref_parts.append(f"Typography: {', '.join(ref.typography)}")
        if ref.color_palette:
            ref_parts.append(f"Colors: {', '.join(ref.color_palette)}")
        if ref.navigation_items:
            ref_parts.append(f"Navigation: {', '.join(ref.navigation_items)}")
        if ref.visual_direction:
            ref_parts.append(f"Notes: {ref.visual_direction}")
        sections.append("[Reference Website]\n" + " | ".join(ref_parts))
    if payload.attachment_file_ids:
        from app.services.project_input_service import get_authorized_file_record

        for fid in payload.attachment_file_ids:
            try:
                doc, _ = get_authorized_file_record(fid, actor)
                extracted = str(doc.get("extracted_text") or "").strip()
                if extracted:
                    sections.append(f"[{str(doc.get('category', 'file')).upper()}: {doc.get('filename')}]\n{extracted[:3000]}")
            except Exception:
                continue
    combined_description = "\n\n".join(sections)[:20000]
    try:
        return await create_clarification_session(combined_description, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc


@router.put("/{session_id}/answers/{question_id}", response_model=ClarificationSessionResponse)
async def update_answer(
    session_id: SessionIdentifier,
    question_id: str,
    payload: SubmitClarificationAnswerRequest,
    request: Request,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationSessionResponse:
    enforce_ai_rate_limit(request, actor.id)
    try:
        return await submit_clarification_answer(session_id, question_id, payload, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail="Clarification session changed; retrieve it and retry") from exc


@router.get("/{session_id}", response_model=ClarificationSessionResponse)
async def retrieve_session(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> ClarificationSessionResponse:
    return await get_clarification_session(session_id, actor)


@router.post("/{session_id}/explain", response_model=PlainLanguageExplanation)
async def explain_session_term_route(
    session_id: SessionIdentifier,
    payload: ExplainClarificationRequest,
    request: Request,
    actor: AuthUser = Depends(require_project_read_access),
    _: None = Depends(require_csrf),
) -> PlainLanguageExplanation:
    enforce_ai_rate_limit(request, actor.id)
    try:
        return await explain_session_term(session_id, payload, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI explanation service is unavailable") from exc


@router.get("/{session_id}/brief", response_model=ClarificationBriefResponse)
async def retrieve_session_brief(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> ClarificationBriefResponse:
    return await get_generated_clarification_brief(session_id, actor)


@router.post("/{session_id}/brief/technical-suggestions", response_model=ClarificationBriefResponse)
async def generate_session_brief_technology_suggestions(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationBriefResponse:
    try:
        return await generate_brief_technology_suggestions(session_id, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI technology suggestion service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail="Brief changed while suggestions were being generated; retry") from exc


@router.post("/{session_id}/generate-brief", response_model=ClarificationBriefResponse)
async def generate_session_brief(
    session_id: SessionIdentifier,
    request: Request,
    allow_unresolved: bool = Query(default=False),
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationBriefResponse:
    enforce_ai_rate_limit(request, actor.id)
    try:
        return await generate_brief_from_clarification_session(
            session_id,
            actor,
            allow_unresolved=allow_unresolved,
        )
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail="Clarification session changed; retry generation") from exc


@router.put("/{session_id}/brief", response_model=ClarificationBriefResponse)
async def update_session_brief(
    session_id: SessionIdentifier,
    request: UpdateClarificationBriefRequest,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationBriefResponse:
    return await update_generated_clarification_brief(session_id, request, actor)


@router.patch("/{session_id}/brief/approvals", response_model=ClarificationBriefResponse)
async def update_session_brief_approvals(
    session_id: SessionIdentifier,
    request: UpdateBriefSectionApprovalsRequest,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ClarificationBriefResponse:
    return await update_clarification_brief_approvals(session_id, request, actor)


@router.get("/{session_id}/requirements-contract", response_model=RequirementsOutputContract)
async def retrieve_requirements_contract(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> RequirementsOutputContract:
    return await get_requirements_output_contract(session_id, actor)


@router.put("/{session_id}/assignments", response_model=MessageResponse)
async def update_assignments(
    session_id: SessionIdentifier,
    request: FreelancerAssignmentsRequest,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> MessageResponse:
    try:
        update_session_freelancer_assignments(session_id, request.assigned_freelancer_ids, actor)
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return MessageResponse(message="Project assignments updated")


@router.get("/{session_id}/assignments", response_model=ProjectAssignmentsResponse)
def retrieve_assignments(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_owner_or_admin),
) -> ProjectAssignmentsResponse:
    return get_session_freelancer_assignments(session_id, actor)


@router.post(
    "/{session_id}/questions/{question_id}/recommend",
    response_model=DiscoveryRecommendationResponse,
)
async def recommend_question_decision_endpoint(
    session_id: SessionIdentifier,
    question_id: str,
    http_request: Request,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> DiscoveryRecommendationResponse:
    enforce_ai_rate_limit(http_request, actor.id)
    return await request_ai_decision_recommendation(session_id, question_id, actor)


@router.get("/{session_id}/discovery-summary", response_model=DiscoverySummaryResponse)
def retrieve_discovery_summary(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_read_access),
) -> DiscoverySummaryResponse:
    return get_discovery_summary(session_id, actor)


@router.delete("/{session_id}", response_model=ProjectDeletionResponse)
def delete_clarification_session_endpoint(
    session_id: SessionIdentifier,
    actor: AuthUser = Depends(require_project_owner_or_admin),
    _: None = Depends(require_csrf),
) -> ProjectDeletionResponse:
    return delete_project_session(session_id, actor)
