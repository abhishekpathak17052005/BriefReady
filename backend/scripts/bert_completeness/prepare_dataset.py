#!/usr/bin/env python
"""Prepare the training dataset for the BERT relevance classifier.

This script:
1. Reads a requirements CSV with columns: req_id, requirement_text, label_set_id
2. Runs NLP preprocessing, masking, and BERT prediction on each requirement.
3. Builds a domain corpus (from Wikipedia or a local file).
4. Extracts all 13 research features per prediction.
5. Labels predictions using the withheld-terminology strategy from the paper:
   - A prediction is labelled RELEVANT (1) when it appears in the withheld portion
     of the same specification with cosine GloVe similarity >= 0.85 to any
     withheld term.
   - Otherwise labelled NON-RELEVANT (0).
6. Saves the feature matrix as a CSV for train_filter.py.

Usage
-----
  cd backend
  python scripts/bert_completeness/prepare_dataset.py \\
      --input   data/requirements.csv \\
      --output  data/feature_matrix.csv \\
      --domain  ecommerce

Input CSV columns: req_id, requirement_text, withheld_terms (comma-separated)
Output CSV columns: requirement_id + all 13 feature columns + label

Document-level splitting is handled in train_filter.py using requirement_id
as the group key.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare BERT classifier training dataset")
    parser.add_argument("--input", required=True, help="Input requirements CSV")
    parser.add_argument("--output", required=True, help="Output feature matrix CSV")
    parser.add_argument("--domain", default=None, help="Project domain for corpus")
    parser.add_argument("--glove-similarity-threshold", type=float, default=0.85,
                        help="GloVe cosine threshold for positive labelling (default: 0.85)")
    args = parser.parse_args()

    try:
        import pandas as pd
    except ImportError:
        print("pandas is required. Install: pip install pandas")
        sys.exit(1)

    from ai_engine.app.bert_completeness.bert.predictor import MaskedInput, predict_masked_tokens
    from ai_engine.app.bert_completeness.config import get_bert_settings
    from ai_engine.app.bert_completeness.corpus.corpus_provider import get_corpus_stats
    from ai_engine.app.bert_completeness.features.feature_extractor import (
        extract_features,
        glove_cosine,
    )
    from ai_engine.app.bert_completeness.features.feature_schema import FEATURE_NAMES
    from ai_engine.app.bert_completeness.filtering.noise_filter import apply_basic_filters
    from ai_engine.app.bert_completeness.masking.noun_verb_masker import build_masked_inputs
    from ai_engine.app.bert_completeness.nlp.preprocessing import (
        annotate_requirements,
        get_maskable_tokens,
    )

    settings = get_bert_settings()
    df = pd.read_csv(args.input)
    print(f"Loaded {len(df)} requirements from {args.input}")

    # Build requirements list.
    requirements = [
        {"id": row["req_id"], "requirement": row["requirement_text"]}
        for _, row in df.iterrows()
    ]
    withheld_map = {
        row["req_id"]: [t.strip() for t in str(row.get("withheld_terms", "")).split(",") if t.strip()]
        for _, row in df.iterrows()
    }

    # NLP preprocessing.
    annotated = annotate_requirements(requirements)
    maskable = get_maskable_tokens(annotated)
    masked_inputs = build_masked_inputs(maskable, max_masks=settings.bert_max_masks_per_request)
    print(f"Generated {len(masked_inputs)} masked inputs.")

    # BERT predictions.
    predictor_inputs = [
        MaskedInput(
            requirement_id=m.requirement_id,
            sentence_id=m.sentence_id,
            original_sentence=m.original_sentence,
            masked_sentence=m.masked_sentence,
            masked_word=m.masked_word,
            masked_pos=m.masked_pos,
            masked_lemma=m.masked_lemma,
        )
        for m in masked_inputs
    ]
    predictions = predict_masked_tokens(
        predictor_inputs,
        top_k=settings.bert_top_k,
        batch_size=settings.bert_batch_size,
        model_name=settings.bert_model_name,
        cache_dir=settings.bert_model_cache_dir or None,
        device=settings.bert_device,
    )
    print(f"Generated {len(predictions)} raw predictions.")

    # Noise filter.
    filtered = apply_basic_filters(predictions, requirements)
    print(f"After basic filtering: {len(filtered)} predictions.")

    # Corpus stats.
    domain = args.domain or "general_software"
    corpus_stats = get_corpus_stats(domain, corpus_path=settings.bert_domain_corpus_path or None)

    # Feature extraction.
    features = extract_features(
        filtered,
        corpus_stats=corpus_stats,
        glove_path=settings.bert_glove_path or None,
    )

    # Labelling using withheld-terminology strategy.
    threshold = args.glove_similarity_threshold
    rows = []
    for pred, fv in zip(filtered, features):
        withheld = withheld_map.get(pred.requirement_id, [])
        label = 0
        for term in withheld:
            sim = glove_cosine(pred.prediction, term)
            if sim != -1.0 and sim >= threshold:
                label = 1
                break
        row = {
            "requirement_id": pred.requirement_id,
            "sentence_id": pred.sentence_id,
            "sentence": pred.sentence,
            "masked_word": pred.masked_word,
            "masked_pos": pred.masked_pos,
            "prediction": pred.prediction,
            "prediction_probability": pred.prediction_probability,
            "prediction_rank": pred.prediction_rank,
        }
        for name, value in zip(FEATURE_NAMES, fv.to_list()):
            row[name] = value
        row["label"] = label
        rows.append(row)

    out_df = pd.DataFrame(rows)
    out_df.to_csv(args.output, index=False)
    pos = out_df["label"].sum()
    print(f"Saved {len(out_df)} rows to {args.output} ({pos} positive, {len(out_df)-pos} negative).")


if __name__ == "__main__":
    main()
