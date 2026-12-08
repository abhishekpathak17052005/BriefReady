"""Tests for the relevance classifier loader and inference."""

import unittest
from unittest.mock import MagicMock, patch

from ai_engine.app.bert_completeness.classifier.model_loader import (
    ClassifierCompatibilityError,
    classifier_available,
    load_classifier,
    reset_for_testing,
)
from ai_engine.app.bert_completeness.classifier.relevance_classifier import (
    ClassifierUnavailableError,
    classify_features,
)
from ai_engine.app.bert_completeness.features.feature_schema import (
    FEATURE_SCHEMA_VERSION,
    FeatureVector,
    MISSING_VALUE,
)


def _zero_feature_vector() -> FeatureVector:
    return FeatureVector(
        f1_masked_pos=1.0, f2_predicted_pos=1.0, f3_pos_match=1.0,
        f4_masked_length=9.0, f5_predicted_length=9.0, f6_length_ratio=1.0,
        f7_bert_probability=0.1, f8_levenshtein=0.0, f9_glove_cosine=0.8,
        f10_prediction_freq_bucket=0.0, f11_corpus_freq_bucket=0.0,
        f12_avg_tfidf_rank=0.1, f13_max_tfidf_rank=0.1,
    )


class TestClassifierLoader(unittest.TestCase):

    def setUp(self):
        reset_for_testing()

    def tearDown(self):
        reset_for_testing()

    def test_returns_none_when_no_artifact_exists(self):
        with patch("ai_engine.app.bert_completeness.classifier.model_loader._default_classifier_path",
                   return_value=None):
            result = load_classifier()
        self.assertIsNone(result)

    def test_classifier_available_false_when_not_loaded(self):
        self.assertFalse(classifier_available())

    def test_raises_on_schema_version_mismatch(self):
        import os
        import tempfile

        import joblib
        import numpy as np
        from sklearn.dummy import DummyClassifier

        # Use a real (picklable) sklearn estimator.
        dummy = DummyClassifier(strategy="most_frequent")
        dummy.fit(np.zeros((4, 2)), [0, 0, 1, 1])
        artifact = {
            "model": dummy,
            "model_type": "RandomForest",
            "feature_schema": "0.0.0",   # wrong version
            "filtering_mode": "balanced",
            "version": "test",
        }
        with tempfile.NamedTemporaryFile(suffix=".joblib", delete=False) as f:
            joblib.dump(artifact, f.name)
            path = f.name

        try:
            with self.assertRaises(ClassifierCompatibilityError):
                load_classifier(path)
        finally:
            os.unlink(path)

    def test_loads_valid_artifact(self):
        import os
        import tempfile

        import joblib
        import numpy as np
        from sklearn.dummy import DummyClassifier

        dummy = DummyClassifier(strategy="most_frequent")
        dummy.fit(np.zeros((4, 13)), [0, 0, 1, 1])
        artifact = {
            "model": dummy,
            "model_type": "RandomForest",
            "feature_schema": FEATURE_SCHEMA_VERSION,
            "filtering_mode": "balanced",
            "version": "test-v1",
        }
        with tempfile.NamedTemporaryFile(suffix=".joblib", delete=False) as f:
            joblib.dump(artifact, f.name)
            path = f.name

        try:
            loaded = load_classifier(path)
            self.assertIsNotNone(loaded)
            self.assertTrue(classifier_available())
            self.assertEqual(loaded["model_type"], "RandomForest")
        finally:
            os.unlink(path)
            reset_for_testing()


class TestClassifierInference(unittest.TestCase):

    def test_raises_when_no_artifact(self):
        reset_for_testing()
        with patch("ai_engine.app.bert_completeness.classifier.model_loader.get_classifier",
                   return_value=None):
            with self.assertRaises(ClassifierUnavailableError):
                classify_features([_zero_feature_vector()])

    def test_classify_returns_one_result_per_input(self):
        import numpy as np

        fake_model = MagicMock()
        fake_model.predict_proba = MagicMock(return_value=np.array([[0.2, 0.8], [0.6, 0.4]]))
        fake_artifact = {
            "model": fake_model,
            "model_type": "RandomForest",
            "feature_schema": FEATURE_SCHEMA_VERSION,
            "filtering_mode": "balanced",
            "version": "test",
        }
        fvs = [_zero_feature_vector(), _zero_feature_vector()]
        results = classify_features(fvs, artifact=fake_artifact, filtering_mode="balanced")
        self.assertEqual(len(results), 2)

    def test_strict_mode_uses_higher_threshold(self):
        import numpy as np

        fake_model = MagicMock()
        # Probability 0.6 — above balanced (0.5) but below strict (0.7)
        fake_model.predict_proba = MagicMock(return_value=np.array([[0.4, 0.6]]))
        fake_artifact = {
            "model": fake_model,
            "model_type": "RandomForest",
            "feature_schema": FEATURE_SCHEMA_VERSION,
            "filtering_mode": "balanced",
            "version": "test",
        }
        balanced_results = classify_features([_zero_feature_vector()],
                                             artifact=fake_artifact, filtering_mode="balanced")
        strict_results = classify_features([_zero_feature_vector()],
                                           artifact=fake_artifact, filtering_mode="strict")
        self.assertTrue(balanced_results[0].is_relevant)
        self.assertFalse(strict_results[0].is_relevant)

    def test_relevance_probability_matches_model_output(self):
        import numpy as np

        fake_model = MagicMock()
        fake_model.predict_proba = MagicMock(return_value=np.array([[0.25, 0.75]]))
        fake_artifact = {
            "model": fake_model,
            "model_type": "RandomForest",
            "feature_schema": FEATURE_SCHEMA_VERSION,
            "filtering_mode": "balanced",
            "version": "test",
        }
        results = classify_features([_zero_feature_vector()],
                                    artifact=fake_artifact, filtering_mode="balanced")
        self.assertAlmostEqual(results[0].relevance_probability, 0.75, places=4)


if __name__ == "__main__":
    unittest.main()
