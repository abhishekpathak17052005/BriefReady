from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.core import encryption
from app.schemas.auth_schema import AuthUser
from app.schemas.implementation_plan_schema import (
    ImplementationPlanApprovalRequest,
    ImplementationPlanDraftUpdateRequest,
    TimelinePhaseCommentRequest,
    TimelinePhaseEditItem,
)
from app.services import (
    implementation_plan_service as plan_service,
    project_chat_service,
)
from app.utils.exceptions import ConflictError, ForbiddenError
from tests.test_deletion_and_execution_recovery import FullMemoryCollection, SESS_1, _wire_collections
from tests.test_workflow_corrections import _make_session_doc


def _now():
    return datetime.now(timezone.utc)


def _client() -> AuthUser:
    return AuthUser(id="client-1", full_name="Rai Client", email="c@example.com", role="CLIENT", status="ACTIVE")


def _freelancer() -> AuthUser:
    return AuthUser(id="freelancer-1", full_name="Abhishek Builder", email="f@example.com", role="FREELANCER", status="ACTIVE")


def _outsider_freelancer() -> AuthUser:
    return AuthUser(id="freelancer-2", full_name="Other Builder", email="f2@example.com", role="FREELANCER", status="ACTIVE")


def test_agreement_fallback_normalizes_bulleted_string_deliverables_and_missing_material(monkeypatch, tmp_path):
    collections: dict[str, FullMemoryCollection] = {
        "clarification_sessions": FullMemoryCollection(
            [
                {
                    "_id": SESS_1,
                    "owner_id": "client-1",
                    "original_request": "Build a mobile store and repair booking platform.",
                    "assigned_freelancer_ids": ["freelancer-1"],
                    "requirements": [{"id": "REQ-001", "requirement": "Online catalog and repair slots", "status": "confirmed"}],
                    "revision": 1,
                }
            ]
        ),
        "project_agreements": FullMemoryCollection(
            [
                {
                    "_id": "AGR-7DE30FE4",
                    "agreement_reference": "AGR-7DE30FE4",
                    "session_id": SESS_1,
                    "workflow_state": "EXECUTED",
                    "version": 1,
                    "schedule_a": {
                        "project_title": "Mobile Store",
                        # Exact malformed string format from local log causing '•', 'M', 'o'
                        "deliverables": "• Mobile catalog web app\n• Online repair booking portal\n- Admin dashboard",
                    },
                    "schedule_b": {"milestones": []},
                }
            ]
        ),
    }
    _wire_collections(monkeypatch, collections)

    # Force AI generation failure so fallback draft path runs after fallback material dict
    import asyncio
    with patch.object(plan_service, "generate_implementation_plan", new=AsyncMock(side_effect=RuntimeError("AI offline"))):
        agr_doc = collections["project_agreements"].find_one({"_id": "AGR-7DE30FE4"})
        sess_doc = collections["clarification_sessions"].find_one({"_id": SESS_1})
        res = asyncio.run(plan_service.generate_timeline_from_executed_agreement(agr_doc, sess_doc, _freelancer()))

    assert len(res.phases) == 3
    assert res.phases[0].deliverables == ["Mobile catalog web app"]
    assert res.phases[1].deliverables == ["Online repair booking portal"]
    assert res.phases[2].deliverables == ["Admin dashboard"]
    for phase in res.phases:
        for d in phase.deliverables:
            assert len(d) >= 3
            assert not d.startswith("•")


