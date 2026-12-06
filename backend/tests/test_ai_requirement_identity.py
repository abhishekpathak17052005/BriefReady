"""Tests for deterministic extraction-to-classification identity checks."""

import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ai_engine.app.nodes.analysis import extract_requirements, validate_classification_identity
from ai_engine.app.schemas import ClassifiedRequirement, ExtractedRequirement, ExtractionResult


class TestClassificationIdentity(unittest.TestCase):
    def make_classified(
        self,
        requirement_id: str,
        requirement: str,
        source_quote: str | None = None,
        status: str = "confirmed",
        evidence_support: str | None = None,
    ) -> ClassifiedRequirement:
        if evidence_support is None and status != "missing":
            evidence_support = "supports_entire_requirement"
        return ClassifiedRequirement(
            id=requirement_id,
            requirement=requirement,
            status=status,
            reason="Explicitly stated.",
            source_quote=source_quote,
            evidence_support=evidence_support,
        )

    def test_duplicate_requirement_ids_rejected(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "First requirement"},
            {"id": "REQ-002", "requirement": "Second requirement"},
        ]
        classified = [
            self.make_classified("REQ-001", "First requirement"),
            self.make_classified("REQ-001", "Second requirement"),
        ]
        with self.assertRaisesRegex(ValueError, "Classified requirement IDs must be unique"):
            validate_classification_identity(extracted, classified)

    def test_rewritten_requirement_text_rejected(self) -> None:
        extracted = [{"id": "REQ-001", "requirement": "Show a booking calendar"}]
        classified = [self.make_classified("REQ-001", "Show a booking calendar with reminders")]
        with self.assertRaisesRegex(ValueError, "changed requirement text"):
            validate_classification_identity(extracted, classified)

    def test_missing_classified_requirement_rejected(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "First requirement"},
            {"id": "REQ-002", "requirement": "Second requirement"},
        ]
        classified = [self.make_classified("REQ-001", "First requirement")]
        with self.assertRaisesRegex(ValueError, "exactly one item per extracted requirement"):
            validate_classification_identity(extracted, classified)

    def test_additional_classified_requirement_rejected(self) -> None:
        extracted = [{"id": "REQ-001", "requirement": "Only requirement"}]
        classified = [
            self.make_classified("REQ-001", "Only requirement"),
            self.make_classified("REQ-002", "Additional requirement"),
        ]
        with self.assertRaisesRegex(ValueError, "exactly one item per extracted requirement"):
            validate_classification_identity(extracted, classified)

    def test_duplicate_classified_requirement_rejected(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "First requirement"},
            {"id": "REQ-002", "requirement": "Second requirement"},
        ]
        classified = [
            self.make_classified("REQ-001", "First requirement"),
            self.make_classified("REQ-002", "First requirement"),
        ]
        with self.assertRaisesRegex(ValueError, "changed requirement text"):
            validate_classification_identity(extracted, classified)

    def test_valid_classification_preserves_every_extracted_requirement(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "Browse products"},
            {"id": "REQ-002", "requirement": "Pay online"},
        ]
        classified = [
            self.make_classified("REQ-001", "Browse products"),
            self.make_classified("REQ-002", "Pay online"),
        ]
        validate_classification_identity(extracted, classified)

    def test_changed_source_quote_rejected(self) -> None:
        extracted = [{
            "id": "REQ-001", "requirement": "Online payment", "source_quote": "pay ONLINE, now!",
        }]
        classified = [self.make_classified("REQ-001", "Online payment", "pay online now!")]
        with self.assertRaisesRegex(ValueError, "changed source quote"):
            validate_classification_identity(extracted, classified)

    def test_swapped_source_quotes_rejected(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "Browse products", "source_quote": "Browse Products!"},
            {"id": "REQ-002", "requirement": "Pay online", "source_quote": "pay online by card"},
        ]
        classified = [
            self.make_classified("REQ-001", "Browse products", "pay online by card"),
            self.make_classified("REQ-002", "Pay online", "Browse Products!"),
        ]
        with self.assertRaisesRegex(ValueError, "changed source quote"):
            validate_classification_identity(extracted, classified)

    def test_reordered_classified_requirements_rejected(self) -> None:
        extracted = [
            {"id": "REQ-001", "requirement": "Browse products"},
            {"id": "REQ-002", "requirement": "Pay online"},
        ]
        classified = [
            self.make_classified("REQ-002", "Pay online"),
            self.make_classified("REQ-001", "Browse products"),
        ]
        with self.assertRaisesRegex(ValueError, "changed or reordered requirement ID"):
            validate_classification_identity(extracted, classified)

    def test_valid_quote_preservation_accepted(self) -> None:
        exact_quote = "\tPay ONLINE,   now!\n"
        extracted = [{"id": "REQ-001", "requirement": "Online payment", "source_quote": exact_quote}]
        classified = [self.make_classified("REQ-001", "Online payment", exact_quote)]
        validate_classification_identity(extracted, classified)

    def test_missing_requirement_with_null_quote_accepted(self) -> None:
        extracted = [{"id": "REQ-001", "requirement": "Launch date", "source_quote": "launch date"}]
        classified = [self.make_classified("REQ-001", "Launch date", None, status="missing")]
        validate_classification_identity(extracted, classified)

    def test_quote_added_when_extraction_has_none_rejected(self) -> None:
        extracted = [{"id": "REQ-001", "requirement": "Online payment", "source_quote": None}]
        classified = [self.make_classified("REQ-001", "Online payment", "payment is online")]
        with self.assertRaisesRegex(ValueError, "changed source quote"):
            validate_classification_identity(extracted, classified)

    def test_confirmed_classification_requires_evidence_assessment(self) -> None:
        with self.assertRaises(ValidationError):
            ClassifiedRequirement(
                id="REQ-001",
                requirement="Browse products",
                status="confirmed",
                reason="Explicitly stated.",
                source_quote="browse products",
                evidence_support=None,
            )

    def test_unclear_with_quote_requires_evidence_assessment(self) -> None:
        with self.assertRaises(ValidationError):
            ClassifiedRequirement(
                id="REQ-001",
                requirement="Modern design",
                status="unclear",
                reason="Vague request.",
                source_quote="modern design",
                evidence_support=None,
            )


class TestExtractionIds(unittest.IsolatedAsyncioTestCase):
    async def test_extraction_assigns_deterministic_ids_in_order(self) -> None:
        extraction = ExtractionResult(requirements=[
            ExtractedRequirement(requirement="Browse products", source_quote="browse products"),
            ExtractedRequirement(requirement="Pay online", source_quote="pay online"),
        ])
        model = SimpleNamespace(ainvoke=AsyncMock(return_value=extraction))
        with patch("ai_engine.app.nodes.analysis.structured_model", return_value=model):
            result = await extract_requirements({"project_description": "Browse products and pay online."})

        self.assertEqual(
            [item["id"] for item in result["extracted_requirements"]],
            ["REQ-001", "REQ-002"],
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
