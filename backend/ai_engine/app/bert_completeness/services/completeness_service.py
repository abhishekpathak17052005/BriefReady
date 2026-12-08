"""BERT requirements completeness analysis service.

Public interface
----------------
    result = await analyze_requirement_completeness(
        project_description=...,
        requirements=[...],       # list of classified requirement dicts
        domain=None,              # optional; auto-detected when None
    )

The service:
1. Runs NLP preprocessing (spaCy POS tagging, lemmatisation).
2. Masks nouns and verbs one at a time.
3. Generates BERT MLM top-k predictions.
4. Applies basic noise / stopword / duplicate filtering.
5. Loads or computes domain corpus statistics.
6. Extracts the 13 research features per prediction.
7. Applies the supervised relevance classifier when available.
8. Returns a CompletenessAnalysisResult with provenance-tagged suggestions.

Reliability guarantees
----------------------
- CPU-bound BERT inference runs in a thread pool executor so it does not block
  FastAPI's event loop.
- A configurable inference timeout is enforced.
- Component failures (NLP model unavailable, BERT unavailable, classifier
  unavailable) are caught individually.  Each sets a warning in the result and
  the service continues with what is available.
- An empty suggestion list with an informative warnings list is returned on
  partial failure — the service never silently swallows errors.
- When BERT is disabled via BERT_COMPLETENESS_ENABLED=false, an empty result
  is returned immediately.
"""

from __future__ import annotations

import asyncio
from contextvars import copy_context
import functools
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ai_engine.app.bert_completeness.schemas.completeness_schema import (
    CompletenessAnalysisResult,
    PotentialGapSuggestion,
)
from app.core.stage_timing import trace_sync_stage

logger = logging.getLogger(__name__)

# Module-level thread pool for CPU-bound inference.
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="bert-completeness")


def _get_settings() -> Any:
    """Lazy import of settings to avoid circular imports."""
    from ai_engine.app.bert_completeness.config import get_bert_settings
    return get_bert_settings()


