from __future__ import annotations

from contextlib import ExitStack
from copy import deepcopy
from datetime import datetime, timezone
import re
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.config import Settings, evaluate_production_readiness, production_readiness_issues
from app.core.security import hash_password
from app.main import app


def _match_filter(doc: dict, filt: dict) -> bool:
    for key, expected in filt.items():
        if key == "$or":
            if not any(_match_filter(doc, clause) for clause in expected):
                return False
            continue
        actual = doc.get(key)
        if isinstance(expected, dict):
            if "$exists" in expected:
                exists = key in doc
                if exists != bool(expected["$exists"]):
                    return False
            if "$regex" in expected:
                flags = re.IGNORECASE if "i" in str(expected.get("$options", "")) else 0
                if not re.search(expected["$regex"], str(actual or ""), flags):
                    return False
            if "$in" in expected:
                if actual not in expected["$in"]:
                    return False
            if "$ne" in expected:
                if actual == expected["$ne"]:
                    return False
            if "$gt" in expected:
                if actual is None or actual <= expected["$gt"]:
                    return False
            if "$gte" in expected:
                if actual is None or actual < expected["$gte"]:
                    return False
            if "$lt" in expected:
                if actual is None or actual >= expected["$lt"]:
                    return False
        else:
            if isinstance(actual, list) and not isinstance(expected, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
    return True


def _apply_projection(doc: dict, projection: dict | None) -> dict:
    copied = deepcopy(doc)
    if not projection:
        return copied
    include_keys = {k for k, v in projection.items() if v}
    if not include_keys:
        return copied
    result = {}
    if "_id" in copied and projection.get("_id", 1):
        result["_id"] = copied["_id"]
    for key in include_keys:
        if key in copied:
            result[key] = copied[key]
    return result


class _MemoryCursor:
    def __init__(self, docs: list[dict]):
        self._docs = list(docs)

    def sort(self, spec):
        if isinstance(spec, list):
            for field, direction in reversed(spec):
                reverse = direction < 0
                self._docs.sort(key=lambda d: str(d.get(field) or ""), reverse=reverse)
        return self

    def skip(self, count: int):
        self._docs = self._docs[count:]
        return self

    def limit(self, count: int):
        self._docs = self._docs[:count]
        return self

    def __iter__(self):
        return iter(self._docs)


class AdminMemoryCollection:
    def __init__(self, initial: list[dict] | None = None):
        self.docs: dict[str, dict] = {}
        for item in initial or []:
            self.docs[str(item["_id"])] = deepcopy(item)

    def create_index(self, *args, **kwargs):
        return "ok"

    def count_documents(self, filt: dict) -> int:
        return sum(1 for d in self.docs.values() if _match_filter(d, filt))

    def find_one(self, filt: dict, projection: dict | None = None):
        for doc in self.docs.values():
            if _match_filter(doc, filt):
                return _apply_projection(doc, projection)
        return None

    def find(self, filt: dict, projection: dict | None = None):
        matched = [_apply_projection(d, projection) for d in self.docs.values() if _match_filter(d, filt)]
        return _MemoryCursor(matched)

    def insert_one(self, doc: dict):
        copied = deepcopy(doc)
        self.docs[str(copied["_id"])] = copied
        return SimpleNamespace(inserted_id=copied["_id"])

    def _apply_update(self, doc: dict, update: dict):
        if "$set" in update:
            for k, v in update["$set"].items():
                doc[k] = deepcopy(v)
        if "$inc" in update:
            for k, v in update["$inc"].items():
                doc[k] = int(doc.get(k, 0)) + int(v)

    def update_one(self, filt: dict, update: dict):
        for key, doc in self.docs.items():
            if _match_filter(doc, filt):
                self._apply_update(doc, update)
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, filt: dict, update: dict):
        matched = 0
        for doc in self.docs.values():
            if _match_filter(doc, filt):
                self._apply_update(doc, update)
                matched += 1
        return SimpleNamespace(matched_count=matched, modified_count=matched)


def _extract_csrf_token(client: TestClient) -> str:
    for name, value in client.cookies.items():
        if "csrf" in name.lower():
            return value
    return ""


