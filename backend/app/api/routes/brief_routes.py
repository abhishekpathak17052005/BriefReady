from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.brief_schema import BriefGenerationRequest, BriefResponse
from app.services.brief_service import BriefPersistenceError, create_brief

router = APIRouter(prefix="/briefs", tags=["briefs"])


@router.post("/generate", response_model=BriefResponse, status_code=201)
async def generate_project_brief(request: BriefGenerationRequest) -> BriefResponse:
    try:
        return await create_brief(request.project_description)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValidationError as exc:
        raise HTTPException(status_code=502, detail="AI module returned an invalid brief schema") from exc
    except BriefPersistenceError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Brief generation or evidence validation failed") from exc
