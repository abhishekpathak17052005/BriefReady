"""Comprehensive regression tests for AES-256-GCM encryption, DB lockout, Email MFA, and session revocation."""

from copy import deepcopy
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.core.encryption import (
    EncryptionError,
    decrypt_agreement_document,
    decrypt_brief_document,
    decrypt_text,
    encrypt_agreement_document,
    encrypt_brief_document,
    encrypt_text,
    is_encrypted_value,
    optimize_document_text,
)
from app.core.security import hash_password
from app.main import app
from app.security.rate_limit import reset_rate_limiters


class FullMemoryCollection:
    def __init__(self):
        self.documents: dict[str, dict] = {}

    @staticmethod
    def _matches(doc: dict, query: dict) -> bool:
        for key, value in query.items():
            if isinstance(value, dict):
                if "$gt" in value:
                    if doc.get(key) is None or not (doc[key] > value["$gt"]):
                        return False
                elif "$ne" in value:
                    if doc.get(key) == value["$ne"]:
                        return False
                elif "$in" in value:
                    if doc.get(key) not in value["$in"]:
                        return False
                else:
                    return False
            elif doc.get(key) != value:
                return False
        return True

    def insert_one(self, document: dict):
        doc_id = str(document["_id"])
        self.documents[doc_id] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    def find_one(self, query: dict):
        for doc in self.documents.values():
            if self._matches(doc, query):
                return deepcopy(doc)
        return None

    def find(self, query: dict):
        return [deepcopy(doc) for doc in self.documents.values() if self._matches(doc, query)]

    def update_one(self, query: dict, update: dict, upsert: bool = False):
        for doc_id, doc in list(self.documents.items()):
            if self._matches(doc, query):
                doc.update(deepcopy(update.get("$set", {})))
                return SimpleNamespace(matched_count=1, modified_count=1)
        if upsert:
            new_doc = {**query, **deepcopy(update.get("$set", {}))}
            doc_id = str(new_doc.get("_id") or len(self.documents) + 1)
            new_doc.setdefault("_id", doc_id)
            self.documents[doc_id] = new_doc
            return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    def update_many(self, query: dict, update: dict):
        count = 0
        for doc in self.documents.values():
            if self._matches(doc, query):
                doc.update(deepcopy(update.get("$set", {})))
                count += 1
        return SimpleNamespace(matched_count=count, modified_count=count)


def _csrf_headers(client: TestClient) -> dict[str, str]:
    res = client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.json()["csrf_token"]}


def test_aes_256_gcm_encryption_compression_and_document_optimization() -> None:
    raw = "Build\x00 an \x07e-commerce\r\nplatform   \n\n\n\nwith Stripe.\t "
    optimized = optimize_document_text(raw)
    assert "\x00" not in optimized
    assert "\x07" not in optimized
    assert "\n\n\n" not in optimized
    assert optimized == "Build an e-commerce\nplatform\n\nwith Stripe."

    large_doc = "Architecture specification for client portal. " * 25
    encrypted = encrypt_text(large_doc, aad="brief:BR-1")
    assert is_encrypted_value(encrypted)
    assert encrypted.startswith("br-enc-z1:")
    assert "Architecture specification" not in encrypted
    assert decrypt_text(encrypted, aad="brief:BR-1") == optimize_document_text(large_doc)

    # Wrong AAD / tampering must fail GCM tag authentication
    with pytest.raises(EncryptionError):
        decrypt_text(encrypted, aad="brief:BR-WRONG")

    tampered = encrypted[:-4] + ("AAAA" if encrypted[-4:] != "AAAA" else "BBBB")
    with pytest.raises(EncryptionError):
        decrypt_text(tampered, aad="brief:BR-1")

    # Legacy plaintext documents continue to decode cleanly
    assert decrypt_text("Legacy plaintext brief summary", aad="brief:BR-1") == "Legacy plaintext brief summary"

    brief_doc = {
        "brief_id": "BR-100",
        "original_request": "Need   a  SaaS\x00 CRM\n\n\n\nwith billing",
        "problem_statement": "Manual workflows cause delays.",
        "brief": {"title": "SaaS CRM", "overview": "Unified CRM portal.", "scope": "Auth, billing, analytics."},
    }
    enc_brief = encrypt_brief_document(brief_doc)
    assert is_encrypted_value(enc_brief["original_request"])
    assert is_encrypted_value(enc_brief["brief"]["overview"])
    dec_brief = decrypt_brief_document(enc_brief)
    assert dec_brief is not None
    assert dec_brief["original_request"] == "Need   a  SaaS CRM\n\nwith billing"
    assert dec_brief["brief"]["overview"] == "Unified CRM portal."

    agr_doc = {
        "_id": "AGR-1",
        "session_id": "sess-1",
        "quotation": {"payment_beneficiary": "Account 1234567890 IFSC HDFC0001"},
        "schedule_a": {"project_description": "Build web platform", "client_requirements": "OAuth + Billing", "deliverables": "Source"},
        "schedule_c": {"identified_work": "Complete repo"},
    }
    enc_agr = encrypt_agreement_document(agr_doc)
    assert is_encrypted_value(enc_agr["quotation"]["payment_beneficiary"])
    assert decrypt_agreement_document(enc_agr)["quotation"]["payment_beneficiary"] == "Account 1234567890 IFSC HDFC0001"