def _build_env():
    now = datetime.now(timezone.utc)
    admin_id = str(uuid4())
    client_id = str(uuid4())
    freelancer_id = str(uuid4())
    legacy_session_id = str(uuid4())
    owned_session_id = str(uuid4())

    users_col = AdminMemoryCollection(
        [
            {
                "_id": admin_id,
                "full_name": "Root Admin",
                "email": "admin@example.com",
                "role": "ADMIN",
                "status": "ACTIVE",
                "password_hash": hash_password("AdminPass!234"),
                "created_at": now,
                "updated_at": now,
            },
            {
                "_id": client_id,
                "full_name": "Alice Client",
                "email": "alice@example.com",
                "role": "CLIENT",
                "status": "ACTIVE",
                "password_hash": hash_password("ClientPass!234"),
                "created_at": now,
                "updated_at": now,
            },
            {
                "_id": freelancer_id,
                "full_name": "Bob Freelancer",
                "email": "bob@example.com",
                "role": "FREELANCER",
                "status": "ACTIVE",
                "password_hash": hash_password("FreelancerPass!234"),
                "created_at": now,
                "updated_at": now,
            },
        ]
    )
    auth_sessions_col = AdminMemoryCollection()
    clarification_col = AdminMemoryCollection(
        [
            {
                "_id": legacy_session_id,
                "owner_id": None,
                "assigned_freelancer_ids": [],
                "project_idea": "Legacy project without owner",
                "authorization_revision": 1,
                "created_at": now,
                "updated_at": now,
            },
            {
                "_id": owned_session_id,
                "owner_id": client_id,
                "assigned_freelancer_ids": [freelancer_id],
                "project_idea": "Client owned project",
                "authorization_revision": 1,
                "created_at": now,
                "updated_at": now,
            },
        ]
    )
    assignment_audits_col = AdminMemoryCollection(
        [
            {
                "_id": str(uuid4()),
                "event": "project_freelancer_assignments_updated",
                "actor_id": client_id,
                "actor_role": "CLIENT",
                "session_id": owned_session_id,
                "outcome": "committed",
                "previous_assigned_freelancer_ids": [],
                "new_assigned_freelancer_ids": [freelancer_id],
                "timestamp": now,
            }
        ]
    )
    admin_audits_col = AdminMemoryCollection()

    return {
        "admin_id": admin_id,
        "client_id": client_id,
        "freelancer_id": freelancer_id,
        "legacy_session_id": legacy_session_id,
        "owned_session_id": owned_session_id,
        "users": users_col,
        "auth_sessions": auth_sessions_col,
        "clarification": clarification_col,
        "assignment_audits": assignment_audits_col,
        "admin_audits": admin_audits_col,
    }


def _patches(env):
    return [
        patch("app.database.mongodb.users_collection", lambda: env["users"]),
        patch("app.database.mongodb.auth_sessions_collection", lambda: env["auth_sessions"]),
        patch("app.database.mongodb.clarification_sessions_collection", lambda: env["clarification"]),
        patch("app.database.mongodb.assignment_audit_logs_collection", lambda: env["assignment_audits"]),
        patch("app.database.mongodb.admin_audit_logs_collection", lambda: env["admin_audits"]),
        patch("app.services.admin_service.users_collection", lambda: env["users"]),
        patch("app.services.admin_service.auth_sessions_collection", lambda: env["auth_sessions"]),
        patch("app.services.admin_service.clarification_sessions_collection", lambda: env["clarification"]),
        patch("app.services.admin_service.assignment_audit_logs_collection", lambda: env["assignment_audits"]),
        patch("app.services.admin_service.admin_audit_logs_collection", lambda: env["admin_audits"]),
        patch("app.api.routes.auth_routes.enforce_login_rate_limit", lambda *a, **k: None),
        patch("app.api.routes.auth_routes.record_failed_login", lambda *a, **k: None),
        patch("app.api.routes.auth_routes.clear_failed_login", lambda *a, **k: None),
    ]


def _login(client: TestClient, email: str, password: str) -> str:
    csrf_res = client.get("/api/v1/auth/csrf")
    assert csrf_res.status_code == 200
    csrf = csrf_res.json().get("csrf_token") or _extract_csrf_token(client)
    res = client.post(
        "/api/v1/auth/login",
        headers={"X-CSRF-Token": csrf},
        json={"email": email, "password": password},
    )
    assert res.status_code == 200
    return _extract_csrf_token(client) or csrf


