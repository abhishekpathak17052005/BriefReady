"""Tests for Phase 1 Multi-Modal Inputs, Phase 2 E2EE Meetings, and Phase 3 Agreement Execution Lock."""

import base64
from datetime import datetime, timedelta, timezone
import os
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.api.dependencies import require_csrf
from app.main import app
from app.security.authentication import current_user
from app.security.rate_limit import reset_rate_limiters
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER, TEST_OTHER_CLIENT
from tests.test_project_requests import MemoryCollection, _build_env, _patches

SESSION_ID = "11111111-1111-4111-8111-111111111111"


def test_multimodal_file_upload_ssrf_guard_and_access_control(tmp_path):
    reset_rate_limiters()
    files_col = MemoryCollection(unique_tuples=[("file_id",)])
    app.dependency_overrides[current_user] = lambda: TEST_CLIENT
    app.dependency_overrides[require_csrf] = lambda: None

    with (
        patch("app.services.project_input_service.project_input_files_collection", return_value=files_col),
        patch("app.services.project_input_service.UPLOAD_ROOT", tmp_path),
    ):
        client = TestClient(app)

        # 1. Valid TXT upload extracts text and downloads securely
        b64 = base64.b64encode(b"User login with SSO and role permissions").decode("ascii")
        up = client.post(
            "/api/v1/project-inputs/upload",
            json={
                "filename": "notes.txt",
                "content_type": "text/plain",
                "category": "document",
                "data_base64": b64,
            },
        )
        assert up.status_code == 201, up.text
        file_id = up.json()["file_id"]
        assert up.json()["extraction_status"] == "extracted"
        assert "SSO" in up.json()["extracted_text"]

        dl = client.get(f"/api/v1/project-inputs/files/{file_id}")
        assert dl.status_code == 200
        assert b"SSO" in dl.content

        # Other user cannot download
        app.dependency_overrides[current_user] = lambda: TEST_OTHER_CLIENT
        assert client.get(f"/api/v1/project-inputs/files/{file_id}").status_code == 404

        # 2. Invalid extension rejected
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        bad_ext = client.post(
            "/api/v1/project-inputs/upload",
            json={
                "filename": "payload.exe",
                "content_type": "text/plain",
                "category": "document",
                "data_base64": b64,
            },
        )
        assert bad_ext.status_code == 422

        # 3. SSRF private/localhost URLs blocked
        for blocked in ("http://localhost:8000/health", "http://127.0.0.1:5173/", "http://169.254.169.254/latest"):
            res = client.post("/api/v1/project-inputs/analyze-url", json={"url": blocked})
            assert res.status_code == 422, blocked

    app.dependency_overrides.clear()


def test_e2ee_meetings_scheduling_signaling_and_isolation():
    reset_rate_limiters()
    env = _build_env()
    meetings_col = MemoryCollection()
    ps = _patches(env) + [
        patch("app.services.meeting_service.project_request_meetings_collection", return_value=meetings_col),
    ]
    for p in ps:
        p.start()
    try:
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        app.dependency_overrides[require_csrf] = lambda: None
        http = TestClient(app)

        req_res = http.post(
            f"/api/v1/clarification-sessions/{SESSION_ID}/project-requests",
            json={"freelancer_id": TEST_FREELANCER.id},
        )
        req_id = req_res.json()["request_id"]

        start = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        sched = http.post(
            f"/api/v1/project-requests/{req_id}/meetings",
            json={"title": "Scope & Architecture Sync", "scheduled_start": start, "duration_minutes": 45},
        )
        assert sched.status_code == 201, sched.text
        meeting = sched.json()
        assert meeting["e2ee_protocol"] == "Signaling-Only-No-Server-Media"
        assert meeting["status"] == "PROPOSED"
        assert meeting["server_media_access"] is False
        assert meeting["recording_enabled"] is False
        assert meeting["ai_analysis_enabled"] is False
        meeting_id = meeting["meeting_id"]

        # Invited freelancer accepts meeting -> SCHEDULED, then relays WebRTC signal
        app.dependency_overrides[current_user] = lambda: TEST_FREELANCER
        acc_m = http.post(f"/api/v1/project-requests/{req_id}/meetings/{meeting_id}/accept")
        assert acc_m.status_code == 200
        assert acc_m.json()["status"] == "SCHEDULED"
        sig = http.post(
            f"/api/v1/project-requests/{req_id}/meetings/{meeting_id}/signal",
            json={"signal_type": "offer", "payload": "v=0\r\no=- 123 2 IN IP4 127.0.0.1"},
        )
        assert sig.status_code == 200
        assert len(sig.json()["signals"]) == 1

        # Unrelated user blocked
        app.dependency_overrides[current_user] = lambda: TEST_OTHER_CLIENT
        assert http.get(f"/api/v1/project-requests/{req_id}/meetings").status_code == 404

        # Cancel meeting
        app.dependency_overrides[current_user] = lambda: TEST_CLIENT
        cancel = http.patch(f"/api/v1/project-requests/{req_id}/meetings/{meeting_id}/cancel")
        assert cancel.status_code == 200
        assert cancel.json()["status"] == "CANCELLED"
    finally:
        app.dependency_overrides.clear()
        for p in ps:
            p.stop()