def _run_analysis_sync(
    project_description: str,
    requirements: list[dict],
    domain: str | None,
) -> CompletenessAnalysisResult:
    """Synchronous analysis — runs inside the thread pool executor."""
    settings = _get_settings()
    model_name: str = settings.bert_model_name
    warnings: list[str] = []

    # ------------------------------------------------------------------ #
    # Stage 1: NLP preprocessing                                          #
    # ------------------------------------------------------------------ #
    try:
        from ai_engine.app.bert_completeness.nlp.preprocessing import (
            annotate_requirements,
            get_maskable_tokens,
        )
        with trace_sync_stage("bert_nlp_preprocessing_pos_tagging"):
            annotated = annotate_requirements(
                requirements,
                max_sentences_per_requirement=settings.bert_max_sentences_per_requirement,
            )
            maskable = get_maskable_tokens(annotated)
    except Exception as exc:
        warnings.append(f"NLP preprocessing unavailable: {exc}")
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=warnings,
        )

    if not maskable:
        warnings.append("No maskable noun/verb tokens found in the provided requirements.")
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=warnings,
        )

    # ------------------------------------------------------------------ #
    # Stage 2: Masking                                                    #
    # ------------------------------------------------------------------ #
    from ai_engine.app.bert_completeness.masking.noun_verb_masker import (
        MaskedInput,
        build_masked_inputs,
    )
    with trace_sync_stage("bert_noun_verb_masking"):
        masked_inputs: list[MaskedInput] = build_masked_inputs(
            maskable, max_masks=settings.bert_max_masks_per_request,
        )
    total_masks = len(masked_inputs)

    # ------------------------------------------------------------------ #
    # Stage 3: BERT predictions                                           #
    # ------------------------------------------------------------------ #
    try:
        from ai_engine.app.bert_completeness.bert.predictor import (
            MaskedInput as PredictorMaskedInput,
            predict_masked_tokens,
        )
        # The predictor's MaskedInput and the masker's MaskedInput have the
        # same fields; convert to avoid a cross-import cycle.
        predictor_inputs = [
            PredictorMaskedInput(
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
        with trace_sync_stage("bert_model_initialization_and_batched_inference"):
            raw_predictions = predict_masked_tokens(
                predictor_inputs, top_k=settings.bert_top_k, batch_size=settings.bert_batch_size,
                model_name=model_name, cache_dir=settings.bert_model_cache_dir or None,
                device=settings.bert_device, max_sequence_length=settings.bert_max_sequence_length,
            )
    except Exception as exc:
        warnings.append(f"BERT inference failed: {exc}")
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=total_masks,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=warnings,
        )

    total_predictions = len(raw_predictions)

    # ------------------------------------------------------------------ #
    # Stage 4: Basic noise filtering                                      #
    # ------------------------------------------------------------------ #
    # Try to get the loaded spaCy pipeline for lemma-aware deduplication.
    try:
        from ai_engine.app.bert_completeness.nlp.preprocessing import _get_nlp
        nlp_pipeline = _get_nlp()
    except Exception:
        nlp_pipeline = None

    from ai_engine.app.bert_completeness.filtering.noise_filter import apply_basic_filters
    with trace_sync_stage("bert_candidate_filtering"):
        filtered_predictions = apply_basic_filters(raw_predictions, requirements, nlp_pipeline=nlp_pipeline)
    after_basic = len(filtered_predictions)

    # ------------------------------------------------------------------ #
    # Stage 5: Domain corpus statistics                                   #
    # ------------------------------------------------------------------ #
    corpus_stats = None
    if domain is None:
        try:
            from ai_engine.app.bert_completeness.corpus.domain_detector import detect_domain
            domain = detect_domain(project_description)
        except Exception:
            domain = "general_software"

    try:
        from ai_engine.app.bert_completeness.corpus.corpus_provider import get_corpus_stats
        corpus_stats = get_corpus_stats(
            domain,
            corpus_path=settings.bert_domain_corpus_path or None,
        )
        if corpus_stats is None:
            warnings.append(
                f"No domain corpus available for '{domain}'. "
                "Features F11/F12/F13 set to missing value. "
                "Build a corpus with: python scripts/bert_completeness/prepare_dataset.py"
            )
    except Exception as exc:
        warnings.append(f"Domain corpus unavailable: {exc}")

    # ------------------------------------------------------------------ #
    # Stage 6: Feature extraction                                         #
    # ------------------------------------------------------------------ #
    from ai_engine.app.bert_completeness.features.feature_extractor import extract_features
    with trace_sync_stage("bert_feature_extraction"):
        feature_vectors = extract_features(
            filtered_predictions, corpus_stats=corpus_stats, nlp_pipeline=nlp_pipeline,
            glove_path=getattr(settings, "bert_glove_path", None),
        )

    # ------------------------------------------------------------------ #
    # Stage 7: Supervised relevance classifier                            #
    # ------------------------------------------------------------------ #
    from ai_engine.app.bert_completeness.classifier.model_loader import (
        ClassifierCompatibilityError,
        load_classifier,
    )
    from ai_engine.app.bert_completeness.classifier.relevance_classifier import (
        ClassifierUnavailableError,
        classify_features,
    )

    classifier_available = False
    classifier_results = None

    try:
        artifact = load_classifier(settings.bert_classifier_path or None)
        if artifact is not None:
            classifier_results = classify_features(
                feature_vectors,
                filtering_mode=settings.bert_filter_mode,
                artifact=artifact,
            )
            classifier_available = True
        else:
            warnings.append(
                "BERT relevance classifier not available. "
                "Presenting all basic-filtered predictions as proposed suggestions. "
                "Train a classifier to reduce false positives: "
                "python scripts/bert_completeness/train_filter.py"
            )
    except ClassifierCompatibilityError as exc:
        warnings.append(f"Classifier artifact incompatible with current feature schema: {exc}")
    except ClassifierUnavailableError:
        warnings.append(
            "BERT relevance classifier not available. "
            "Presenting all basic-filtered predictions as proposed suggestions."
        )
    except Exception as exc:
        warnings.append(f"Classifier inference failed: {exc}")

    # ------------------------------------------------------------------ #
    # Stage 8: Build suggestions                                          #
    # ------------------------------------------------------------------ #
    suggestions: list[PotentialGapSuggestion] = []
    after_ml = 0

    for idx, pred in enumerate(filtered_predictions):
        rel_prob: float | None = None
        is_relevant = True  # default: include everything when no classifier

        if classifier_results is not None and idx < len(classifier_results):
            cr = classifier_results[idx]
            rel_prob = cr.relevance_probability
            is_relevant = cr.is_relevant

        if not is_relevant:
            continue

        after_ml += 1
        gap_id = f"GAP-{after_ml:03d}"

        suggestions.append(
            PotentialGapSuggestion(
                id=gap_id,
                term=pred.prediction,
                original_requirement_id=pred.requirement_id,
                original_sentence=pred.sentence,
                masked_word=pred.masked_word,
                masked_pos=pred.masked_pos,
                bert_probability=pred.prediction_probability,
                prediction_rank=pred.prediction_rank,
                relevance_probability=rel_prob,
                filtering_mode=settings.bert_filter_mode,
                discovery_source="bert_mlm",
            )
        )

    return CompletenessAnalysisResult(
        suggestions=suggestions,
        total_masks=total_masks,
        total_predictions=total_predictions,
        predictions_after_basic_filtering=after_basic,
        predictions_after_ml_filtering=after_ml,
        model_name=model_name,
        classifier_available=classifier_available,
        filtering_mode=settings.bert_filter_mode,
        warnings=warnings,
    )


async def analyze_requirement_completeness(
    project_description: str,
    requirements: list[dict],
    domain: str | None = None,
) -> CompletenessAnalysisResult:
    """Async entry point — runs CPU-heavy inference in a thread pool executor.

    Parameters
    ----------
    project_description:
        The original client project description.  Used for domain detection
        and existing-vocabulary filtering only; never sent to external services.
    requirements:
        List of classified requirement dicts (output of Gemini classification),
        each containing at least {"id": str, "requirement": str}.
    domain:
        Optional explicit domain string.  Auto-detected when None.

    Returns
    -------
    CompletenessAnalysisResult.  Never raises — failures are reported in warnings.
    """
    settings = _get_settings()

    if not settings.bert_completeness_enabled:
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=settings.bert_model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=["BERT completeness analysis is disabled (BERT_COMPLETENESS_ENABLED=false)."],
        )

    if not requirements:
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=settings.bert_model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=["No requirements provided for completeness analysis."],
        )

    loop = asyncio.get_running_loop()
    task = functools.partial(
        _run_analysis_sync,
        project_description,
        requirements,
        domain,
    )

    try:
        context = copy_context()
        result = await asyncio.wait_for(
            loop.run_in_executor(_executor, context.run, task),
            timeout=settings.bert_inference_timeout,
        )
    except asyncio.TimeoutError:
        logger.warning(
            "BERT completeness analysis timed out after %ds.",
            settings.bert_inference_timeout,
        )
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=settings.bert_model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=[
                f"BERT completeness analysis timed out after "
                f"{settings.bert_inference_timeout}s."
            ],
        )
    except Exception as exc:
        logger.exception("BERT completeness analysis failed: %s", exc)
        return CompletenessAnalysisResult(
            suggestions=[],
            total_masks=0,
            total_predictions=0,
            predictions_after_basic_filtering=0,
            predictions_after_ml_filtering=0,
            model_name=settings.bert_model_name,
            classifier_available=False,
            filtering_mode=settings.bert_filter_mode,
            warnings=[f"BERT completeness analysis failed: {exc}"],
        )

    return result
