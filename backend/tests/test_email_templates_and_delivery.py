"""Focused unit & workflow tests for BriefReady Resend transactional emails and templates."""

from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
import re
from types import SimpleNamespace
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from uuid import UUID

from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings
from app.core.security import hash_password, hash_session_token
from app.integrations import email_integration
from app.integrations.email_templates import (
    render_approval_or_revision_email,
    render_feasibility_report_email,
    render_freelancer_invitation_email,
    render_invitation_response_email,
    render_password_reset_email,
    render_project_assignment_email,
    render_requirements_or_prd_ready_email,
)
from app.main import app
from app.schemas.auth_schema import AuthUser
from app.schemas.feasibility_schema import (
    FeasibilityApprovalUpdateRequest,
    FeasibilityRevisionCreateRequest,
)
from app.security.rate_limit import reset_rate_limiters
from app.services import (
    clarification_session_service,
    feasibility_service,
    notification_service,
)


class SimpleMemoryCollection:
    def __init__(self, initial: list[dict] | None = None):
        self.documents: dict[str, dict] = {}
        for item in initial or []:
            self.documents[str(item["_id"])] = deepcopy(item)

    @staticmethod
    def _matches(doc: dict, query: dict) -> bool:
        for key, value in query.items():
            target = doc.get(key)
            if isinstance(value, dict):
                if "$gt" in value:
                    if target is None or not (target > value["$gt"]):
                        return False
                elif "$in" in value:
                    if isinstance(target, list):
                        if not any(item in value["$in"] for item in target):
                            return False
                    elif target not in value["$in"]:
                        return False
                elif "$ne" in value:
                    if target == value["$ne"]:
                        return False
                else:
                    return False
            elif isinstance(target, list) and not isinstance(value, list):
                if value not in target:
                    return False
            elif target != value:
                return False
        return True

    def insert_one(self, document: dict):
        self.documents[str(document["_id"])] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query: dict, projection: dict | None = None, **kwargs):
        matches = [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]
        if not matches:
            return None
        sort = kwargs.get("sort")
        if sort:
            for field, direction in reversed(sort):
                matches.sort(key=lambda item: item.get(field) or 0, reverse=(direction == -1))
        return matches[0]

    def find(self, query: dict, projection: dict | None = None, **kwargs):
        return _MemoryCursor([deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)])

    def count_documents(self, query: dict) -> int:
        return len([doc for doc in self.documents.values() if self._matches(doc, query)])

    def update_one(self, query: dict, update: dict, upsert: bool = False):
        for doc in self.documents.values():
            if self._matches(doc, query):
                if "$set" in update:
                    doc.update(deepcopy(update["$set"]))
                if "$inc" in update:
                    for field, delta in update["$inc"].items():
                        doc[field] = int(doc.get(field, 0)) + delta
                if "$push" in update:
                    for field, val in update["$push"].items():
                        arr = list(doc.get(field) or [])
                        arr.append(deepcopy(val))
                        doc[field] = arr
                if "$addToSet" in update:
                    for field, val in update["$addToSet"].items():
                        arr = list(doc.get(field) or [])
                        if val not in arr:
                            arr.append(val)
                        doc[field] = arr
                if not any(k.startswith("$") for k in update):
                    doc.update(deepcopy(update))
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def replace_one(self, query: dict, replacement: dict, upsert: bool = False):
        for key, doc in list(self.documents.items()):
            if self._matches(doc, query):
                self.documents[key] = deepcopy(replacement)
                return SimpleNamespace(matched_count=1, modified_count=1)
        if upsert:
            self.documents[str(replacement["_id"])] = deepcopy(replacement)
            return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, query: dict, update: dict):
        matched = [doc for doc in self.documents.values() if self._matches(doc, query)]
        for doc in matched:
            doc.update(deepcopy(update.get("$set", {})))
        return SimpleNamespace(matched_count=len(matched))

    def find_one_and_update(self, query: dict, update: dict, **kwargs):
        for doc in self.documents.values():
            if self._matches(doc, query):
                doc.update(deepcopy(update.get("$set", {})))
                for field, delta in update.get("$inc", {}).items():
                    doc[field] = int(doc.get(field) or 0) + delta
                return deepcopy(doc)
        return None

    def delete_many(self, query: dict):
        removed = 0
        for key, doc in list(self.documents.items()):
            if self._matches(doc, query):
                del self.documents[key]
                removed += 1
        return SimpleNamespace(deleted_count=removed)


