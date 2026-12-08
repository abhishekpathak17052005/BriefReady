"""Tests for the completeness service.

Mocks the BERT model, NLP pipeline, and classifier so the service can be
exercised without any real model artifacts.
"""

import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from ai_engine.app.bert_completeness.schemas.completeness_schema import (
    CompletenessAnalysisResult,
    GapStatus,
    PotentialGapSuggestion,
)


SAMPLE_REQUIREMENTS = [
    {
        "id": "REQ-001",
        "requirement": "Users can browse products and add them to a shopping cart.",
        "status": "confirmed",
    },
    {
        "id": "REQ-002",
        "requirement": "The system shall process payments using a payment gateway.",
        "status": "confirmed",
    },
]


class TestCompletenessServiceDisabled(unittest.IsolatedAsyncioTestCase):

    async def test_returns_empty_when_disabled(self):
        from ai_engine.app.bert_completeness.services.completeness_service import (
            analyze_requirement_completeness,
        )
        mock_settings = MagicMock()
        mock_settings.bert_completeness_enabled = False
        mock_settings.bert_model_name = "bert-base-cased"
        mock_settings.bert_filter_mode = "balanced"
        mock_settings.bert_inference_timeout = 30

        with patch(
            "ai_engine.app.bert_completeness.services.completeness_service._get_settings",
            return_value=mock_settings,
        ):
            result = await analyze_requirement_completeness("Build a shop", SAMPLE_REQUIREMENTS)

        self.assertIsInstance(result, CompletenessAnalysisResult)
        self.assertEqual(result.suggestions, [])
        self.assertFalse(result.classifier_available)
        self.assertTrue(any("disabled" in w.lower() for w in result.warnings))

    async def test_returns_empty_when_no_requirements(self):
        from ai_engine.app.bert_completeness.services.completeness_service import (
            analyze_requirement_completeness,
        )
        mock_settings = MagicMock()
        mock_settings.bert_completeness_enabled = True
        mock_settings.bert_model_name = "bert-base-cased"
        mock_settings.bert_filter_mode = "balanced"
        mock_settings.bert_inference_timeout = 30

        with patch(
            "ai_engine.app.bert_completeness.services.completeness_service._get_settings",
            return_value=mock_settings,
        ):
            result = await analyze_requirement_completeness("Build a shop", [])

        self.assertEqual(result.suggestions, [])