@pytest.mark.asyncio
async def test_freelancer_sole_timeline_ownership_and_client_review_workflow(monkeypatch):
    sess_doc = _make_session_doc(SESS_1, "client-1")
    sess_doc["assigned_freelancer_ids"] = ["freelancer-1"]
    collections: dict[str, FullMemoryCollection] = {
        "clarification_sessions": FullMemoryCollection([sess_doc]),
        "project_agreements": FullMemoryCollection(
            [
                {
                    "_id": "agr-1",
                    "session_id": SESS_1,
                    "workflow_state": "EXECUTED",
                    "version": 1,
                    "schedule_b": {"proposed_completion_date": "2027-02-15"},
                }
            ]
        ),
        "users": FullMemoryCollection(
            [
                {"_id": "client-1", "full_name": "Rai Client", "role": "CLIENT"},
                {"_id": "freelancer-1", "full_name": "Abhishek Builder", "role": "FREELANCER"},
            ]
        ),
    }
    _wire_collections(monkeypatch, collections)

    ai_draft = {
        "summary": "Two-phase clinic booking rollout.",
        "phases": [
            {
                "id": "PHASE-01",
                "order": 1,
                "name": "Core Booking API",
                "objective": "Implement clinic schedule and booking endpoints.",
                "tasks": ["Build appointment endpoints"],
                "deliverables": ["Booking API"],
                "acceptance_criteria": ["Bookings persist in MongoDB"],
                "depends_on": [],
                "related_requirement_ids": ["REQ-001"],
            },
            {
                "id": "PHASE-02",
                "order": 2,
                "name": "Patient Frontend",
                "objective": "Implement patient slot selection UI.",
                "tasks": ["Build calendar picker"],
                "deliverables": ["Patient booking UI"],
                "acceptance_criteria": ["Patient can book slot"],
                "depends_on": ["PHASE-01"],
                "related_requirement_ids": ["REQ-001"],
            },
        ],
        "scope_change_requests": [],
    }

    material = {
        "requirements_contract_version": "1.0",
        "session_revision": 1,
        "confirmed_requirements": [{"id": "REQ-001", "requirement": "Appointment booking"}],
        "unresolved_requirements": [],
        "unresolved_questions": [],
        "approved_brief": None,
        "current_feasibility": None,
        "provisional_reasons": [],
        "source_fingerprint": "fp-1",
        "source_brief_version": None,
        "source_feasibility_report_id": None,
    }
    monkeypatch.setattr(plan_service, "_current_material", lambda _session: material)

    with patch.object(plan_service, "generate_implementation_plan", new=AsyncMock(return_value=ai_draft)):
        # Client CANNOT generate timeline
        with pytest.raises(ForbiddenError):
            await plan_service.generate_initial_implementation_plan(SESS_1, _client())

        # Unassigned freelancer CANNOT generate timeline
        with pytest.raises(Exception):
            await plan_service.generate_initial_implementation_plan(SESS_1, _outsider_freelancer())

        # Assigned freelancer generates private draft
        draft = await plan_service.generate_initial_implementation_plan(SESS_1, _freelancer())
        assert draft.status == "freelancer_review"
        assert draft.timeline_lifecycle_status == "DRAFT"
        assert draft.author_id == "freelancer-1"

    # Client CANNOT see private freelancer draft phases yet
    client_view_before = plan_service.get_current_implementation_plan(SESS_1, _client())
    assert client_view_before is not None
    assert client_view_before.visible_to_client is False
    assert client_view_before.phases == []

    # Client CANNOT edit draft phases
    with pytest.raises(ForbiddenError):
        plan_service.update_freelancer_timeline_draft(
            SESS_1,
            ImplementationPlanDraftUpdateRequest(
                expected_version=draft.version,
                phases=[
                    TimelinePhaseEditItem(
                        order=1,
                        name="Client hijack",
                        objective="Attempted direct client phase edit.",
                        tasks=["Task 1"],
                        deliverables=["Deliverable 1"],
                        acceptance_criteria=["Accept 1"],
                    )
                ],
            ),
            _client(),
        )

    # Freelancer exceeding executed agreement deadline is blocked cleanly
    with pytest.raises(ConflictError, match="exceeds the executed agreement deadline"):
        plan_service.update_freelancer_timeline_draft(
            SESS_1,
            ImplementationPlanDraftUpdateRequest(
                expected_version=draft.version,
                phases=[
                    TimelinePhaseEditItem(
                        order=1,
                        name="Phase 1",
                        objective="Complete architecture setup.",
                        tasks=["Setup repo"],
                        deliverables=["Repo setup"],
                        acceptance_criteria=["Repo ready"],
                        end_date="2027-03-01",
                    )
                ],
                submit_to_client=True,
            ),
            _freelancer(),
        )

    # Freelancer edits valid dates and submits to client
    submitted = plan_service.update_freelancer_timeline_draft(
        SESS_1,
        ImplementationPlanDraftUpdateRequest(
            expected_version=draft.version,
            summary="Freelancer-verified clinic rollout plan.",
            phases=[
                TimelinePhaseEditItem(
                    order=1,
                    name="Booking Backend",
                    objective="Implement appointment booking APIs.",
                    tasks=["Build REST endpoints"],
                    deliverables=["Booking API"],
                    acceptance_criteria=["API tests pass"],
                    duration_value=10,
                    duration_unit="days",
                    start_date="2027-01-10",
                    end_date="2027-01-20",
                ),
                TimelinePhaseEditItem(
                    order=2,
                    name="Patient Booking Portal",
                    objective="Build responsive appointment portal.",
                    tasks=["Build slot selector"],
                    deliverables=["Booking UI"],
                    acceptance_criteria=["Slot selection works"],
                    depends_on=["PHASE-01"],
                    duration_value=12,
                    duration_unit="days",
                    start_date="2027-01-21",
                    end_date="2027-02-02",
                ),
            ],
            submit_to_client=True,
        ),
        _freelancer(),
    )
    assert submitted.status == "client_review"
    assert submitted.timeline_lifecycle_status == "SUBMITTED_FOR_CLIENT_REVIEW"

    # Freelancer CANNOT accept their own submitted timeline
    with pytest.raises(ConflictError):
        plan_service.approve_implementation_plan(
            SESS_1, ImplementationPlanApprovalRequest(expected_version=submitted.version), _freelancer()
        )

    # Client comments and requests changes on PHASE-02 without mutating phases
    commented = plan_service.add_timeline_phase_comment(
        SESS_1,
        TimelinePhaseCommentRequest(
            expected_version=submitted.version,
            phase_id="PHASE-02",
            comment_type="CHANGE_REQUEST",
            body="Please include email confirmation template testing in Phase 2.",
        ),
        _client(),
    )
    assert commented.timeline_lifecycle_status == "CLIENT_FEEDBACK_RECEIVED"
    assert len(commented.phase_comments) == 1

    # Freelancer revises -> creates immutable version 2, keeping version 1 intact
    revised = plan_service.update_freelancer_timeline_draft(
        SESS_1,
        ImplementationPlanDraftUpdateRequest(
            expected_version=submitted.version,
            summary="Revised plan with email notification testing.",
            phases=[
                TimelinePhaseEditItem(
                    order=1,
                    name="Booking Backend",
                    objective="Implement appointment booking APIs.",
                    tasks=["Build REST endpoints"],
                    deliverables=["Booking API"],
                    acceptance_criteria=["API tests pass"],
                    end_date="2027-01-20",
                ),
                TimelinePhaseEditItem(
                    order=2,
                    name="Patient Portal & Notifications",
                    objective="Build appointment portal and email reminders.",
                    tasks=["Build slot selector", "Test email notifications"],
                    deliverables=["Booking UI", "Email reminder verification"],
                    acceptance_criteria=["Reminders delivered"],
                    depends_on=["PHASE-01"],
                    end_date="2027-02-05",
                ),
            ],
            submit_to_client=True,
        ),
        _freelancer(),
    )
    assert revised.version == 2
    assert revised.timeline_lifecycle_status == "SUBMITTED_FOR_CLIENT_REVIEW"
    versions = plan_service.list_implementation_plan_versions(SESS_1, _client())
    assert [v.version for v in versions] == [2, 1]

    # Client approves version 2 -> APPROVED
    approved = plan_service.approve_implementation_plan(
        SESS_1, ImplementationPlanApprovalRequest(expected_version=revised.version), _client()
    )
    assert approved.status == "approved"
    assert approved.timeline_lifecycle_status == "APPROVED"


