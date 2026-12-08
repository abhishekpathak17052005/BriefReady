"""Stage 1 tests for Gemini feasibility node wiring and deterministic validation."""

from copy import deepcopy
import os
import sys
import unittest
from unittest.mock import AsyncMock, patch

from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.nodes.feasibility import (
    assess_project_feasibility as run_feasibility_node,
    normalize_gemini_feasibility_output,
)
from ai_engine.app.schemas import FeasibilityDraft, GeminiFeasibilityDraft
from ai_engine.app.services.ai_service import assess_project_feasibility as service_assess_feasibility
from app.integrations.ai_integration import assess_project_feasibility as integration_assess_feasibility
from app.integrations.feasibility_validator import (
    extract_measurable_constraints,
    validate_feasibility_report,
)
from app.schemas.feasibility_schema import DependencyItem as FeasibilityDependencyItem


def _sample_context(
    *,
    original_request: str = (
        "Build a clinic appointment website where patients view doctor listings, "
        "consultation timings, and submit appointment requests. Keep it affordable and complete it quickly."
    ),
    requirements: list[dict] | None = None,
    questions: list[dict] | None = None,
) -> dict:
    if requirements is None:
        requirements = [
            {
                "id": "REQ-001",
                "requirement": "Display doctor listings and consultation timings",
                "status": "confirmed",
                "reason": "Explicitly requested.",
                "source_quote": "doctor listings, consultation timings",
                "evidence": {"verified": True, "method": "exact_substring"},
                "client_answer": None,
                "information_source": "original_request",
                "active": True,
            },
            {
                "id": "REQ-002",
                "requirement": "Online appointment request form",
                "status": "confirmed",
                "reason": "Explicitly requested.",
                "source_quote": "submit appointment requests",
                "evidence": {"verified": True, "method": "exact_substring"},
                "client_answer": None,
                "information_source": "original_request",
                "active": True,
            },
            {
                "id": "DEC-001",
                "requirement": "Target project budget",
                "status": "missing",
                "reason": "Affordability preference given without an amount.",
                "source_quote": None,
                "evidence": None,
                "client_answer": None,
                "information_source": "none",
                "active": True,
            },
        ]
    if questions is None:
        questions = [
            {
                "id": "Q-001",
                "requirement_id": "DEC-001",
                "question": "What budget range do you have for this project?",
                "why_needed": "Helps match scope to spending limits.",
                "suggested_options": ["Under $1,000", "$1,000 - $5,000", "I don't know yet"],
                "required": False,
                "answer": "I don't know yet",
                "skipped": False,
                "active": True,
            }
        ]
    return {
        "original_request": original_request,
        "requirements": requirements,
        "questions": questions,
    }


def _sample_raw_report(**overrides) -> dict:
    report = {
        "overall_verdict": "feasible",
        "verdict_summary": "The clinic appointment website looks clear and achievable.",
        "information_gaps": [],
        "technical_feasibility": {
            "status": "feasible",
            "complexity_level": "low",
            "summary": "Doctor listings, consultation timings, and appointment requests are technically straightforward.",
            "technical_constraints": [],
            "implementation_challenges": ["Preventing spam on public appointment request forms"],
            "evidence_refs": [
                {
                    "requirement_id": "REQ-001",
                    "question_id": None,
                    "information_source": "original_request",
                    "source_quote": "doctor listings, consultation timings",
                    "answer_excerpt": None,
                }
            ],
        },
        "budget_feasibility": {
            "status": "insufficient_information",
            "budget_provided": False,
            "stated_budget": None,
            "vague_preference_noted": "Keep it affordable",
            "budget_evidence": None,
            "summary": "No specific budget was provided.",
            "cost_drivers": ["Custom design and scheduling form"],
            "risks": [],
        },
        "timeline_feasibility": {
            "status": "insufficient_information",
            "deadline_provided": False,
            "stated_deadline": None,
            "vague_preference_noted": "complete it quickly",
            "deadline_evidence": None,
            "summary": "No target deadline was provided.",
            "critical_path_risks": [],
        },
        "dependency_analysis": {
            "status": "feasible",
            "summary": "Standard web hosting and email notification delivery.",
            "dependencies": [
                {
                    "name": "Web hosting service",
                    "category": "hosting_infrastructure",
                    "necessity": "required_by_scope",
                    "reason": "Required to publish the clinic appointment website.",
                    "evidence_refs": [
                        {
                            "requirement_id": "REQ-002",
                            "question_id": None,
                            "information_source": "original_request",
                            "source_quote": "submit appointment requests",
                            "answer_excerpt": None,
                        }
                    ],
                }
            ],
        },
        "conflict_detection": {
            "status": "feasible",
            "summary": "No conflicts detected.",
            "conflicts": [],
        },
        "recommendations": [
            {
                "category": "phased_delivery",
                "title": "Start with appointment request form",
                "recommendation": "Launch with simple appointment requests before adding live calendar syncing.",
                "plain_language_risk_addressed": "Keeps initial launch simple and reduces upfront effort.",
                "target_dimension": "technical",
                "related_requirement_ids": ["REQ-002"],
            }
        ],
    }
    report.update(overrides)
    return report


