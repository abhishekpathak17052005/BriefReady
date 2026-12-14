"""Tests for the 4 BriefReady critical workflow corrections."""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
from unittest.mock import AsyncMock, patch

import pytest
from langchain_core.runnables import RunnableLambda

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.integrations.ai_integration import IntegrationUnavailable
from app.schemas.implementation_plan_schema import PhaseRevisionRequest, PhaseTransitionRequest
from app.schemas.project_request_schema import (
    ChangeFreelancerPayload,
    CreateProjectRequestOfferPayload,
    CreateProposalDraftPayload,
    WithdrawProjectRequestPayload,
)
from app.security.rate_limit import reset_rate_limiters
from app.services import implementation_plan_service as plan_service
from app.services import project_request_service as req_service
from app.utils.exceptions import AIProviderError, ConflictError, ForbiddenError
from tests.auth_test_helpers import TEST_CLIENT, TEST_FREELANCER
from tests.test_project_requests import (
    FREELANCER_2,
    MemoryCollection,
    SESSION_ID,
    _build_env,
    _patches,
)


class _SortLimitCursor:
    def __init__(self, items):
        self._items = list(items)

    def sort(self, keys, direction=1):
        if isinstance(keys, list):
            for field, d in reversed(keys):
                self._items.sort(key=lambda item: item.get(field) or 0, reverse=d < 0)
        else:
            self._items.sort(key=lambda item: item.get(keys) or 0, reverse=direction < 0)
        return self

    def limit(self, count):
        self._items = self._items[:count]
        return self

    def __iter__(self):
        return iter(self._items)


class _SortLimitCollection(MemoryCollection):
    def find(self, query=None, projection=None, **kwargs):
        with self._lock:
            q = query or {}
            return _SortLimitCursor([deepcopy(doc) for doc in self.documents.values() if self._matches(doc, q)])

    def replace_one(self, query, replacement, upsert=False, **kwargs):
        with self._lock:
            for key, doc in self.documents.items():
                if self._matches(doc, query):
                    self.documents[key] = deepcopy(replacement)
                    return type("_Res", (), {"matched_count": 1, "modified_count": 1})()
            if upsert:
                item = deepcopy(replacement)
                key = item.get("_id") or query.get("_id")
                self.documents[key] = item
                return type("_Res", (), {"matched_count": 0, "modified_count": 1})()
            return type("_Res", (), {"matched_count": 0, "modified_count": 0})()


def _make_session_doc(session_id: str = SESSION_ID, client_id: str = TEST_CLIENT.id) -> dict:
    now = datetime.now(timezone.utc)
    return {
        "_id": session_id,
        "owner_id": client_id,
        "original_request": "Build a clinic appointment booking portal with doctor schedules and reminders.",
        "status": "READY_FOR_BRIEF",
        "revision": 2,
        "assigned_freelancer_ids": [TEST_FREELANCER.id],
        "requirements": [
            {
                "id": "REQ-001",
                "requirement": "Patients can browse available doctors and request consultation slots.",
                "status": "unclear",
                "priority": "required",
                "reason": "Core clinic appointment workflow requested by client.",
            }
        ],
        "questions": [
            {
                "id": "Q-001",
                "requirement_id": "REQ-001",
                "question": "How should patients verify their appointment request?",
                "why_needed": "Determines authentication complexity and SMS/email cost.",
                "required": True,
                "priority": "required",
                "suggested_options": ["Email confirmation link", "Phone OTP", "Admin manual approval"],
                "answer": None,
                "parent_question_id": None,
            }
        ],
        "question_history": [],
        "requirements_output": {
            "contract_version": "1.0",
            "confirmed_requirements": [
                {
                    "id": "REQ-001",
                    "statement": "Patients can browse available doctors and request consultation slots.",
                    "priority": "HIGH",
                    "category": "CORE",
                    "source": "CLIENT_DESCRIPTION",
                }
            ],
            "unclear_requirements": [],
            "missing_requirements": [],
            "assumptions": [],
            "technical_dependencies": [],
        },
        "generated_brief": {
            "version": 1,
            "approved": True,
            "project_overview": "Clinic appointment portal.",
        },
        "created_at": now,
        "updated_at": now,
    }


def _make_feasibility_doc(session_id: str = SESSION_ID) -> dict:
    now = datetime.now(timezone.utc)
    return {
        "_id": "feas-1",
        "report_id": "feas-1",
        "session_id": session_id,
        "report_version": 1,
        "source_session_revision": 2,
        "overall_feasibility": "FEASIBLE",
        "summary": "Clear scope for an MVP clinic booking web application.",
        "timeline_plan": {"total_weeks_min": 4, "total_weeks_max": 6, "milestones": []},
        "technical_stack": {"recommended_stack": ["React", "FastAPI", "MongoDB"]},
        "recommendations": ["Start with email confirmation before adding paid SMS OTP."],
        "created_at": now,
        "updated_at": now,
    }


