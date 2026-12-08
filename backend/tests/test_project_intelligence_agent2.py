"""Comprehensive tests for Agent 2 Project Intelligence features:
- Improved scope_management semantic normalizer
- Authoritative Agent 1 RequirementsOutputContract integration
- Configurable cost estimation across 10 disciplines + separated recurring costs
- Dynamic scope-driven milestones, deliverables, acceptance criteria & 100% payment split
- Status mapping, provisional flags, versioning, approved-plan preservation & RBAC approvals
"""

from copy import deepcopy
from datetime import datetime, timezone
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from bson import ObjectId

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from ai_engine.app.nodes.feasibility import normalize_gemini_feasibility_output
from ai_engine.app.schemas import FeasibilityDraft
from app.schemas.auth_schema import AuthUser
from app.schemas.clarification_session_schema import (
    ClarificationSessionResponse,
    RequirementsContractScope,
    RequirementsOutputContract,
    SessionProgress,
    SessionQuestion,
    SessionRequirement,
)
from app.schemas.feasibility_schema import (
    EstimationRatesConfig,
    FeasibilityRequest,
)
from app.services.project_intelligence_service import (
    _scope_corpus,
    build_cost_estimate,
    build_timeline_plan,
    map_intelligence_status,
    suppress_unverified_legacy_prices,
)
from app.services.clarification_session_service import session_response_from_document
from app.services.feasibility_service import _build_contexts
from app.integrations.feasibility_validator import validate_feasibility_report
from app.main import app
from tests.auth_test_helpers import (
    TEST_ADMIN,
    TEST_CLIENT,
    TEST_FREELANCER,
    TEST_OTHER_CLIENT,
    clear_route_auth_overrides,
    override_route_auth,
)
from tests.test_feasibility_service import FakeCollection, make_session_document
from tests.test_feasibility_validation import _sample_context, _sample_raw_report

client = TestClient(app, raise_server_exceptions=False)


def _contract_clinic_booking(
    *,
    unclear: list[SessionRequirement] | None = None,
    missing: list[SessionRequirement] | None = None,
    unresolved_questions: list[SessionQuestion] | None = None,
) -> RequirementsOutputContract:
    return RequirementsOutputContract(
        session_id="b3152411-686f-4b11-a5a8-9b924f55ab7e",
        original_request=(
            "Build a clinic appointment website where patients browse doctors, "
            "sign in with roles, and book appointments online."
        ),
        session_status="in_progress" if (unclear or missing or unresolved_questions) else "complete",
        session_revision=2,
        confirmed_requirements=[
            SessionRequirement(
                id="REQ-001",
                requirement="Patients browse doctor profiles and clinic timings",
                status="confirmed",
                reason="Explicitly stated",
                source_quote="patients browse doctors",
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            ),
            SessionRequirement(
                id="REQ-002",
                requirement="User login with patient and receptionist roles",
                status="confirmed",
                reason="Explicitly stated",
                source_quote="sign in with roles",
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            ),
            SessionRequirement(
                id="REQ-003",
                requirement="Online appointment booking calendar and request form",
                status="confirmed",
                reason="Explicitly stated",
                source_quote="book appointments online",
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            ),
        ],
        unclear_requirements=unclear or [],
        missing_requirements=missing or [],
        client_approved_decisions=[
            SessionRequirement(
                id="REQ-002",
                requirement="User login with patient and receptionist roles",
                status="confirmed",
                reason="Confirmed via Q&A",
                source_quote=None,
                client_answer="Patient and receptionist login roles",
                information_source="client_answer",
            ),
        ],
        explicit_constraints=[],
        unresolved_questions=unresolved_questions or [],
        project_scope_and_deliverables=RequirementsContractScope(
            brief_id="BR-CLINIC-1",
            brief_version=1,
            draft_status="approved",
            title="Clinic Appointment Booking Portal",
            overview="Web portal for patients to browse clinic doctors and book appointments.",
            scope="Doctor directory, role-based login, and appointment booking.",
            deliverables=[
                "Doctor directory & clinic schedule page",
                "Patient & receptionist role portal",
                "Appointment booking & confirmation workflow",
            ],
            out_of_scope=["Native mobile apps"],
            acceptance_criteria=["Patients receive appointment confirmation on submission."],
            non_functional_requirements=["HTTPS web application"],
            technical_requirements=["FastAPI backend", "React frontend"],
            dependencies=["SMTP / email notification gateway"],
            assumptions=["Single clinic timezone unless specified."],
        ),
    )


def _contract_ai_fintech_saas() -> RequirementsOutputContract:
    return RequirementsOutputContract(
        session_id="e7219988-2211-4455-8899-abcdef123456",
        original_request=(
            "Build an AI inventory forecasting and Stripe subscription SaaS with webhook alerts."
        ),
        session_status="complete",
        session_revision=3,
        confirmed_requirements=[
            SessionRequirement(
                id="REQ-101",
                requirement="AI demand forecasting model pipeline using LLM and historical sales data",
                status="confirmed",
                reason="Explicitly stated",
                source_quote="AI inventory forecasting",
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            ),
            SessionRequirement(
                id="REQ-102",
                requirement="Stripe subscription checkout and billing webhooks",
                status="confirmed",
                reason="Explicitly stated",
                source_quote="Stripe subscription SaaS with webhook alerts",
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            ),
        ],
        unclear_requirements=[],
        missing_requirements=[],
        client_approved_decisions=[],
        explicit_constraints=[],
        unresolved_questions=[],
        project_scope_and_deliverables=RequirementsContractScope(
            brief_id="BR-SAAS-1",
            brief_version=1,
            draft_status="approved",
            title="AI Inventory Forecasting SaaS",
            overview="B2B forecasting SaaS powered by AI predictions and Stripe billing.",
            scope="Forecasting engine, Stripe subscriptions, and alerting.",
            deliverables=[
                "AI forecast generation engine",
                "Stripe billing & webhook subscription portal",
            ],
            out_of_scope=["Physical barcode scanner hardware"],
            acceptance_criteria=["Stripe webhook events activate tenant subscription state."],
            non_functional_requirements=["Tenant isolation"],
            technical_requirements=["LLM inference API", "Stripe webhook handler"],
            dependencies=["Stripe", "OpenAI / Gemini API"],
            assumptions=["USD billing currency."],
        ),
    )


