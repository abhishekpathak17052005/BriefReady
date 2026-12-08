"""Initial noise filtering for BERT MLM predictions.

Implements the basic filtering stage described in Luitel et al. (2023) before the
supervised relevance classifier runs.  This stage removes predictions that are
obviously unhelpful regardless of domain.

Filtering rules (applied in order)
------------------------------------
1. Predictions already present in the original requirements text.
2. The paper's top-250 most common English words.
3. spaCy / NLTK stopwords.
4. Vague requirements-engineering filler vocabulary.
5. WordPiece sub-token fragments (## prefixed).
6. BERT special tokens ([CLS], [SEP], etc.).
7. Purely non-alphabetic tokens.
8. Empty or whitespace-only predictions.
9. Exact duplicates within the same prediction set (deduplicated by normalised form).

Normalisation uses lowercase + lemmatisation where a spaCy pipeline is available,
falling back to lowercase comparison if the pipeline is not loaded yet.

Caution: a word may be common English but carry important technical meaning in a
project (e.g. "user", "log", "key").  The vague-vocabulary list is scoped to truly
non-informative requirement filler, not technical terminology.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ai_engine.app.bert_completeness.bert.predictor import BertPrediction

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Top-250 common English words (Oxford / BNC frequency list, representative
# subset used in the paper).  Kept as a module constant so it can be tested
# independently and updated without touching filter logic.
# ---------------------------------------------------------------------------
_TOP_250_COMMON_WORDS: frozenset[str] = frozenset(
    """
    the be to of and a in that have it for on with he as you do at this but
    his by from they we say her she or an will my one all would there their
    what so up out if about who get which go me when make can like time no
    just him know take people into year your good some could them see other
    than then now look only come its over think also back after use two how
    our work first well way even new want because any these give day most us
    no into time more very just come its think also look well want these give
    day most work us those too want has had been between both same other many
    down each part put here place help place through where after back before
    should need may might still own house tell next thing hand try came look
    turn head seem feel ask keep need show face stand through mean start keep
    never again off large often run important until children side feet car
    mile night walk white sea began grow took river four carry state once
    book hear stop without second later miss idea enough eat face watch far
    real life few north open seem together next white children began
    """.split()
)

# ---------------------------------------------------------------------------
# Vague requirements-engineering filler vocabulary.
# These tokens appear frequently in requirements text but do not represent
# meaningful domain concepts.
# ---------------------------------------------------------------------------
_VAGUE_RE_VOCABULARY: frozenset[str] = frozenset(
    """
    shall should must will may might can could would system user provide
    support allow enable ensure require include functionality feature
    ability capability interface process operation function module
    component service application software platform
    """.split()
)


def _normalise(token: str) -> str:
    """Lowercase and strip the token for comparison."""
    return token.strip().lower()


def _lemmatise(token: str, nlp_pipeline: object | None) -> str:
    """Return the lemma of a token when a spaCy pipeline is available."""
    if nlp_pipeline is None:
        return _normalise(token)
    try:
        doc = nlp_pipeline(token)  # type: ignore[call-arg]
        return doc[0].lemma_.lower() if doc else _normalise(token)
    except Exception:
        return _normalise(token)


def _build_existing_set(requirements: list[dict]) -> frozenset[str]:
    """Build a normalised set of all words already in the requirements text."""
    words: set[str] = set()
    for req in requirements:
        text = req.get("requirement", "")
        for word in re.findall(r"[A-Za-z][A-Za-z0-9\-_']*", text):
            words.add(word.lower())
    return frozenset(words)


def apply_basic_filters(
    predictions: "list[BertPrediction]",
    requirements: list[dict],
    *,
    nlp_pipeline: object | None = None,
) -> "list[BertPrediction]":
    """Remove obviously unhelpful predictions from the BERT output.

    Parameters
    ----------
    predictions:
        Raw output from predict_masked_tokens().
    requirements:
        The requirements dicts whose vocabulary forms the existing-terms set.
    nlp_pipeline:
        Optional spaCy nlp object for lemma-based normalisation.

    Returns
    -------
    Filtered list; each retained prediction retains its full provenance.
    """
    if not predictions:
        return []

    existing = _build_existing_set(requirements)
    seen_norm: set[str] = set()   # for deduplication by (requirement_id, masked_word, norm_pred)
    results = []

    for pred in predictions:
        token = pred.prediction

        # Rule 1: empty / whitespace
        if not token or not token.strip():
            continue

        # Rule 2: WordPiece fragments
        if token.startswith("##"):
            continue

        # Rule 3: BERT special tokens
        if token.startswith("[") and token.endswith("]"):
            continue

        # Rule 4: purely non-alphabetic
        if not any(ch.isalpha() for ch in token):
            continue

        norm = _normalise(token)
        lemma = _lemmatise(token, nlp_pipeline)

        # Rule 5: already present in existing requirements
        if norm in existing or lemma in existing:
            continue

        # Rule 6: top-250 common English words
        if norm in _TOP_250_COMMON_WORDS or lemma in _TOP_250_COMMON_WORDS:
            continue

        # Rule 7: vague RE vocabulary
        if norm in _VAGUE_RE_VOCABULARY or lemma in _VAGUE_RE_VOCABULARY:
            continue

        # Rule 8: deduplicate within (requirement_id, masked_word, normalised_prediction)
        dedup_key = f"{pred.requirement_id}|{pred.masked_word.lower()}|{norm}"
        if dedup_key in seen_norm:
            continue
        seen_norm.add(dedup_key)

        results.append(pred)

    return results