def test_admin_endpoints_enforce_role_and_filters():
    env = _build_env()
    with ExitStack() as stack:
        for p in _patches(env):
            stack.enter_context(p)
        anon = TestClient(app)
        assert anon.get("/api/v1/admin/users").status_code == 401
        assert anon.get("/api/v1/admin/audit-logs").status_code == 401

        client_browser = TestClient(app)
        _login(client_browser, "alice@example.com", "ClientPass!234")
        assert client_browser.get("/api/v1/admin/users").status_code == 403
        assert client_browser.get("/api/v1/admin/audit-logs").status_code == 403

        admin_browser = TestClient(app)
        _login(admin_browser, "admin@example.com", "AdminPass!234")

        directory = admin_browser.get("/api/v1/admin/users?search=bob&role=FREELANCER")
        assert directory.status_code == 200
        body = directory.json()
        assert body["total"] == 1
        assert len(body["items"]) == 1
        item = body["items"][0]
        assert item["email"] == "bob@example.com"
        assert item["assigned_project_count"] == 1
        assert item["owned_project_count"] == 0
        assert "password_hash" not in item


def test_admin_deactivate_revokes_active_sessions_and_blocks_self_deactivation():
    env = _build_env()
    with ExitStack() as stack:
        for p in _patches(env):
            stack.enter_context(p)
        bob_browser = TestClient(app)
        _login(bob_browser, "bob@example.com", "FreelancerPass!234")
        assert bob_browser.get("/api/v1/auth/me").status_code == 200

        admin_browser = TestClient(app)
        csrf = _login(admin_browser, "admin@example.com", "AdminPass!234")
        assert csrf

        # CSRF required on status change
        assert admin_browser.put(
            f"/api/v1/admin/users/{env['freelancer_id']}/status",
            json={"status": "INACTIVE", "reason": "No CSRF"},
        ).status_code == 403

        # Self-deactivation blocked
        self_resp = admin_browser.put(
            f"/api/v1/admin/users/{env['admin_id']}/status",
            headers={"X-CSRF-Token": csrf},
            json={"status": "INACTIVE", "reason": "Self lock test"},
        )
        assert self_resp.status_code == 422

        # Deactivate Bob -> revokes active session immediately
        deactivate_resp = admin_browser.put(
            f"/api/v1/admin/users/{env['freelancer_id']}/status",
            headers={"X-CSRF-Token": csrf},
            json={"status": "INACTIVE", "reason": "Offboarding contract ended"},
        )
        assert deactivate_resp.status_code == 200
        assert deactivate_resp.json()["status"] == "INACTIVE"
        assert bob_browser.get("/api/v1/auth/me").status_code == 401

        # Reactivate Bob -> can sign in again
        reactivate_resp = admin_browser.put(
            f"/api/v1/admin/users/{env['freelancer_id']}/status",
            headers={"X-CSRF-Token": csrf},
            json={"status": "ACTIVE", "reason": "Contract renewed"},
        )
        assert reactivate_resp.status_code == 200
        assert reactivate_resp.json()["status"] == "ACTIVE"
        _login(bob_browser, "bob@example.com", "FreelancerPass!234")


def test_admin_legacy_owner_adoption_and_audit_logs():
    env = _build_env()
    with ExitStack() as stack:
        for p in _patches(env):
            stack.enter_context(p)
        admin_browser = TestClient(app)
        csrf = _login(admin_browser, "admin@example.com", "AdminPass!234")

        # Reject assigning non-CLIENT (freelancer) as legacy owner
        bad_role = admin_browser.post(
            f"/api/v1/admin/projects/{env['legacy_session_id']}/owner",
            headers={"X-CSRF-Token": csrf},
            json={"owner_id": env["freelancer_id"], "reason": "Invalid role adoption"},
        )
        assert bad_role.status_code == 422

        # Reject adopting already-owned project
        already_owned = admin_browser.post(
            f"/api/v1/admin/projects/{env['owned_session_id']}/owner",
            headers={"X-CSRF-Token": csrf},
            json={"owner_id": env["client_id"], "reason": "Should fail conflict"},
        )
        assert already_owned.status_code == 409

        # Adopt ownerless legacy project for active CLIENT
        adopt_ok = admin_browser.post(
            f"/api/v1/admin/projects/{env['legacy_session_id']}/owner",
            headers={"X-CSRF-Token": csrf},
            json={"owner_id": env["client_id"], "reason": "Verified signed contract ownership"},
        )
        assert adopt_ok.status_code == 200
        event = adopt_ok.json()
        assert event["event"] == "legacy_project_ownership_adopted"
        assert event["outcome"] == "committed"
        assert event["target_user_id"] == env["client_id"]
        assert env["clarification"].docs[env["legacy_session_id"]]["owner_id"] == env["client_id"]

        # Merged audit timeline includes both assignment and admin events
        audits_resp = admin_browser.get("/api/v1/admin/audit-logs?limit=20")
        assert audits_resp.status_code == 200
        audits = audits_resp.json()
        events = [item["event"] for item in audits["items"]]
        assert "legacy_project_ownership_adopted" in events
        assert "project_freelancer_assignments_updated" in events