def test_decrypt_brief_uses_brief_id_as_alternate_aad(monkeypatch):
    """Bug A regression: decrypt_brief_document must try brief_id as an alternate AAD.

    Scenario: a document was encrypted with AAD='brief:BR-TESTID' (using brief_id as the
    primary AAD at write time). Later, when the document is retrieved with
    clarification_session_id='sess-uuid-1', _brief_aad() would derive 'brief:sess-uuid-1' as
    the primary AAD, which does not match — but the brief_id field 'BR-TESTID' is present and
    should be tried as an alternate.
    """
    # Encrypt with AAD based on brief_id
    encrypt_settings = SimpleNamespace(
        auth_encryption_key=SimpleNamespace(get_secret_value=lambda: "aad-regression-test-key-aabbccdd1234"),
        auth_csrf_secret=None,
        auth_encryption_fallback_keys=None,
    )
    monkeypatch.setattr(encryption, "get_settings", lambda: encrypt_settings)

    # Build a document where _brief_aad() will produce 'brief:BR-TESTID'
    source_doc = {
        "brief_id": "BR-TESTID",
        "clarification_session_id": "",  # empty so _brief_aad uses brief_id
        "original_request": "Build the test portal",
        "problem_statement": "Portal needs scheduling",
        "brief": {"overview": "Brief overview text", "scope": "Brief scope text"},
    }
    encrypted_doc = encryption.encrypt_brief_document(source_doc)
    # Confirm it was encrypted with AAD 'brief:BR-TESTID'
    assert encryption.is_encrypted_value(encrypted_doc["original_request"])

    # Now simulate retrieval: clarification_session_id is set to a different value.
    # _brief_aad() will produce 'brief:sess-uuid-1', which won't match the ciphertext,
    # but brief_id='BR-TESTID' should be found in the alternate AAD set.
    retrieval_doc = dict(encrypted_doc)
    retrieval_doc["clarification_session_id"] = "sess-uuid-1"
    retrieval_doc["brief_id"] = "BR-TESTID"

    decrypted = encryption.decrypt_brief_document(retrieval_doc)
    assert decrypted["original_request"] == "Build the test portal"
    assert decrypted["problem_statement"] == "Portal needs scheduling"
    assert decrypted["brief"]["overview"] == "Brief overview text"
    assert decrypted["brief"]["scope"] == "Brief scope text"


