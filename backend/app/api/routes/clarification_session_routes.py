from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    CreateClarificationSessionRequest,
    SubmitClarificationAnswerRequest,
    UpdateClarificationBriefRequest,
)
from app.schemas.clarification_brief_schema import ClarificationBriefResponse
from app.services.clarification_brief_service import (
    generate_brief_from_clarification_session,
    update_generated_clarification_brief,
)
from app.services.clarification_session_service import (
    SessionConflictError,
    create_clarification_session,
    get_clarification_session,
    submit_clarification_answer,
)

router = APIRouter(prefix="/clarification-sessions", tags=["clarification sessions"])


@router.post("", response_model=ClarificationSessionResponse, status_code=status.HTTP_201_CREATED)
async def create_session(request: CreateClarificationSessionRequest) -> ClarificationSessionResponse:
    try:
        return await create_clarification_session(request.project_description)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc


@router.put("/{session_id}/answers/{question_id}", response_model=ClarificationSessionResponse)
async def update_answer(
    session_id: UUID,
    question_id: str,
    request: SubmitClarificationAnswerRequest,
) -> ClarificationSessionResponse:
    try:
        return await submit_clarification_answer(session_id, question_id, request)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail="Clarification session changed; retrieve it and retry") from exc


@router.get("/{session_id}", response_model=ClarificationSessionResponse)
async def retrieve_session(session_id: UUID) -> ClarificationSessionResponse:
    return await get_clarification_session(session_id)


@router.post("/{session_id}/generate-brief", response_model=ClarificationBriefResponse)
async def generate_session_brief(session_id: UUID) -> ClarificationBriefResponse:
    try:
        return await generate_brief_from_clarification_session(session_id)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI clarification service is unavailable") from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail="Clarification session changed; retry generation") from exc


@router.put("/{session_id}/brief", response_model=ClarificationBriefResponse)
async def update_session_brief(
    session_id: UUID,
    request: UpdateClarificationBriefRequest,
) -> ClarificationBriefResponse:
    return await update_generated_clarification_brief(session_id, request)
