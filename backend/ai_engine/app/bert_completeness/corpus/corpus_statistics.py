"""Corpus term-frequency and TF-IDF statistics.

Computes normalised TF-IDF ranks used for features F11, F12, and F13 in
Luitel et al. (2023).

TF-IDF is computed over a collection of domain documents (Wikipedia articles or
locally cached corpus files).  Each document is treated as one TF-IDF unit.
Term frequency statistics across all predictions are used for feature F10.

Normalisation
-------------
Ranks are normalised to [0, 1] by dividing by the vocabulary size:
  normalised_rank = rank / vocabulary_size
where rank=0 means the term appears in all documents (highest TF-IDF) and
rank=1 means the term is least frequent.  This matches the convention described
in Table 1 of the paper.

Caching
-------
Computed statistics are stored in a simple dict keyed on a corpus identifier
so they are not recomputed for every request.
"""

from __future__ import annotations

import logging
import math
import threading
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)

_cache_lock = threading.Lock()
_stats_cache: dict[str, "CorpusStats"] = {}


@dataclass
class CorpusStats:
    """Computed corpus statistics for one domain."""

    corpus_id: str
    document_count: int
    vocabulary_size: int

    # term → raw TF-IDF score (average across documents)
    tfidf_scores: dict[str, float] = field(default_factory=dict)

    # term → normalised rank [0, 1]; 0 = most frequent, 1 = least frequent
    normalised_ranks: dict[str, float] = field(default_factory=dict)

    # term → document frequency (number of documents the term appears in)
    document_frequencies: dict[str, int] = field(default_factory=dict)

    def available(self) -> bool:
        return bool(self.tfidf_scores)

    def get_avg_normalised_rank(self, term: str) -> float | None:
        """Return normalised TF-IDF rank or None if the term is not in the corpus."""
        norm = term.lower()
        return self.normalised_ranks.get(norm)

    def get_max_normalised_rank(self, term: str) -> float | None:
        """Return the same rank value as average — only one rank per term is stored.

        The paper's F12 / F13 distinction (avg vs max) refers to aggregation over
        multiple documents.  When aggregating, the max is computed here.
        """
        return self.get_avg_normalised_rank(term)


def _tokenise_document(text: str) -> list[str]:
    """Simple whitespace + punctuation tokeniser that returns lowercase words."""
    import re
    return [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z0-9\-_']*", text) if len(w) >= 2]


def compute_corpus_stats(
    documents: list[str],
    *,
    corpus_id: str = "default",
) -> CorpusStats:
    """Compute TF-IDF statistics for a list of document strings.

    Parameters
    ----------
    documents:
        List of plain-text document strings (Wikipedia articles, project docs, etc.)
    corpus_id:
        Identifier used for caching; use a stable string per domain.

    Returns
    -------
    CorpusStats with tfidf_scores and normalised_ranks populated.
    """
    with _cache_lock:
        if corpus_id in _stats_cache:
            return _stats_cache[corpus_id]

    n_docs = len(documents)
    if n_docs == 0:
        stats = CorpusStats(corpus_id=corpus_id, document_count=0, vocabulary_size=0)
        with _cache_lock:
            _stats_cache[corpus_id] = stats
        return stats

    # Build per-document term frequencies.
    doc_tf: list[dict[str, float]] = []
    doc_terms_set: list[set[str]] = []

    for doc in documents:
        tokens = _tokenise_document(doc)
        if not tokens:
            doc_tf.append({})
            doc_terms_set.append(set())
            continue
        freq: dict[str, int] = {}
        for tok in tokens:
            freq[tok] = freq.get(tok, 0) + 1
        total = sum(freq.values())
        doc_tf.append({term: count / total for term, count in freq.items()})
        doc_terms_set.append(set(freq.keys()))

    # Document frequency: number of documents each term appears in.
    df: dict[str, int] = {}
    for term_set in doc_terms_set:
        for term in term_set:
            df[term] = df.get(term, 0) + 1

    # Average TF-IDF across documents where the term appears.
    tfidf: dict[str, float] = {}
    for term, dfreq in df.items():
        idf = math.log((1 + n_docs) / (1 + dfreq)) + 1.0
        total_tf = sum(dtf.get(term, 0.0) for dtf in doc_tf)
        tfidf[term] = (total_tf / dfreq) * idf

    # Sort by descending TF-IDF; rank 0 = highest score (most domain-relevant).
    sorted_terms = sorted(tfidf.items(), key=lambda x: x[1], reverse=True)
    vocab_size = len(sorted_terms)
    normalised_ranks: dict[str, float] = {}
    for rank, (term, _) in enumerate(sorted_terms):
        normalised_ranks[term] = rank / vocab_size if vocab_size > 0 else 0.0

    stats = CorpusStats(
        corpus_id=corpus_id,
        document_count=n_docs,
        vocabulary_size=vocab_size,
        tfidf_scores=dict(tfidf),
        normalised_ranks=normalised_ranks,
        document_frequencies=df,
    )

    with _cache_lock:
        _stats_cache[corpus_id] = stats

    logger.info(
        "Computed corpus stats for '%s': %d docs, %d unique terms.",
        corpus_id, n_docs, vocab_size,
    )
    return stats


def get_cached_stats(corpus_id: str) -> "CorpusStats | None":
    """Return cached CorpusStats or None if not yet computed."""
    with _cache_lock:
        return _stats_cache.get(corpus_id)


def clear_cache() -> None:
    """Clear the stats cache.  Primarily for testing."""
    with _cache_lock:
        _stats_cache.clear()
