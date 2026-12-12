"""Routes for multi-modal project inputs: file uploads, voice transcription, and website reference analysis."""

from uuid import UUID

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import FileResponse

from app.api.dependencies import current_user, require_client_or_admin, require_csrf
from app.schemas.auth_schema import AuthUser
from app.schemas.project_input_schema import (
    AnalyzeWebsiteReferencePayload,
    ProjectInputFileResponse,
    UploadProjectFilePayload,
    WebsiteReferenceSummary,
)
from app.security.rate_limit import enforce_ai_rate_limit, enforce_messaging_rate_limit
from app.services.project_input_service import (
    analyze_reference_website,
    get_authorized_file_record,
    process_and_store_file,
)

router = APIRouter(prefix="/project-inputs", tags=["Project Inputs"])


@router.post(
    "/upload",
    response_model=ProjectInputFileResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_project_input_file(
    payload: UploadProjectFilePayload,
    request: Request,
    actor: AuthUser = Depends(current_user),
    _: None = Depends(require_csrf),
) -> ProjectInputFileResponse:
    enforce_messaging_rate_limit(request, actor.id)
    return await process_and_store_file(payload, actor)


@router.get("/files/{file_id}")
def download_project_input_file(
    file_id: UUID,
    actor: AuthUser = Depends(current_user),
) -> FileResponse:
    doc, path = get_authorized_file_record(str(file_id), actor)
    return FileResponse(
        path=path,
        media_type=str(doc.get("content_type") or "application/octet-stream"),
        filename=str(doc.get("filename") or path.name),
    )


@router.post(
    "/analyze-url",
    response_model=WebsiteReferenceSummary,
)
async def analyze_website_reference_endpoint(
    payload: AnalyzeWebsiteReferencePayload,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> WebsiteReferenceSummary:
    enforce_ai_rate_limit(request, actor.id)
    return await analyze_reference_website(payload.url)