# ---------------------------------------------------------------------------
# PART 1: AI Decision Assistant ("Not sure — help me decide")
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_ai_decision_assistant_primary_and_fallback_and_unavailable():
    from app.services import clarification_session_service as cs_service

    session_doc = _make_session_doc()
    sessions_col = _SortLimitCollection([session_doc])

    rich_result = {
        "recommendation": "Email confirmation link",
        "recommended_decision": "Email confirmation link",
        "explanation": "Email confirmation avoids SMS gateway fees while verifying patient contact details.",
        "alternative_options": ["Phone OTP", "Admin manual approval"],
        "advantages": ["Zero per-message SMS cost", "Fast to implement"],
        "limitations": ["Patients must check their inbox"],
        "project_impact": "Keeps onboarding simple and reduces external integration dependencies.",
        "suggested_answer": "Email confirmation link",
        "confidence": "HIGH",
    }

    with (
        patch.object(cs_service, "clarification_sessions_collection", return_value=sessions_col),
        patch.object(cs_service, "recommend_clarification_decision", new=AsyncMock(return_value=rich_result)),
    ):
        resp = await cs_service.request_ai_decision_recommendation(SESSION_ID, "Q-001", TEST_CLIENT)
        assert resp.recommended_decision == "Email confirmation link"
        assert resp.suggested_answer == "Email confirmation link"
        assert "Zero per-message SMS cost" in resp.advantages
        # Critical: AI recommendation must NOT auto-confirm the client's answer
        stored = sessions_col.find_one({"_id": SESSION_ID})
        assert stored["questions"][0]["answer"] is None

    # Both providers fail -> safe unavailable message, never fabricated output
    with (
        patch.object(cs_service, "clarification_sessions_collection", return_value=sessions_col),
        patch.object(
            cs_service,
            "recommend_clarification_decision",
            new=AsyncMock(side_effect=IntegrationUnavailable("Both Gemini and Groq failed")),
        ),
    ):
        with pytest.raises(AIProviderError) as exc_info:
            await cs_service.request_ai_decision_recommendation(SESSION_ID, "Q-001", TEST_CLIENT)
        assert "temporarily unavailable" in str(exc_info.value).lower()


def test_ai_llm_chain_falls_back_to_groq_when_gemini_fails():
    from ai_engine.app.llm import gemini as gemini_mod
    from ai_engine.app.schemas import DiscoveryRecommendationResult

    gemini_mod.structured_model.cache_clear()

    def _fail_gemini(_):
        raise RuntimeError("Gemini 503 unavailable")

    expected = DiscoveryRecommendationResult(
        recommendation="Email confirmation link",
        recommended_decision="Email confirmation link",
        explanation="Best fit for low-cost clinic MVP.",
        alternative_options=["Phone OTP"],
        advantages=["Low cost"],
        limitations=["Requires email"],
        project_impact="Reduces integration complexity.",
        suggested_answer="Email confirmation link",
    )

    class _FakeGeminiModel:
        def with_structured_output(self, schema):
            return RunnableLambda(_fail_gemini)

    fake_settings = type(
        "_Settings",
        (),
        {"gemini_model": "gemini-3.5-flash-lite"},
    )()

    with (
        patch.object(gemini_mod, "get_ai_settings", return_value=fake_settings),
        patch.object(gemini_mod, "get_gemini_model", return_value=_FakeGeminiModel()),
        patch.object(gemini_mod, "_build_gemini_model", return_value=_FakeGeminiModel()),
        patch.object(gemini_mod, "_build_groq_chain", return_value=RunnableLambda(lambda _: expected)),
    ):
        chain = gemini_mod.structured_model(DiscoveryRecommendationResult)
        result = chain.invoke("Choose verification method")
        assert result.recommended_decision == "Email confirmation link"

    gemini_mod.structured_model.cache_clear()