class _MemoryCursor(list):
    def sort(self, *args, **kwargs):
        return self

    def skip(self, count: int):
        return _MemoryCursor(self[count:])

    def limit(self, count: int):
        return _MemoryCursor(self[:count])


@pytest.fixture(autouse=True)
def _reset_email_and_limits():
    email_integration.reset_email_idempotency_cache()
    reset_rate_limiters()
    yield
    email_integration.reset_email_idempotency_cache()
    reset_rate_limiters()


def test_all_email_templates_render_html_plaintext_escaping_and_urls() -> None:
    malicious_title = '<script>alert("xss")</script> & Portal'
    malicious_name = 'Alice "Admin" <script>'
    malicious_note = '<img src=x onerror=alert(1)> Please review'

    templates = [
        (
            render_password_reset_email(reset_url="https://app.briefready.test/reset-password?token=tok123", expires_minutes=30),
            "Reset your BriefReady password",
            "https://app.briefready.test/reset-password?token=tok123",
        ),
        (
            render_freelancer_invitation_email(
                project_title=malicious_title,
                client_name=malicious_name,
                invitation_message=malicious_note,
                status="PENDING",
                request_url="https://app.briefready.test/dashboard/project-requests/req-1",
            ),
            "You\u2019ve been invited to review a BriefReady project",
            "https://app.briefready.test/dashboard/project-requests/req-1",
        ),
        (
            render_invitation_response_email(
                project_title=malicious_title,
                freelancer_name=malicious_name,
                accepted=True,
                action_url="https://app.briefready.test/dashboard/clarification-sessions/s1/proposal/req-1",
            ),
            f"{malicious_name} accepted your BriefReady project request",
            "https://app.briefready.test/dashboard/clarification-sessions/s1/proposal/req-1",
        ),
        (
            render_project_assignment_email(
                project_title=malicious_title,
                recipient_role="FREELANCER",
                counterpart_name=malicious_name,
                workspace_url="https://app.briefready.test/dashboard/clarification-sessions/s1",
            ),
            f"You\u2019ve been assigned to \"{malicious_title}\"",
            "https://app.briefready.test/dashboard/clarification-sessions/s1",
        ),
        (
            render_requirements_or_prd_ready_email(
                kind="prd",
                project_title=malicious_title,
                version=2,
                action_url="https://app.briefready.test/dashboard/clarification-sessions/s1",
            ),
            f"Project brief v2 ready for review: {malicious_title}",
            "https://app.briefready.test/dashboard/clarification-sessions/s1",
        ),
        (
            render_feasibility_report_email(
                project_title=malicious_title,
                report_version=3,
                status_label="Feasible with adjustments",
                action_url="https://app.briefready.test/dashboard/clarification-sessions/s1/feasibility",
                revised=True,
            ),
            f"Feasibility report v3 revised: {malicious_title}",
            "https://app.briefready.test/dashboard/clarification-sessions/s1/feasibility",
        ),
        (
            render_approval_or_revision_email(
                subject="Feasibility approval update (v3)",
                heading="Feasibility plan approval status updated",
                summary="Updated approval state.",
                project_title=malicious_title,
                who_needs_to_act="Assigned freelancer",
                approval_state="Client approved — pending freelancer approval",
                version_label="v3",
                action_url="https://app.briefready.test/dashboard/clarification-sessions/s1/feasibility",
            ),
            "Feasibility approval update (v3)",
            "https://app.briefready.test/dashboard/clarification-sessions/s1/feasibility",
        ),
    ]

    for rendered, expected_subject, expected_url in templates:
        assert rendered.subject == expected_subject
        assert expected_url in rendered.text
        assert expected_url in rendered.html
        assert "From unclear ideas to clear project agreements." in rendered.text
        assert "From unclear ideas to clear project agreements." in rendered.html
        assert "Action link fallback" in rendered.html
        assert "<script>" not in rendered.html
        assert "<img " not in rendered.html
        assert "<link" not in rendered.html.lower()
    inv_rendered = templates[1][0]
    assert "&lt;script&gt;" in inv_rendered.html
    assert "&lt;img src=x onerror=alert(1)&gt;" in inv_rendered.html