def _contract_architecture_studio() -> RequirementsOutputContract:
    original_request = (
        "Build a clean website for our architecture studio with project case studies, "
        "a gallery for each project, a blog, and a contact form."
    )
    requirements = [
        ("STUDIO-001", "Website for the architecture studio", "website for our architecture studio"),
        ("STUDIO-002", "Project case studies", "project case studies"),
        ("STUDIO-003", "A gallery for each project", "a gallery for each project"),
        ("STUDIO-004", "A blog for the studio", "a blog"),
        ("STUDIO-005", "A contact form", "contact form"),
    ]
    return RequirementsOutputContract(
        session_id="studio-session",
        original_request=original_request,
        session_status="complete",
        session_revision=1,
        confirmed_requirements=[
            SessionRequirement(
                id=req_id,
                requirement=description,
                status="confirmed",
                reason="Explicitly stated in the original request.",
                priority="required",
                source_quote=quote,
                information_source="original_request",
                evidence={"verified": True, "method": "exact_substring"},
            )
            for req_id, description, quote in requirements
        ],
    )


class MongoAwareFakeCollection(FakeCollection):
    def find_one(self, query: dict) -> dict | None:
        for doc in self.documents.values():
            matched = True
            for key, value in query.items():
                doc_val = doc.get(key)
                if isinstance(doc_val, list):
                    if value not in doc_val:
                        matched = False
                        break
                elif doc_val != value:
                    matched = False
                    break
            if matched:
                return deepcopy(doc)
        return None


class TestScopeManagementNormalizerImprovements(unittest.TestCase):
    def test_accepts_semantic_scope_management_phrasings_and_rejects_generic_reviews(self) -> None:
        freeze_scope = _sample_raw_report()
        freeze_scope["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Freeze scope prior to development",
                "recommendation": "Lock the agreed feature baseline before sprint kickoff to stop mid-build scope expansion.",
                "plain_language_risk_addressed": "Prevents unplanned scope creep.",
            }
        )
        normalized = normalize_gemini_feasibility_output(freeze_scope)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_management")
        FeasibilityDraft.model_validate(normalized)

        defer_mvp = _sample_raw_report()
        defer_mvp["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Prioritize MVP workflows",
                "recommendation": "Defer secondary reporting features until after core booking launches.",
                "plain_language_risk_addressed": "Keeps budget and launch timeline realistic.",
            }
        )
        normalized = normalize_gemini_feasibility_output(defer_mvp)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_reduction")
        FeasibilityDraft.model_validate(normalized)

        risk_field_only = _sample_raw_report()
        risk_field_only["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Baseline handling",
                "recommendation": "Follow documented intake rules for backlog items.",
                "plain_language_risk_addressed": "Establishes formal scope control against unplanned additions.",
            }
        )
        normalized = normalize_gemini_feasibility_output(risk_field_only)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_management")
        FeasibilityDraft.model_validate(normalized)

        generic = _sample_raw_report()
        generic["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Weekly check-ins",
                "recommendation": "Hold weekly team status meetings and send status slides.",
                "plain_language_risk_addressed": "Keeps stakeholders informed.",
            }
        )
        with self.assertRaisesRegex(ValueError, "must explicitly describe"):
            normalize_gemini_feasibility_output(generic)


