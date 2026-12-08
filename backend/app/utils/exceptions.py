"""Custom exceptions and global exception handlers.

All errors returned by the API share one shape so the frontend can handle them uniformly:

{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human readable message",
    "details": ...   # optional
  }
}
"""

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.request_context import current_request_id

logger = logging.getLogger("briefready")


class BriefReadyException(Exception):
    """Base exception for all application-level errors."""

    status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    code: str = "INTERNAL_ERROR"

    def __init__(self, message: str = "An unexpected error occurred", details: Any = None):
        self.message = message
        self.details = details
        super().__init__(message)


class InvalidInputError(BriefReadyException):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "INVALID_INPUT"


class NotFoundError(BriefReadyException):
    status_code = status.HTTP_404_NOT_FOUND
    code = "NOT_FOUND"


class ForbiddenError(BriefReadyException):
    status_code = status.HTTP_403_FORBIDDEN
    code = "FORBIDDEN"


class ConflictError(BriefReadyException):
    status_code = status.HTTP_409_CONFLICT
    code = "CONFLICT"


class AIProcessingError(BriefReadyException):
    """Raised when Abhishek's AI module fails or returns an invalid response."""

    status_code = status.HTTP_502_BAD_GATEWAY
    code = "AI_PROCESSING_ERROR"


class AIProviderError(BriefReadyException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "AI_PROVIDER_UNAVAILABLE"


class StructuredOutputError(BriefReadyException):
    status_code = status.HTTP_502_BAD_GATEWAY
    code = "AI_OUTPUT_INVALID"


class EvidenceValidationError(BriefReadyException):
    """Raised when Aditya's evidence validation module fails."""

    status_code = status.HTTP_502_BAD_GATEWAY
    code = "EVIDENCE_VALIDATION_ERROR"


class DatabaseError(BriefReadyException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "DATABASE_ERROR"


def _error_response(
    status_code: int,
    code: str,
    message: str,
    details: Any = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {"error": {"code": code, "message": message, "request_id": current_request_id()}}
    if details is not None:
        body["error"]["details"] = details
    return JSONResponse(status_code=status_code, content=body, headers=headers)


async def briefready_exception_handler(request: Request, exc: BriefReadyException) -> JSONResponse:
    logger.warning("%s on %s %s: %s", exc.code, request.method, request.url.path, exc.message,
                   extra={"request_id": current_request_id()})
    return _error_response(exc.status_code, exc.code, exc.message, exc.details)


async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    code = {
        404: "NOT_FOUND",
        405: "METHOD_NOT_ALLOWED",
        429: "RATE_LIMITED",
    }.get(exc.status_code, "HTTP_ERROR")
    return _error_response(exc.status_code, code, str(exc.detail), headers=exc.headers)


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    details = [
        {
            "field": ".".join(str(loc) for loc in err.get("loc", []) if loc != "body"),
            "message": err.get("msg"),
        }
        for err in exc.errors()
    ]
    return _error_response(
        status.HTTP_422_UNPROCESSABLE_CONTENT, "VALIDATION_ERROR", "Request validation failed", details
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return _error_response(
        status.HTTP_500_INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "An unexpected error occurred"
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(BriefReadyException, briefready_exception_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)