def test_password_reset_uses_configured_url_hides_enumeration_and_enforces_expiry() -> None:
    now = datetime.now(timezone.utc)
    users = SimpleMemoryCollection([
        {
            "_id": "user-reset-1",
            "full_name": "Reset Owner",
            "email": "reset@example.com",
            "password_hash": hash_password("OldPassword123!"),
            "role": "CLIENT",
            "status": "ACTIVE",
        }
    ])
    sessions = SimpleMemoryCollection()
    resets = SimpleMemoryCollection()
    queued: list[dict] = []

    cfg = Settings(
        app_env="production",
        frontend_url="http://localhost:5173",
        app_url="https://briefready.example.com",
        cors_origins="https://briefready.example.com",
        auth_csrf_secret="test-secret-with-at-least-32-characters-1234",
        resend_api_key="re_test_key",
        resend_from_email="notifications@briefready.example.com",
        support_email="support@briefready.example.com",
    )

    def capture_email(**kwargs):
        queued.append(kwargs)
        return len(queued) == 1

    with (
        patch("app.database.mongodb.users_collection", return_value=users),
        patch("app.database.mongodb.auth_sessions_collection", return_value=sessions),
        patch("app.database.mongodb.password_reset_tokens_collection", return_value=resets),
        patch("app.api.routes.auth_routes.get_settings", return_value=cfg),
        patch("app.api.dependencies.get_settings", return_value=cfg),
        patch("app.core.config.get_settings", return_value=cfg),
        patch("app.core.security.get_settings", return_value=cfg),
        patch("app.integrations.email_integration.get_settings", return_value=cfg),
        patch("app.api.routes.auth_routes.email_delivery_configured", return_value=True),
        patch("app.api.routes.auth_routes.queue_transactional_email", side_effect=capture_email),
        TestClient(app, base_url="https://testserver", raise_server_exceptions=False) as client,
    ):
        csrf_res = client.get("/api/v1/auth/csrf")
        headers = {"X-CSRF-Token": csrf_res.json()["csrf_token"], "Host": "evil.attacker.example"}

        known_res = client.post(
            "/api/v1/auth/password-reset/request",
            headers=headers,
            json={"email": "reset@example.com"},
        )
        unknown_res = client.post(
            "/api/v1/auth/password-reset/request",
            headers=headers,
            json={"email": "nobody@example.com"},
        )
        assert known_res.status_code == 200
        assert unknown_res.status_code == 200
        assert known_res.json()["message"] == unknown_res.json()["message"]
        assert len(queued) == 1
        sent = queued[0]
        assert sent["subject"] == "Reset your BriefReady password"
        assert "https://briefready.example.com/reset-password?token=" in sent["text"]
        assert "evil.attacker.example" not in sent["html"]
        assert "30 minutes" in sent["text"]

        # Expired token must be rejected cleanly
        expired_token = "expired-token-value-with-enough-length-0123456789"
        resets.insert_one({
            "_id": hash_session_token(expired_token),
            "user_id": "user-reset-1",
            "created_at": now - timedelta(minutes=45),
            "expires_at": now - timedelta(minutes=15),
            "used_at": None,
        })
        expired_confirm = client.post(
            "/api/v1/auth/password-reset/confirm",
            headers=headers,
            json={"token": expired_token, "new_password": "NewPassword456!"},
        )
        assert expired_confirm.status_code == 400

        repeat_request = client.post(
            "/api/v1/auth/password-reset/request", headers=headers, json={"email": "reset@example.com"}
        )
        assert repeat_request.status_code == 200
        assert len(queued) == 2
        first_token, repeat_token = [re.search(r"token=([\w-]+)", mail["text"])[1] for mail in queued]
        for token, expected_status in ((first_token, 200), (first_token, 400), (repeat_token, 400)):
            confirmed = client.post(
                "/api/v1/auth/password-reset/confirm",
                headers=headers,
                json={"token": token, "new_password": "NewPassword456!"},
            )
            assert confirmed.status_code == expected_status, confirmed.text


