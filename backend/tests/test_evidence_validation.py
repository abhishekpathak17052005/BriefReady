"""Unit tests for deterministic evidence validation.

Run from backend/:
    .venv/Scripts/python.exe tests/test_evidence_validation.py
"""

import os
import sys
import unittest
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.integrations.evidence_integration import validate_requirements
from app.schemas.brief_schema import Requirement


class TestEvidenceValidation(unittest.IsolatedAsyncioTestCase):
    @contextmanager
    def _partner_validator(self, response):
        def validate(_source, _requirements):
            return response(_source, _requirements) if callable(response) else response

        partner = SimpleNamespace(validate_requirements=validate)
        settings = SimpleNamespace(evidence_module="test_partner", evidence_function="validate_requirements")
        with patch("app.integrations.evidence_integration.get_settings", return_value=settings):
            with patch("app.integrations.evidence_integration.importlib.import_module", return_value=partner):
                yield

    async def test_non_list_requirements_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "Requirements must be a list"):
            await validate_requirements("A sufficiently long project description.", {})

    async def test_non_dictionary_requirement_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "Requirement at index 0 must be a dictionary"):
            await validate_requirements("A sufficiently long project description.", ["not a requirement"])

    async def test_invalid_input_status_rejected(self) -> None:
        with self.assertRaisesRegex(ValueError, "Requirement at index 0 must have a valid status"):
            await validate_requirements("A sufficiently long project description.", [{"status": "pending"}])

    async def test_partner_non_list_response_rejected(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Project details", "status": "confirmed",
            "reason": "Explicitly requested.", "source_quote": "valid project details",
            "evidence_support": "supports_entire_requirement",
        }]
        with self._partner_validator({"requirements": reqs}):
            with self.assertRaisesRegex(ValueError, "Evidence validator must return a list"):
                await validate_requirements("valid project details here", reqs)

    async def test_partner_wrong_number_of_items_rejected(self) -> None:
        reqs = [
            {"id": "REQ-001", "requirement": "First", "status": "confirmed", "reason": "First reason."},
            {"id": "REQ-002", "requirement": "Second", "status": "unclear", "reason": "Second reason."},
        ]
        with self._partner_validator([reqs[0]]):
            with self.assertRaisesRegex(ValueError, "one requirement per input requirement"):
                await validate_requirements("valid project details here", reqs)

    async def test_partner_non_dictionary_item_rejected(self) -> None:
        reqs = [{"id": "REQ-001", "requirement": "Project details", "status": "confirmed", "reason": "Requested."}]
        with self._partner_validator([None]):
            with self.assertRaisesRegex(ValueError, "item at index 0 must be a dictionary"):
                await validate_requirements("valid project details here", reqs)

    async def test_partner_invalid_status_rejected(self) -> None:
        reqs = [{"id": "REQ-001", "requirement": "Project details", "status": "confirmed", "reason": "Requested."}]
        response = [{"id": "REQ-001", "status": "pending"}]
        with self._partner_validator(response):
            with self.assertRaisesRegex(ValueError, "item at index 0 must have a valid status"):
                await validate_requirements("valid project details here", reqs)

    async def test_partner_changed_or_reordered_ids_rejected(self) -> None:
        reqs = [
            {"id": "REQ-001", "requirement": "First", "status": "confirmed", "reason": "First reason."},
            {"id": "REQ-002", "requirement": "Second", "status": "unclear", "reason": "Second reason."},
        ]
        responses = [
            [dict(reqs[0], id="REQ-999"), dict(reqs[1])],
            [dict(reqs[1]), dict(reqs[0])],
        ]
        for response in responses:
            with self.subTest(response=response):
                with self._partner_validator(response):
                    with self.assertRaisesRegex(ValueError, "changed or reordered requirement ID"):
                        await validate_requirements("valid project details here", reqs)

    async def test_partner_cannot_promote_unclear_requirement(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Project details", "status": "unclear",
            "reason": "Needs clarification.", "source_quote": "project details",
            "evidence_support": "supports_entire_requirement",
        }]
        response = [dict(reqs[0], status="confirmed")]
        with self._partner_validator(response):
            result = await validate_requirements("valid project details here", reqs)
        self.assertEqual(result[0]["status"], "unclear")
        self.assertTrue(result[0]["evidence"]["verified"])
        self.assertEqual(reqs[0]["status"], "unclear")

    async def test_partner_requirement_text_change_is_rejected(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]
        response = [dict(reqs[0], requirement="Show a calendar")]
        with self._partner_validator(response):
            with self.assertRaisesRegex(ValueError, "changed requirement text"):
                await validate_requirements("Show a booking calendar to users", reqs)

    async def test_partner_cannot_add_condition_to_requirement_text(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]
        response = [dict(reqs[0], requirement="Show a booking calendar with email reminders")]
        with self._partner_validator(response):
            with self.assertRaisesRegex(ValueError, "changed requirement text"):
                await validate_requirements("Show a booking calendar to users", reqs)

    async def test_partner_cannot_change_confirmed_requirement_to_missing(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]
        response = [dict(reqs[0], status="missing")]
        with self._partner_validator(response):
            with self.assertRaisesRegex(ValueError, "cannot change confirmed requirement to missing"):
                await validate_requirements("Show a booking calendar to users", reqs)

    async def test_partner_can_change_confirmed_requirement_to_unclear(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]
        response = [dict(reqs[0], status="unclear")]
        with self._partner_validator(response):
            result = await validate_requirements("Show a booking calendar to users", reqs)
        self.assertEqual(result[0]["status"], "unclear")
        self.assertTrue(result[0]["evidence"]["verified"])

    async def test_partner_cannot_promote_missing_requirement(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Launch date", "status": "missing",
            "reason": "No date was provided.", "source_quote": None, "evidence_support": None,
        }]
        response = [dict(reqs[0], status="confirmed")]
        with self._partner_validator(response):
            result = await validate_requirements("The launch date has not been provided", reqs)
        self.assertEqual(result[0]["status"], "missing")
        self.assertIsNone(result[0]["source_quote"])
        self.assertIsNone(result[0]["evidence"])

    async def test_partner_in_place_status_mutation_cannot_promote_unclear(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Project details", "status": "unclear",
            "reason": "Needs clarification.", "source_quote": "project details",
            "evidence_support": "supports_entire_requirement",
        }]

        def mutate_status(_source, partner_requirements):
            partner_requirements[0]["status"] = "confirmed"
            return partner_requirements

        with self._partner_validator(mutate_status):
            result = await validate_requirements("valid project details here", reqs)
        self.assertEqual(result[0]["status"], "unclear")
        self.assertEqual(reqs[0]["status"], "unclear")

    async def test_partner_in_place_id_mutation_is_rejected(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Project details", "status": "confirmed",
            "reason": "Requested.", "source_quote": "project details",
            "evidence_support": "supports_entire_requirement",
        }]

        def mutate_id(_source, partner_requirements):
            partner_requirements[0]["id"] = "REQ-999"
            return partner_requirements

        with self._partner_validator(mutate_id):
            with self.assertRaisesRegex(ValueError, "changed or reordered requirement ID"):
                await validate_requirements("valid project details here", reqs)
        self.assertEqual(reqs[0]["id"], "REQ-001")

    async def test_partner_missing_required_requirement_field_rejected(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Project details", "status": "confirmed",
            "reason": "Requested.", "source_quote": "project details",
        }]
        response = [dict(reqs[0])]
        del response[0]["requirement"]
        with self._partner_validator(response):
            with self.assertRaisesRegex(ValueError, "missing or has invalid required fields"):
                await validate_requirements("valid project details here", reqs)

    async def test_partner_cannot_replace_source_quote_with_another_valid_quote(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]

        def replace_quote(_source, partner_requirements):
            partner_requirements[0]["source_quote"] = "email reminders"
            return partner_requirements

        with self._partner_validator(replace_quote):
            with self.assertRaisesRegex(ValueError, "changed source quote"):
                await validate_requirements("Show a booking calendar and email reminders", reqs)

    async def test_partner_cannot_replace_semantic_assessment(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Show a booking calendar", "status": "confirmed",
            "reason": "Requested.", "source_quote": "booking calendar",
            "evidence_support": "supports_entire_requirement",
        }]

        def replace_assessment(_source, partner_requirements):
            return [dict(partner_requirements[0], evidence_support="unrelated")]

        with self._partner_validator(replace_assessment):
            with self.assertRaisesRegex(ValueError, "changed evidence_support"):
                await validate_requirements("Show a booking calendar", reqs)

    async def test_valid_quote_with_positive_semantic_assessment_stays_confirmed(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Browse products", "status": "confirmed",
            "reason": "Explicitly stated.", "source_quote": "browse products",
            "evidence_support": "supports_entire_requirement",
        }]
        result = await validate_requirements("Users can browse products online", reqs)
        self.assertEqual(result[0]["status"], "confirmed")
        self.assertEqual(result[0]["evidence"], {"verified": True, "method": "exact_substring"})
        self.assertNotIn("evidence_support", result[0])

    async def test_semantically_unsupported_assessments_downgrade_confirmed(self) -> None:
        unsupported_assessments = [
            "unrelated",
            "unsupported_addition",
            "meaning_changed",
            "partial_support",
            "too_vague",
        ]
        for assessment in unsupported_assessments:
            with self.subTest(assessment=assessment):
                reqs = [{
                    "id": "REQ-001", "requirement": "Provide a feature", "status": "confirmed",
                    "reason": "Model assessment test.", "source_quote": "The source phrase",
                    "evidence_support": assessment,
                }]
                result = await validate_requirements("The source phrase appears here", reqs)
                self.assertEqual(result[0]["status"], "unclear")
                self.assertTrue(result[0]["evidence"]["verified"])

    async def test_positive_semantic_assessment_cannot_override_invalid_quote(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Provide a feature", "status": "confirmed",
            "reason": "Positive model assessment.", "source_quote": "fabricated quote",
            "evidence_support": "supports_entire_requirement",
        }]
        result = await validate_requirements("Nothing in this source supports that", reqs)
        self.assertEqual(result[0]["status"], "unclear")
        self.assertIsNone(result[0]["source_quote"])
        self.assertEqual(result[0]["evidence"]["verified"], False)

    async def test_missing_semantic_assessment_fails_closed(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Browse products", "status": "confirmed",
            "reason": "No semantic assessment supplied.", "source_quote": "browse products",
        }]
        result = await validate_requirements("Users can browse products online", reqs)
        self.assertEqual(result[0]["status"], "unclear")
        self.assertTrue(result[0]["evidence"]["verified"])

    async def test_unclear_quote_without_semantic_assessment_is_rejected(self) -> None:
        reqs = [{
            "id": "REQ-001", "requirement": "Modern design", "status": "unclear",
            "reason": "Needs clarification.", "source_quote": "modern design",
        }]
        with self.assertRaisesRegex(ValueError, "needs a valid evidence_support"):
            await validate_requirements("The design should be modern", reqs)

    async def test_same_source_span_is_flagged_without_downgrade(self) -> None:
        reqs = [
            {
                "id": "REQ-001", "requirement": "Browse products", "status": "confirmed",
                "reason": "First item.", "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002", "requirement": "Browse the product catalog", "status": "confirmed",
                "reason": "Second item.", "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            },
        ]
        result = await validate_requirements("Users can browse products online", reqs)
        self.assertEqual([item["status"] for item in result], ["confirmed", "confirmed"])
        for item in result:
            self.assertTrue(item["evidence"]["review_required"])
            self.assertEqual(item["evidence"]["review_reason"], "source_span_reused")

    async def test_distinct_occurrences_of_same_quote_are_not_flagged_as_reused(self) -> None:
        reqs = [
            {
                "id": "REQ-001", "requirement": "Browse products", "status": "confirmed",
                "reason": "First item.", "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002", "requirement": "Browse the product catalog", "status": "confirmed",
                "reason": "Second item.", "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            },
        ]
        result = await validate_requirements(
            "Users can browse products online. Later, administrators can browse products too.", reqs
        )
        self.assertEqual([item["status"] for item in result], ["confirmed", "confirmed"])
        self.assertTrue(all("review_required" not in item["evidence"] for item in result))

    async def test_valid_exact_quote(self) -> None:
        source = "Users should browse products and pay online with a card."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Product browsing",
                "status": "confirmed",
                "reason": "Explicitly requested by the client.",
                "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            }
        ]
        result = await validate_requirements(source, reqs)
        self.assertEqual(len(result), 1)
        item = result[0]
        self.assertEqual(item["status"], "confirmed")
        self.assertEqual(item["source_quote"], "browse products")
        self.assertEqual(item["evidence"], {"verified": True, "method": "exact_substring"})
        self.assertEqual(set(item.keys()), {"id", "requirement", "status", "reason", "source_quote", "evidence"})
        Requirement.model_validate(item)

    async def test_valid_quote_with_different_capitalization(self) -> None:
        source = "Build an E-Commerce Storefront where Customers Create Accounts."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Customer account creation",
                "status": "confirmed",
                "reason": "Stated directly.",
                "source_quote": "customers create accounts",
                "evidence_support": "supports_entire_requirement",
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertEqual(item["status"], "confirmed")
        self.assertEqual(item["source_quote"], "Customers Create Accounts")
        self.assertEqual(item["evidence"], {"verified": True, "method": "normalized_substring"})

    async def test_valid_quote_with_repeated_whitespace(self) -> None:
        source = "Patients must pick a   doctor\n\tand   receive email reminders."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Doctor selection and reminders",
                "status": "confirmed",
                "reason": "Explicitly described.",
                "source_quote": "pick a doctor and receive   email reminders",
                "evidence_support": "supports_entire_requirement",
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertEqual(item["status"], "confirmed")
        self.assertEqual(item["source_quote"], "pick a   doctor\n\tand   receive email reminders")
        self.assertEqual(item["evidence"], {"verified": True, "method": "normalized_substring"})

    async def test_invalid_or_fabricated_quote(self) -> None:
        source = "Build a booking portal for a local dental clinic."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Stripe subscription billing",
                "status": "confirmed",
                "reason": "Assumed payment integration.",
                "source_quote": "pay monthly via Stripe",
                "evidence_support": "supports_entire_requirement",
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertIsNone(item["source_quote"])
        self.assertEqual(item["evidence"], {"verified": False, "method": "unverified"})
        self.assertEqual(item["status"], "unclear")

    async def test_very_short_quote_rejected(self) -> None:
        source = "Build a web app for booking an appointment."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Single letter quote",
                "status": "confirmed",
                "reason": "Test short token.",
                "source_quote": "a",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002",
                "requirement": "Short word quote",
                "status": "confirmed",
                "reason": "Test short token.",
                "source_quote": "app",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-003",
                "requirement": "Substring inside another word",
                "status": "confirmed",
                "reason": "Test word boundary.",
                "source_quote": "point",
                "evidence_support": "supports_entire_requirement",
            },
        ]
        result = await validate_requirements(source, reqs)
        for item in result:
            self.assertIsNone(item["source_quote"])
            self.assertEqual(item["evidence"], {"verified": False, "method": "unverified"})
            self.assertEqual(item["status"], "unclear")

    async def test_missing_requirement_with_null_quote(self) -> None:
        source = "Build a modern clinic booking website."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Project budget is missing",
                "status": "missing",
                "reason": "No budget range was mentioned.",
                "source_quote": None,
                "evidence_support": None,
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertEqual(item["status"], "missing")
        self.assertIsNone(item["source_quote"])
        self.assertIsNone(item["evidence"])
        Requirement.model_validate(item)

    async def test_missing_requirement_with_erroneous_quote_clears_quote_and_evidence(self) -> None:
        source = "Build a modern clinic booking website."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Target launch timeline is missing",
                "status": "missing",
                "reason": "No timeline was given.",
                "source_quote": "clinic booking website",
                "evidence_support": None,
                "evidence": {"verified": True, "method": "exact_substring"},
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertEqual(item["status"], "missing")
        self.assertIsNone(item["source_quote"])
        self.assertIsNone(item["evidence"])

    async def test_confirmed_requirement_with_invalid_evidence_downgraded(self) -> None:
        source = "Create a portfolio website with a contact form."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Admin analytics dashboard",
                "status": "confirmed",
                "reason": "Claimed confirmed without quote.",
                "source_quote": None,
                "evidence_support": "supports_entire_requirement",
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertNotEqual(item["status"], "confirmed")
        self.assertEqual(item["status"], "unclear")
        self.assertIsNone(item["source_quote"])
        self.assertEqual(item["evidence"], {"verified": False, "method": "unverified"})

    async def test_unclear_requirement_with_valid_evidence_remains_unclear(self) -> None:
        source = "The storefront design should look modern and fast."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Modern visual aesthetic needs definition",
                "status": "unclear",
                "reason": "Subjective adjective 'modern'.",
                "source_quote": "look modern",
                "evidence_support": "too_vague",
            }
        ]
        result = await validate_requirements(source, reqs)
        item = result[0]
        self.assertEqual(item["status"], "unclear")
        self.assertEqual(item["source_quote"], "look modern")
        self.assertEqual(item["evidence"], {"verified": True, "method": "exact_substring"})

    async def test_mixed_requirements_validation(self) -> None:
        source = "I need an online   Store where users Browse Products. Design must be modern."
        reqs = [
            {
                "id": "REQ-001",
                "requirement": "Online store",
                "status": "confirmed",
                "reason": "Exact core domain stated.",
                "source_quote": "online store",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-002",
                "requirement": "Product catalog browsing",
                "status": "confirmed",
                "reason": "Explicit feature.",
                "source_quote": "browse products",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-003",
                "requirement": "OAuth social login",
                "status": "confirmed",
                "reason": "Fabricated requirement.",
                "source_quote": "sign in with Google",
                "evidence_support": "supports_entire_requirement",
            },
            {
                "id": "REQ-004",
                "requirement": "Modern design expectation",
                "status": "unclear",
                "reason": "Subjective phrasing.",
                "source_quote": "Design must be modern",
                "evidence_support": "too_vague",
            },
            {
                "id": "REQ-005",
                "requirement": "Payment gateway selection",
                "status": "missing",
                "reason": "No payment provider specified.",
                "source_quote": "online   Store",
                "evidence_support": None,
            },
        ]
        result = await validate_requirements(source, reqs)
        self.assertEqual(len(result), 5)

        self.assertEqual(result[0]["status"], "confirmed")
        self.assertEqual(result[0]["source_quote"], "online   Store")
        self.assertEqual(result[0]["evidence"], {"verified": True, "method": "normalized_substring"})

        self.assertEqual(result[1]["status"], "confirmed")
        self.assertEqual(result[1]["source_quote"], "Browse Products")
        self.assertEqual(result[1]["evidence"], {"verified": True, "method": "normalized_substring"})

        self.assertEqual(result[2]["status"], "unclear")
        self.assertIsNone(result[2]["source_quote"])
        self.assertEqual(result[2]["evidence"], {"verified": False, "method": "unverified"})

        self.assertEqual(result[3]["status"], "unclear")
        self.assertEqual(result[3]["source_quote"], "Design must be modern")
        self.assertEqual(result[3]["evidence"], {"verified": True, "method": "exact_substring"})

        self.assertEqual(result[4]["status"], "missing")
        self.assertIsNone(result[4]["source_quote"])
        self.assertIsNone(result[4]["evidence"])

        for item in result:
            Requirement.model_validate(item)


if __name__ == "__main__":
    unittest.main(verbosity=2)
