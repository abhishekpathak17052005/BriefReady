#!/usr/bin/env python
"""Evaluate the trained BERT relevance classifier on a held-out test set.

Usage
-----
  cd backend
  python scripts/bert_completeness/evaluate_filter.py \\
      --dataset  data/feature_matrix.csv \\
      --classifier artifacts/bert_completeness/classifier_randomforest_*.joblib
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--classifier", required=True)
    args = parser.parse_args()

    try:
        import joblib
        import numpy as np
        import pandas as pd
        from sklearn.metrics import classification_report, f1_score, precision_score, recall_score
    except ImportError as exc:
        print(f"Required packages missing: {exc}")
        sys.exit(1)

    from ai_engine.app.bert_completeness.features.feature_schema import FEATURE_NAMES

    df = pd.read_csv(args.dataset)
    artifact = joblib.load(args.classifier)
    model = artifact["model"]

    X = df[FEATURE_NAMES].values.astype(float)
    y = df["label"].values.astype(int)

    y_pred = model.predict(X)
    print(f"Model: {artifact.get('model_type')}")
    print(f"Mode: {artifact.get('filtering_mode')}")
    print(f"Precision: {precision_score(y, y_pred, zero_division=0):.3f}")
    print(f"Recall:    {recall_score(y, y_pred, zero_division=0):.3f}")
    print(f"F1:        {f1_score(y, y_pred, zero_division=0):.3f}")
    print("\nClassification report:")
    print(classification_report(y, y_pred, zero_division=0))


if __name__ == "__main__":
    main()