def test_db_backed_five_login_attempt_lockout_persists_across_rate_limiter_resets() -> None:
    reset_rate_limiters()
    users = FullMemoryCollection()
    sessions = FullMemoryCollection()
    now = datetime.now(timezone.utc)
    users.insert_one({
        "_id": "u-lock-1",
        "full_name": "Lock Test User",
        "email": "lock@example.com",
        "password_hash": hash_password("Correct-Pass-123!"),
        "role": "CLIENT",
        "status": "ACTIVE",
        "created_at": now,
        "updated_at": now,
    })

    with (
        patch("app.database.mongodb.users_collection", return_value=users),
        patch("app.database.mongodb.auth_sessions_collection", return_value=sessions),
        TestClient(app, raise_server_exceptions=False) as client,
    ):
        headers = _csrf_headers(client)
        for attempt in range(5):
            # Clear in-memory rate limiter to prove lockout is persisted in MongoDB.
            reset_rate_limiters()
            res = client.post(
                "/api/v1/auth/login",
                headers=headers,
                json={"email": "lock@example.com", "password": f"Wrong-{attempt}"},
            )
            assert res.status_code == 401

        assert users.documents["u-lock-1"]["failed_login_attempts"] == 5
        assert users.documents["u-lock-1"]["locked_until"] > datetime.now(timezone.utc)

        reset_rate_limiters()
        blocked = client.post(
            "/api/v1/auth/login",
            headers=headers,
            json={"email": "lock@example.com", "password": "Correct-Pass-123!"},
        )
        assert blocked.status_code == 429
        assert "Retry-After" in blocked.headers