# ---------------------------------------------------------------------------
# PART 3: Strict 2-Counter-Offer Limit, Recovery & Re-selection
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_counter_offer_limit_enforced_and_recovery_actions_work():
    reset_rate_limiters()
    env = _build_env()
    ps = _patches(env, is_stale=False)
    for p in ps:
        p.start()
    try:
        # Client creates draft and submits initial proposal (offer v1, NOT a counter-offer)
        draft_detail = await req_service.create_or_resume_proposal_draft(
            SESSION_ID,
            CreateProposalDraftPayload(
                freelancer_id=TEST_FREELANCER.id,
                draft={
                    "scope_reviewed": True,
                    "budget_amount": 50000,
                    "currency": "INR",
                    "payment_type": "MILESTONE",
                    "estimated_duration": 4,
                    "duration_unit": "weeks",
                    "message": "Initial clinic website proposal.",
                },
            ),
            TEST_CLIENT,
        )
        submitted = await req_service.submit_proposal_draft(draft_detail.request_id, TEST_CLIENT)
        assert submitted.counter_offer_count == 0
        assert submitted.negotiation_limit_reached is False

        # Counter-offer #1 (by Freelancer) -> counter_offer_count == 1
        await req_service.submit_project_request_offer(
            submitted.request_id,
            CreateProjectRequestOfferPayload(
                proposed_budget=60000,
                currency="INR",
                proposed_duration=5,
                proposed_duration_unit="weeks",
                message="Adding buffer for doctor schedule admin tools.",
            ),
            TEST_FREELANCER,
        )
        after_c1 = await req_service.get_project_request_detail(submitted.request_id, TEST_CLIENT)
        assert after_c1.counter_offer_count == 1
        assert after_c1.status == "NEGOTIATING"
        assert after_c1.negotiation_limit_reached is False

        # Counter-offer #2 (by Client) -> counter_offer_count == 2, COUNTER_LIMIT_REACHED
        await req_service.submit_project_request_offer(
            submitted.request_id,
            CreateProjectRequestOfferPayload(
                proposed_budget=55000,
                currency="INR",
                proposed_duration=5,
                proposed_duration_unit="weeks",
                message="Final counter at 55k INR.",
            ),
            TEST_CLIENT,
        )
        after_c2 = await req_service.get_project_request_detail(submitted.request_id, TEST_CLIENT)
        assert after_c2.counter_offer_count == 2
        assert after_c2.status == "COUNTER_LIMIT_REACHED"
        assert after_c2.negotiation_limit_reached is True

        # Counter-offer #3 -> strictly blocked with ConflictError
        with pytest.raises(ConflictError) as exc_info:
            await req_service.submit_project_request_offer(
                submitted.request_id,
                CreateProjectRequestOfferPayload(
                    proposed_budget=58000,
                    currency="INR",
                    proposed_duration=5,
                    proposed_duration_unit="weeks",
                    message="Third counter should fail.",
                ),
                TEST_FREELANCER,
            )
        assert "maximum" in str(exc_info.value).lower()

        # Client chooses another freelancer -> marks old request FREELANCER_CHANGED
        changed = await req_service.change_freelancer_for_request(
            submitted.request_id,
            ChangeFreelancerPayload(reason="Switching freelancer after reaching limit."),
            TEST_CLIENT,
        )
        assert changed.status == "FREELANCER_CHANGED"

        # New proposal draft for FREELANCER_2 reuses proposal draft but starts at counter_offer_count == 0
        new_draft = await req_service.create_or_resume_proposal_draft(
            SESSION_ID,
            CreateProposalDraftPayload(
                freelancer_id=FREELANCER_2.id,
                reuse_from_request_id=submitted.request_id,
            ),
            TEST_CLIENT,
        )
        assert new_draft.request_id != submitted.request_id
        assert new_draft.counter_offer_count == 0
        assert new_draft.proposal_draft is not None
        assert new_draft.proposal_draft["budget_amount"] == 50000

        # Withdraw recovery sets WITHDRAWN_BY_CLIENT
        withdrawn = await req_service.withdraw_project_request(
            new_draft.request_id,
            WithdrawProjectRequestPayload(reason="Project paused by client."),
            TEST_CLIENT,
        )
        assert withdrawn.status == "WITHDRAWN_BY_CLIENT"
    finally:
        for p in ps:
            p.stop()


# ---------------------------------------------------------------------------
# PART 4: Agreement-Driven Phase-Wise Timeline & Role-Based Review
# ---------------------------------------------------------------------------