def test_production_readiness_rules():
    unsafe_settings = Settings(
        app_env="production",
        debug=True,
        frontend_origins=["http://localhost:5173", "*"],
        auth_cookie_secure=False,
        auth_csrf_samesite="none",
        auth_csrf_secret="too-short",
        mongodb_uri="",
        gemini_api_key="",
    )
    report = evaluate_production_readiness(unsafe_settings)
    assert report["is_production"] is True
    assert report["ready"] is False
    assert report["production_ready"] is False
    issues_joined = "\n".join(report["production_issues"])
    assert "DEBUG must be false" in issues_joined
    assert "AUTH_CSRF_SECRET" in issues_joined
    assert "AUTH_COOKIE_SECURE" in issues_joined
    assert "AUTH_CSRF_SAMESITE='none'" in issues_joined
    assert "Wildcard '*'" in issues_joined
    assert "https://" in issues_joined
    assert "localhost" in issues_joined
    assert "MONGODB_URI" in issues_joined
    assert "GEMINI_API_KEY" in issues_joined

    safe_settings = Settings(
        app_env="production",
        debug=False,
        frontend_origins=["https://app.briefready.example.com"],
        auth_cookie_secure=True,
        auth_csrf_samesite="strict",
        auth_csrf_secret="0123456789abcdef0123456789abcdef",
        mongodb_uri="mongodb+srv://cluster.example.com/briefready",
        gemini_api_key="configured-test-value",
    )
    safe_report = evaluate_production_readiness(safe_settings)
    assert safe_report["ready"] is True
    assert safe_report["production_ready"] is True
    assert safe_report["issues"] == []
    assert production_readiness_issues(safe_settings, require_production=True) == []


def test_app_url_sets_origin_and_spa_dist_serves_safely(tmp_path, monkeypatch):
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        monkeypatch.setenv("APP_ENV", "production")
        monkeypatch.setenv("DEBUG", "false")
        monkeypatch.setenv("APP_URL", "https://briefready.antideploy.app/")
        monkeypatch.delenv("CORS_ORIGINS", raising=False)
        monkeypatch.delenv("FRONTEND_ORIGINS", raising=False)
        monkeypatch.delenv("FRONTEND_URL", raising=False)
        cfg = get_settings()
        assert cfg.frontend_origins == ["https://briefready.antideploy.app"]
    finally:
        get_settings.cache_clear()

    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>SPA_OK</body></html>", encoding="utf-8")
    (dist_dir / "assets" / "app.js").write_text("console.log('ok')", encoding="utf-8")
    (dist_dir / ".env").write_text("SECRET=nope", encoding="utf-8")

    monkeypatch.setenv("FRONTEND_DIST_DIR", str(dist_dir))
    client = TestClient(app)

    root_res = client.get("/")
    assert root_res.status_code == 200
    assert "SPA_OK" in root_res.text

    route_res = client.get("/dashboard/client")
    assert route_res.status_code == 200
    assert "SPA_OK" in route_res.text

    asset_res = client.get("/assets/app.js")
    assert asset_res.status_code == 200
    assert "console.log('ok')" in asset_res.text

    assert client.get("/.env").status_code == 404
    assert client.get("/api/v1/does-not-exist").status_code == 404
    assert client.get("/health").status_code == 200