def test_password_reset_uses_trusted_public_origin_when_frontend_url_is_local() -> None:
    settings = Settings(
        _env_file=None,
        app_env="development",
        render_external_url="https://api.briefready.example.com",
        frontend_url="http://localhost:5173",
        app_url=None,
        frontend_origins=["http://localhost:5173", "https://briefready.example.com"],
    )

    assert email_integration.password_reset_base_url(settings) == "https://briefready.example.com"
    settings.frontend_origins = ["http://localhost:5173"]
    assert email_integration.password_reset_base_url(settings) is None
    settings.render_external_url = None
    assert email_integration.password_reset_base_url(settings) == "http://localhost:5173"


def test_resend_retries_temporary_errors_with_same_idempotency_key() -> None:
    settings = Settings(resend_api_key="re_test_key", resend_from_email="no-reply@briefready.example.com")
    accepted = SimpleNamespace(status=200)
    with (
        patch("app.integrations.email_integration.get_settings", return_value=settings),
        patch("app.integrations.email_integration.time.sleep"),
        patch("app.integrations.email_integration.urlopen") as urlopen,
    ):
        response = urlopen.return_value
        response.__enter__.return_value = accepted
        urlopen.side_effect = [URLError("timeout"), HTTPError("", 429, "rate limit", None, None), response]
        email_integration._send_email(
            recipient="user@example.com",
            subject="Reset your BriefReady password",
            text="Reset link",
            html="<p>Reset link</p>",
            idempotency_key="reset:one",
            event_type="password_reset",
        )
    assert [call.args[0].get_header("Idempotency-key") for call in urlopen.call_args_list] == ["reset:one"] * 3


def test_duplicate_idempotency_and_resend_failure_resilience() -> None:
    submissions: list[dict] = []

    class FakeResponse:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    cfg = Settings(
        resend_api_key="re_test_key",
        resend_from_email="no-reply@briefready.example.com",
        resend_from_name="BriefReady",
        frontend_url="https://briefready.example.com",
    )

    def fake_urlopen(request, timeout=8):
        submissions.append(json.loads(request.data.decode("utf-8")))
        return FakeResponse()

    class SyncExecutor:
        @staticmethod
        def submit(fn, *args, **kwargs):
            fn(*args, **kwargs)
            return SimpleNamespace(result=lambda: None)

    with (
        patch("app.integrations.email_integration.get_settings", return_value=cfg),
        patch("app.integrations.email_integration._EMAIL_EXECUTOR", SyncExecutor()),
        patch("app.integrations.email_integration.urlopen", side_effect=fake_urlopen),
    ):
        assert email_integration.queue_transactional_email(
            recipient="user@example.com",
            subject="Subject 1",
            text="Body",
            html="<p>Body</p>",
            idempotency_key="event:1:user:v1",
            event_type="test_event",
        ) is True
        # Second delivery with identical idempotency key is suppressed
        assert email_integration.queue_transactional_email(
            recipient="user@example.com",
            subject="Subject 1",
            text="Body",
            html="<p>Body</p>",
            idempotency_key="event:1:user:v1",
            event_type="test_event",
        ) is False
        assert len(submissions) == 1
        assert submissions[0]["from"] == "BriefReady <no-reply@briefready.example.com>"

    # Even if Resend throws a network error, notification persistence succeeds without raising
    notifs = SimpleMemoryCollection()
    users = SimpleMemoryCollection([
        {"_id": "u-1", "email": "u1@example.com", "role": "CLIENT", "status": "ACTIVE"},
    ])
    with (
        patch("app.services.notification_service.notifications_collection", return_value=notifs),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=True),
        patch("app.integrations.email_integration.get_settings", return_value=cfg),
        patch("app.integrations.email_integration._EMAIL_EXECUTOR", SyncExecutor()),
        patch("app.integrations.email_integration.urlopen", side_effect=URLError("down")),
    ):
        created = notification_service.create_notification(
            recipient_id="u-1",
            notification_type="PROJECT_BRIEF_READY",
            title="Project brief is ready",
            message="Ready for review.",
            related_session_id="sess-1",
            link="/dashboard/clarification-sessions/sess-1",
        )
        assert created is not None
        assert len(notifs.documents) == 1