class TestProjectIntelligenceEngine(unittest.TestCase):
    def test_feasibility_context_excludes_unapproved_brief_and_tracks_approval(self) -> None:
        session = session_response_from_document(make_session_document())
        draft = {
            "draft_status": "draft_awaiting_client_review",
            "title": "Unapproved project name",
            "scope": "Unapproved scope text",
        }
        validation, ai_context, draft_hash = _build_contexts(
            session,
            draft,
            stated_budget=None,
            stated_deadline=None,
            knowledge_retrieval_status="skipped_unavailable",
            reference_fingerprint=[],
        )
        self.assertNotIn("brief", validation)
        self.assertNotIn("brief", ai_context)
        self.assertIn("priority", validation["requirements"][0])
        self.assertIn("priority", ai_context["questions"][0])

        changed_draft = {**draft, "scope": "A different unapproved scope"}
        _, _, changed_draft_hash = _build_contexts(
            session,
            changed_draft,
            stated_budget=None,
            stated_deadline=None,
            knowledge_retrieval_status="skipped_unavailable",
            reference_fingerprint=[],
        )
        self.assertEqual(draft_hash, changed_draft_hash)

        approved = {**draft, "draft_status": "approved"}
        validation_approved, ai_approved, approved_hash = _build_contexts(
            session,
            approved,
            stated_budget=None,
            stated_deadline=None,
            knowledge_retrieval_status="skipped_unavailable",
            reference_fingerprint=[],
        )
        self.assertEqual(validation_approved["brief"], approved)
        self.assertEqual(ai_approved["brief"], approved)
        self.assertNotEqual(draft_hash, approved_hash)

    def test_implicit_legacy_prices_are_hidden_without_mutating_saved_report(self) -> None:
        legacy = {
            "cost_estimate": {
                "currency": "USD",
                "build_cost_min": 1234.0,
                "build_cost_max": 4321.0,
                "rate_card_used": {"currency": "USD", "frontend_hourly_rate": 75.0},
                "line_items": [{"hourly_rate": 75.0, "cost_min": 400.0, "cost_max": 900.0, "currency": "USD"}],
                "recurring_expenses": [{"monthly_cost_min": 25.0, "monthly_cost_max": 90.0, "currency": "USD"}],
            }
        }
        cleaned = suppress_unverified_legacy_prices(legacy)
        estimate = cleaned["cost_estimate"]
        self.assertEqual(estimate["pricing_status"], "rate_configuration_missing")
        self.assertIsNone(estimate["build_cost_min"])
        self.assertIsNone(estimate["rate_card_used"])
        self.assertIsNone(estimate["line_items"][0]["hourly_rate"])
        self.assertIsNone(estimate["line_items"][0]["cost_min"])
        self.assertEqual(estimate["recurring_expenses"][0]["pricing_status"], "quote_required")
        self.assertIsNone(estimate["recurring_expenses"][0]["monthly_cost_min"])
        self.assertEqual(legacy["cost_estimate"]["build_cost_min"], 1234.0)

    def test_cost_estimation_10_categories_recurring_separation_and_custom_rates(self) -> None:
        contract = _contract_clinic_booking()
        raw = _sample_raw_report(
            overall_verdict="feasible",
            technical_feasibility={
                "status": "feasible",
                "complexity_level": "medium",
                "risk_severity": None,
                "summary": "Achievable with standard web stack.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [],
            },
            budget_feasibility={
                "status": "feasible",
                "budget_provided": True,
                "stated_budget": "USD 20000",
                "vague_preference_noted": None,
                "budget_evidence": None,
                "summary": "Within range.",
                "cost_drivers": [],
                "risks": [],
            },
            timeline_feasibility={
                "status": "feasible",
                "deadline_provided": True,
                "stated_deadline": "12 weeks",
                "vague_preference_noted": None,
                "deadline_evidence": None,
                "summary": "Timeline matches effort.",
                "critical_path_risks": [],
            },
            conflict_detection={"status": "feasible", "summary": "No conflicts.", "conflicts": []},
        )
        assessment = validate_feasibility_report(_sample_context(), raw, stated_budget="USD 20000", stated_deadline="12 weeks")

        status, provisional, clarify_items = map_intelligence_status(assessment, contract)
        self.assertEqual(status, "FEASIBLE")
        self.assertFalse(provisional)
        self.assertEqual(clarify_items, [])

        default_cost = build_cost_estimate(contract, assessment, None, provisional=provisional)
        categories = [item.category for item in default_cost.line_items]
        self.assertEqual(
            set(categories),
            {
                "ui_ux_design",
                "frontend_development",
                "backend_development",
                "database_implementation",
                "authentication_and_security",
                "ai_integration",
                "third_party_integrations",
                "cloud_infrastructure",
                "testing_and_deployment",
                "optional_maintenance",
            },
        )
        # Without an explicitly supplied rate card, effort is shown but prices stay unknown.
        self.assertEqual(default_cost.pricing_status, "rate_configuration_missing")
        self.assertIsNone(default_cost.build_cost_min)
        self.assertIsNone(default_cost.recurring_monthly_min)
        self.assertTrue(all(item.cost_min is None for item in default_cost.line_items if item.effort_hours_min))
        self.assertTrue(all(item.pricing_status == "quote_required" for item in default_cost.recurring_expenses))

        # Explicit client rate cards price labor; vendor recurring charges still require quotes.
        base_rate_req = FeasibilityRequest(
            rate_config=EstimationRatesConfig(
                currency="INR",
                rate_source="Client-approved internal rate card, version 1",
                ui_ux_hourly_rate=65.0,
                frontend_hourly_rate=75.0,
                backend_hourly_rate=85.0,
                database_hourly_rate=80.0,
                security_hourly_rate=90.0,
                ai_hourly_rate=95.0,
                integration_hourly_rate=85.0,
                infra_hourly_rate=80.0,
                qa_devops_hourly_rate=70.0,
                maintenance_monthly_rate=350.0,
            )
        )
        base_cost = build_cost_estimate(contract, assessment, base_rate_req, provisional=provisional)
        one_time_sum_min = sum(item.cost_min or 0 for item in base_cost.line_items if not item.is_recurring)
        self.assertAlmostEqual(base_cost.build_cost_min, round(one_time_sum_min, 2))
        self.assertIsNone(base_cost.recurring_monthly_min)
        self.assertEqual(base_cost.currency, "INR")

        # Double the client-configured hourly rates and compare the labor estimate.
        double_rate_req = FeasibilityRequest(
            rate_config=EstimationRatesConfig(
                currency="INR",
                rate_source="Client-approved internal rate card, version 2",
                ui_ux_hourly_rate=130.0,
                frontend_hourly_rate=150.0,
                backend_hourly_rate=170.0,
                database_hourly_rate=160.0,
                security_hourly_rate=180.0,
                ai_hourly_rate=190.0,
                integration_hourly_rate=170.0,
                infra_hourly_rate=160.0,
                qa_devops_hourly_rate=140.0,
                maintenance_monthly_rate=700.0,
            )
        )
        doubled_cost = build_cost_estimate(contract, assessment, double_rate_req, provisional=provisional)
        self.assertAlmostEqual(doubled_cost.build_cost_min, round(base_cost.build_cost_min * 2, 2))
        self.assertAlmostEqual(doubled_cost.optional_maintenance_monthly_min, 700.0)

    def test_unapproved_brief_and_unconfirmed_request_do_not_drive_project_scope(self) -> None:
        approved_contract = _contract_clinic_booking()
        draft_scope = approved_contract.project_scope_and_deliverables.model_copy(
            update={
                "draft_status": "draft_awaiting_client_review",
                "title": "Unapproved AI Payments SaaS",
                "overview": "A draft proposing an AI-powered payments platform.",
                "scope": "Add AI forecasting and Stripe billing.",
                "deliverables": ["AI forecasting engine", "Stripe subscription checkout"],
                "acceptance_criteria": ["Stripe checkout succeeds."],
                "technical_requirements": ["LLM inference API", "Stripe webhook handler"],
                "dependencies": ["Stripe"],
                "assumptions": ["Assume a large monthly Stripe volume."],
                "out_of_scope": ["Clinic scheduling"],
            }
        )
        draft_contract = approved_contract.model_copy(
            update={"project_scope_and_deliverables": draft_scope}
        )
        assessment = validate_feasibility_report(_sample_context(), _sample_raw_report())

        draft_cost = build_cost_estimate(
            draft_contract, assessment, None, provisional=True
        )
        draft_plan = build_timeline_plan(
            draft_contract, assessment, draft_cost, provisional=True
        )
        milestones_text = " ".join(
            text
            for milestone in draft_plan.milestones
            for text in [
                milestone.name,
                milestone.description,
                *milestone.tasks,
                *milestone.deliverables,
                *milestone.acceptance_criteria,
            ]
        ).casefold()
        self.assertNotIn("unapproved", milestones_text)
        self.assertNotIn("stripe", milestones_text)
        self.assertNotIn("ai forecasting", milestones_text)
        self.assertNotIn("large monthly stripe volume", " ".join(draft_cost.assumptions).casefold())
        self.assertEqual(
            next(item for item in draft_cost.line_items if item.category == "ai_integration").necessity,
            "optional",
        )
        self.assertEqual(
            next(item for item in draft_cost.line_items if item.category == "third_party_integrations").necessity,
            "optional",
        )

        no_confirmed_scope = draft_contract.model_copy(
            update={
                "original_request": "Build an AI finance product with Stripe billing; details remain unconfirmed.",
                "confirmed_requirements": [],
                "client_approved_decisions": [],
                "explicit_constraints": [],
            }
        )
        unconfirmed_cost = build_cost_estimate(
            no_confirmed_scope, assessment, None, provisional=True
        )
        self.assertEqual(
            next(item for item in unconfirmed_cost.line_items if item.category == "ai_integration").necessity,
            "optional",
        )
        self.assertEqual(
            next(item for item in unconfirmed_cost.line_items if item.category == "third_party_integrations").necessity,
            "optional",
        )

    def test_provisional_status_and_items_to_clarify_on_unresolved_requirements(self) -> None:
        contract = _contract_clinic_booking(
            unclear=[
                SessionRequirement(
                    id="REQ-099",
                    requirement="Support payment method for bookings",
                    status="unclear",
                    reason="No gateway or refund policy chosen.",
                    source_quote=None,
                )
            ],
            unresolved_questions=[
                SessionQuestion(
                    id="Q-099",
                    requirement_id="REQ-099",
                    question="Which payment gateway should handle booking deposits?",
                    why_needed="Determines integration effort and fees.",
                    suggested_options=["Stripe", "Razorpay"],
                    required=True,
                )
            ],
        )
        assessment = validate_feasibility_report(_sample_context(), _sample_raw_report())
        status, provisional, items = map_intelligence_status(assessment, contract)
        self.assertEqual(status, "REQUIRES_CLARIFICATION")
        self.assertTrue(provisional)
        self.assertTrue(any("REQ-099" in item for item in items))
        cost = build_cost_estimate(contract, assessment, None, provisional=provisional)
        self.assertTrue(cost.provisional)
        self.assertTrue(any("PROVISIONAL" in a for a in cost.assumptions))

    def test_infeasible_status_and_dynamic_scope_driven_milestones(self) -> None:
        clinic_contract = _contract_clinic_booking()
        ai_contract = _contract_ai_fintech_saas()
        assessment_ok = validate_feasibility_report(
            _sample_context(),
            _sample_raw_report(
                dependency_analysis={
                    "status": "feasible",
                    "risk_severity": None,
                    "summary": "Dependencies verified.",
                    "dependencies": [
                        {
                            "name": "Stripe",
                            "category": "third_party_service",
                            "necessity": "required_by_scope",
                            "reason": "Subscription checkout and webhook billing",
                            "evidence_refs": [],
                        }
                    ],
                }
            ),
        )
        clinic_cost = build_cost_estimate(clinic_contract, assessment_ok, None, provisional=False)
        ai_cost = build_cost_estimate(ai_contract, assessment_ok, None, provisional=False)

        clinic_plan = build_timeline_plan(clinic_contract, assessment_ok, clinic_cost, provisional=False)
        ai_plan = build_timeline_plan(ai_contract, assessment_ok, ai_cost, provisional=False)

        self.assertNotEqual(
            [m.name for m in clinic_plan.milestones],
            [m.name for m in ai_plan.milestones],
        )
        self.assertTrue(any("AI" in m.name for m in ai_plan.milestones))
        self.assertTrue(any("Stripe" in m.name for m in ai_plan.milestones))
        self.assertFalse(any("AI Workflows" in m.name for m in clinic_plan.milestones))
        self.assertAlmostEqual(
            sum(m.suggested_payment_percentage for m in clinic_plan.milestones),
            100.0,
            places=1,
        )
        self.assertAlmostEqual(
            sum(m.suggested_payment_percentage for m in ai_plan.milestones),
            100.0,
            places=1,
        )
        self.assertIn("does not process payments", ai_plan.payment_disclaimer.lower())

        infeasible_raw = _sample_raw_report(
            overall_verdict="infeasible",
            technical_feasibility={
                "status": "infeasible",
                "complexity_level": "very_high",
                "risk_severity": "critical",
                "summary": "Core requirement cannot be satisfied within platform constraints.",
                "technical_constraints": ["Hard browser sandbox limitation"],
                "implementation_challenges": [],
                "evidence_refs": [],
            },
        )
        infeasible_assessment = validate_feasibility_report(_sample_context(), infeasible_raw)
        infeasible_status, _, _ = map_intelligence_status(infeasible_assessment, clinic_contract)
        self.assertEqual(infeasible_status, "NOT_FEASIBLE")

    def test_architecture_studio_estimate_and_milestones_use_only_confirmed_scope(self) -> None:
        contract = _contract_architecture_studio()
        assessment = validate_feasibility_report(
            _sample_context(original_request=contract.original_request),
            _sample_raw_report(
                dependency_analysis={
                    "status": "feasible",
                    "summary": "No external service is confirmed.",
                    "dependencies": [],
                }
            ),
        )
        self.assertIn(
            "Not provided",
            assessment.budget_feasibility.summary,
        )
        self.assertIn(
            "feasibility cannot be fully assessed against this constraint.",
            assessment.budget_feasibility.summary,
        )
        self.assertIn(
            "feasibility cannot be fully assessed against this constraint.",
            assessment.timeline_feasibility.summary,
        )

        cost = build_cost_estimate(contract, assessment, None, provisional=False)
        line_items = {item.category: item for item in cost.line_items}
        self.assertTrue(cost.effort_estimate_available)
        self.assertEqual(line_items["ui_ux_design"].necessity, "required")
        self.assertEqual(line_items["frontend_development"].necessity, "required")
        self.assertEqual(line_items["backend_development"].necessity, "required")
        for category in (
            "database_implementation",
            "authentication_and_security",
            "ai_integration",
            "third_party_integrations",
            "cloud_infrastructure",
        ):
            self.assertEqual(line_items[category].necessity, "optional")
            self.assertEqual(line_items[category].effort_hours_max, 0)
        self.assertEqual(cost.recurring_expenses, [])

        plan = build_timeline_plan(contract, assessment, cost, provisional=False)
        milestone_text = " ".join(
            value
            for milestone in plan.milestones
            for value in (
                milestone.name,
                milestone.description,
                *milestone.tasks,
                *milestone.deliverables,
                *milestone.acceptance_criteria,
            )
        ).casefold()
        for unrequested in ("database", "authentication", "salesforce", "ai workflow", "production deployment"):
            self.assertNotIn(unrequested, milestone_text)
        self.assertIn("case studies", milestone_text)
        self.assertIn("contact form", milestone_text)
        self.assertAlmostEqual(
            sum(item.suggested_payment_percentage for item in plan.milestones), 100.0, places=1
        )

    def test_cms_and_crm_are_estimated_only_when_explicitly_confirmed(self) -> None:
        assessment = validate_feasibility_report(
            _sample_context(),
            _sample_raw_report(
                dependency_analysis={"status": "feasible", "summary": "No external services.", "dependencies": []}
            ),
        )
        base = _contract_architecture_studio()

        draft_brief = base.project_scope_and_deliverables.model_copy(
            update={"draft_status": "draft_awaiting_client_review", "scope": "Add a CMS and CRM."}
        )
        draft_contract = base.model_copy(update={"project_scope_and_deliverables": draft_brief})
        draft_cost = build_cost_estimate(draft_contract, assessment, None, provisional=True)
        draft_items = {item.category: item for item in draft_cost.line_items}
        self.assertEqual(draft_items["database_implementation"].necessity, "optional")
        self.assertEqual(draft_items["third_party_integrations"].necessity, "optional")

        cms_quote = "The staff must manage case-study and blog content through a CMS."
        cms_contract = base.model_copy(
            update={"original_request": f"{base.original_request} {cms_quote}"}
        )
        cms_requirement = SessionRequirement(
            id="STUDIO-CMS",
            requirement=cms_quote,
            status="confirmed",
            reason="Explicitly requested by the client.",
            priority="required",
            source_quote=cms_quote,
            information_source="original_request",
            evidence={"verified": True, "method": "exact_substring"},
        )
        cms_contract = cms_contract.model_copy(
            update={"confirmed_requirements": [*base.confirmed_requirements, cms_requirement]}
        )
        cms_cost = build_cost_estimate(cms_contract, assessment, None, provisional=False)
        cms_items = {item.category: item for item in cms_cost.line_items}
        self.assertEqual(cms_items["database_implementation"].necessity, "required")

        crm_quote = "The contact form must send enquiry details to Salesforce CRM."
        crm_contract = base.model_copy(
            update={"original_request": f"{base.original_request} {crm_quote}"}
        )
        crm_requirement = SessionRequirement(
            id="STUDIO-CRM",
            requirement=crm_quote,
            status="confirmed",
            reason="Explicitly requested by the client.",
            priority="required",
            source_quote=crm_quote,
            information_source="original_request",
            evidence={"verified": True, "method": "exact_substring"},
        )
        crm_contract = crm_contract.model_copy(
            update={"confirmed_requirements": [*base.confirmed_requirements, crm_requirement]}
        )
        crm_cost = build_cost_estimate(crm_contract, assessment, None, provisional=False)
        crm_items = {item.category: item for item in crm_cost.line_items}
        self.assertEqual(crm_items["third_party_integrations"].necessity, "required")
        self.assertTrue(any(item.category == "third_party_service" for item in crm_cost.recurring_expenses))

    def test_negated_scope_does_not_add_ai_integrations_security_or_hosting_costs(self) -> None:
        base = _contract_architecture_studio()
        exclusion = "The client does not require AI, CRM integration, authentication, a database, or production hosting."
        requirement = SessionRequirement(
            id="STUDIO-EXCLUSIONS",
            requirement=exclusion,
            status="confirmed",
            reason="The client explicitly excluded these workstreams.",
            priority="important",
            source_quote=exclusion,
            information_source="original_request",
            evidence={"verified": True, "method": "exact_substring"},
        )
        contract = base.model_copy(
            update={
                "original_request": f"{base.original_request} {exclusion}",
                "confirmed_requirements": [*base.confirmed_requirements, requirement],
            }
        )
        assessment = validate_feasibility_report(
            _sample_context(original_request=contract.original_request),
            _sample_raw_report(
                recommendations=[
                    {
                        "category": "simpler_alternative",
                        "title": "Consider an AI chatbot",
                        "recommendation": "An AI chatbot could be considered as a future option.",
                        "plain_language_risk_addressed": "No such feature is confirmed.",
                        "target_dimension": "technical",
                        "related_requirement_ids": [],
                    }
                ],
                dependency_analysis={
                    "status": "feasible",
                    "summary": "No external service is required by confirmed scope.",
                    "dependencies": [],
                },
            ),
        )
        estimate = build_cost_estimate(contract, assessment, None, provisional=False)
        items = {item.category: item for item in estimate.line_items}
        for category in (
            "database_implementation",
            "authentication_and_security",
            "ai_integration",
            "third_party_integrations",
            "cloud_infrastructure",
        ):
            self.assertEqual(items[category].necessity, "optional", category)
            self.assertEqual(items[category].effort_hours_max, 0, category)

    def test_client_answer_is_not_counted_twice_in_confirmed_scope(self) -> None:
        base = _contract_architecture_studio()
        answer = SessionRequirement(
            id="DEC-001",
            requirement="The client wants to manage blog content through a CMS.",
            status="confirmed",
            reason="The client explicitly selected the option.",
            priority="optional",
            client_answer="I want to manage the blog content through a CMS.",
            information_source="client_answer",
        )
        contract = base.model_copy(
            update={
                "confirmed_requirements": [*base.confirmed_requirements, answer],
                "client_approved_decisions": [answer],
            }
        )
        _, entries, _ = _scope_corpus(
            contract,
            validate_feasibility_report(
                _sample_context(original_request=base.original_request),
                _sample_raw_report(),
            ),
        )
        self.assertEqual([item_id for item_id, _ in entries].count("DEC-001"), 1)

    def test_client_approved_recommendation_can_become_scope_but_unknown_scope_cannot_be_estimated(self) -> None:
        assessment = validate_feasibility_report(
            _sample_context(),
            _sample_raw_report(
                dependency_analysis={"status": "feasible", "summary": "No external services.", "dependencies": []}
            ),
        )
        base = _contract_architecture_studio()
        explicit_choice = SessionRequirement(
            id="DEC-001",
            requirement="The client manages blog content through a CMS.",
            status="confirmed",
            reason="The client explicitly approved this optional recommendation.",
            priority="optional",
            client_answer="I want to manage the blog myself using a CMS.",
            information_source="client_answer",
        )
        approved_contract = base.model_copy(
            update={"confirmed_requirements": [], "client_approved_decisions": [explicit_choice]}
        )
        approved_cost = build_cost_estimate(approved_contract, assessment, None, provisional=False)
        self.assertTrue(approved_cost.effort_estimate_available)
        self.assertEqual(
            next(item for item in approved_cost.line_items if item.category == "database_implementation").necessity,
            "required",
        )

        unconfirmed = RequirementsOutputContract(
            session_id="empty-scope",
            original_request="We are still deciding what the product should do.",
            session_status="in_progress",
        )
        no_scope_cost = build_cost_estimate(unconfirmed, assessment, None, provisional=True)
        no_scope_plan = build_timeline_plan(unconfirmed, assessment, no_scope_cost, provisional=True)
        self.assertFalse(no_scope_cost.effort_estimate_available)
        self.assertIsNone(no_scope_cost.build_cost_min)
        self.assertEqual(no_scope_cost.total_effort_hours_min, 0)
        self.assertFalse(no_scope_plan.plan_available)
        self.assertEqual(no_scope_plan.milestones, [])


