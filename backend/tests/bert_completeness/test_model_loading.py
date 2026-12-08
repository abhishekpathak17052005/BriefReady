"""Tests for BERT model loading and configuration.

All tests use mocked checkpoints — no real model download is required.
"""

import unittest
from unittest.mock import MagicMock, patch

from ai_engine.app.bert_completeness.bert.model import (
    BertLoadError,
    is_loaded,
    reset_for_testing,
)


class TestModelLoading(unittest.TestCase):

    def setUp(self):
        reset_for_testing()

    def tearDown(self):
        reset_for_testing()

    def test_is_loaded_returns_false_before_load(self):
        self.assertFalse(is_loaded())

    def test_get_bert_raises_on_missing_transformers(self):
        from ai_engine.app.bert_completeness.bert.model import get_bert
        with patch.dict("sys.modules", {"transformers": None}):
            reset_for_testing()
            with self.assertRaises((BertLoadError, ImportError)):
                get_bert(model_name="bert-base-cased")

    def test_get_bert_raises_clear_error_on_bad_checkpoint(self):
        from ai_engine.app.bert_completeness.bert.model import get_bert
        import ai_engine.app.bert_completeness.bert.model as model_mod

        # Set up a fake AutoTokenizer that fails on from_pretrained.
        fake_tok_cls = MagicMock()
        fake_tok_cls.from_pretrained.side_effect = OSError("checkpoint not found")
        fake_model_cls = MagicMock()

        reset_for_testing()
        # Inject the mock classes directly at module level (bypassing _ensure_imports).
        model_mod.AutoTokenizer = fake_tok_cls
        model_mod.AutoModelForMaskedLM = fake_model_cls

        try:
            with self.assertRaises(BertLoadError):
                get_bert(model_name="bert-base-cased")
        finally:
            reset_for_testing()

    def test_get_bert_uses_singleton(self):
        """get_bert should not load the model a second time."""
        from ai_engine.app.bert_completeness import bert as bert_pkg
        from ai_engine.app.bert_completeness.bert import model as model_mod

        fake_model = MagicMock()
        fake_model.eval = MagicMock(return_value=fake_model)
        fake_model.to = MagicMock(return_value=fake_model)
        fake_tokenizer = MagicMock()

        import torch
        fake_device = torch.device("cpu")

        import ai_engine.app.bert_completeness.bert.model as m
        m._model = fake_model
        m._tokenizer = fake_tokenizer
        m._device = fake_device

        # Second call should not hit any loading code.
        result = m.get_bert()
        self.assertIs(result[0], fake_model)
        self.assertIs(result[1], fake_tokenizer)
        reset_for_testing()

    def test_model_name_must_be_bert_base_cased(self):
        """Using a non-cased model should warn but not crash the settings load."""
        import warnings
        from ai_engine.app.bert_completeness.config import BertCompletenessSettings
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            settings = BertCompletenessSettings(bert_model_name="bert-base-uncased")
            self.assertEqual(settings.bert_model_name, "bert-base-uncased")
            self.assertTrue(any("bert-base-cased" in str(warning.message) for warning in w))

    def test_device_auto_resolves(self):
        from ai_engine.app.bert_completeness.bert.model import _resolve_device
        import torch
        device = _resolve_device("auto")
        # Should not raise and should return a valid device.
        self.assertIsInstance(device, torch.device)

    def test_cached_load_error_raised_on_retry(self):
        import ai_engine.app.bert_completeness.bert.model as m
        m._load_error = "Simulated load failure"
        with self.assertRaises(BertLoadError):
            m.get_bert()
        m._load_error = None


if __name__ == "__main__":
    unittest.main()