def test_role_based_recipient_guard_and_noise_filtering() -> None:
    notifs = SimpleMemoryCollection()
    users = SimpleMemoryCollection([
        {"_id": "owner-1", "email": "owner@example.com", "role": "CLIENT", "status": "ACTIVE"},
        {"_id": "free-assigned", "email": "assigned@example.com", "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "free-unassigned", "email": "other-free@example.com", "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "client-unrelated", "email": "other-client@example.com", "role": "CLIENT", "status": "ACTIVE"},
    ])
    session_doc = {
        "_id": "sess-sec",
        "owner_id": "owner-1",
        "assigned_freelancer_ids": ["free-assigned"],
    }
    sent_recipients: list[str] = []

    def capture_send(**kwargs):
        sent_recipients.append(kwargs["recipient"])
        return True

    with (
        patch("app.services.notification_service.notifications_collection", return_value=notifs),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=True),
        patch("app.services.notification_service.queue_transactional_email", side_effect=capture_send),
    ):
        # Routine brief text edits & chat do not trigger emails by default
        notification_service.create_notification(
            recipient_id="free-assigned",
            notification_type="PROJECT_BRIEF_UPDATED",
            title="Brief edited",
            message="Routine text edit",
            session_document=session_doc,
        )
        assert sent_recipients == []
        assert len(notifs.documents) == 1

        # Unassigned freelancer & unrelated client must never receive project email
        notification_service.create_notification(
            recipient_id="free-unassigned",
            notification_type="PROJECT_BRIEF_READY",
            title="Brief ready",
            message="Should never email unassigned freelancer",
            session_document=session_doc,
        )
        notification_service.create_notification(
            recipient_id="client-unrelated",
            notification_type="PROJECT_BRIEF_READY",
            title="Brief ready",
            message="Should never email unrelated client",
            session_document=session_doc,
        )
        assert sent_recipients == []

        # Authorized assigned freelancer receives email
        notification_service.create_notification(
            recipient_id="free-assigned",
            notification_type="PROJECT_BRIEF_READY",
            title="Brief ready",
            message="Authorized recipient",
            session_document=session_doc,
        )
        assert sent_recipients == ["assigned@example.com"]


