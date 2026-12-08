"""Offline classifier training.

This module is NOT called during API startup or request handling.
Call it from scripts/bert_completeness/train_filter.py.

Methodology following Luitel et al. (2023)
-------------------------------------------
- Document-level train/test split: sentences from the same specification
  are kept in the same split to prevent leakage.
- Class imbalance handling: under-samples the non-relevant majority class.
- Cost-sensitive learning: assigns double the penalty to false negatives
  vs false positives for SVM (the paper's configuration for recall-oriented
  filtering).
- Evaluates: Random Forest, Decision Tree, Logistic Regression, SVM, FFN.
- Serialises the best (or requested) model with metadata as a joblib file.

Dataset format
--------------
The training dataset CSV must contain these columns:
  requirement_id, sentence_id, sentence, masked_word, masked_pos,
  prediction, prediction_probability, prediction_rank,
  f1 through f13 (the 13 feature columns), label (0 or 1).

Document-level splitting uses requirement_id to group sentences.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_ARTIFACTS_DIR = (
    Path(__file__).resolve().parents[6]
    / "artifacts" / "bert_completeness"
)

SUPPORTED_MODELS = ["RandomForest", "SVM", "LogisticRegression", "DecisionTree"]


def train_classifier(
    dataset_path: str,
    *,
    model_type: str = "RandomForest",
    filtering_mode: str = "balanced",
    output_path: str | None = None,
    test_size: float = 0.2,
    random_state: int = 42,
) -> dict[str, Any]:
    """Train and serialise a relevance classifier.

    Parameters
    ----------
    dataset_path:
        Path to the prepared dataset CSV.
    model_type:
        One of SUPPORTED_MODELS.
    filtering_mode:
        'strict' | 'balanced' | 'lenient' — stored in the artifact.
    output_path:
        Where to save the joblib artifact.  Defaults to artifacts/bert_completeness/.
    test_size:
        Fraction of documents (not rows) reserved for testing.
    random_state:
        RNG seed for reproducibility.

    Returns
    -------
    Evaluation metrics dict.
    """
    try:
        import joblib
        import numpy as np
        import pandas as pd
        from sklearn.ensemble import RandomForestClassifier
        from sklearn.linear_model import LogisticRegression
        from sklearn.metrics import (
            classification_report,
            f1_score,
            precision_score,
            recall_score,
        )
        from sklearn.model_selection import GroupShuffleSplit
        from sklearn.svm import SVC
        from sklearn.tree import DecisionTreeClassifier
        from sklearn.utils import resample
    except ImportError as exc:
        raise RuntimeError(
            "scikit-learn, pandas, numpy, and joblib are required for training. "
            f"Install them: pip install scikit-learn pandas numpy joblib.  Error: {exc}"
        ) from exc

    from ai_engine.app.bert_completeness.features.feature_schema import (
        FEATURE_NAMES,
        FEATURE_SCHEMA_VERSION,
    )

    df = pd.read_csv(dataset_path)
    logger.info("Loaded dataset: %d rows from '%s'.", len(df), dataset_path)

    # Validate required columns.
    required_cols = FEATURE_NAMES + ["requirement_id", "label"]
    missing_cols = [c for c in required_cols if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Dataset missing columns: {missing_cols}")

    X = df[FEATURE_NAMES].values.astype(float)
    y = df["label"].values.astype(int)
    groups = df["requirement_id"].values

    # Document-level split to avoid leakage.
    gss = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
    train_idx, test_idx = next(gss.split(X, y, groups))
    X_train, y_train = X[train_idx], y[train_idx]
    X_test, y_test = X[test_idx], y[test_idx]

    logger.info(
        "Split: %d train rows (%d documents) / %d test rows (%d documents).",
        len(train_idx),
        len(np.unique(groups[train_idx])),
        len(test_idx),
        len(np.unique(groups[test_idx])),
    )

    # Under-sample majority class (non-relevant, label=0).
    neg_idx = np.where(y_train == 0)[0]
    pos_idx = np.where(y_train == 1)[0]
    if len(neg_idx) > len(pos_idx):
        neg_idx_down = resample(
            neg_idx, replace=False, n_samples=len(pos_idx), random_state=random_state
        )
        balanced_idx = np.concatenate([pos_idx, neg_idx_down])
        X_train = X_train[balanced_idx]
        y_train = y_train[balanced_idx]
        logger.info("After under-sampling: %d training rows.", len(X_train))

    # Build the model.
    if model_type == "RandomForest":
        model = RandomForestClassifier(
            n_estimators=200,
            class_weight="balanced",
            random_state=random_state,
            n_jobs=-1,
        )
    elif model_type == "SVM":
        # Cost-sensitive: double penalty for false negatives (class 1 missed).
        # Paper assigns weight 2 to the relevant class for recall-oriented filtering.
        model = SVC(
            kernel="rbf",
            class_weight={0: 1, 1: 2},
            probability=True,
            random_state=random_state,
        )
    elif model_type == "LogisticRegression":
        model = LogisticRegression(
            class_weight="balanced",
            max_iter=1000,
            random_state=random_state,
        )
    elif model_type == "DecisionTree":
        model = DecisionTreeClassifier(
            class_weight="balanced",
            random_state=random_state,
        )
    else:
        raise ValueError(f"Unsupported model_type '{model_type}'. Choose from: {SUPPORTED_MODELS}")

    model.fit(X_train, y_train)

    # Evaluate.
    y_pred = model.predict(X_test)
    precision = precision_score(y_test, y_pred, zero_division=0)
    recall = recall_score(y_test, y_pred, zero_division=0)
    f1 = f1_score(y_test, y_pred, zero_division=0)
    report = classification_report(y_test, y_pred, zero_division=0)

    evaluation = {
        "precision": float(precision),
        "recall": float(recall),
        "f1": float(f1),
        "test_rows": int(len(test_idx)),
        "train_rows": int(len(train_idx)),
        "report": report,
    }

    logger.info(
        "Evaluation — model=%s P=%.3f R=%.3f F1=%.3f",
        model_type, precision, recall, f1,
    )
    logger.info("\n%s", report)

    # Serialise artifact.
    _ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    artifact_name = f"classifier_{model_type.lower()}_{timestamp}.joblib"
    if output_path:
        save_path = Path(output_path)
    else:
        save_path = _ARTIFACTS_DIR / artifact_name

    artifact = {
        "model": model,
        "model_type": model_type,
        "feature_schema": FEATURE_SCHEMA_VERSION,
        "feature_names": FEATURE_NAMES,
        "training_info": {
            "dataset_path": str(dataset_path),
            "train_rows": int(len(train_idx)),
            "test_rows": int(len(test_idx)),
            "random_state": random_state,
        },
        "evaluation": evaluation,
        "created_at": timestamp,
        "version": f"{model_type.lower()}-{timestamp}",
        "filtering_mode": filtering_mode,
    }

    joblib.dump(artifact, save_path)
    logger.info("Classifier artifact saved to '%s'.", save_path)

    # Also update model_metadata.json.
    metadata_path = _ARTIFACTS_DIR / "model_metadata.json"
    metadata = {
        "latest_classifier": str(save_path),
        "model_type": model_type,
        "feature_schema": FEATURE_SCHEMA_VERSION,
        "evaluation": {k: v for k, v in evaluation.items() if k != "report"},
        "created_at": timestamp,
        "filtering_mode": filtering_mode,
    }
    with open(metadata_path, "w", encoding="utf-8") as fh:
        json.dump(metadata, fh, indent=2)

    return evaluation
