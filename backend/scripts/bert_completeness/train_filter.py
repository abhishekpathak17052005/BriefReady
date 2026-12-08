#!/usr/bin/env python
"""Train the BERT relevance classifier.

Usage
-----
  cd backend
  python scripts/bert_completeness/train_filter.py \\
      --dataset  data/feature_matrix.csv \\
      --model    RandomForest \\
      --mode     balanced

Supported models: RandomForest, SVM, LogisticRegression, DecisionTree

The trained artifact is saved to artifacts/bert_completeness/
and model_metadata.json is updated.

Set BERT_CLASSIFIER_PATH= in .env to let the service auto-discover the latest
artifact.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the BERT relevance classifier")
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--model", default="RandomForest",
                        choices=["RandomForest", "SVM", "LogisticRegression", "DecisionTree"])
    parser.add_argument("--mode", default="balanced",
                        choices=["strict", "balanced", "lenient"])
    parser.add_argument("--output", default=None)
    parser.add_argument("--test-size", type=float, default=0.2)
    parser.add_argument("--random-state", type=int, default=42)
    args = parser.parse_args()

    from ai_engine.app.bert_completeness.classifier.training import train_classifier

    evaluation = train_classifier(
        dataset_path=args.dataset,
        model_type=args.model,
        filtering_mode=args.mode,
        output_path=args.output,
        test_size=args.test_size,
        random_state=args.random_state,
    )

    print("\nEvaluation results:")
    for key, value in evaluation.items():
        if key != "report":
            print(f"  {key}: {value}")
    print("\nClassification report:")
    print(evaluation.get("report", ""))


if __name__ == "__main__":
    main()