def test_assignment_and_feasibility_db_failure_sends_no_email_and_approval_label_stays_accurate() -> None:
    session_id = "11111111-1111-4111-8111-111111111111"
    client_actor = AuthUser(id="client-1", full_name="Client Owner", email="client@example.com", role="CLIENT", status="ACTIVE")
    admin_actor = AuthUser(id="admin-1", full_name="Admin User", email="admin@example.com", role="ADMIN", status="ACTIVE")
    freelancer_actor = AuthUser(id="free-1", full_name="Maya Builder", email="maya@example.com", role="FREELANCER", status="ACTIVE")

    # 1. Failed DB assignment sends zero emails
    sessions = SimpleMemoryCollection([
        {
            "_id": session_id,
            "session_id": session_id,
            "owner_id": "client-1",
            "assigned_freelancer_ids": [],
            "authorization_revision": 0,
            "original_request": "Build SaaS portal",
            "requirements": [],
            "questions": [],
            "status": "in_progress",
            "revision": 0,
        }
    ])
    users = SimpleMemoryCollection([
        {"_id": "client-1", "full_name": "Client Owner", "email": "client@example.com", "role": "CLIENT", "status": "ACTIVE"},
        {"_id": "free-1", "full_name": "Maya Builder", "email": "maya@example.com", "role": "FREELANCER", "status": "ACTIVE"},
    ])
    audits = SimpleMemoryCollection()
    sent_emails: list[dict] = []

    with (
        patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=sessions),
        patch("app.services.clarification_session_service.users_collection", return_value=users),
        patch("app.services.clarification_session_service.assignment_audit_logs_collection", return_value=audits),
        patch("app.services.clarification_session_service.freelancer_profiles_collection", return_value=None),
        patch("app.services.clarification_session_service._commit_session_assignment_change", side_effect=RuntimeError("db failed")),
        patch("app.services.notification_service.queue_transactional_email", side_effect=lambda **kw: sent_emails.append(kw) or True),
    ):
        with pytest.raises(RuntimeError):
            clarification_session_service.update_session_freelancer_assignments(
                UUID(session_id), ["free-1"], admin_actor
            )
        assert sent_emails == []

    # 2. Successful assignment emails BOTH freelancer and client with distinct role copy
    notifs = SimpleMemoryCollection()
    with (
        patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=sessions),
        patch("app.services.clarification_session_service.users_collection", return_value=users),
        patch("app.services.clarification_session_service.assignment_audit_logs_collection", return_value=audits),
        patch("app.services.clarification_session_service.freelancer_profiles_collection", return_value=None),
        patch("app.services.notification_service.notifications_collection", return_value=notifs),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=True),
        patch("app.services.notification_service.queue_transactional_email", side_effect=lambda **kw: sent_emails.append(kw) or True),
    ):
        clarification_session_service.update_session_freelancer_assignments(
            UUID(session_id), ["free-1"], admin_actor
        )
        assert {item["recipient"] for item in sent_emails} == {"maya@example.com", "client@example.com"}

    # 3. Feasibility ready (Template F), single-party approval (no "mutual approval"), and private revision email
    import asyncio
    from unittest.mock import AsyncMock
    from tests.test_feasibility_service import make_session_document
    from tests.test_feasibility_validation import _sample_raw_report

    feas_session = make_session_document(session_id=session_id)
    feas_session["owner_id"] = "client-1"
    feas_session["assigned_freelancer_ids"] = ["free-1"]
    sessions.documents[session_id] = feas_session
    reports = SimpleMemoryCollection()
    sent_emails.clear()
    ai_mock = AsyncMock(return_value=_sample_raw_report())
    with (
        patch("app.services.feasibility_service.clarification_sessions_collection", return_value=sessions),
        patch("app.services.feasibility_service.feasibility_reports_collection", return_value=reports),
        patch("app.services.feasibility_service.briefs_collection", return_value=None),
        patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock),
        patch("app.services.notification_service.notifications_collection", return_value=notifs),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=True),
        patch("app.services.notification_service.queue_transactional_email", side_effect=lambda **kw: sent_emails.append(kw) or True),
    ):
        report = asyncio.run(
            feasibility_service.assess_clarification_session_feasibility(
                UUID(session_id),
                actor=client_actor,
            )
        )
        assert {item["recipient"] for item in sent_emails} == {"maya@example.com"}
        assert "Feasibility report" in sent_emails[0]["subject"]

        sent_emails.clear()
        asyncio.run(
            feasibility_service.update_clarification_session_feasibility_approvals(
                UUID(session_id),
                FeasibilityApprovalUpdateRequest(report_id=report.report_id, approve_plan=True),
                actor=client_actor,
            )
        )
        assert len(sent_emails) == 1
        assert sent_emails[0]["recipient"] == "maya@example.com"
        assert "Client approved" in sent_emails[0]["text"]
        assert "mutually approved" not in sent_emails[0]["text"].lower()

        sent_emails.clear()
        secret_reason = "PRIVATE_NEGOTIATION_SECRET_XYZ"
        asyncio.run(
            feasibility_service.request_feasibility_revision(
                UUID(session_id),
                FeasibilityRevisionCreateRequest(
                    report_id=report.report_id,
                    target_area="timeline",
                    reason=secret_reason,
                    suggested_correction="Private correction details",
                ),
                actor=freelancer_actor,
            )
        )
        assert len(sent_emails) == 1
        assert sent_emails[0]["recipient"] == "client@example.com"
        assert secret_reason not in sent_emails[0]["text"]
        assert secret_reason not in sent_emails[0]["html"]


