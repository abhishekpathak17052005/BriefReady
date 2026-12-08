"""Route-level diagnostics must not change safe API errors."""

import logging
import os
import sys
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.routes import brief_routes
from app.api.dependencies import require_client_or_admin, require_csrf
from app.main import app
from app.schemas.brief_schema import GeneratedBrief
from tests.auth_test_helpers import TEST_CLIENT

client = TestClient(app, raise_server_exceptions=False)


@contextmanager
def temporary_error_log(path: Path):
    logger = brief_routes.logger
    previous_handlers = list(logger.handlers)
    previous_level = logger.level
    previous_propagate = logger.propagate
    for handler in previous_handlers:
        logger.removeHandler(handler)
    previous_path = brief_routes.ERROR_LOG_PATH
    brief_routes.ERROR_LOG_PATH = path
    try:
        yield
    finally:
        for handler in list(logger.handlers):
            logger.removeHandler(handler)
            handler.close()
        brief_routes.ERROR_LOG_PATH = previous_path
        logger.setLevel(previous_level)
        logger.propagate = previous_propagate
        for handler in previous_handlers:
            logger.addHandler(handler)


def test_unexpected_generation_error_is_logged_and_response_stays_safe(tmp_path: Path) -> None:
    log_path = tmp_path / "new" / "logs" / "briefready-errors.log"
    fake_sensitive_error = "API_KEY=fake-secret request body=private project details"
    with temporary_error_log(log_path):
        with patch.dict(app.dependency_overrides, {
            require_client_or_admin: lambda: TEST_CLIENT,
            require_csrf: lambda: None,
        }), patch(
            "app.api.routes.brief_routes.create_brief",
            new=AsyncMock(side_effect=RuntimeError(fake_sensitive_error)),
        ):
            response = client.post(
                "/api/v1/briefs/generate",
                json={"project_description": "I need an ecommerce website"},
            )
        logged = log_path.read_text(encoding="utf-8")

    assert response.status_code == 502
    assert response.json()["error"] == {
        "code": "HTTP_ERROR",
        "message": "Brief generation or evidence validation failed",
        "request_id": response.headers["x-request-id"],
    }
    assert "Brief generation failed" in logged
    assert "RuntimeError" in logged
    assert "Traceback (most recent call last)" in logged
    assert "brief_routes.py" in logged
    assert "<details redacted>" in logged
    assert "fake-secret" not in logged
    assert "private project details" not in logged
    assert fake_sensitive_error not in response.text


def test_schema_validation_traceback_is_logged_without_input_values(tmp_path: Path) -> None:
    private_input = "private client project detail"
    invalid_brief = {"project_description": private_input}
    try:
        GeneratedBrief.model_validate(invalid_brief)
    except ValidationError as exc:
        validation_error = exc
    else:  # pragma: no cover - the intentionally invalid value must fail validation
        raise AssertionError("Expected GeneratedBrief validation to fail")

    log_path = tmp_path / "logs" / "briefready-errors.log"
    with temporary_error_log(log_path):
        with patch.dict(app.dependency_overrides, {
            require_client_or_admin: lambda: TEST_CLIENT,
            require_csrf: lambda: None,
        }), patch(
            "app.api.routes.brief_routes.create_brief",
            new=AsyncMock(side_effect=validation_error),
        ):
            response = client.post(
                "/api/v1/briefs/generate",
                json={"project_description": "I need an ecommerce website"},
            )
        logged = log_path.read_text(encoding="utf-8")

    assert response.status_code == 502
    assert response.json()["error"] == {
        "code": "HTTP_ERROR",
        "message": "AI module returned an invalid brief schema",
        "request_id": response.headers["x-request-id"],
    }
    assert "AI module returned an invalid brief schema" in logged
    assert "ValidationError" in logged
    assert "brief_routes.py" in logged
    assert "private client project detail" not in logged
    assert "private client project detail" not in response.text
