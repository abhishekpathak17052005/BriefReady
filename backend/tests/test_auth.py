from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

from app.api.routes import auth_routes
from app.core.config import get_settings
from app.main import app
from app.security.rate_limit import reset_rate_limiters


class MemoryCollection:
    def __init__(self):
        self.documents = {}

    def insert_one(self, document):
        if "email" in document and any(d.get("email") == document["email"] for d in self.documents.values()):
            raise DuplicateKeyError("duplicate")
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query):
        for document in self.documents.values():
            if all(
                (document.get(key) is not None and document[key] > value["$gt"])
                if isinstance(value, dict) and "$gt" in value
                else document.get(key) == value
                for key, value in query.items()
            ):
                return deepcopy(document)
        return None

    def update_one(self, query, update):
        document = self.documents.get(query["_id"])
        if document and document.get("revoked_at") is None:
            document.update(update["$set"])
            return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)


@pytest.fixture(autouse=True)
def _clean_rate_limits():
    reset_rate_limiters()
    yield
    reset_rate_limiters()


@pytest.fixture
def auth_client(monkeypatch):
    users, sessions = MemoryCollection(), MemoryCollection()
    monkeypatch.setattr("app.database.mongodb.users_collection", lambda: users)
    monkeypatch.setattr("app.database.mongodb.auth_sessions_collection", lambda: sessions)
    return TestClient(app, raise_server_exceptions=False), users, sessions


def get_csrf(client):
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    return {"X-CSRF-Token": response.json()["csrf_token"]}


