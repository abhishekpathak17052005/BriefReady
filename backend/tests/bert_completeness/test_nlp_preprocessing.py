"""Tests for NLP preprocessing pipeline.

Uses a lightweight mock spaCy pipeline to avoid downloading any models.
"""

import unittest
from unittest.mock import MagicMock, patch

from ai_engine.app.bert_completeness.nlp.preprocessing import (
    BertNlpError,
    _is_maskable,
    annotate_requirements,
    get_maskable_tokens,
    reset_nlp_for_testing,
)


def _make_spacy_token(text, pos_, dep_, lemma_, is_stop=False, is_punct=False, is_space=False):
    tok = MagicMock()
    tok.text = text
    tok.pos_ = pos_
    tok.dep_ = dep_
    tok.lemma_ = lemma_
    tok.is_stop = is_stop
    tok.is_punct = is_punct
    tok.is_space = is_space
    tok.is_alpha = text.isalpha()
    return tok


def _make_spacy_sent(tokens):
    sent = MagicMock()
    sent.text = " ".join(t.text for t in tokens)
    sent.__iter__ = MagicMock(return_value=iter(tokens))
    return sent


def _make_spacy_doc(sentences):
    doc = MagicMock()
    doc.sents = sentences
    return doc


class TestNlpPreprocessing(unittest.TestCase):

    def setUp(self):
        reset_nlp_for_testing()

    def tearDown(self):
        reset_nlp_for_testing()

    def _build_mock_nlp(self, sentences_per_call):
        """Return a mock spaCy callable that returns pre-built sentences."""
        docs = iter(sentences_per_call)

        def mock_nlp(text):
            return next(docs)

        return mock_nlp

    def test_raises_clear_error_when_spacy_unavailable(self):
        with patch.dict("sys.modules", {"spacy": None}):
            reset_nlp_for_testing()
            with self.assertRaises((BertNlpError, ImportError)):
                annotate_requirements([{"id": "REQ-001", "requirement": "Build a system."}])

    def test_stopwords_are_not_maskable(self):
        tok = _make_spacy_token("the", "DET", "det", "the", is_stop=True)
        self.assertFalse(_is_maskable(tok))

    def test_punctuation_is_not_maskable(self):
        tok = _make_spacy_token(".", "PUNCT", "punct", ".", is_punct=True)
        self.assertFalse(_is_maskable(tok))

    def test_auxiliary_verb_is_not_maskable(self):
        tok = _make_spacy_token("shall", "VERB", "aux", "shall")
        tok.is_stop = False
        tok.is_punct = False
        tok.is_space = False
        tok.is_alpha = True
        self.assertFalse(_is_maskable(tok))

    def test_noun_is_maskable(self):
        tok = _make_spacy_token("inventory", "NOUN", "nsubj", "inventory")
        tok.is_stop = False
        tok.is_punct = False
        tok.is_space = False
        tok.is_alpha = True
        self.assertTrue(_is_maskable(tok))

    def test_main_verb_is_maskable(self):
        tok = _make_spacy_token("generate", "VERB", "ROOT", "generate")
        tok.is_stop = False
        tok.is_punct = False
        tok.is_space = False
        tok.is_alpha = True
        self.assertTrue(_is_maskable(tok))

    def test_single_char_token_not_maskable(self):
        tok = _make_spacy_token("a", "NOUN", "nsubj", "a")
        tok.is_stop = False
        tok.is_punct = False
        tok.is_space = False
        tok.is_alpha = True
        self.assertFalse(_is_maskable(tok))

    def test_purely_numeric_token_not_maskable(self):
        tok = _make_spacy_token("2024", "NUM", "nummod", "2024")
        tok.is_stop = False
        tok.is_punct = False
        tok.is_space = False
        tok.is_alpha = False
        self.assertFalse(_is_maskable(tok))

    def test_annotate_preserves_original_sentence(self):
        """The sentence text in each AnnotatedToken must equal the spaCy sent.text."""
        inventory_tok = _make_spacy_token("inventory", "NOUN", "nsubj", "inventory")
        inventory_tok.is_stop = False
        inventory_tok.is_punct = False
        inventory_tok.is_space = False
        inventory_tok.is_alpha = True

        sent = _make_spacy_sent([inventory_tok])
        sent.text = "Manage inventory levels."
        doc = _make_spacy_doc([sent])

        mock_nlp = MagicMock(return_value=doc)

        with patch("ai_engine.app.bert_completeness.nlp.preprocessing._nlp", mock_nlp):
            annotated = annotate_requirements([{"id": "REQ-001", "requirement": "Manage inventory levels."}])

        for tok in annotated:
            self.assertEqual(tok.sentence, "Manage inventory levels.")

    def test_get_maskable_tokens_filters_correctly(self):
        inventory_tok = _make_spacy_token("inventory", "NOUN", "nsubj", "inventory")
        inventory_tok.is_stop = False
        inventory_tok.is_punct = False
        inventory_tok.is_space = False
        inventory_tok.is_alpha = True

        the_tok = _make_spacy_token("the", "DET", "det", "the", is_stop=True)

        sent = _make_spacy_sent([the_tok, inventory_tok])
        doc = _make_spacy_doc([sent])
        mock_nlp = MagicMock(return_value=doc)

        with patch("ai_engine.app.bert_completeness.nlp.preprocessing._nlp", mock_nlp):
            annotated = annotate_requirements([{"id": "REQ-001", "requirement": "the inventory"}])

        maskable = get_maskable_tokens(annotated)
        self.assertEqual(len(maskable), 1)
        self.assertEqual(maskable[0].token, "inventory")

    def test_empty_requirement_text_produces_no_tokens(self):
        with patch("ai_engine.app.bert_completeness.nlp.preprocessing._nlp", MagicMock()):
            annotated = annotate_requirements([{"id": "REQ-001", "requirement": "   "}])
        self.assertEqual(annotated, [])

    def test_sentence_id_format(self):
        inventory_tok = _make_spacy_token("system", "NOUN", "nsubj", "system")
        inventory_tok.is_stop = False
        inventory_tok.is_punct = False
        inventory_tok.is_space = False
        inventory_tok.is_alpha = True

        sent = _make_spacy_sent([inventory_tok])
        doc = _make_spacy_doc([sent])
        mock_nlp = MagicMock(return_value=doc)

        with patch("ai_engine.app.bert_completeness.nlp.preprocessing._nlp", mock_nlp):
            annotated = annotate_requirements([{"id": "REQ-042", "requirement": "system"}])

        self.assertTrue(annotated[0].sentence_id.startswith("REQ-042:S"))


if __name__ == "__main__":
    unittest.main()