async def test_agreement_driven_timeline_generation_and_role_review():
    session_doc = _make_session_doc()
    session_doc["requirements"][0]["status"] = "confirmed"
    session_doc["requirements"][0]["information_source"] = "client_answer"
    session_doc["requirements"][0]["client_answer"] = "Email confirmation link"
    session_doc["questions"][0]["answer"] = "Email confirmation link"
    feas_doc = _make_feasibility_doc()
    sessions_col = _SortLimitCollection([session_doc])
    feas_col = _SortLimitCollection([feas_doc])
    plans_col = _SortLimitCollection()
    users_col = _SortLimitCollection([
        {
            "_id": TEST_FREELANCER.id,
            "email": TEST_FREELANCER.email,
            "full_name": TEST_FREELANCER.full_name,
            "role": "FREELANCER",
            "status": "ACTIVE",
        },
    ])

    executed_agreement = {
        "_id": "agr-1",
        "agreement_reference": "AGR-2026-001",
        "version": 1,
        "workflow_state": "EXECUTED",
        "client_id": TEST_CLIENT.id,
        "freelancer_id": TEST_FREELANCER.id,
        "effective_date": "2026-12-15",
        "schedule_a": {
            "project_title": "Clinic Appointment Portal",
            "deliverables": [
                "Patient booking UI & doctor directory",
                "Clinic admin schedule management & email alerts",
            ],
        },
        "schedule_b": {
            "estimated_duration": 21,
            "duration_unit": "days",
            "proposed_start_date": "2026-12-15",
            "proposed_completion_date": "2027-01-04",
            "milestones": [
                {"title": "Foundation & Doctor Directory", "deliverables": "Directory + DB schema"},
                {"title": "Appointment Booking & Admin Dashboard", "deliverables": "Booking flow + email alerts"},
            ],
        },
    }

    with (
        patch.object(plan_service, "clarification_sessions_collection", return_value=sessions_col),
        patch.object(plan_service, "feasibility_reports_collection", return_value=feas_col),
        patch.object(plan_service, "implementation_plans_collection", return_value=plans_col),
        patch.object(plan_service, "users_collection", return_value=users_col),
        patch.object(plan_service, "generate_implementation_plan", new=AsyncMock(side_effect=IntegrationUnavailable("offline"))),
        patch.object(plan_service, "create_notification", lambda **kwargs: None),
    ):
        # Non-executed agreement must be rejected
        draft_agr = {**executed_agreement, "workflow_state": "IN_REVIEW"}
        with pytest.raises(ConflictError):
            await plan_service.generate_timeline_from_executed_agreement(draft_agr, session_doc, TEST_CLIENT)

        # Executed agreement generates full timeline idempotently
        timeline = await plan_service.generate_timeline_from_executed_agreement(executed_agreement, session_doc, TEST_CLIENT)
        assert timeline.auto_generated_from_agreement is True
        assert timeline.agreement_id == "agr-1"
        assert timeline.status == "approved"
        assert timeline.planned_start_date == "2026-12-15"
        assert timeline.planned_completion_date == "2027-01-04"
        assert len(timeline.phases) == 2
        assert timeline.phases[0].status == "IN_PROGRESS"
        assert timeline.phases[1].status == "UPCOMING"
        assert timeline.phases[0].start_date is not None
        assert timeline.phases[0].end_date is not None

        # Second call returns the exact same plan (idempotent)
        timeline_2 = await plan_service.generate_timeline_from_executed_agreement(executed_agreement, session_doc, TEST_CLIENT)
        assert timeline_2.plan_id == timeline.plan_id

        # Freelancer submits PHASE-01 for review
        submitted = plan_service.submit_phase_for_review(
            SESSION_ID,
            "PHASE-01",
            PhaseTransitionRequest(expected_version=timeline.version, note="Directory ready for review"),
            TEST_FREELANCER,
        )
        assert submitted.phases[0].status == "SUBMITTED_FOR_REVIEW"

        # Freelancer MUST NOT be able to self-approve deliverables
        with pytest.raises(ForbiddenError):
            plan_service.approve_phase_deliverables(
                SESSION_ID,
                "PHASE-01",
                PhaseTransitionRequest(expected_version=timeline.version),
                TEST_FREELANCER,
            )

        # Client requests revision -> REVISION_REQUIRED
        revised = plan_service.request_phase_revision(
            SESSION_ID,
            "PHASE-01",
            PhaseRevisionRequest(expected_version=timeline.version, reason="Please add consultation hours filter."),
            TEST_CLIENT,
        )
        assert revised.phases[0].status == "REVISION_REQUIRED"
        assert "consultation hours" in (revised.phases[0].revision_reason or "")

        # Freelancer re-submits -> Client approves -> PHASE-01 COMPLETED & PHASE-02 unlocked to IN_PROGRESS
        resubmitted = plan_service.submit_phase_for_review(
            SESSION_ID,
            "PHASE-01",
            PhaseTransitionRequest(expected_version=timeline.version, note="Added consultation hours filter"),
            TEST_FREELANCER,
        )
        assert resubmitted.phases[0].status == "SUBMITTED_FOR_REVIEW"

        approved = plan_service.approve_phase_deliverables(
            SESSION_ID,
            "PHASE-01",
            PhaseTransitionRequest(expected_version=timeline.version),
            TEST_CLIENT,
        )
        assert approved.phases[0].status == "COMPLETED"
        assert approved.phases[0].progress_percentage == 100
        assert approved.phases[1].status == "IN_PROGRESS"
