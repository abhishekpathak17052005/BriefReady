from copy import deepcopy

from fastapi.testclient import TestClient

from app.api import dependencies
from app.api.routes import auth_routes, clarification_session_routes
from app.core import config
from app.core.config import Settings
from app.data import public_demo
from app.main import app
from app.security import authentication
from app.security.rate_limit import reset_rate_limiters
from app.services.clarification_session_service import session_response_from_document
from app.services import freelancer_directory_service


class DemoCollection:
    def __init__(self):
        self.records = {}

    def update_one(self, query, update, *, upsert=False):
        if upsert:
            record_id = query["_id"]
            self.records.setdefault(record_id, {"_id": record_id, **deepcopy(update["$setOnInsert"])})
        else:
            record = self.find_one(query)
            if record is not None:
                self.records[record["_id"]].update(deepcopy(update["$set"]))

    def find_one(self, query):
        return next(iter(self.find(query)), None)

    def find(self, query, projection=None):
        for record in self.records.values():
            if all(
                record[key] > value["$gt"] if isinstance(value, dict) else record.get(key) == value
                for key, value in query.items()
            ):
                yield deepcopy(record)

    def insert_one(self, document):
        self.records[document["_id"]] = deepcopy(document)


def test_public_demo_requires_an_explicit_separate_environment(monkeypatch):
    monkeypatch.setattr(auth_routes, "get_settings", lambda: Settings(
        _env_file=None, app_env="production", enable_public_demo=True,
        mongodb_database="briefready",
    ))
    client = TestClient(app, base_url="https://demo.example.com")
    assert client.get("/api/v1/auth/public-demo").json() == {"enabled": False}
    assert client.post("/api/v1/auth/public-demo/client").status_code == 404


def test_public_demo_pairs_roles_and_isolates_visitors(monkeypatch):
    reset_rate_limiters()
    demo_origin = "https://demo.example.com"
    other_frontend = "https://app.example.com"
    monkeypatch.setattr(config, "Settings", lambda: Settings(
        _env_file=None, app_env="production", enable_public_demo=True,
        mongodb_database="briefready_public_demo", auth_cookie_secure=True,
        auth_cookie_domain=None, resend_api_key=None,
        cors_origins=other_frontend, render_external_url=f"{demo_origin}/",
    ))
    settings = config.get_settings.__wrapped__()
    assert settings.frontend_origins == [other_frontend, demo_origin]
    users, sessions, projects = DemoCollection(), DemoCollection(), DemoCollection()
    monkeypatch.setattr(auth_routes, "get_settings", lambda: settings)
    monkeypatch.setattr(dependencies, "get_settings", lambda: settings)
    monkeypatch.setattr(authentication, "get_settings", lambda: settings)
    monkeypatch.setattr(public_demo.mongodb, "users_collection", lambda: users)
    monkeypatch.setattr(public_demo.mongodb, "auth_sessions_collection", lambda: sessions)
    monkeypatch.setattr(public_demo.mongodb, "clarification_sessions_collection", lambda: projects)
    monkeypatch.setattr(public_demo, "ensure_default_freelancer_profile", lambda _: None)

    def sign_in(client, role, *, scoped=False):
        headers = {"Origin": demo_origin}
        if scoped:
            headers[authentication.DEMO_ROLE_HEADER] = role
        csrf = client.get("/api/v1/auth/csrf", headers=headers).json()["csrf_token"]
        response = client.post(
            f"/api/v1/auth/public-demo/{role}",
            headers={**headers, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 200, response.json()
        user = response.json()["user"]
        assert user["role"] == role.upper()
        assert client.get("/api/v1/auth/me", headers=headers).json()["user"] == user
        return user["id"]

    browser = TestClient(app, base_url=demo_origin)
    availability = browser.get("/api/v1/auth/public-demo", headers={"Origin": "https://briefready-1-fa52.onrender.com"})
    assert availability.json() == {"enabled": True}
    assert availability.headers["Access-Control-Allow-Origin"] == "*"
    assert browser.post("/api/v1/auth/public-demo/client").status_code == 403
    csrf = browser.get("/api/v1/auth/csrf").json()["csrf_token"]
    assert browser.post(
        "/api/v1/auth/public-demo/client",
        headers={"X-CSRF-Token": csrf, "Origin": "https://unlisted.example.com"},
    ).status_code == 403
    owner = sign_in(browser, "client")
    freelancer = sign_in(browser, "freelancer")
    assert sign_in(browser, "client") == owner
    assert len(projects.records) == 1
    sample = next(iter(projects.records.values()))
    assert sample["owner_id"] == owner
    assert sample["assigned_freelancer_ids"] == [freelancer]
    assert session_response_from_document(sample).progress.completion_status == "complete"

    visitor = TestClient(app, base_url=demo_origin)
    assert sign_in(visitor, "client") != owner
    assert len(projects.records) == 2

    # Both tabs share the cookie jar, but each tab selects its own authenticated role.
    monkeypatch.setattr(freelancer_directory_service, "users_collection", lambda: users)
    monkeypatch.setattr(freelancer_directory_service, "freelancer_profiles_collection", lambda: DemoCollection())
    monkeypatch.setattr(freelancer_directory_service, "project_reviews_collection", lambda: None)
    sign_in(browser, "client", scoped=True)
    sign_in(browser, "freelancer", scoped=True)
    client_headers = {authentication.DEMO_ROLE_HEADER: "client", "Origin": demo_origin}
    freelancer_headers = {**client_headers, authentication.DEMO_ROLE_HEADER: "freelancer"}
    assert browser.get("/api/v1/auth/me", headers=client_headers).json()["user"]["id"] == owner
    assert browser.get("/api/v1/auth/me", headers=freelancer_headers).json()["user"]["id"] == freelancer
    directory = browser.get("/api/v1/users/freelancers", headers=client_headers)
    assert directory.status_code == 200, directory.text
    assert freelancer in [item["id"] for item in directory.json()["items"]]
    assert browser.get("/api/v1/users/freelancers", headers=freelancer_headers).status_code == 403

    async def analyze_project(text, actor):
        assert actor.id == owner
        assert "architecture studio" in text
        return session_response_from_document(sample)

    monkeypatch.setattr(clarification_session_routes, "create_clarification_session", analyze_project)
    project = {"project_description": "Build a website for our architecture studio with a project gallery."}
    client_csrf = browser.get("/api/v1/auth/csrf", headers=client_headers).json()["csrf_token"]
    freelancer_csrf = browser.get("/api/v1/auth/csrf", headers=freelancer_headers).json()["csrf_token"]
    created = browser.post("/api/v1/clarification-sessions", headers={**client_headers, "X-CSRF-Token": client_csrf}, json=project)
    assert created.status_code == 201, created.text
    assert browser.post("/api/v1/clarification-sessions", headers={**client_headers, "X-CSRF-Token": freelancer_csrf}, json=project).status_code == 403
    assert browser.post("/api/v1/auth/logout", headers={**freelancer_headers, "X-CSRF-Token": freelancer_csrf}).status_code == 200
    assert browser.get("/api/v1/auth/me", headers=freelancer_headers).status_code == 401
    assert browser.get("/api/v1/users/freelancers", headers=client_headers).status_code == 200
