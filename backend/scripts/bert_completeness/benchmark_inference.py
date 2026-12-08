#!/usr/bin/env python
"""Benchmark BERT inference latency and memory consumption.

Usage
-----
  cd backend
  python scripts/bert_completeness/benchmark_inference.py
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

SAMPLE_REQUIREMENTS = [
    {"id": "REQ-001", "requirement": "The system shall allow users to browse products by category and add them to a shopping cart."},
    {"id": "REQ-002", "requirement": "Users can register an account using their email address and a password."},
    {"id": "REQ-003", "requirement": "The platform shall process payments via a third-party payment gateway."},
    {"id": "REQ-004", "requirement": "Administrators can view and manage all user accounts and orders from the admin dashboard."},
    {"id": "REQ-005", "requirement": "The system shall send email notifications when an order is placed and when it ships."},
]


def main() -> None:
    from ai_engine.app.bert_completeness.bert.predictor import MaskedInput, predict_masked_tokens
    from ai_engine.app.bert_completeness.config import get_bert_settings
    from ai_engine.app.bert_completeness.masking.noun_verb_masker import build_masked_inputs
    from ai_engine.app.bert_completeness.nlp.preprocessing import (
        annotate_requirements,
        get_maskable_tokens,
    )

    settings = get_bert_settings()
    print("Settings:")
    print(f"  model:  {settings.bert_model_name}")
    print(f"  device: {settings.bert_device}")
    print(f"  top_k:  {settings.bert_top_k}")
    print(f"  batch:  {settings.bert_batch_size}")

    t0 = time.perf_counter()
    annotated = annotate_requirements(SAMPLE_REQUIREMENTS)
    maskable = get_maskable_tokens(annotated)
    masked = build_masked_inputs(maskable, max_masks=100)
    t_nlp = time.perf_counter() - t0
    print(f"\nNLP preprocessing: {t_nlp*1000:.1f} ms  ({len(masked)} masks)")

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
        for m in masked
    ]

    # Warm-up pass (triggers model load).
    print("Loading BERT model (first call) …")
    t1 = time.perf_counter()
    preds = predict_masked_tokens(
        predictor_inputs[:1],
        top_k=settings.bert_top_k,
        batch_size=settings.bert_batch_size,
        model_name=settings.bert_model_name,
        cache_dir=settings.bert_model_cache_dir or None,
        device=settings.bert_device,
    )
    t_load = time.perf_counter() - t1
    print(f"  Model load + first inference: {t_load*1000:.1f} ms")

    # Full benchmark pass.
    t2 = time.perf_counter()
    preds = predict_masked_tokens(
        predictor_inputs,
        top_k=settings.bert_top_k,
        batch_size=settings.bert_batch_size,
        model_name=settings.bert_model_name,
        cache_dir=settings.bert_model_cache_dir or None,
        device=settings.bert_device,
    )
    t_infer = time.perf_counter() - t2
    print(f"  Full inference ({len(predictor_inputs)} masks): {t_infer*1000:.1f} ms")
    print(f"  Predictions generated: {len(preds)}")
    print(f"  Throughput: {len(predictor_inputs)/t_infer:.1f} masks/s")

    # Memory (best-effort).
    try:
        import tracemalloc
        tracemalloc.start()
        predict_masked_tokens(
            predictor_inputs[:5],
            top_k=settings.bert_top_k,
            model_name=settings.bert_model_name,
            cache_dir=settings.bert_model_cache_dir or None,
            device=settings.bert_device,
        )
        _, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        print(f"\nPeak memory (5 masks): {peak / 1024 / 1024:.1f} MB")
    except Exception:
        pass


if __name__ == "__main__":
    main()