def test_registration_hashes_password_and_creates_active_client_session(auth_client):
    client, users, sessions = auth_client
    headers = get_csrf(client)
    response = client.post("/api/v1/auth/register", headers=headers, json={
        "full_name": "Test Client", "email": "client@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    })
    assert response.status_code == 201
    assert response.json()["user"]["role"] == "CLIENT"
    assert response.json()["user"]["status"] == "ACTIVE"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cache-control"] == "no-store"
    user = next(iter(users.documents.values()))
    assert user["password_hash"].startswith("$argon2id$")
    assert "password_hash" not in response.json()["user"]
    assert len(sessions.documents) == 1
    assert response.cookies.get(auth_routes.SESSION_COOKIE)
    assert response.cookies.get(auth_routes.SESSION_COOKIE) not in sessions.documents
    assert response.cookies.get(auth_routes.SESSION_COOKIE) not in next(iter(sessions.documents.values())).values()


def test_duplicate_email_weak_password_and_admin_registration_rejected(auth_client):
    client, _, _ = auth_client
    headers = get_csrf(client)
    base = {"full_name": "Admin Name", "email": "admin@example.com", "password": "secure-password-123"}
    assert client.post("/api/v1/auth/register", headers=headers, json={**base, "account_type": "ADMIN"}).status_code == 422
    assert client.post("/api/v1/auth/register", headers=headers, json={**base, "account_type": "CLIENT", "role": "ADMIN"}).status_code == 422
    assert client.post("/api/v1/auth/register", headers=headers, json={**base, "password": "        ", "account_type": "CLIENT"}).status_code == 422
    assert client.post("/api/v1/auth/register", headers=headers, json={**base, "password": "aaaaaaaaa", "account_type": "CLIENT"}).status_code == 422

    assert client.post("/api/v1/auth/register", headers=headers, json={**base, "account_type": "CLIENT"}).status_code == 201
    dup = client.post("/api/v1/auth/register", headers=get_csrf(client), json={**base, "account_type": "CLIENT"})
    assert dup.status_code == 409


def test_login_me_logout_revokes_session_and_rejects_invalid_credentials(auth_client):
    client, users, sessions = auth_client
    anon_headers = get_csrf(client)
    payload = {"full_name": "Test User", "email": "test@example.com", "password": "secure-password-123", "account_type": "FREELANCER"}
    assert client.post("/api/v1/auth/register", headers=anon_headers, json=payload).status_code == 201
    assert client.get("/api/v1/auth/me").json()["user"]["role"] == "FREELANCER"

    # Anonymous pre-login CSRF token cannot be reused once authenticated session exists
    assert client.post("/api/v1/auth/logout", headers=anon_headers).status_code == 403

    session_headers = get_csrf(client)
    assert client.post("/api/v1/auth/logout", headers=session_headers).status_code == 200
    assert next(iter(sessions.documents.values()))["revoked_at"] is not None
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.post("/api/v1/auth/login", headers=get_csrf(client), json={"email": payload["email"], "password": "wrong-password"}).status_code == 401
    assert client.post("/api/v1/auth/login", headers=get_csrf(client), json={"email": "unknown@example.com", "password": "wrong-password"}).status_code == 401

    # Inactive accounts cannot authenticate
    user_doc = next(iter(users.documents.values()))
    user_doc["status"] = "INACTIVE"
    users.documents[user_doc["_id"]] = user_doc
    assert client.post("/api/v1/auth/login", headers=get_csrf(client), json={"email": payload["email"], "password": payload["password"]}).status_code == 401


@pytest.mark.parametrize("account_type", ["CLIENT", "FREELANCER"])
def test_successful_login_persists_cookie_session_and_logout_revokes_it(auth_client, account_type):
    client, users, sessions = auth_client
    email = f"{account_type.lower()}-login@example.com"
    password = "isolated-test-password-42"
    registration = client.post(
        "/api/v1/auth/register",
        headers=get_csrf(client),
        json={
            "full_name": f"Test {account_type.title()}",
            "email": email,
            "password": password,
            "account_type": account_type,
        },
    )
    assert registration.status_code == 201
    client.post("/api/v1/auth/logout", headers=get_csrf(client))

    login = client.post(
        "/api/v1/auth/login",
        headers=get_csrf(client),
        json={"email": email, "password": password},
    )
    assert login.status_code == 200
    session_cookie = login.cookies.get(auth_routes.SESSION_COOKIE)
    assert session_cookie
    assert "httponly" in login.headers["set-cookie"].lower()
    assert session_cookie not in sessions.documents
    assert all(session_cookie not in value.values() for value in sessions.documents.values())
    current = client.get("/api/v1/auth/me")
    assert current.status_code == 200
    assert current.json()["user"]["email"] == email
    assert current.json()["user"]["role"] == account_type

    assert client.post("/api/v1/auth/logout", headers=get_csrf(client)).status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401
    assert any(
        record["user_id"] == current.json()["user"]["id"] and record["revoked_at"] is not None
        for record in sessions.documents.values()
    )
    stale_cookie_client = TestClient(app, raise_server_exceptions=False)
    stale_cookie_client.cookies.set(auth_routes.SESSION_COOKIE, session_cookie)
    assert stale_cookie_client.get("/api/v1/auth/me").status_code == 401


def test_expired_and_forged_session_cookies_are_rejected(auth_client):
    client, _, sessions = auth_client
    headers = get_csrf(client)
    assert client.post("/api/v1/auth/register", headers=headers, json={
        "full_name": "Expiry User", "email": "expiry@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    }).status_code == 201

    for doc in sessions.documents.values():
        doc["expires_at"] = datetime.now(timezone.utc) - timedelta(minutes=1)
    assert client.get("/api/v1/auth/me").status_code == 401

    client.cookies.set(auth_routes.SESSION_COOKIE, "forged-random-token")
    assert client.get("/api/v1/auth/me").status_code == 401


def test_auth_mutations_require_csrf_and_enforce_session_binding(auth_client):
    client, _, _ = auth_client
    assert client.post("/api/v1/auth/register", json={
        "full_name": "Test User", "email": "test@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    }).status_code == 403

    csrf_a = get_csrf(client)
    assert client.post("/api/v1/auth/register", headers=csrf_a, json={
        "full_name": "User A", "email": "a@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    }).status_code == 201
    session_a_csrf = get_csrf(client)

    client_b = TestClient(app, raise_server_exceptions=False)
    csrf_b = get_csrf(client_b)
    assert client_b.post("/api/v1/auth/register", headers=csrf_b, json={
        "full_name": "User B", "email": "b@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    }).status_code == 201

    # Cookie-tossing User A's CSRF cookie/header onto User B's authenticated session must fail
    client_b.cookies.set(auth_routes.CSRF_COOKIE, session_a_csrf["X-CSRF-Token"])
    assert client_b.post("/api/v1/auth/logout", headers=session_a_csrf).status_code == 403


def test_login_rate_limiting_blocks_bruteforce_attempts(auth_client):
    client, _, _ = auth_client
    headers = get_csrf(client)
    assert client.post("/api/v1/auth/register", headers=headers, json={
        "full_name": "Victim", "email": "victim@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    }).status_code == 201
    client.cookies.clear()

    for _ in range(5):
        resp = client.post("/api/v1/auth/login", headers=get_csrf(client), json={
            "email": "victim@example.com", "password": "wrong-password",
        })
        assert resp.status_code == 401

    throttled = client.post("/api/v1/auth/login", headers=get_csrf(client), json={
        "email": "victim@example.com", "password": "secure-password-123",
    })
    assert throttled.status_code == 429
    assert "retry-after" in throttled.headers


def test_session_cookie_secure_flag_tracks_environment(auth_client, monkeypatch):
    client, _, _ = auth_client
    settings = get_settings()
    monkeypatch.setattr(auth_routes, "_cookie_secure", lambda: settings.app_env == "production")
    headers = get_csrf(client)
    response = client.post("/api/v1/auth/register", headers=headers, json={
        "full_name": "Secure User", "email": "secure@example.com", "password": "secure-password-123", "account_type": "CLIENT",
    })
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert ("secure" in cookie) is (settings.app_env == "production")