class TestProjectIntelligenceApiAndPreservation(unittest.TestCase):
    def setUp(self) -> None:
        self.sessions = MongoAwareFakeCollection()
        self.reports = MongoAwareFakeCollection()
        self.session_doc = make_session_document(answer="Need INR 20000 and launch in 10 weeks.")
        self.session_doc["assigned_freelancer_ids"] = [TEST_FREELANCER.id]
        self.sessions.insert_one(self.session_doc)
        self.session_id = self.session_doc["session_id"]

    def tearDown(self) -> None:
        clear_route_auth_overrides()

    def test_version_history_approved_preservation_and_rbac_approvals(self) -> None:
        override_route_auth(TEST_CLIENT)
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=self.reports),
            patch("app.services.feasibility_service.briefs_collection", return_value=None),
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.clarification_session_service.briefs_collection", return_value=None),
            patch("app.services.feasibility_service.retrieve_knowledge", return_value=("skipped_unavailable", [])),
            patch(
                "app.services.feasibility_service.assess_project_feasibility",
                new=AsyncMock(return_value=_sample_raw_report()),
            ),
        ):
            # 1. Owner generates v1 with custom hourly rate override.
            res_v1 = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility",
                json={"hourly_rate_override": 100.0},
            )
            self.assertEqual(res_v1.status_code, 200, res_v1.text)
            v1 = res_v1.json()
            self.assertEqual(v1["report_version"], 1)
            self.assertIn("project_status", v1)
            self.assertIsNotNone(v1["cost_estimate"])
            self.assertIsNotNone(v1["timeline_plan"])
            self.assertFalse(v1["is_approved"])

            # 2. Owner records recommendation deferral and approves v1 plan without mutating confirmed reqs.
            rec_id = v1["recommendations"][0]["id"]
            approve_client = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={
                    "report_id": v1["report_id"],
                    "recommendation_decisions": {rec_id: "deferred"},
                    "approve_plan": True,
                    "approval_notes": "Agreed on phased booking MVP.",
                },
            )
            self.assertEqual(approve_client.status_code, 200, approve_client.text)
            v1_client = approve_client.json()
            self.assertEqual(v1_client["recommendation_decisions"][rec_id]["decision"], "deferred")
            self.assertEqual(v1_client["plan_approval"]["status"], "client_approved")
            self.assertTrue(v1_client["is_approved"])
            self.assertEqual(
                self.sessions.documents[self.session_doc["_id"]]["revision"],
                self.session_doc["revision"],
            )

            # 3. Assigned freelancer cannot mutate recommendation decisions (403) but CAN co-approve plan!
            override_route_auth(TEST_FREELANCER)
            freelancer_rec_attempt = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"recommendation_decisions": {rec_id: "ignored"}},
            )
            self.assertEqual(freelancer_rec_attempt.status_code, 403)

            freelancer_approve = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"report_id": v1["report_id"], "approve_plan": True},
            )
            self.assertEqual(freelancer_approve.status_code, 200, freelancer_approve.text)
            self.assertEqual(freelancer_approve.json()["plan_approval"]["status"], "mutually_approved")

            # 4. Foreign client cannot view history or approve plan.
            override_route_auth(TEST_OTHER_CLIENT)
            foreign_history = client.get(f"/api/v1/clarification-sessions/{self.session_id}/feasibility/history")
            self.assertEqual(foreign_history.status_code, 404)

            # 5. Owner creates v2 (force_refresh=True); approved v1 stays preserved in history!
            override_route_auth(TEST_CLIENT)
            res_v2 = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility",
                json={"force_refresh": True, "hourly_rate_override": 120.0},
            )
            self.assertEqual(res_v2.status_code, 200)
            v2 = res_v2.json()
            self.assertEqual(v2["report_version"], 2)
            self.assertFalse(v2["is_approved"])

            history_res = client.get(f"/api/v1/clarification-sessions/{self.session_id}/feasibility/history")
            self.assertEqual(history_res.status_code, 200)
            versions = history_res.json()
            self.assertEqual([item["report_version"] for item in versions], [2, 1])
            self.assertTrue(versions[1]["is_approved"])
            self.assertEqual(versions[1]["plan_approval"]["status"], "mutually_approved")
            self.assertGreater(
                versions[0]["cost_estimate"]["build_cost_min"],
                versions[1]["cost_estimate"]["build_cost_min"],
            )

    def test_priced_report_stays_current_and_different_rate_creates_a_new_version(self) -> None:
        override_route_auth(TEST_CLIENT)
        ai_mock = AsyncMock(return_value=_sample_raw_report())
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=self.reports),
            patch("app.services.feasibility_service.briefs_collection", return_value=None),
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.clarification_session_service.briefs_collection", return_value=None),
            patch("app.services.feasibility_service.retrieve_knowledge", return_value=("skipped_unavailable", [])),
            patch("app.services.feasibility_service.assess_project_feasibility", new=ai_mock),
        ):
            request = {"hourly_rate_override": 100.0, "hourly_rate_currency": "INR"}
            created = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility", json=request
            )
            self.assertEqual(created.status_code, 200, created.text)
            report_id = created.json()["report_id"]

            fetched = client.get(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility"
            )
            self.assertEqual(fetched.status_code, 200, fetched.text)
            self.assertFalse(fetched.json()["is_stale"])

            cached = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility", json=request
            )
            self.assertEqual(cached.status_code, 200, cached.text)
            self.assertEqual(cached.json()["report_id"], report_id)
            self.assertEqual(ai_mock.await_count, 1)

            repriced = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility",
                json={"hourly_rate_override": 120.0, "hourly_rate_currency": "INR"},
            )
            self.assertEqual(repriced.status_code, 200, repriced.text)
            self.assertEqual(repriced.json()["report_version"], 2)
            self.assertEqual(ai_mock.await_count, 2)

    def test_stale_or_admin_plan_approval_is_rejected(self) -> None:
        override_route_auth(TEST_CLIENT)
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=self.reports),
            patch("app.services.feasibility_service.briefs_collection", return_value=None),
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.clarification_session_service.briefs_collection", return_value=None),
            patch("app.services.feasibility_service.retrieve_knowledge", return_value=("skipped_unavailable", [])),
            patch("app.services.feasibility_service.assess_project_feasibility", new=AsyncMock(return_value=_sample_raw_report())),
        ):
            created = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility"
            )
            self.assertEqual(created.status_code, 200, created.text)
            version = created.json()["report_id"]

            self.sessions.documents[self.session_doc["_id"]]["revision"] += 1
            stale_approval = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"report_id": version, "approve_plan": True},
            )
            self.assertEqual(stale_approval.status_code, 409, stale_approval.text)
            stored = next(iter(self.reports.documents.values()))
            self.assertEqual(stored["plan_approval"]["status"], "draft")

            override_route_auth(TEST_ADMIN)
            admin_approval = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"report_id": version, "approve_plan": False},
            )
            self.assertEqual(admin_approval.status_code, 403, admin_approval.text)

    def test_collaborative_feasibility_revisions_and_privacy_isolation(self) -> None:
        unassigned_freelancer = AuthUser(
            id="freelancer-unassigned",
            full_name="Unassigned Freelancer",
            email="unassigned@example.com",
            role="FREELANCER",
            status="ACTIVE",
        )
        override_route_auth(TEST_CLIENT)
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.feasibility_service.feasibility_reports_collection", return_value=self.reports),
            patch("app.services.feasibility_service.briefs_collection", return_value=None),
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.clarification_session_service.briefs_collection", return_value=None),
            patch("app.services.feasibility_service.retrieve_knowledge", return_value=("skipped_unavailable", [])),
            patch(
                "app.services.feasibility_service.assess_project_feasibility",
                new=AsyncMock(return_value=_sample_raw_report()),
            ),
            patch("app.services.feasibility_service.notify_project_participants") as mock_notify,
        ):
            created = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility",
                json={"hourly_rate_override": 95.0, "hourly_rate_currency": "USD"},
            )
            self.assertEqual(created.status_code, 200, created.text)
            v1 = created.json()
            self.assertEqual(v1["revision_requests"], [])

            # Assigned freelancer sees the exact same version.
            override_route_auth(TEST_FREELANCER)
            fl_view = client.get(f"/api/v1/clarification-sessions/{self.session_id}/feasibility")
            self.assertEqual(fl_view.status_code, 200)
            self.assertEqual(fl_view.json()["report_id"], v1["report_id"])
            self.assertEqual(fl_view.json()["report_version"], 1)

            # Unassigned freelancer cannot read or submit revisions.
            override_route_auth(unassigned_freelancer)
            self.assertEqual(
                client.get(f"/api/v1/clarification-sessions/{self.session_id}/feasibility").status_code,
                404,
            )
            self.assertEqual(
                client.post(
                    f"/api/v1/clarification-sessions/{self.session_id}/feasibility/revisions",
                    json={
                        "report_id": v1["report_id"],
                        "target_area": "effort_estimate",
                        "reason": "Need extra backend QA budget.",
                        "suggested_correction": "Add 10 hours for integration testing.",
                    },
                ).status_code,
                404,
            )

            # Assigned freelancer submits a structured revision request without changing confirmed requirements.
            override_route_auth(TEST_FREELANCER)
            before_reqs = deepcopy(self.sessions.documents[self.session_doc["_id"]]["requirements"])
            rev_res = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/revisions",
                json={
                    "report_id": v1["report_id"],
                    "target_area": "effort_estimate",
                    "reason": "Payment webhook reconciliation requires retry testing.",
                    "suggested_correction": "Increase integration hours by 12h in M2.",
                },
            )
            self.assertEqual(rev_res.status_code, 200, rev_res.text)
            with_rev = rev_res.json()
            self.assertEqual(len(with_rev["revision_requests"]), 1)
            rev = with_rev["revision_requests"][0]
            self.assertEqual(rev["id"], "REV-001")
            self.assertEqual(rev["requested_by_role"], "FREELANCER")
            self.assertEqual(rev["status"], "open")
            self.assertEqual(
                self.sessions.documents[self.session_doc["_id"]]["requirements"],
                before_reqs,
            )
            self.assertGreaterEqual(mock_notify.call_count, 2)

            # Assigned freelancer cannot resolve their own revision request.
            self.assertEqual(
                client.patch(
                    f"/api/v1/clarification-sessions/{self.session_id}/feasibility/revisions/REV-001",
                    json={"report_id": v1["report_id"], "status": "addressed"},
                ).status_code,
                403,
            )

            # Project owner addresses the revision request and both approve v1.
            override_route_auth(TEST_CLIENT)
            resolved_res = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/revisions/REV-001",
                json={
                    "report_id": v1["report_id"],
                    "status": "addressed",
                    "client_response_note": "Agreed to allocate extra testing buffer.",
                },
            )
            self.assertEqual(resolved_res.status_code, 200, resolved_res.text)
            resolved_rev = resolved_res.json()["revision_requests"][0]
            self.assertEqual(resolved_rev["status"], "addressed")
            self.assertEqual(resolved_rev["client_response_note"], "Agreed to allocate extra testing buffer.")

            client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"report_id": v1["report_id"], "approve_plan": True},
            )
            override_route_auth(TEST_FREELANCER)
            mutual = client.patch(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/approvals",
                json={"report_id": v1["report_id"], "approve_plan": True},
            )
            self.assertEqual(mutual.status_code, 200)
            self.assertEqual(mutual.json()["plan_approval"]["status"], "mutually_approved")

            # New version starts clean with empty revisions and draft approvals, preserving v1 history.
            override_route_auth(TEST_CLIENT)
            v2_res = client.post(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility",
                json={"force_refresh": True, "hourly_rate_override": 110.0, "hourly_rate_currency": "USD"},
            )
            self.assertEqual(v2_res.status_code, 200)
            v2 = v2_res.json()
            self.assertEqual(v2["revision_requests"], [])
            self.assertEqual(v2["plan_approval"]["status"], "draft")
            history_items = client.get(
                f"/api/v1/clarification-sessions/{self.session_id}/feasibility/history"
            ).json()
            self.assertEqual(len(history_items[1]["revision_requests"]), 1)

    def test_legacy_objectid_session_opens_for_assigned_freelancer_while_invalid_id_returns_422(self) -> None:
        legacy_oid = ObjectId()
        legacy_oid_str = str(legacy_oid)
        now = datetime.now(timezone.utc)
        self.sessions.insert_one(
            {
                "_id": legacy_oid,
                "created_by": TEST_CLIENT.id,
                "owner_id": TEST_CLIENT.id,
                "prd_title": "Demo E-Commerce Platform",
                "prd_original_input": "Build a modern e-commerce platform.",
                "status": "IN_PROGRESS",
                "assigned_freelancer_ids": [TEST_FREELANCER.id],
                "created_at": now,
                "updated_at": now,
            }
        )

        override_route_auth(TEST_FREELANCER)
        with (
            patch("app.database.mongodb.clarification_sessions_collection", return_value=self.sessions),
            patch("app.services.clarification_session_service.clarification_sessions_collection", return_value=self.sessions),
        ):
            ok_res = client.get(f"/api/v1/clarification-sessions/{legacy_oid_str}")
            self.assertEqual(ok_res.status_code, 200, ok_res.text)
            payload = ok_res.json()
            self.assertEqual(payload["session_id"], legacy_oid_str)
            self.assertEqual(payload["original_request"], "Build a modern e-commerce platform.")
            self.assertEqual(payload["requirements"], [])

            bad_res = client.get("/api/v1/clarification-sessions/not-a-valid-session")
            self.assertEqual(bad_res.status_code, 422)

            override_route_auth(TEST_OTHER_CLIENT)
            forbidden_res = client.get(f"/api/v1/clarification-sessions/{legacy_oid_str}")
            self.assertEqual(forbidden_res.status_code, 404)


if __name__ == "__main__":
    unittest.main()
