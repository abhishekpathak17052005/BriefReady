"""Tests for noun/verb masking.

Verifies:
- One token masked at a time.
- Exactly one [MASK] per output sentence.
- Original sentence is preserved.
- max_masks cap is respected.
- Tokens that cannot be reliably located are skipped.
"""

import unittest
from unittest.mock import MagicMock

from ai_engine.app.bert_completeness.masking.noun_verb_masker import (
    MASK_TOKEN,
    MaskedInput,
    _replace_first_occurrence,
    build_masked_inputs,
)
from ai_engine.app.bert_completeness.nlp.preprocessing import AnnotatedToken


def _make_token(token: str, pos: str, sentence: str, req_id: str = "REQ-001") -> AnnotatedToken:
    return AnnotatedToken(
        requirement_id=req_id,
        sentence_id=f"{req_id}:S000",
        sentence=sentence,
        sentence_index=0,
        token=token,
        token_index=0,
        pos=pos,
        dep="ROOT",
        lemma=token.lower(),
        is_maskable=True,
    )


class TestReplaceFirstOccurrence(unittest.TestCase):

    def test_replaces_whole_word(self):
        result = _replace_first_occurrence("Generate reports on inventory levels.", "reports")
        self.assertEqual(result, "Generate [MASK] on inventory levels.")

    def test_does_not_replace_subword(self):
        # 'report' should not match inside 'reports'
        result = _replace_first_occurrence("Generate reports on report levels.", "report")
        self.assertEqual(result, "Generate reports on [MASK] levels.")

    def test_first_occurrence_replaced(self):
        result = _replace_first_occurrence("order order order", "order")
        self.assertEqual(result.count(MASK_TOKEN), 1)
        self.assertIn(MASK_TOKEN, result)

    def test_returns_none_when_not_found(self):
        result = _replace_first_occurrence("No matching token here.", "inventory")
        self.assertIsNone(result)

    def test_preserves_surrounding_context(self):
        sentence = "The system shall generate reports on inventory levels."
        result = _replace_first_occurrence(sentence, "inventory")
        self.assertIn("[MASK]", result)
        self.assertIn("levels", result)
        self.assertIn("reports", result)


class TestBuildMaskedInputs(unittest.TestCase):

    def test_one_masked_input_per_token(self):
        sentence = "Users can browse products and place orders."
        tokens = [
            _make_token("browse", "VERB", sentence),
            _make_token("products", "NOUN", sentence),
            _make_token("orders", "NOUN", sentence),
        ]
        result = build_masked_inputs(tokens)
        self.assertEqual(len(result), 3)

    def test_each_masked_sentence_has_exactly_one_mask(self):
        sentence = "The system shall generate reports on inventory levels."
        tokens = [
            _make_token("generate", "VERB", sentence),
            _make_token("reports", "NOUN", sentence),
            _make_token("inventory", "NOUN", sentence),
        ]
        result = build_masked_inputs(tokens)
        for item in result:
            self.assertEqual(item.masked_sentence.count(MASK_TOKEN), 1)

    def test_original_sentence_preserved(self):
        sentence = "Users can browse products."
        tokens = [_make_token("browse", "VERB", sentence)]
        result = build_masked_inputs(tokens)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0].original_sentence, sentence)

    def test_masked_word_recorded(self):
        sentence = "The system manages inventory."
        tokens = [_make_token("inventory", "NOUN", sentence)]
        result = build_masked_inputs(tokens)
        self.assertEqual(result[0].masked_word, "inventory")
        self.assertEqual(result[0].masked_pos, "NOUN")

    def test_max_masks_cap_respected(self):
        sentence = "The system manages inventory and products and orders."
        tokens = [
            _make_token("system", "NOUN", sentence),
            _make_token("manages", "VERB", sentence),
            _make_token("inventory", "NOUN", sentence),
            _make_token("products", "NOUN", sentence),
            _make_token("orders", "NOUN", sentence),
        ]
        result = build_masked_inputs(tokens, max_masks=3)
        self.assertEqual(len(result), 3)

    def test_provenance_preserved(self):
        sentence = "REQ-005 task."
        tokens = [_make_token("task", "NOUN", sentence, req_id="REQ-005")]
        result = build_masked_inputs(tokens)
        self.assertEqual(result[0].requirement_id, "REQ-005")


if __name__ == "__main__":
    unittest.main()