def test_email_otp_mfa_and_session_revocation_lifecycle() -> None:
    reset_rate_limiters()
    users = FullMemoryCollection()
    sessions = FullMemoryCollection()
    challenges = FullMemoryCollection()
    sent_emails: list[dict] = []
    now = datetime.now(timezone.utc)
    users.insert_one({
        "_id": "u-mfa-1",
        "full_name": "MFA User",
        "email": "mfa@example.com",
        "password_hash": hash_password("Strong-Pass-987!"),
        "role": "CLIENT",
        "status": "ACTIVE",
        "created_at": now,
        "updated_at": now,
    })

    def fake_send_email(**kwargs):
        sent_emails.append(kwargs)
        return True

    with (
        patch("app.database.mongodb.users_collection", return_value=users),
        patch("app.database.mongodb.auth_sessions_collection", return_value=sessions),
        patch("app.database.mongodb.mfa_challenges_collection", return_value=challenges),
        patch("app.api.routes.auth_routes.email_delivery_configured", return_value=True),
        patch("app.api.routes.auth_routes.queue_transactional_email", side_effect=fake_send_email),
        TestClient(app, raise_server_exceptions=False) as client,
        TestClient(app, raise_server_exceptions=False) as client_two,
    ):
        # Sign in from two devices so we can test targeted & global revocation
        h1 = _csrf_headers(client)
        r1 = client.post("/api/v1/auth/login", headers=h1, json={"email": "mfa@example.com", "password": "Strong-Pass-987!"})
        assert r1.status_code == 200
        assert r1.json()["mfa_required"] is False

        h2 = _csrf_headers(client_two)
        r2 = client_two.post("/api/v1/auth/login", headers=h2, json={"email": "mfa@example.com", "password": "Strong-Pass-987!"})
        assert r2.status_code == 200

        # List sessions from client 1 -> sees 2 active sessions
        h1 = _csrf_headers(client)
        listed = client.get("/api/v1/auth/sessions")
        assert listed.status_code == 200
        assert len(listed.json()["items"]) == 2
        other = next(item for item in listed.json()["items"] if not item["is_current"])

        # Revoke client 2 session by ID
        del_res = client.delete(f"/api/v1/auth/sessions/{other['session_id']}", headers=h1)
        assert del_res.status_code == 200
        assert client_two.get("/api/v1/auth/me").status_code == 401
        assert client.get("/api/v1/auth/me").status_code == 200

        # Request & confirm Email OTP MFA setup
        setup_req = client.post("/api/v1/auth/mfa/setup/request", headers=h1)
        assert setup_req.status_code == 200
        challenge_token = setup_req.json()["challenge_token"]
        # OTP in DB must be encrypted, never plaintext
        stored_challenge = next(iter(challenges.documents.values()))
        assert is_encrypted_value(stored_challenge["code_encrypted"])
        otp_code = sent_emails[-1]["text"].split("is: ")[1].splitlines()[0].strip()

        confirm_res = client.post(
            "/api/v1/auth/mfa/setup/confirm",
            headers=h1,
            json={"challenge_token": challenge_token, "code": otp_code},
        )
        assert confirm_res.status_code == 200
        assert confirm_res.json()["user"]["mfa_enabled"] is True

        # Log out and log back in -> must return MFA challenge without issuing cookie yet
        h1 = _csrf_headers(client)
        assert client.post("/api/v1/auth/logout", headers=h1).status_code == 200
        h1 = _csrf_headers(client)
        login_mfa = client.post(
            "/api/v1/auth/login",
            headers=h1,
            json={"email": "mfa@example.com", "password": "Strong-Pass-987!"},
        )
        assert login_mfa.status_code == 200
        login_body = login_mfa.json()
        assert login_body["mfa_required"] is True
        assert login_body["user"] is None
        assert client.get("/api/v1/auth/me").status_code == 401

        login_otp = sent_emails[-1]["text"].split("is: ")[1].splitlines()[0].strip()
        bad_verify = client.post(
            "/api/v1/auth/mfa/verify-login",
            headers=h1,
            json={"challenge_token": login_body["challenge_token"], "code": "000000" if login_otp != "000000" else "999999"},
        )
        assert bad_verify.status_code == 401

        ok_verify = client.post(
            "/api/v1/auth/mfa/verify-login",
            headers=h1,
            json={"challenge_token": login_body["challenge_token"], "code": login_otp},
        )
        assert ok_verify.status_code == 200
        assert ok_verify.json()["user"]["mfa_enabled"] is True
        assert client.get("/api/v1/auth/me").status_code == 200

        # Revoke all sessions globally invalidates current cookie via revoked_at + session_version
        h1 = _csrf_headers(client)
        revoke_all = client.post("/api/v1/auth/sessions/revoke-all", headers=h1)
        assert revoke_all.status_code == 200
        assert client.get("/api/v1/auth/me").status_code == 401
