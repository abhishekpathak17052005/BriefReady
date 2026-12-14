"""Module 1 smoke tests. Run from backend/:  .venv/Scripts/python.exe tests/test_module1.py"""

import os
import sys
from importlib.machinery import ModuleSpec
from threading import Event
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from app.main import app
from app.utils.exceptions import AIProcessingError

client = TestClient(app, raise_server_exceptions=False)


@app.get("/_test/ai-error", include_in_schema=False)
async def _ai_error():
    raise AIProcessingError("AI module returned invalid JSON")


@app.get("/_test/crash", include_in_schema=False)
async def _crash():
    raise RuntimeError("boom")


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "message": "BriefReady backend is running"}


def test_health_responds_while_optional_knowledge_is_initializing():
    started = Event()
    release = Event()
    finished = Event()

    def initialize_knowledge():
        started.set()
        release.wait(timeout=5)
        finished.set()

    with (
        patch("app.main.connect"),
        patch("app.main.close"),
        patch("app.main.close_qdrant"),
        patch("app.main.get_gemini_model"),
        patch("app.main.seed_demo_accounts", return_value=(0, 0)),
        patch("app.main._initialize_optional_knowledge", side_effect=initialize_knowledge),
        TestClient(app) as running_client,
    ):
        try:
            assert started.wait(timeout=2)
            assert running_client.get("/health").status_code == 200
            assert not finished.is_set()
        finally:
            release.set()


def test_service_health_detects_spacy_without_importing_it():
    class SpacyProbe:
        def find_spec(self, fullname, path=None, target=None):
            if fullname == "spacy":
                return ModuleSpec(fullname, self)
            return None

        def create_module(self, spec):
            raise AssertionError("Service health must not import spaCy")

    with patch.dict(sys.modules):
        sys.modules.pop("spacy", None)
        with patch.object(sys, "meta_path", [SpacyProbe(), *sys.meta_path]):
            response = client.get("/api/v1/health/services")
        assert response.status_code == 200
        assert response.json()["bert"]["spacy_available"] is True
        assert "spacy" not in sys.modules


def test_cors_preflight_allowed():
    r = client.options(
        "/health",
        headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"},
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_cors_disallowed_origin():
    r = client.get("/health", headers={"Origin": "http://evil.com"})
    assert "access-control-allow-origin" not in r.headers


def test_404_format():
    r = client.get("/does-not-exist")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


def test_custom_exception_format():
    r = client.get("/_test/ai-error")
    assert r.status_code == 502
    assert r.json()["error"] == {
        "code": "AI_PROCESSING_ERROR",
        "message": "AI module returned invalid JSON",
        "request_id": r.headers["x-request-id"],
    }


def test_unhandled_exception_hidden():
    r = client.get("/_test/crash")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "boom" not in r.text


def test_docs_available():
    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print(f"PASS {name}")
    print("All Module 1 tests passed")
