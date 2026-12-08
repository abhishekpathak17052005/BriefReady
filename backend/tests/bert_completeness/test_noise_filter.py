"""Tests for the basic noise filtering stage."""

import unittest

from ai_engine.app.bert_completeness.bert.predictor import BertPrediction
from ai_engine.app.bert_completeness.filtering.noise_filter import (
    _TOP_250_COMMON_WORDS,
    _VAGUE_RE_VOCABULARY,
    _build_existing_set,
    apply_basic_filters,
)


def _pred(term: str, req_id: str = "REQ-001", masked_word: str = "feature") -> BertPrediction:
    return BertPrediction(
        requirement_id=req_id,
        sentence_id=f"{req_id}:S000",
        sentence="The system shall provide feature functionality.",
        masked_word=masked_word,
        masked_pos="NOUN",
        masked_lemma=masked_word.lower(),
        prediction=term,
        prediction_probability=0.1,
        prediction_rank=1,
    )


REQUIREMENTS = [
    {"id": "REQ-001", "requirement": "The system shall manage inventory levels."},
    {"id": "REQ-002", "requirement": "Users can place orders and track shipments."},
]


class TestNoiseFilter(unittest.TestCase):

    def test_removes_wordpiece_fragments(self):
        predictions = [_pred("##ing"), _pred("##tion")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_removes_special_tokens(self):
        predictions = [_pred("[CLS]"), _pred("[SEP]"), _pred("[PAD]")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_removes_purely_numeric(self):
        predictions = [_pred("123"), _pred("2024")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_removes_existing_vocabulary(self):
        # "inventory" is already in the requirements text.
        predictions = [_pred("inventory")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_removes_common_english_words(self):
        # Pick something that is in the top-250 list.
        common_word = next(iter(_TOP_250_COMMON_WORDS))
        predictions = [_pred(common_word)]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_removes_vague_re_vocabulary(self):
        vague_word = next(iter(_VAGUE_RE_VOCABULARY))
        predictions = [_pred(vague_word)]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(result, [])

    def test_keeps_novel_domain_term(self):
        predictions = [_pred("refund"), _pred("coupon")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        kept_terms = {p.prediction for p in result}
        self.assertIn("refund", kept_terms)
        self.assertIn("coupon", kept_terms)

    def test_deduplicates_within_same_masked_word(self):
        predictions = [_pred("refund"), _pred("refund")]
        result = apply_basic_filters(predictions, REQUIREMENTS)
        self.assertEqual(len(result), 1)

    def test_dedup_key_uses_requirement_and_masked_word(self):
        # Same term but different requirements and masked words → kept separately.
        p1 = BertPrediction(
            requirement_id="REQ-001", sentence_id="REQ-001:S000",
            sentence="s", masked_word="feature", masked_pos="NOUN", masked_lemma="feature",
            prediction="coupon", prediction_probability=0.1, prediction_rank=1,
        )
        p2 = BertPrediction(
            requirement_id="REQ-002", sentence_id="REQ-002:S000",
            sentence="s", masked_word="orders", masked_pos="NOUN", masked_lemma="order",
            prediction="coupon", prediction_probability=0.1, prediction_rank=1,
        )
        result = apply_basic_filters([p1, p2], REQUIREMENTS)
        self.assertEqual(len(result), 2)

    def test_build_existing_set_lowercases_all_words(self):
        reqs = [{"id": "R", "requirement": "The System Manages INVENTORY levels."}]
        existing = _build_existing_set(reqs)
        self.assertIn("inventory", existing)
        self.assertIn("manages", existing)
        self.assertIn("system", existing)

    def test_empty_predictions_returns_empty(self):
        self.assertEqual(apply_basic_filters([], REQUIREMENTS), [])


if __name__ == "__main__":
    unittest.main()
