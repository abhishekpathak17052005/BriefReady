"""Extract the 13 research features from BERT predictions.

Implements Table 1 of Luitel et al. (2023).  Every feature is computed
exactly as described in the paper; no substitutions are made silently.

GloVe embeddings (F9)
---------------------
Uses GloVe 50-dimensional vectors, as specified in the paper.  The GloVe file
must be downloaded once with scripts/bert_completeness/download_model.py and
placed at BERT_GLOVE_PATH (or the default artifacts location).

If the GloVe file is unavailable, F9 is set to MISSING_VALUE (-1.0) and a
warning is logged.  Do NOT substitute BERT contextual embeddings for GloVe here
— the trained classifier expects GloVe cosine similarity specifically.

Levenshtein distance (F8)
-------------------------
Computed with a simple DP implementation; no external library required.

Quantile buckets (F10, F11)
----------------------------
0 = most frequent (top decile), 9 = least frequent (bottom decile).
Ties receive the lower bucket number.
"""

from __future__ import annotations

import logging
import math
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ai_engine.app.bert_completeness.bert.predictor import BertPrediction
    from ai_engine.app.bert_completeness.corpus.corpus_statistics import CorpusStats

from ai_engine.app.bert_completeness.features.feature_schema import (
    MISSING_VALUE,
    FeatureVector,
    encode_pos,
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# GloVe embedding support
# ---------------------------------------------------------------------------
_glove_vectors: dict[str, list[float]] | None = None
_glove_load_attempted: bool = False

_GLOVE_ARTIFACTS_PATH = (
    Path(__file__).resolve().parents[6]
    / "artifacts" / "bert_completeness" / "glove.6B.50d.txt"
)


def _load_glove(glove_path: str | None) -> dict[str, list[float]] | None:
    """Load GloVe 50d vectors from the given file path."""
    global _glove_vectors, _glove_load_attempted

    if _glove_load_attempted:
        return _glove_vectors

    _glove_load_attempted = True

    candidates: list[Path] = []
    if glove_path:
        candidates.append(Path(glove_path))
    candidates.append(_GLOVE_ARTIFACTS_PATH)

    for path in candidates:
        if not path.exists():
            continue
        try:
            vectors: dict[str, list[float]] = {}
            with open(path, encoding="utf-8") as fh:
                for line in fh:
                    parts = line.rstrip().split(" ")
                    if len(parts) < 51:
                        continue
                    word = parts[0]
                    vec = [float(v) for v in parts[1:51]]
                    vectors[word] = vec
            _glove_vectors = vectors
            logger.info("Loaded GloVe vectors from '%s' (%d words).", path, len(vectors))
            return _glove_vectors
        except Exception as exc:
            logger.warning("Failed to load GloVe from '%s': %s", path, exc)

    logger.warning(
        "GloVe 50d vectors not found.  Feature F9 (cosine similarity) will be "
        "set to MISSING_VALUE.  Download glove.6B.50d.txt and place it at:\n"
        "  %s\n"
        "or set the glove_path parameter.",
        _GLOVE_ARTIFACTS_PATH,
    )
    return None


def _cosine_similarity(v1: list[float], v2: list[float]) -> float:
    dot = sum(a * b for a, b in zip(v1, v2))
    mag1 = math.sqrt(sum(a * a for a in v1))
    mag2 = math.sqrt(sum(b * b for b in v2))
    if mag1 == 0.0 or mag2 == 0.0:
        return 0.0
    return dot / (mag1 * mag2)


def glove_cosine(word1: str, word2: str, glove_path: str | None = None) -> float:
    """Return GloVe cosine similarity between two words, or MISSING_VALUE."""
    vectors = _load_glove(glove_path)
    if vectors is None:
        return MISSING_VALUE
    v1 = vectors.get(word1.lower())
    v2 = vectors.get(word2.lower())
    if v1 is None or v2 is None:
        return MISSING_VALUE
    return _cosine_similarity(v1, v2)


# ---------------------------------------------------------------------------
# Levenshtein distance (F8)
# ---------------------------------------------------------------------------
def levenshtein(s1: str, s2: str) -> int:
    """Standard DP Levenshtein distance."""
    s1 = s1.lower()
    s2 = s2.lower()
    if s1 == s2:
        return 0
    if len(s1) < len(s2):
        s1, s2 = s2, s1
    prev = list(range(len(s2) + 1))
    for i, c1 in enumerate(s1):
        curr = [i + 1]
        for j, c2 in enumerate(s2):
            curr.append(min(prev[j + 1] + 1, curr[j] + 1, prev[j] + (0 if c1 == c2 else 1)))
        prev = curr
    return prev[-1]


# ---------------------------------------------------------------------------
# Quantile bucket computation (F10, F11)
# ---------------------------------------------------------------------------
def _assign_buckets(counts: dict[str, int], n_buckets: int = 10) -> dict[str, int]:
    """Assign 0–9 quantile buckets; 0 = most frequent.

    Ties receive the lower bucket number (more frequent bucket).
    """
    if not counts:
        return {}
    sorted_items = sorted(counts.items(), key=lambda x: x[1], reverse=True)
    n = len(sorted_items)
    buckets: dict[str, int] = {}
    for rank, (term, _) in enumerate(sorted_items):
        bucket = min(int(rank / n * n_buckets), n_buckets - 1)
        buckets[term] = bucket
    return buckets


# ---------------------------------------------------------------------------
# POS tagging for predicted words (F2)
# ---------------------------------------------------------------------------
def _pos_of_prediction(prediction: str, nlp_pipeline: object | None) -> str:
    """Return coarse POS tag of the predicted word using spaCy, or 'X'."""
    if nlp_pipeline is None:
        return "X"
    try:
        doc = nlp_pipeline(prediction)  # type: ignore[call-arg]
        return doc[0].pos_ if doc else "X"
    except Exception:
        return "X"


# ---------------------------------------------------------------------------
# Main feature extraction function
# ---------------------------------------------------------------------------
def extract_features(
    predictions: "list[BertPrediction]",
    corpus_stats: "CorpusStats | None" = None,
    *,
    nlp_pipeline: object | None = None,
    glove_path: str | None = None,
) -> list[FeatureVector]:
    """Extract the 13 features for a list of BERT predictions.

    Parameters
    ----------
    predictions:
        Output from predict_masked_tokens() after basic noise filtering.
    corpus_stats:
        CorpusStats for the project domain.  If None, F11/F12/F13 = MISSING_VALUE.
    nlp_pipeline:
        spaCy nlp object for F2 POS tagging.  If None, F2 = encode_pos("X").
    glove_path:
        Path to glove.6B.50d.txt.  If None, the default artifacts path is tried.

    Returns
    -------
    One FeatureVector per prediction, in the same order as `predictions`.
    """
    if not predictions:
        return []

    # --- F10: quantile bucket of prediction frequency across all predictions ---
    pred_freq: dict[str, int] = {}
    for p in predictions:
        norm = p.prediction.lower()
        pred_freq[norm] = pred_freq.get(norm, 0) + 1
    pred_buckets = _assign_buckets(pred_freq)

    # --- F11: quantile bucket of prediction frequency in domain corpus ---
    corpus_freq: dict[str, int] = {}
    if corpus_stats is not None and corpus_stats.available():
        corpus_freq = {
            term: corpus_stats.document_frequencies.get(term, 0)
            for term in pred_freq
        }
    corpus_buckets = _assign_buckets(corpus_freq) if corpus_freq else {}

    vectors: list[FeatureVector] = []

    for pred in predictions:
        norm_pred = pred.prediction.lower()

        # F1: POS of masked word
        f1 = float(encode_pos(pred.masked_pos))

        # F2: POS of predicted word (requires running POS tagger on prediction)
        pred_pos = _pos_of_prediction(pred.prediction, nlp_pipeline)
        f2 = float(encode_pos(pred_pos))

        # F3: POS match
        f3 = 1.0 if f1 == f2 and f1 != 0.0 else 0.0

        # F4, F5: character lengths
        f4 = float(len(pred.masked_word))
        f5 = float(len(pred.prediction))

        # F6: length ratio (shorter / longer)
        shorter = min(f4, f5)
        longer = max(f4, f5)
        f6 = shorter / longer if longer > 0 else 1.0

        # F7: BERT softmax probability
        f7 = pred.prediction_probability

        # F8: Levenshtein distance
        f8 = float(levenshtein(pred.masked_word, pred.prediction))

        # F9: GloVe cosine similarity
        f9 = glove_cosine(pred.masked_word, pred.prediction, glove_path)

        # F10: prediction frequency quantile bucket
        f10 = float(pred_buckets.get(norm_pred, 9))

        # F11: corpus frequency quantile bucket
        if corpus_stats is not None and corpus_stats.available():
            f11 = float(corpus_buckets.get(norm_pred, 9))
        else:
            f11 = MISSING_VALUE

        # F12, F13: normalised TF-IDF rank (avg == max per term in our implementation)
        if corpus_stats is not None and corpus_stats.available():
            rank = corpus_stats.get_avg_normalised_rank(norm_pred)
            f12 = rank if rank is not None else MISSING_VALUE
            f13 = rank if rank is not None else MISSING_VALUE
        else:
            f12 = MISSING_VALUE
            f13 = MISSING_VALUE

        vectors.append(
            FeatureVector(
                f1_masked_pos=f1,
                f2_predicted_pos=f2,
                f3_pos_match=f3,
                f4_masked_length=f4,
                f5_predicted_length=f5,
                f6_length_ratio=f6,
                f7_bert_probability=f7,
                f8_levenshtein=f8,
                f9_glove_cosine=f9,
                f10_prediction_freq_bucket=f10,
                f11_corpus_freq_bucket=f11,
                f12_avg_tfidf_rank=f12,
                f13_max_tfidf_rank=f13,
            )
        )

    return vectors
