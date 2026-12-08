"""Tests for BERT prediction generation.

Uses mocked BERT model and tokenizer to test prediction logic without
downloading any checkpoint.
"""

import unittest
from unittest.mock import MagicMock, patch

from ai_engine.app.bert_completeness.bert.predictor import (
    MaskedInput,
    _is_valid_prediction,
    predict_masked_tokens,
)


def _make_masked_input(masked_word="inventory", pos="NOUN", req_id="REQ-001"):
    return MaskedInput(
        requirement_id=req_id,
        sentence_id=f"{req_id}:S000",
        original_sentence=f"The system tracks {masked_word} levels.",
        masked_sentence=f"The system tracks [MASK] levels.",
        masked_word=masked_word,
        masked_pos=pos,
        masked_lemma=masked_word.lower(),
    )


class TestIsValidPrediction(unittest.TestCase):

    def test_wordpiece_fragment_rejected(self):
        self.assertFalse(_is_valid_prediction("##ing"))

    def test_special_tokens_rejected(self):
        for tok in ["[CLS]", "[SEP]", "[PAD]", "[UNK]", "[MASK]"]:
            self.assertFalse(_is_valid_prediction(tok), f"Should reject {tok}")

    def test_purely_numeric_rejected(self):
        self.assertFalse(_is_valid_prediction("2024"))

    def test_empty_rejected(self):
        self.assertFalse(_is_valid_prediction(""))
        self.assertFalse(_is_valid_prediction("  "))

    def test_valid_word_accepted(self):
        self.assertTrue(_is_valid_prediction("inventory"))
        self.assertTrue(_is_valid_prediction("management"))
        self.assertTrue(_is_valid_prediction("OAuth2"))

    def test_bare_punctuation_rejected(self):
        self.assertFalse(_is_valid_prediction("..."))
        self.assertFalse(_is_valid_prediction("--"))


class TestPredictMaskedTokens(unittest.TestCase):

    def _build_mock_bert(self, vocab_tokens):
        """Build minimal mock BERT model, tokenizer, and device."""
        import torch

        mock_tokenizer = MagicMock()
        mock_tokenizer.mask_token_id = 103
        mock_tokenizer.pad_token_id = 0

        def tokenize(text, **kwargs):
            # Return a tensor with one [MASK] token at position 1.
            ids = torch.tensor([[101, 103, 102]])   # [CLS] [MASK] [SEP]
            return {"input_ids": ids, "attention_mask": torch.ones_like(ids)}

        mock_tokenizer.side_effect = tokenize
        mock_tokenizer.__call__ = tokenize

        vocab_size = len(vocab_tokens)
        # logits: (1, 3, vocab_size) — high prob for token at index 2
        logits = torch.zeros(1, 3, vocab_size)
        for i in range(vocab_size):
            logits[0, 1, i] = float(vocab_size - i)  # descending prob

        output = MagicMock()
        output.logits = logits

        mock_model = MagicMock()
        mock_model.return_value = output

        def convert_id(idx):
            return vocab_tokens[idx] if idx < len(vocab_tokens) else "[UNK]"

        mock_tokenizer.convert_ids_to_tokens = convert_id

        device = torch.device("cpu")
        return mock_model, mock_tokenizer, device

    def test_returns_top_k_valid_predictions(self):
        vocab = ["[PAD]", "[CLS]", "storage", "warehouse", "##ing", "[MASK]",
                 "tracking", "management", "control", "data",
                 "records", "log", "registry", "database", "index",
                 "stock", "ledger", "cache", "archive", "system"]
        mock_model, mock_tokenizer, device = self._build_mock_bert(vocab)

        with patch("ai_engine.app.bert_completeness.bert.model.get_bert",
                   return_value=(mock_model, mock_tokenizer, device)):
            inputs = [_make_masked_input()]
            predictions = predict_masked_tokens(inputs, top_k=5)

        # Should produce up to 5 valid predictions (excluding fragments and special tokens).
        valid = [p for p in predictions if not p.prediction.startswith("##")]
        self.assertGreater(len(valid), 0)
        self.assertLessEqual(len(valid), 5)

    def test_wordpiece_fragments_excluded(self):
        vocab = ["[PAD]", "[CLS]", "##ing", "##ed", "##tion", "storage",
                 "warehouse", "tracking", "management", "control",
                 "data", "records", "log", "registry", "database",
                 "index", "stock", "ledger", "cache", "archive"]
        mock_model, mock_tokenizer, device = self._build_mock_bert(vocab)

        with patch("ai_engine.app.bert_completeness.bert.model.get_bert",
                   return_value=(mock_model, mock_tokenizer, device)):
            predictions = predict_masked_tokens([_make_masked_input()], top_k=15)

        for pred in predictions:
            self.assertFalse(pred.prediction.startswith("##"),
                             f"Fragment {pred.prediction!r} should not appear")

    def test_prediction_rank_starts_at_one(self):
        vocab = ["[PAD]", "[CLS]", "storage", "warehouse", "tracking",
                 "management", "control", "data", "records", "log",
                 "registry", "database", "index", "stock", "ledger",
                 "cache", "archive", "system", "module", "component"]
        mock_model, mock_tokenizer, device = self._build_mock_bert(vocab)

        with patch("ai_engine.app.bert_completeness.bert.model.get_bert",
                   return_value=(mock_model, mock_tokenizer, device)):
            predictions = predict_masked_tokens([_make_masked_input()], top_k=3)

        if predictions:
            ranks = [p.prediction_rank for p in predictions]
            self.assertEqual(min(ranks), 1)

    def test_provenance_preserved_in_predictions(self):
        vocab = ["[PAD]", "[CLS]", "storage", "warehouse", "tracking",
                 "management", "control", "data", "records", "log",
                 "registry", "database", "index", "stock", "ledger",
                 "cache", "archive", "system", "module", "component"]
        mock_model, mock_tokenizer, device = self._build_mock_bert(vocab)

        with patch("ai_engine.app.bert_completeness.bert.model.get_bert",
                   return_value=(mock_model, mock_tokenizer, device)):
            inputs = [_make_masked_input(req_id="REQ-099")]
            predictions = predict_masked_tokens(inputs, top_k=2)

        for pred in predictions:
            self.assertEqual(pred.requirement_id, "REQ-099")
            self.assertEqual(pred.masked_word, "inventory")
            self.assertEqual(pred.masked_pos, "NOUN")
            self.assertIsInstance(pred.prediction_probability, float)

    def test_empty_input_returns_empty_list(self):
        predictions = predict_masked_tokens([])
        self.assertEqual(predictions, [])


if __name__ == "__main__":
    unittest.main()