def test_project_request_invitation_accept_and_decline_emails() -> None:
    import asyncio
    from app.schemas.project_request_schema import (
        CreateProjectRequestPayload,
        RejectProjectRequestPayload,
    )
    from app.services import project_request_service

    session_id = "22222222-2222-4222-8222-222222222222"
    client_actor = AuthUser(id="client-1", full_name="Aria Client", email="aria@example.com", role="CLIENT", status="ACTIVE")
    freelancer_actor = AuthUser(id="free-1", full_name="Maya Builder", email="maya@example.com", role="FREELANCER", status="ACTIVE")
    freelancer_2 = AuthUser(id="free-2", full_name="Leo Dev", email="leo@example.com", role="FREELANCER", status="ACTIVE")

    now = datetime.now(timezone.utc)
    sessions = SimpleMemoryCollection([
        {
            "_id": session_id,
            "session_id": session_id,
            "owner_id": "client-1",
            "assigned_freelancer_ids": [],
            "original_request": "Build telehealth scheduling web app.",
            "requirements": [{"id": "REQ-1", "requirement": "Booking flow", "status": "confirmed", "reason": "Clear", "active": True}],
            "questions": [],
            "created_at": now,
            "updated_at": now,
        }
    ])
    users = SimpleMemoryCollection([
        {"_id": "client-1", "full_name": "Aria Client", "email": "aria@example.com", "role": "CLIENT", "status": "ACTIVE"},
        {"_id": "free-1", "full_name": "Maya Builder", "email": "maya@example.com", "role": "FREELANCER", "status": "ACTIVE"},
        {"_id": "free-2", "full_name": "Leo Dev", "email": "leo@example.com", "role": "FREELANCER", "status": "ACTIVE"},
    ])
    requests_col = SimpleMemoryCollection()
    offers_col = SimpleMemoryCollection()
    msgs_col = SimpleMemoryCollection()
    notifs = SimpleMemoryCollection()
    sent_emails: list[dict] = []

    async def fake_feasibility(*args, **kwargs):
        return {
            "report_id": "FEAS-REQ-1",
            "overall_verdict": "feasible",
            "is_stale": False,
            "technical_feasibility": {"status": "feasible"},
            "budget_assessment": {"summary": "INR 50,000 - 70,000"},
            "timeline_assessment": {"summary": "3-4 weeks"},
        }

    with (
        patch("app.services.project_request_service.clarification_sessions_collection", return_value=sessions),
        patch("app.services.project_request_service.project_assignment_requests_collection", return_value=requests_col),
        patch("app.services.project_request_service.project_request_offers_collection", return_value=offers_col),
        patch("app.services.project_request_service.project_request_messages_collection", return_value=msgs_col),
        patch("app.services.project_request_service.users_collection", return_value=users),
        patch("app.services.project_request_service.freelancer_profiles_collection", return_value=None),
        patch("app.services.project_request_service.client_profiles_collection", return_value=None),
        patch("app.services.project_request_service.briefs_collection", return_value=None),
        patch("app.services.project_request_service.feasibility_reports_collection", return_value=None),
        patch("app.services.project_request_service.project_agreements_collection", return_value=None),
        patch("app.services.project_request_service.get_clarification_session_feasibility", side_effect=fake_feasibility),
        patch("app.services.notification_service.notifications_collection", return_value=notifs),
        patch("app.services.notification_service.users_collection", return_value=users),
        patch("app.services.notification_service.email_delivery_configured", return_value=True),
        patch("app.services.notification_service.queue_transactional_email", side_effect=lambda **kw: sent_emails.append(kw) or True),
    ):
        # Create invitation to free-1 -> emails ONLY free-1
        req1 = asyncio.run(
            project_request_service.create_project_request(
                UUID(session_id),
                CreateProjectRequestPayload(
                    freelancer_id="free-1",
                    message="Please review scope and budget.",
                ),
                client_actor,
            )
        )
        assert len(sent_emails) == 1
        assert sent_emails[0]["recipient"] == "maya@example.com"
        assert sent_emails[0]["subject"] == "You\u2019ve been invited to review a BriefReady project"
        assert f"/dashboard/project-requests/{req1.request_id}" in sent_emails[0]["text"]

        # Freelancer accepts -> emails ONLY project owner client
        sent_emails.clear()
        asyncio.run(
            project_request_service.accept_project_request(
                req1.request_id,
                freelancer_actor,
            )
        )
        assert len(sent_emails) == 1
        assert sent_emails[0]["recipient"] == "aria@example.com"
        assert "accepted your BriefReady project request" in sent_emails[0]["subject"]

        # Second freelancer invited then declines -> emails ONLY project owner client
        sent_emails.clear()
        req2 = asyncio.run(
            project_request_service.create_project_request(
                UUID(session_id),
                CreateProjectRequestPayload(freelancer_id="free-2"),
                client_actor,
            )
        )
        sent_emails.clear()
        asyncio.run(
            project_request_service.reject_project_request(
                req2.request_id,
                RejectProjectRequestPayload(reason="Busy this sprint"),
                freelancer_2,
            )
        )
        assert len(sent_emails) == 1
        assert sent_emails[0]["recipient"] == "aria@example.com"
        assert "declined your BriefReady project request" in sent_emails[0]["subject"]
