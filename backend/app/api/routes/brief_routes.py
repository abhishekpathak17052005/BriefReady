import logging
import traceback
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import ValidationError

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.brief_schema import BriefGenerationRequest, BriefResponse
from app.services.brief_service import BriefPersistenceError, create_brief
from app.api.dependencies import require_client_or_admin, require_csrf
from app.schemas.auth_schema import AuthUser
from app.security.rate_limit import enforce_ai_rate_limit

ERROR_LOG_PATH = Path(__file__).resolve().parents[3] / "logs" / "briefready-errors.log"


class _RedactingTracebackFormatter(logging.Formatter):
    """Keep traceback frames and type while withholding exception contents."""

    def formatException(self, exc_info) -> str:
        exception_type, _, tb = exc_info
        stack = "".join(traceback.format_tb(tb)) if tb is not None else ""
        return f"Traceback (most recent call last):\n{stack}{exception_type.__name__}: <details redacted>"


logger = logging.getLogger("briefready.diagnostics.brief_routes")
logger.setLevel(logging.ERROR)
logger.propagate = False


def _configure_diagnostic_logger() -> None:
    """Attach one local file handler without allowing duplicate handlers."""
    ERROR_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    expected_path = str(ERROR_LOG_PATH.resolve())
    if any(
        isinstance(handler, logging.FileHandler) and handler.baseFilename == expected_path
        for handler in logger.handlers
    ):
        return

    # This dedicated logger owns its handlers; replace stale handlers if the
    # configured target changed (for example, during a test).
    for handler in list(logger.handlers):
        logger.removeHandler(handler)
        handler.close()

    handler = logging.FileHandler(ERROR_LOG_PATH, encoding="utf-8")
    handler.setFormatter(
        _RedactingTracebackFormatter("%(asctime)s %(levelname)s %(name)s %(message)s")
    )
    logger.addHandler(handler)

router = APIRouter(prefix="/briefs", tags=["briefs"])


@router.post("/generate", response_model=BriefResponse, status_code=201)
async def generate_project_brief(
    payload: BriefGenerationRequest,
    request: Request,
    actor: AuthUser = Depends(require_client_or_admin),
    _: None = Depends(require_csrf),
) -> BriefResponse:
    enforce_ai_rate_limit(request, actor.id)
    try:
        return await create_brief(payload.project_description, actor)
    except IntegrationUnavailable as exc:
        raise HTTPException(status_code=503, detail="AI brief service is unavailable") from exc
    except ValidationError as exc:
        _configure_diagnostic_logger()
        logger.error(
            "AI module returned an invalid brief schema (%s)\n%s",
            type(exc).__name__,
            "".join(traceback.format_tb(exc.__traceback__)),
        )
        raise HTTPException(status_code=502, detail="AI module returned an invalid brief schema") from exc
    except BriefPersistenceError as exc:
        raise HTTPException(status_code=503, detail="Brief storage is unavailable") from exc
    except Exception as exc:
        _configure_diagnostic_logger()
        logger.exception("Brief generation failed")
        raise HTTPException(status_code=502, detail="Brief generation or evidence validation failed") from exc
