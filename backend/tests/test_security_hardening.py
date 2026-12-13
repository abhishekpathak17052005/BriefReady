"""Security hardening regression tests for session revocation, CSRF, rate limits, headers, and error sanitization."""

import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_client_or_admin, require_csrf
from app.integrations.ai_integration import IntegrationUnavailable
from app.main import app
from app.security import authentication
from app.security.rate_limit import (
    enforce_ai_rate_limit,
    enforce_messaging_rate_limit,
    reset_rate_limiters,
)
from tests.auth_test_helpers import TEST_CLIENT


def test_authentication_rechecks_active_user_for_each_request() -> None:
    sessions = SimpleNamespace(
        find_one=Mock(return_value={"user_id": TEST_CLIENT.id})
    )
    users = SimpleNamespace(
        find_one=Mock(
            side_effect=[
                {
                    "_id": TEST_CLIENT.id,
                    "full_name": TEST_CLIENT.full_name,
                    "email": TEST_CLIENT.email,
                    "role": TEST_CLIENT.role,
                    "status": "ACTIVE",
                },
                None,
            ]
        )
    )
    with patch("app.security.authentication.mongodb.auth_sessions_collection", return_value=sessions), patch(
        "app.security.authentication.mongodb.users_collection", return_value=users
    ):
        assert authentication.current_user("tok-1").id == TEST_CLIENT.id
        try:
            authentication.current_user("tok-1")
            raise AssertionError("Expected a deactivated account session to be rejected")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 401

    assert sessions.find_one.call_count == 2
    assert users.find_one.call_count == 2


def test_freelancer_recommendations_requires_csrf() -> None:
    app.dependency_overrides[require_client_or_admin] = lambda: TEST_CLIENT
    try:
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.post(
                "/api/v1/freelancers/recommendations",
                json={"project_description": "A sufficiently long project description for recommendations."},
            )
            assert response.status_code == 403
    finally:
        app.dependency_overrides.pop(require_client_or_admin, None)


def test_ai_and_messaging_rate_limiters_enforce_limits() -> None:
    reset_rate_limiters()
    fake_request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
    try:
        for _ in range(30):
            enforce_ai_rate_limit(fake_request, "user-1")
        try:
            enforce_ai_rate_limit(fake_request, "user-1")
            raise AssertionError("Expected 429 from AI rate limiter")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 429
            assert "Retry-After" in getattr(exc, "headers", {})

        for _ in range(60):
            enforce_messaging_rate_limit(fake_request, "user-1")
        try:
            enforce_messaging_rate_limit(fake_request, "user-1")
            raise AssertionError("Expected 429 from messaging rate limiter")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 429
    finally:
        reset_rate_limiters()


def test_payload_size_limit_and_security_headers() -> None:
    with TestClient(app, raise_server_exceptions=False) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.headers.get("x-content-type-options") == "nosniff"
        assert health.headers.get("x-frame-options") == "DENY"
        assert health.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
        assert "camera=()" in (health.headers.get("permissions-policy") or "")

        oversized = client.post(
            "/api/v1/auth/login",
            headers={"Content-Length": "2000000"},
            content=b"{}",
        )
        assert oversized.status_code == 413
        assert oversized.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_brief_routes_sanitizes_service_unavailable_errors() -> None:
    reset_rate_limiters()
    with patch.dict(
        app.dependency_overrides,
        {
            require_client_or_admin: lambda: TEST_CLIENT,
            require_csrf: lambda: None,
        },
    ), patch(
        "app.api.routes.brief_routes.create_brief",
        new=AsyncMock(side_effect=IntegrationUnavailable("Internal secret endpoint https://internal.local/v1")),
    ):
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.post(
                "/api/v1/briefs/generate",
                json={"project_description": "Build an invoicing dashboard for small teams."},
            )
    assert response.status_code == 503
    assert response.json()["error"]["message"] == "AI brief service is unavailable"
    assert "internal.local" not in response.text