class TestCompletenessServiceIsolation(unittest.IsolatedAsyncioTestCase):
    """Service should return a warning, not raise, when NLP or BERT fails."""

    async def test_nlp_failure_returns_warning_not_exception(self):
        from ai_engine.app.bert_completeness.nlp.preprocessing import BertNlpError
        from ai_engine.app.bert_completeness.services.completeness_service import (
            analyze_requirement_completeness,
        )

        mock_settings = MagicMock()
        mock_settings.bert_completeness_enabled = True
        mock_settings.bert_model_name = "bert-base-cased"
        mock_settings.bert_filter_mode = "balanced"
        mock_settings.bert_inference_timeout = 30
        mock_settings.bert_max_masks_per_request = 200
        mock_settings.bert_top_k = 15
        mock_settings.bert_batch_size = 16
        mock_settings.bert_max_sequence_length = 512
        mock_settings.bert_model_cache_dir = ""
        mock_settings.bert_device = "cpu"
        mock_settings.bert_domain_corpus_path = ""
        mock_settings.bert_classifier_path = ""
        mock_settings.bert_glove_path = ""

        def _raise_nlp(*args, **kwargs):
            raise BertNlpError("No spaCy model available")

        with patch(
            "ai_engine.app.bert_completeness.services.completeness_service._get_settings",
            return_value=mock_settings,
        ), patch(
            "ai_engine.app.bert_completeness.nlp.preprocessing.annotate_requirements",
            side_effect=_raise_nlp,
        ):
            # Should not raise
            result = await analyze_requirement_completeness(
                "Build a shop", SAMPLE_REQUIREMENTS
            )

        self.assertIsInstance(result, CompletenessAnalysisResult)
        self.assertEqual(result.suggestions, [])
        self.assertTrue(len(result.warnings) > 0)

    async def test_bert_failure_returns_warning_not_exception(self):
        from ai_engine.app.bert_completeness.services.completeness_service import (
            analyze_requirement_completeness,
        )

        mock_settings = MagicMock()
        mock_settings.bert_completeness_enabled = True
        mock_settings.bert_model_name = "bert-base-cased"
        mock_settings.bert_filter_mode = "balanced"
        mock_settings.bert_inference_timeout = 30
        mock_settings.bert_max_masks_per_request = 200
        mock_settings.bert_top_k = 15
        mock_settings.bert_batch_size = 16
        mock_settings.bert_max_sequence_length = 512
        mock_settings.bert_model_cache_dir = ""
        mock_settings.bert_device = "cpu"
        mock_settings.bert_domain_corpus_path = ""
        mock_settings.bert_classifier_path = ""
        mock_settings.bert_glove_path = ""

        # Return some maskable tokens from NLP
        from ai_engine.app.bert_completeness.nlp.preprocessing import AnnotatedToken
        fake_token = AnnotatedToken(
            requirement_id="REQ-001", sentence_id="REQ-001:S000",
            sentence="Users can browse products.", sentence_index=0,
            token="products", token_index=3, pos="NOUN", dep="dobj",
            lemma="product", is_maskable=True,
        )

        with patch(
            "ai_engine.app.bert_completeness.services.completeness_service._get_settings",
            return_value=mock_settings,
        ), patch(
            "ai_engine.app.bert_completeness.nlp.preprocessing.annotate_requirements",
            return_value=[fake_token],
        ), patch(
            "ai_engine.app.bert_completeness.bert.predictor.predict_masked_tokens",
            side_effect=RuntimeError("BERT inference failed"),
        ):
            result = await analyze_requirement_completeness(
                "Build a shop", SAMPLE_REQUIREMENTS
            )

        self.assertIsInstance(result, CompletenessAnalysisResult)
        self.assertTrue(any("BERT inference" in w for w in result.warnings))


class TestCompletenessSchema(unittest.TestCase):

    def test_suggestion_discovery_source_is_bert_mlm(self):
        """Suggestions must always carry discovery_source='bert_mlm'."""
        s = PotentialGapSuggestion(
            id="GAP-001",
            term="refund",
            original_requirement_id="REQ-001",
            original_sentence="Users can purchase products.",
            masked_word="purchase",
            masked_pos="VERB",
            bert_probability=0.08,
            prediction_rank=4,
            filtering_mode="balanced",
        )
        self.assertEqual(s.discovery_source, "bert_mlm")

    def test_suggestion_default_status_is_proposed(self):
        s = PotentialGapSuggestion(
            id="GAP-001",
            term="refund",
            original_requirement_id="REQ-001",
            original_sentence="Users can purchase products.",
            masked_word="purchase",
            masked_pos="VERB",
            bert_probability=0.08,
            prediction_rank=4,
            filtering_mode="balanced",
        )
        self.assertEqual(s.status, GapStatus.proposed)

    def test_analysis_result_warnings_list(self):
        result = CompletenessAnalysisResult(
            suggestions=[],
            total_masks=5,
            total_predictions=50,
            predictions_after_basic_filtering=20,
            predictions_after_ml_filtering=20,
            model_name="bert-base-cased",
            classifier_available=False,
            filtering_mode="balanced",
            warnings=["Corpus unavailable."],
        )
        self.assertIn("Corpus unavailable.", result.warnings)
        self.assertFalse(result.classifier_available)

    def test_suggestion_cannot_set_discovery_source_to_original_request(self):
        """Pydantic must reject any attempt to set discovery_source to an invalid value."""
        with self.assertRaises(Exception):
            PotentialGapSuggestion(
                id="GAP-001",
                term="refund",
                original_requirement_id="REQ-001",
                original_sentence="s",
                masked_word="buy",
                masked_pos="VERB",
                bert_probability=0.1,
                prediction_rank=1,
                filtering_mode="balanced",
                discovery_source="original_request",   # must be rejected
            )


if __name__ == "__main__":
    unittest.main()
