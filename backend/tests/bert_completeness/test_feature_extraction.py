"""Tests for all 13 research features.

Verifies exact feature definitions from Table 1 of Luitel et al. (2023).
GloVe cosine and spaCy POS tagging are mocked to avoid file dependencies.
"""

import unittest
from unittest.mock import MagicMock, patch

from ai_engine.app.bert_completeness.bert.predictor import BertPrediction
from ai_engine.app.bert_completeness.features.feature_extractor import (
    _assign_buckets,
    extract_features,
    levenshtein,
)
from ai_engine.app.bert_completeness.features.feature_schema import (
    FEATURE_NAMES,
    MISSING_VALUE,
    encode_pos,
)


def _pred(masked_word: str, masked_pos: str, prediction: str, prob: float = 0.1,
          rank: int = 1, req_id: str = "REQ-001") -> BertPrediction:
    return BertPrediction(
        requirement_id=req_id,
        sentence_id=f"{req_id}:S000",
        sentence="The system manages things.",
        masked_word=masked_word,
        masked_pos=masked_pos,
        masked_lemma=masked_word.lower(),
        prediction=prediction,
        prediction_probability=prob,
        prediction_rank=rank,
    )


class TestLevenshtein(unittest.TestCase):
    def test_identical_strings(self):
        self.assertEqual(levenshtein("test", "test"), 0)

    def test_one_insertion(self):
        self.assertEqual(levenshtein("cat", "cats"), 1)

    def test_one_substitution(self):
        self.assertEqual(levenshtein("cat", "bat"), 1)

    def test_completely_different(self):
        self.assertEqual(levenshtein("abc", "xyz"), 3)


class TestAssignBuckets(unittest.TestCase):
    def test_most_frequent_gets_bucket_zero(self):
        counts = {"a": 100, "b": 50, "c": 10}
        buckets = _assign_buckets(counts)
        self.assertEqual(buckets["a"], 0)

    def test_least_frequent_gets_high_bucket(self):
        counts = {"a": 100, "b": 1}
        buckets = _assign_buckets(counts)
        self.assertLess(buckets["a"], buckets["b"])

    def test_empty_input(self):
        self.assertEqual(_assign_buckets({}), {})


class TestEncodePOS(unittest.TestCase):
    def test_noun(self):
        self.assertEqual(encode_pos("NOUN"), 1)

    def test_verb(self):
        self.assertEqual(encode_pos("VERB"), 2)

    def test_unknown(self):
        self.assertEqual(encode_pos("SOMETHING_UNKNOWN"), 0)


class TestExtractFeatures(unittest.TestCase):

    def _make_mock_nlp(self, pos_for_prediction: str):
        """Return a mock spaCy pipeline that assigns a fixed POS to any word."""
        tok = MagicMock()
        tok.pos_ = pos_for_prediction
        doc = MagicMock()
        doc.__getitem__ = MagicMock(return_value=tok)
        doc.__len__ = MagicMock(return_value=1)
        nlp = MagicMock(return_value=doc)
        return nlp

    def test_feature_vector_has_13_values(self):
        pred = _pred("inventory", "NOUN", "warehouse", prob=0.08, rank=3)
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=0.75):
            vectors = extract_features([pred], nlp_pipeline=self._make_mock_nlp("NOUN"))
        self.assertEqual(len(vectors), 1)
        self.assertEqual(len(vectors[0].to_list()), 13)
        self.assertEqual(len(FEATURE_NAMES), 13)

    def test_f1_encodes_masked_pos(self):
        pred = _pred("inventory", "NOUN", "warehouse")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertEqual(vectors[0].f1_masked_pos, float(encode_pos("NOUN")))

    def test_f3_pos_match_true_when_same(self):
        pred = _pred("generate", "VERB", "process")
        nlp = self._make_mock_nlp("VERB")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred], nlp_pipeline=nlp)
        self.assertEqual(vectors[0].f3_pos_match, 1.0)

    def test_f4_f5_character_lengths(self):
        pred = _pred("log", "NOUN", "journal")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertEqual(vectors[0].f4_masked_length, 3.0)
        self.assertEqual(vectors[0].f5_predicted_length, 7.0)

    def test_f6_length_ratio(self):
        pred = _pred("log", "NOUN", "journal")  # shorter=3, longer=7
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertAlmostEqual(vectors[0].f6_length_ratio, 3 / 7)

    def test_f7_bert_probability(self):
        pred = _pred("inventory", "NOUN", "warehouse", prob=0.0712)
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertAlmostEqual(vectors[0].f7_bert_probability, 0.0712, places=4)

    def test_f8_levenshtein_distance(self):
        pred = _pred("shipping", "NOUN", "shipment")  # distance = 3
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertEqual(vectors[0].f8_levenshtein, float(levenshtein("shipping", "shipment")))

    def test_f9_glove_cosine_used_not_bert_embeddings(self):
        """F9 must use GloVe cosine, not some other embedding approach."""
        pred = _pred("inventory", "NOUN", "stock")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=0.88) as mock_glove:
            vectors = extract_features([pred])
        mock_glove.assert_called_once()
        self.assertAlmostEqual(vectors[0].f9_glove_cosine, 0.88)

    def test_f9_missing_value_when_glove_unavailable(self):
        pred = _pred("inventory", "NOUN", "stock")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertEqual(vectors[0].f9_glove_cosine, MISSING_VALUE)

    def test_f10_bucket_assigned(self):
        # With a single prediction, it should be in bucket 0 (most frequent).
        pred = _pred("inventory", "NOUN", "warehouse")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred])
        self.assertIn(vectors[0].f10_prediction_freq_bucket, range(10))

    def test_f11_f12_f13_missing_when_no_corpus(self):
        pred = _pred("inventory", "NOUN", "warehouse")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred], corpus_stats=None)
        self.assertEqual(vectors[0].f11_corpus_freq_bucket, MISSING_VALUE)
        self.assertEqual(vectors[0].f12_avg_tfidf_rank, MISSING_VALUE)
        self.assertEqual(vectors[0].f13_max_tfidf_rank, MISSING_VALUE)

    def test_f12_f13_populated_when_corpus_available(self):
        from ai_engine.app.bert_completeness.corpus.corpus_statistics import compute_corpus_stats
        docs = ["warehouse storage inventory management",
                "warehouse shipping delivery tracking",
                "storage facility inventory control"]
        stats = compute_corpus_stats(docs, corpus_id="test_f12_f13")

        pred = _pred("inventory", "NOUN", "warehouse")
        with patch("ai_engine.app.bert_completeness.features.feature_extractor.glove_cosine",
                   return_value=MISSING_VALUE):
            vectors = extract_features([pred], corpus_stats=stats)
        # warehouse appears in corpus so rank should not be MISSING_VALUE
        self.assertNotEqual(vectors[0].f12_avg_tfidf_rank, MISSING_VALUE)

    def test_feature_names_stable_ordering(self):
        self.assertEqual(FEATURE_NAMES[0], "f1_masked_pos")
        self.assertEqual(FEATURE_NAMES[12], "f13_max_tfidf_rank")
        self.assertEqual(len(FEATURE_NAMES), 13)


if __name__ == "__main__":
    unittest.main()