class TestFeasibilityValidation(unittest.IsolatedAsyncioTestCase):
    async def test_gemini_human_labels_normalize_to_strict_feasibility_values(self) -> None:
        raw = _sample_raw_report()
        raw["dependency_analysis"]["dependencies"] = [
            {
                "name": "Web hosting service",
                "category": "Infrastructure",
                "necessity": "mandatory",
                "reason": "Required to publish the clinic appointment website.",
                "evidence_refs": [],
            },
            {
                "name": "Optional payment provider",
                "category": "Third-Party Service",
                "necessity": "optional",
                "reason": "Could be added if the clinic later wants online payments.",
                "evidence_refs": [],
            },
        ]
        raw["dependency_analysis"]["status"] = "complete"
        raw["conflict_detection"]["status"] = "clear"
        raw["recommendations"] = [
            {
                "category": "budget_timeline",
                "title": "Confirm the clinic's budget and deadline",
                "recommendation": (
                    "Ask the client to provide a measurable budget and target deadline before "
                    "committing to scope or delivery dates."
                ),
                "plain_language_risk_addressed": "Clarifies the budget and timeline assumptions.",
                "target_dimension": "budget_and_timeline",
                "related_requirement_ids": ["REQ-002"],
            },
            {
                "category": "Technical",
                "title": "Use a simpler booking flow",
                "recommendation": (
                    "Use manually confirmed appointment requests instead of live calendar "
                    "synchronization to reduce technical complexity."
                ),
                "plain_language_risk_addressed": "Avoids a more complex integration.",
                "target_dimension": "Technical Feasibility",
                "related_requirement_ids": ["REQ-002"],
            },
            {
                "category": "Budget & Timeline",
                "title": "Stage the delivery",
                "recommendation": (
                    "Release appointment requests first, then add calendar synchronization in a "
                    "later phase to spread delivery effort."
                ),
                "plain_language_risk_addressed": "Limits pressure on the initial launch.",
                "target_dimension": "Budget & Timeline Feasibility",
                "related_requirement_ids": ["REQ-002"],
            },
        ]
        provider_output = GeminiFeasibilityDraft.model_validate(raw)
        mock_model = type("MockModel", (), {"ainvoke": AsyncMock(return_value=provider_output)})()

        with patch("ai_engine.app.nodes.feasibility.structured_model", return_value=mock_model):
            normalized = await run_feasibility_node(_sample_context())

        self.assertEqual(
            normalized["dependency_analysis"]["dependencies"][0]["category"],
            "hosting_infrastructure",
        )
        self.assertEqual(
            normalized["dependency_analysis"]["dependencies"][0]["necessity"],
            "required_by_scope",
        )
        self.assertEqual(normalized["dependency_analysis"]["status"], "feasible")
        self.assertEqual(
            normalized["dependency_analysis"]["assessment_completeness"], "complete"
        )
        self.assertEqual(
            normalized["dependency_analysis"]["dependencies"][1]["category"],
            "third_party_service",
        )
        self.assertEqual(
            normalized["dependency_analysis"]["dependencies"][1]["necessity"],
            "optional",
        )
        report_dependency = FeasibilityDependencyItem.model_validate(
            {
                "name": "Optional payment provider",
                "category": "third_party_service",
                "necessity": "optional",
                "reason": "Could be added if the clinic later wants online payments.",
                "evidence_refs": [],
            }
        )
        self.assertEqual(report_dependency.necessity, "optional")
        self.assertEqual(normalized["conflict_detection"]["status"], "feasible")
        self.assertEqual(normalized["recommendations"][0]["category"], "clarification_needed")
        self.assertEqual(normalized["recommendations"][0]["target_dimension"], "budget_and_timeline")
        self.assertEqual(normalized["recommendations"][1]["category"], "simpler_alternative")
        self.assertEqual(normalized["recommendations"][1]["target_dimension"], "technical")
        self.assertEqual(normalized["recommendations"][2]["category"], "phased_delivery")
        self.assertEqual(normalized["recommendations"][2]["target_dimension"], "budget_and_timeline")

        serialized = validate_feasibility_report(_sample_context(), normalized).model_dump(mode="json")
        self.assertEqual(
            serialized["recommendations"][0]["target_dimension"], "budget_and_timeline"
        )

    def test_scope_management_label_requires_clear_recommendation_meaning(self) -> None:
        reduction = _sample_raw_report()
        reduction["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Reduce project scope",
                "recommendation": "Reduce the project scope to doctor listings and appointment requests.",
            }
        )
        normalized = normalize_gemini_feasibility_output(reduction)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_reduction")
        FeasibilityDraft.model_validate(normalized)

    def test_repeated_feasibility_findings_are_collapsed_after_strict_validation(self) -> None:
        raw = _sample_raw_report(
            information_gaps=["Budget is not provided.", "  budget IS not provided!  "],
            technical_feasibility={
                **_sample_raw_report()["technical_feasibility"],
                "implementation_challenges": [
                    "Preventing spam on public appointment request forms",
                    "  PREVENTING SPAM on public appointment request forms!  ",
                ],
            },
            dependency_analysis={
                "status": "feasible",
                "summary": "No additional dependency is required.",
                "dependencies": [
                    {
                        "name": "Web hosting service",
                        "category": "hosting_infrastructure",
                        "necessity": "required_by_scope",
                        "reason": "Required to publish the clinic appointment website.",
                        "evidence_refs": [],
                    },
                    {
                        "name": " WEB HOSTING SERVICE ",
                        "category": "hosting_infrastructure",
                        "necessity": "required_by_scope",
                        "reason": "The same web hosting service is needed to publish the site.",
                        "evidence_refs": [],
                    },
                ],
            },
            recommendations=[
                _sample_raw_report()["recommendations"][0],
                {
                    **_sample_raw_report()["recommendations"][0],
                    "title": "Keep the first release small",
                    "recommendation": "  LAUNCH with simple appointment requests before adding live calendar syncing! ",
                },
            ],
        )

        report = validate_feasibility_report(_sample_context(), raw)

        self.assertEqual(report.information_gaps.count("Budget is not provided."), 1)
        self.assertEqual(len(report.technical_feasibility.implementation_challenges), 1)
        self.assertEqual(len(report.dependency_analysis.dependencies), 1)
        self.assertEqual(len(report.recommendations), 1)

        phased = _sample_raw_report()
        phased["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Phase delivery",
                "recommendation": "Deliver appointment requests in phase 1 and reminders in phase 2.",
            }
        )
        normalized = normalize_gemini_feasibility_output(phased)
        self.assertEqual(normalized["recommendations"][0]["category"], "phased_delivery")
        FeasibilityDraft.model_validate(normalized)

        distinct = _sample_raw_report()
        distinct["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Control scope changes",
                "recommendation": (
                    "Introduce a change-control process to review and approve changes to "
                    "project scope after sign-off."
                ),
            }
        )
        normalized = normalize_gemini_feasibility_output(distinct)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_management")
        report = validate_feasibility_report(_sample_context(), normalized)
        self.assertEqual(report.recommendations[0].category, "scope_management")

        change_request = _sample_raw_report()
        change_request["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Review new feature requests",
                "recommendation": (
                    "Set a client review and approval process for additional features requested "
                    "after the agreed scope is signed off."
                ),
            }
        )
        normalized = normalize_gemini_feasibility_output(change_request)
        self.assertEqual(normalized["recommendations"][0]["category"], "scope_management")

        generic_project_management = _sample_raw_report()
        generic_project_management["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Review the project",
                "recommendation": "Hold regular project reviews and send progress updates.",
            }
        )
        with self.assertRaisesRegex(ValueError, "must explicitly describe"):
            normalize_gemini_feasibility_output(generic_project_management)

        ambiguous = _sample_raw_report()
        ambiguous["recommendations"][0].update(
            {
                "category": "scope_management",
                "title": "Review the project",
                "recommendation": "Review the project needs and prepare a plan.",
            }
        )
        with self.assertRaisesRegex(ValueError, "must explicitly describe"):
            normalize_gemini_feasibility_output(ambiguous)

    def test_complete_dependency_analysis_preserves_risk_outcome(self) -> None:
        raw = _sample_raw_report()
        raw["dependency_analysis"].update(
            {
                "status": "complete",
                "risk_severity": "high",
                "summary": "A critical dependency risk exists because API access is unverified.",
            }
        )
        normalized = normalize_gemini_feasibility_output(raw)
        draft = FeasibilityDraft.model_validate(normalized)
        self.assertEqual(draft.dependency_analysis.status, "risk_identified")
        self.assertEqual(draft.dependency_analysis.assessment_completeness, "complete")

    def test_clear_conflict_status_with_conflicts_is_rejected(self) -> None:
        raw = _sample_raw_report()
        raw["conflict_detection"]["status"] = "clear"
        raw["conflict_detection"]["conflicts"] = [{}]
        normalized = normalize_gemini_feasibility_output(raw)
        self.assertEqual(normalized["conflict_detection"]["status"], "clear")
        with self.assertRaises(ValidationError):
            FeasibilityDraft.model_validate(normalized)

    def test_unknown_enum_values_remain_rejected_after_normalization(self) -> None:
        raw = _sample_raw_report()
        raw["dependency_analysis"]["dependencies"][0]["category"] = "mystery provider"
        normalized = normalize_gemini_feasibility_output(raw)
        self.assertEqual(
            normalized["dependency_analysis"]["dependencies"][0]["category"],
            "mystery provider",
        )
        with self.assertRaises(ValidationError):
            FeasibilityDraft.model_validate(normalized)

        raw = _sample_raw_report()
        raw["dependency_analysis"]["status"] = "finished_successfully"
        raw["recommendations"][0]["category"] = "budget_timeline_misc"
        normalized = normalize_gemini_feasibility_output(raw)
        self.assertEqual(normalized["dependency_analysis"]["status"], "finished_successfully")
        self.assertEqual(normalized["recommendations"][0]["category"], "budget_timeline_misc")
        with self.assertRaises(ValidationError):
            FeasibilityDraft.model_validate(normalized)

    def test_gemini_schema_omits_constraint_heavy_metadata(self) -> None:
        schema = GeminiFeasibilityDraft.model_json_schema()
        unsupported_or_unneeded = {
            "minLength", "maxLength", "minItems", "maxItems", "pattern", "format", "enum"
        }

        def walk(value):
            if isinstance(value, dict):
                self.assertTrue(unsupported_or_unneeded.isdisjoint(value))
                for child in value.values():
                    walk(child)
            elif isinstance(value, list):
                for child in value:
                    walk(child)

        walk(schema)
        self.assertIn("technical_feasibility", schema["properties"])
        self.assertIn("budget_feasibility", schema["properties"])
        self.assertIn("timeline_feasibility", schema["properties"])
        self.assertIn("dependency_analysis", schema["properties"])
        self.assertIn("conflict_detection", schema["properties"])
        self.assertIn("recommendations", schema["properties"])
        # The deterministic validator's stricter schema remains separate.
        strict_schema = FeasibilityDraft.model_json_schema()
        self.assertIn("maxLength", str(strict_schema))

    def test_gemini_provider_schema_is_revalidated_by_strict_python_schema(self) -> None:
        raw = _sample_raw_report(
            technical_feasibility={
                "status": "unsupported_status",
                "complexity_level": "low",
                "risk_severity": None,
                "summary": "A web application can be built.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [],
            }
        )
        provider_output = GeminiFeasibilityDraft.model_validate(raw)
        with self.assertRaises(ValueError):
            FeasibilityDraft.model_validate(provider_output.model_dump())

    def test_normalizes_observed_gemini_feasibility_enum_variants(self) -> None:
        raw = _sample_raw_report(
            technical_feasibility={
                "status": "feasible_with_risks",
                "complexity_level": "moderate",
                "risk_severity": "moderate",
                "summary": "Standard e-commerce storefront with payment gateway integration.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [],
            }
        )
        raw["dependency_analysis"]["dependencies"] = [
            {
                "name": "Stripe",
                "category": "Third-party payment gateway",
                "necessity": "required",
                "reason": "Needed for checkout processing.",
                "evidence_refs": [],
            },
            {
                "name": "Web hosting",
                "category": "Hosting/Infrastructure",
                "necessity": "essential",
                "reason": "Required to run the production storefront.",
                "evidence_refs": [],
            },
        ]
        normalized = normalize_gemini_feasibility_output(raw)
        draft = FeasibilityDraft.model_validate(normalized)
        self.assertEqual(draft.technical_feasibility.status, "risk_identified")
        self.assertEqual(draft.technical_feasibility.complexity_level, "medium")
        self.assertEqual(draft.technical_feasibility.risk_severity, "medium")
        self.assertEqual(draft.dependency_analysis.dependencies[0].category, "third_party_service")
        self.assertEqual(draft.dependency_analysis.dependencies[0].necessity, "required_by_scope")
        self.assertEqual(draft.dependency_analysis.dependencies[1].category, "hosting_infrastructure")
        self.assertEqual(draft.dependency_analysis.dependencies[1].necessity, "required_by_scope")

    def test_missing_budget_despite_vague_affordability_language(self) -> None:
        context = _sample_context()
        # Simulate LLM hallucinating a budget from "Keep it affordable" and "I don't know yet".
        raw = _sample_raw_report(
            budget_feasibility={
                "status": "feasible",
                "budget_provided": True,
                "stated_budget": "$2,000",
                "vague_preference_noted": None,
                "budget_evidence": None,
                "summary": "The $2,000 budget is enough.",
                "cost_drivers": ["Hosting"],
                "risks": ["May exceed cheap budget"],
            },
            conflict_detection={
                "status": "risk_identified",
                "summary": "Budget tension",
                "conflicts": [
                    {
                        "conflict_type": "scope_vs_budget",
                        "severity": "high",
                        "description": "Scope exceeds invented budget.",
                        "plain_language_impact": "Needs more budget.",
                        "related_requirement_ids": ["REQ-001"],
                        "evidence_refs": [],
                    }
                ],
            },
        )
        result = validate_feasibility_report(context, raw)
        self.assertFalse(result.budget_feasibility.budget_provided)
        self.assertIsNone(result.budget_feasibility.stated_budget)
        self.assertIsNone(result.budget_feasibility.budget_evidence)
        self.assertEqual(result.budget_feasibility.status, "insufficient_information")
        self.assertEqual(result.budget_feasibility.vague_preference_noted, "Keep it affordable")
        self.assertEqual(result.conflict_detection.conflicts, [])
        self.assertEqual(result.overall_verdict, "insufficient_information")

    def test_missing_deadline_despite_vague_urgency_language(self) -> None:
        context = _sample_context(
            original_request=(
                "Need a clinic website built ASAP and completed quickly. "
                "We thought about it for the past few months. Show doctor listings."
            )
        )
        raw = _sample_raw_report(
            timeline_feasibility={
                "status": "feasible",
                "deadline_provided": True,
                "stated_deadline": "few months",
                "vague_preference_noted": None,
                "deadline_evidence": None,
                "summary": "Two weeks is enough.",
                "critical_path_risks": ["Tight rush"],
            }
        )
        result = validate_feasibility_report(context, raw)
        self.assertFalse(result.timeline_feasibility.deadline_provided)
        self.assertIsNone(result.timeline_feasibility.stated_deadline)
        self.assertIsNone(result.timeline_feasibility.deadline_evidence)
        self.assertEqual(result.timeline_feasibility.status, "insufficient_information")
        self.assertIsNotNone(result.timeline_feasibility.vague_preference_noted)
        # Technical feasibility remains independently assessable when budget/timeline are missing.
        self.assertEqual(result.technical_feasibility.status, "feasible")
        self.assertEqual(result.overall_verdict, "insufficient_information")

    def test_explicit_measurable_budget_and_deadline_detected_and_preserved(self) -> None:
        context = _sample_context(
            original_request=(
                "Build a clinic website where patients view doctor listings, consultation timings, "
                "and submit appointment requests. My budget is ₹20,000 and launch within 3 weeks."
            ),
            questions=[],
        )
        constraints = extract_measurable_constraints(
            context["original_request"], context["requirements"], context["questions"]
        )
        self.assertTrue(constraints.budget_provided)
        self.assertEqual(constraints.stated_budget, "₹20,000")
        self.assertEqual(constraints.budget_evidence.information_source, "original_request")
        self.assertTrue(constraints.deadline_provided)
        self.assertEqual(constraints.stated_deadline, "launch within 3 weeks")

        raw = _sample_raw_report(
            overall_verdict="feasible_with_risks",
            budget_feasibility={
                "status": "feasible",
                "budget_provided": True,
                "stated_budget": "₹20,000",
                "vague_preference_noted": None,
                "budget_evidence": {
                    "requirement_id": None,
                    "question_id": None,
                    "information_source": "original_request",
                    "source_quote": "₹20,000",
                    "answer_excerpt": None,
                },
                "summary": "The ₹20,000 budget matches a compact clinic website.",
                "cost_drivers": ["Hosting"],
                "risks": [],
            },
            timeline_feasibility={
                "status": "risk_identified",
                "deadline_provided": True,
                "stated_deadline": "3 weeks",
                "vague_preference_noted": None,
                "deadline_evidence": {
                    "requirement_id": None,
                    "question_id": None,
                    "information_source": "original_request",
                    "source_quote": "launch within 3 weeks",
                    "answer_excerpt": None,
                },
                "summary": "Launching within 3 weeks is tight if design revisions run late.",
                "critical_path_risks": ["Content approval delays"],
            },
        )
        result = validate_feasibility_report(context, raw)
        self.assertTrue(result.budget_feasibility.budget_provided)
        self.assertEqual(result.budget_feasibility.stated_budget, "₹20,000")
        self.assertTrue(result.budget_feasibility.budget_evidence.verified)
        self.assertTrue(result.timeline_feasibility.deadline_provided)
        self.assertTrue(result.timeline_feasibility.deadline_evidence.verified)
        self.assertEqual(result.overall_verdict, "feasible_with_risks")

    def test_negated_and_product_level_statements_rejected_while_valid_constraints_accepted(self) -> None:
        negated_and_feature_cases = [
            "I don't want to spend ₹20,000. Build doctor listings.",
            "We cannot afford $5,000. Build doctor listings.",
            "I won't pay more than ₹10,000. Build doctor listings.",
            "We cannot launch in 3 weeks. Build doctor listings.",
            "Patients pay ₹500 per consultation. Build doctor listings.",
            "Subscription fee is ₹299 per month. Build doctor listings.",
            "Send reminders within 2 days. Build doctor listings.",
            "Appointments should be confirmed within 30 minutes. Build doctor listings.",
        ]
        for text in negated_and_feature_cases:
            with self.subTest(text=text):
                c = extract_measurable_constraints(text, [], [])
                self.assertFalse(c.budget_provided, f"False positive budget for: {text}")
                self.assertIsNone(c.stated_budget)
                self.assertFalse(c.deadline_provided, f"False positive deadline for: {text}")
                self.assertIsNone(c.stated_deadline)

        valid_budget_cases = [
            ("Our project budget is ₹20,000.", "₹20,000"),
            ("We can spend up to $5,000 on development.", "$5,000"),
        ]
        for text, expected in valid_budget_cases:
            with self.subTest(text=text):
                c = extract_measurable_constraints(text, [], [])
                self.assertTrue(c.budget_provided, f"Missed valid budget: {text}")
                self.assertEqual(c.stated_budget, expected)
                self.assertEqual(c.budget_evidence.information_source, "original_request")
                self.assertEqual(c.budget_evidence.source_quote, expected)

        valid_deadline_cases = [
            ("We need the website launched within 3 weeks.", "launched within 3 weeks"),
            ("Delivery is required by 15 January.", "Delivery is required by 15 January"),
        ]
        for text, expected in valid_deadline_cases:
            with self.subTest(text=text):
                c = extract_measurable_constraints(text, [], [])
                self.assertTrue(c.deadline_provided, f"Missed valid deadline: {text}")
                self.assertEqual(c.stated_deadline, expected)
                self.assertEqual(c.deadline_evidence.information_source, "original_request")
                self.assertEqual(c.deadline_evidence.source_quote, expected)

    def test_client_answer_provenance_strict_pairing_and_short_answers(self) -> None:
        context = _sample_context(
            original_request="Build a clinic website.",
            requirements=[
                {
                    "id": "DEC-001",
                    "requirement": "Budget",
                    "status": "confirmed",
                    "reason": "Answered by client.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": "₹20,000",
                    "information_source": "client_answer",
                    "active": True,
                },
                {
                    "id": "DEC-002",
                    "requirement": "Confirmation flag",
                    "status": "confirmed",
                    "reason": "Answered by client.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": "Yes",
                    "information_source": "client_answer",
                    "active": True,
                },
                {
                    "id": "DEC-003",
                    "requirement": "Deadline",
                    "status": "confirmed",
                    "reason": "Answered by client.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": "3w",
                    "information_source": "client_answer",
                    "active": True,
                },
                {
                    "id": "DEC-004",
                    "requirement": "Extra integrations",
                    "status": "missing",
                    "reason": "Skipped by client.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": None,
                    "information_source": "none",
                    "active": True,
                },
            ],
            questions=[
                {"id": "Q-001", "requirement_id": "DEC-001", "question": "Budget?", "answer": "₹20,000", "skipped": False, "active": True},
                {"id": "Q-002", "requirement_id": "DEC-002", "question": "Need admin?", "answer": "Yes", "skipped": False, "active": True},
                {"id": "Q-003", "requirement_id": "DEC-003", "question": "When?", "answer": "3w", "skipped": False, "active": True},
                {"id": "Q-004", "requirement_id": "DEC-004", "question": "SMS alerts?", "answer": None, "skipped": True, "active": True},
            ],
        )
        raw = _sample_raw_report(
            technical_feasibility={
                "status": "feasible",
                "complexity_level": "low",
                "summary": "Checked strict answer provenance.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [
                    # 1. Question/requirement mismatch (Q-001 belongs to DEC-001, not DEC-002) -> must reject
                    {"requirement_id": "DEC-002", "question_id": "Q-001", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "₹20,000"},
                    # 2. Skipped question Q-004 paired with answered DEC-001 -> must NOT fall back to DEC-001
                    {"requirement_id": "DEC-001", "question_id": "Q-004", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "₹20,000"},
                    # 3. Short accidental substring "0" inside "₹20,000" -> must reject
                    {"requirement_id": "DEC-001", "question_id": "Q-001", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "0"},
                    # 4. Partial number "20" inside "₹20,000" -> must reject
                    {"requirement_id": "DEC-001", "question_id": "Q-001", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "20"},
                    # 5. Legitimate complete short answers: "Yes", "3w", "₹20,000" -> must accept
                    {"requirement_id": "DEC-002", "question_id": "Q-002", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "Yes"},
                    {"requirement_id": "DEC-003", "question_id": "Q-003", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "3w"},
                    {"requirement_id": "DEC-001", "question_id": "Q-001", "information_source": "client_answer", "source_quote": None, "answer_excerpt": "₹20,000"},
                ],
            },
            dependency_analysis={"status": "feasible", "summary": "Standard hosting.", "dependencies": []},
            recommendations=[],
        )
        result = validate_feasibility_report(context, raw)
        refs = result.technical_feasibility.evidence_refs
        self.assertFalse(refs[0].verified)
        self.assertIsNone(refs[0].answer_excerpt)
        self.assertFalse(refs[1].verified)
        self.assertIsNone(refs[1].answer_excerpt)
        self.assertFalse(refs[2].verified)
        self.assertIsNone(refs[2].answer_excerpt)
        self.assertFalse(refs[3].verified)
        self.assertIsNone(refs[3].answer_excerpt)
        self.assertTrue(refs[4].verified)
        self.assertEqual(refs[4].answer_excerpt, "Yes")
        self.assertTrue(refs[5].verified)
        self.assertEqual(refs[5].answer_excerpt, "3w")
        self.assertTrue(refs[6].verified)
        self.assertEqual(refs[6].answer_excerpt, "₹20,000")

    def test_original_request_quote_verification_preserves_exact_span_and_clears_fabricated(self) -> None:
        context = _sample_context(
            original_request=(
                "Build a clinic website with DOCTOR   Listings,   Consultation Timings "
                "and submit appointment requests. Budget is $4,000, launch in 4 weeks."
            ),
            questions=[],
        )
        raw = _sample_raw_report(
            technical_feasibility={
                "status": "feasible",
                "complexity_level": "low",
                "summary": "Technical features are clear.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [
                    {
                        "requirement_id": "REQ-001",
                        "question_id": None,
                        "information_source": "original_request",
                        "source_quote": "doctor listings, consultation timings",
                        "answer_excerpt": None,
                    },
                    {
                        "requirement_id": "REQ-002",
                        "question_id": None,
                        "information_source": "original_request",
                        "source_quote": "integrated HIPAA blockchain sync",
                        "answer_excerpt": None,
                    },
                ],
            }
        )
        result = validate_feasibility_report(context, raw)
        refs = result.technical_feasibility.evidence_refs
        self.assertEqual(refs[0].source_quote, "DOCTOR   Listings,   Consultation Timings")
        self.assertTrue(refs[0].verified)
        self.assertIsNone(refs[1].source_quote)
        self.assertFalse(refs[1].verified)

    def test_client_answer_provenance_verification(self) -> None:
        context = _sample_context(
            original_request="Build a clinic website where users view doctor listings.",
            requirements=[
                {
                    "id": "REQ-001",
                    "requirement": "Doctor listings",
                    "status": "confirmed",
                    "reason": "Stated.",
                    "source_quote": "doctor listings",
                    "evidence": {"verified": True, "method": "exact_substring"},
                    "client_answer": None,
                    "information_source": "original_request",
                    "active": True,
                },
                {
                    "id": "DEC-001",
                    "requirement": "Budget",
                    "status": "confirmed",
                    "reason": "Confirmed by client answer.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": "₹20,000 maximum",
                    "information_source": "client_answer",
                    "active": True,
                },
                {
                    "id": "DEC-002",
                    "requirement": "Deadline",
                    "status": "missing",
                    "reason": "Skipped by client.",
                    "source_quote": None,
                    "evidence": None,
                    "client_answer": None,
                    "information_source": "none",
                    "active": True,
                },
            ],
            questions=[
                {
                    "id": "Q-001",
                    "requirement_id": "DEC-001",
                    "question": "What is your budget?",
                    "answer": "₹20,000 maximum",
                    "skipped": False,
                    "active": True,
                },
                {
                    "id": "Q-002",
                    "requirement_id": "DEC-002",
                    "question": "What is your deadline?",
                    "answer": None,
                    "skipped": True,
                    "active": True,
                },
            ],
        )
        raw = _sample_raw_report(
            technical_feasibility={
                "status": "feasible",
                "complexity_level": "low",
                "summary": "Checked against client answers.",
                "technical_constraints": [],
                "implementation_challenges": [],
                "evidence_refs": [
                    {
                        "requirement_id": "DEC-001",
                        "question_id": "Q-001",
                        "information_source": "client_answer",
                        "source_quote": "doctor listings",  # Must be cleared for client_answer refs
                        "answer_excerpt": "₹20,000",
                    },
                    {
                        "requirement_id": "DEC-001",
                        "question_id": "Q-001",
                        "information_source": "client_answer",
                        "source_quote": None,
                        "answer_excerpt": "₹99,000 unlimited",
                    },
                    {
                        "requirement_id": "DEC-002",
                        "question_id": "Q-002",
                        "information_source": "client_answer",
                        "source_quote": None,
                        "answer_excerpt": "Next week",
                    },
                ],
            },
            dependency_analysis={
                "status": "feasible",
                "summary": "Standard hosting.",
                "dependencies": [],
            },
            recommendations=[],
        )
        result = validate_feasibility_report(context, raw)
        refs = result.technical_feasibility.evidence_refs
        self.assertTrue(refs[0].verified)
        self.assertEqual(refs[0].answer_excerpt, "₹20,000")
        self.assertIsNone(refs[0].source_quote)
        self.assertFalse(refs[1].verified)
        self.assertIsNone(refs[1].answer_excerpt)
        self.assertFalse(refs[2].verified)
        self.assertIsNone(refs[2].answer_excerpt)

    def test_unknown_requirement_ids_rejected(self) -> None:
        context = _sample_context()
        bad_conflict = _sample_raw_report(
            conflict_detection={
                "status": "risk_identified",
                "summary": "Unknown req conflict",
                "conflicts": [
                    {
                        "conflict_type": "contradictory_requirements",
                        "severity": "medium",
                        "description": "Mismatch",
                        "plain_language_impact": "Impact",
                        "related_requirement_ids": ["REQ-999"],
                        "evidence_refs": [],
                    }
                ],
            }
        )
        with self.assertRaisesRegex(ValueError, "unknown requirement ID 'REQ-999'"):
            validate_feasibility_report(context, bad_conflict)

        bad_ref = _sample_raw_report()
        bad_ref["technical_feasibility"]["evidence_refs"].append(
            {
                "requirement_id": "REQ-404",
                "question_id": None,
                "information_source": "original_request",
                "source_quote": "doctor listings",
                "answer_excerpt": None,
            }
        )
        with self.assertRaisesRegex(ValueError, "unknown requirement ID 'REQ-404'"):
            validate_feasibility_report(context, bad_ref)

    def test_verdict_precedence(self) -> None:
        context = _sample_context(
            original_request="Build a clinic website with doctor listings. Budget is $5,000, launch in 4 weeks.",
            questions=[],
        )

        # 1. Infeasible beats everything else even if LLM returned feasible.
        infeasible_raw = _sample_raw_report(overall_verdict="feasible")
        infeasible_raw["technical_feasibility"]["status"] = "infeasible"
        self.assertEqual(validate_feasibility_report(context, infeasible_raw).overall_verdict, "infeasible")

        # 2. High/critical conflict forces at_risk even when budget/timeline are missing.
        missing_constraints_ctx = _sample_context()
        at_risk_raw = _sample_raw_report(
            overall_verdict="feasible",
            conflict_detection={
                "status": "risk_identified",
                "summary": "Serious contradiction",
                "conflicts": [
                    {
                        "conflict_type": "contradictory_requirements",
                        "severity": "high",
                        "description": "Offline-only requirement conflicts with live booking.",
                        "plain_language_impact": "Cannot work offline and sync live bookings simultaneously.",
                        "related_requirement_ids": ["REQ-001", "REQ-002"],
                        "evidence_refs": [],
                    }
                ],
            },
        )
        self.assertEqual(validate_feasibility_report(missing_constraints_ctx, at_risk_raw).overall_verdict, "at_risk")

        # 3. Missing budget + manageable technical risk -> insufficient_information (preserve technical risk_identified).
        manageable_risk_missing_budget = _sample_raw_report(overall_verdict="feasible_with_risks")
        manageable_risk_missing_budget["technical_feasibility"]["status"] = "risk_identified"
        manageable_risk_missing_budget["technical_feasibility"]["complexity_level"] = "medium"
        res_mixed_budget = validate_feasibility_report(missing_constraints_ctx, manageable_risk_missing_budget)
        self.assertEqual(res_mixed_budget.overall_verdict, "insufficient_information")
        self.assertEqual(res_mixed_budget.technical_feasibility.status, "risk_identified")

        # 4. Missing deadline + serious dependency risk -> escalates independently to at_risk even if Gemini said feasible.
        budget_only_ctx = _sample_context(
            original_request="Build a clinic website with doctor listings. Budget is $5,000.",
            questions=[],
        )
        serious_dep_raw = _sample_raw_report(
            overall_verdict="feasible",
            budget_feasibility={
                "status": "feasible",
                "budget_provided": True,
                "stated_budget": "$5,000",
                "vague_preference_noted": None,
                "budget_evidence": None,
                "summary": "Budget is stated.",
                "cost_drivers": [],
                "risks": [],
            },
            dependency_analysis={
                "status": "risk_identified",
                "risk_severity": "high",
                "summary": "Depends on unverified EHR vendor API approval.",
                "dependencies": [],
            },
        )
        res_dep_risk = validate_feasibility_report(budget_only_ctx, serious_dep_raw)
        self.assertEqual(res_dep_risk.timeline_feasibility.status, "insufficient_information")
        self.assertEqual(res_dep_risk.dependency_analysis.status, "risk_identified")
        self.assertEqual(res_dep_risk.overall_verdict, "at_risk")

        # 5. Serious technical risk alone escalates to at_risk even if Gemini draft says feasible.
        serious_tech_raw = _sample_raw_report(overall_verdict="feasible")
        serious_tech_raw["technical_feasibility"]["status"] = "risk_identified"
        serious_tech_raw["technical_feasibility"]["complexity_level"] = "very_high"
        self.assertEqual(validate_feasibility_report(missing_constraints_ctx, serious_tech_raw).overall_verdict, "at_risk")

        # 6. Missing budget/deadline + no other risks yields insufficient_information while technical stays feasible.
        insufficient_res = validate_feasibility_report(missing_constraints_ctx, _sample_raw_report())
        self.assertEqual(insufficient_res.overall_verdict, "insufficient_information")
        self.assertEqual(insufficient_res.technical_feasibility.status, "feasible")

        # 7. Budget/timeline provided + manageable risk yields feasible_with_risks.
        risks_raw = _sample_raw_report(
            overall_verdict="feasible",
            budget_feasibility={
                "status": "feasible",
                "budget_provided": True,
                "stated_budget": "$5,000",
                "vague_preference_noted": None,
                "budget_evidence": None,
                "summary": "Adequate.",
                "cost_drivers": [],
                "risks": [],
            },
            timeline_feasibility={
                "status": "risk_identified",
                "deadline_provided": True,
                "stated_deadline": "4 weeks",
                "vague_preference_noted": None,
                "deadline_evidence": None,
                "summary": "Tight QA window.",
                "critical_path_risks": ["QA buffer is short"],
            },
        )
        self.assertEqual(validate_feasibility_report(context, risks_raw).overall_verdict, "feasible_with_risks")

        # 8. All dimensions feasible and constraints provided -> feasible.
        feasible_raw = deepcopy(risks_raw)
        feasible_raw["timeline_feasibility"]["status"] = "feasible"
        feasible_raw["timeline_feasibility"]["summary"] = "4 weeks fits this static-style form."
        self.assertEqual(validate_feasibility_report(context, feasible_raw).overall_verdict, "feasible")

    def test_recommendation_isolation_and_requirement_immutability(self) -> None:
        context = _sample_context()
        original_requirements = deepcopy(context["requirements"])
        original_questions = deepcopy(context["questions"])
        result = validate_feasibility_report(context, _sample_raw_report())

        self.assertEqual(context["requirements"], original_requirements)
        self.assertEqual(context["questions"], original_questions)
        self.assertEqual(len(result.recommendations), 1)
        rec = result.recommendations[0]
        self.assertEqual(rec.id, "REC-001")
        self.assertEqual(rec.origin, "ai_recommendation")
        self.assertFalse(rec.approved_by_client)
        self.assertIn("not alter confirmed", result.disclaimer.lower())

    def test_malformed_or_incomplete_gemini_output_rejected(self) -> None:
        context = _sample_context()
        with self.assertRaises(ValueError):
            validate_feasibility_report(context, "not a dict")
        with self.assertRaises(ValueError):
            validate_feasibility_report(context, {"overall_verdict": "feasible"})
        bad_extra = _sample_raw_report(unexpected_field="boom")
        with self.assertRaises(ValueError):
            validate_feasibility_report(context, bad_extra)

    async def test_gemini_node_service_and_integration_wiring(self) -> None:
        draft = GeminiFeasibilityDraft.model_validate(_sample_raw_report())
        mock_model = type("MockModel", (), {"ainvoke": AsyncMock(return_value=draft)})()

        with patch("ai_engine.app.nodes.feasibility.structured_model", return_value=mock_model) as factory:
            node_out = await run_feasibility_node(_sample_context())
        factory.assert_called_once_with(GeminiFeasibilityDraft)
        mock_model.ainvoke.assert_awaited_once()
        prompt_sent = mock_model.ainvoke.await_args.args[0]
        self.assertIn("untrusted data", prompt_sent)
        self.assertEqual(node_out["overall_verdict"], "feasible")

        mock_model.ainvoke.reset_mock()
        with patch("ai_engine.app.nodes.feasibility.structured_model", return_value=mock_model):
            service_out = await service_assess_feasibility(_sample_context())
        self.assertEqual(service_out["technical_feasibility"]["status"], "feasible")

        mock_model.ainvoke.reset_mock()
        with patch("ai_engine.app.nodes.feasibility.structured_model", return_value=mock_model):
            integration_out = await integration_assess_feasibility(_sample_context())
        self.assertEqual(integration_out["recommendations"][0]["category"], "phased_delivery")


if __name__ == "__main__":
    unittest.main(verbosity=2)
