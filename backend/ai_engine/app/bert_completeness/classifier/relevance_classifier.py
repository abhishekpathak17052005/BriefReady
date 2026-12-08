"""Supervised relevance classifier inference.

Applies the trained sklearn classifier to a list of feature vectors, returning
a relevance probability and binary prediction per input.

Filtering modes
---------------
strict   — higher probability threshold → fewer but more precise suggestions
balanced — threshold = 0.5 (default scikit-learn behaviour)
lenient  — lower threshold → more candidates, prioritises recall

The paper uses Random Forest as a strong choice for precision-oriented filtering
and SVM with under-sampling / cost-sensitive learning for recall-oriented use.

If no classifier artifact is available, this module raises
ClassifierUnavailableError.  The completeness service catches this and records
the absence in the response warnings, never pretending ML filtering ran.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from ai_engine.app.bert_completeness.features.feature_schema import FeatureVector

logger = logging.getLogger(__name__)

# Probability thresholds per filtering mode.
_THRESHOLDS: dict[str, float] = {
    "strict":   0.70,
    "balanced": 0.50,
    "lenient":  0.30,
}


class ClassifierUnavailableError(RuntimeError):
    """Raised when no trained classifier artifact is available."""


@dataclass(frozen=True)
class ClassifierResult:
    is_relevant: bool
    relevance_probability: float
    filtering_mode: str


def classify_features(
    feature_vectors: list[FeatureVector],
    *,
    filtering_mode: str = "balanced",
    artifact: dict[str, Any] | None = None,
) -> list[ClassifierResult]:
    """Run classifier inference on a list of feature vectors.

    Parameters
    ----------
    feature_vectors:
        Output from extract_features().  Order matches the predictions list.
    filtering_mode:
        Overrides the artifact's default mode.  One of strict/balanced/lenient.
    artifact:
        Classifier artifact dict from model_loader.load_classifier().
        If None, the cached artifact is used.

    Returns
    -------
    One ClassifierResult per input vector, in the same order.

    Raises
    ------
    ClassifierUnavailableError when no artifact is available.
    """
    if artifact is None:
        from ai_engine.app.bert_completeness.classifier.model_loader import get_classifier
        artifact = get_classifier()

    if artifact is None:
        raise ClassifierUnavailableError(
            "No trained BERT classifier artifact is available. "
            "Train one with: python scripts/bert_completeness/train_filter.py"
        )

    model = artifact["model"]
    threshold = _THRESHOLDS.get(filtering_mode, 0.50)

    # Build feature matrix.
    import numpy as np
    X = np.array([fv.to_list() for fv in feature_vectors], dtype=float)

    # predict_proba returns (n_samples, n_classes); column 1 = P(relevant).
    try:
        probas = model.predict_proba(X)[:, 1]
    except Exception as exc:
        raise RuntimeError(f"Classifier inference failed: {exc}") from exc

    results = []
    for prob in probas:
        results.append(
            ClassifierResult(
                is_relevant=bool(prob >= threshold),
                relevance_probability=float(prob),
                filtering_mode=filtering_mode,
            )
        )

    return results