def test_brief_encryption_backwards_compatibility_and_chat_resilience(monkeypatch):
    # 1. Encrypt with legacy CSRF-derived key + session AAD, then configure new AUTH_ENCRYPTION_KEY
    legacy_settings = SimpleNamespace(
        auth_encryption_key=None,
        auth_csrf_secret=SimpleNamespace(get_secret_value=lambda: "legacy-csrf-secret-value-123456"),
    )
    monkeypatch.setattr(encryption, "get_settings", lambda: legacy_settings)
    brief_doc = encryption.encrypt_brief_document(
        {
            "brief_id": "brief-new",
            "clarification_session_id": SESS_1,
            "original_request": "Build secure portal",
            "problem_statement": "Need appointment tracking",
            "brief": {"overview": "Clinic app overview", "scope": "Core booking scope"},
        }
    )

    rotated_settings = SimpleNamespace(
        auth_encryption_key=SimpleNamespace(get_secret_value=lambda: "new-primary-aes-encryption-key-987654321"),
        auth_csrf_secret=SimpleNamespace(get_secret_value=lambda: "legacy-csrf-secret-value-123456"),
    )
    monkeypatch.setattr(encryption, "get_settings", lambda: rotated_settings)
    decrypted = encryption.decrypt_brief_document(brief_doc)
    assert decrypted["brief"]["overview"] == "Clinic app overview"

    # 2. Legacy plaintext passes cleanly
    plain = encryption.decrypt_brief_document({"brief_id": "b0", "original_request": "Plain text request"})
    assert plain["original_request"] == "Plain text request"

    # 3. Wrong key/corrupted tag still fails safely (never returns ciphertext as plaintext)
    bad_settings = SimpleNamespace(
        auth_encryption_key=SimpleNamespace(get_secret_value=lambda: "completely-unrelated-wrong-key-000000"),
        auth_csrf_secret=SimpleNamespace(get_secret_value=lambda: "unrelated-csrf-000000"),
    )
    monkeypatch.setattr(encryption, "get_settings", lambda: bad_settings)
    with pytest.raises(encryption.EncryptionError):
        encryption.decrypt_brief_document(brief_doc)

    # 4. Project chat context falls back to session_doc.original_request instead of HTTP 500
    monkeypatch.setattr(
        project_chat_service,
        "briefs_collection",
        lambda: FullMemoryCollection([brief_doc]),
    )
    title, summary = project_chat_service._extract_project_context(
        {"_id": SESS_1, "generated_brief_id": "brief-new", "original_request": "Clinic portal fallback title."}
    )
    assert "Clinic portal fallback title" in title
    assert "Clinic portal fallback title" in summary
