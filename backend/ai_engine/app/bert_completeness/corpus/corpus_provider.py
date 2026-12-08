"""Domain-specific corpus provider.

Implements the corpus sourcing approach described in Luitel et al. (2023).
The paper uses WikiDoMiner to fetch Wikipedia articles directly matching the
project domain, with depth=0 (no category expansion).

This provider supports three corpus sources in priority order:

1. Locally cached corpus file (fastest; set BERT_DOMAIN_CORPUS_PATH).
2. Pre-built per-domain corpus bundled as plain-text files in artifacts/.
3. Live Wikipedia article fetching (optional; enabled by explicit call).

Live Wikipedia fetching is NOT triggered automatically for every request —
it is an offline preparation step or optional adapter.  Private client
descriptions are never sent to Wikipedia.

If no corpus is available for a domain, the service continues with
corpus-dependent features (F11, F12, F13) marked unavailable, and the
classifier variant that requires those features is disabled for that request.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path

from ai_engine.app.bert_completeness.corpus.corpus_statistics import (
    CorpusStats,
    compute_corpus_stats,
    get_cached_stats,
)

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
_ARTIFACTS_DIR = (
    Path(__file__).resolve().parents[6] / "artifacts" / "bert_completeness" / "corpora"
)


def _corpus_file_path(domain: str, corpus_dir: str | None) -> Path | None:
    """Return path to a corpus JSON file if one exists."""
    search_dirs: list[Path] = []
    if corpus_dir:
        search_dirs.append(Path(corpus_dir))
    search_dirs.append(_ARTIFACTS_DIR)

    for d in search_dirs:
        for suffix in (".json", ".txt"):
            candidate = d / f"{domain}{suffix}"
            if candidate.exists():
                return candidate
    return None


def _load_corpus_file(path: Path) -> list[str]:
    """Load a corpus file.

    JSON format expected: a list of strings, each being one document.
    Plain-text format: one document per line (blank lines are ignored).
    """
    suffix = path.suffix.lower()
    text = path.read_text(encoding="utf-8")
    if suffix == ".json":
        data = json.loads(text)
        if not isinstance(data, list):
            raise ValueError(f"Corpus JSON file must contain a list of strings: {path}")
        return [str(doc) for doc in data if str(doc).strip()]
    else:
        return [line.strip() for line in text.splitlines() if line.strip()]


def get_corpus_stats(
    domain: str,
    *,
    corpus_path: str | None = None,
) -> CorpusStats | None:
    """Return CorpusStats for the given domain, or None if no corpus is available.

    Parameters
    ----------
    domain:
        Domain string from detect_domain() or explicitly provided by the caller.
    corpus_path:
        Optional path to a directory containing corpus files, or a direct path to
        a corpus JSON/txt file.  Overrides the default artifacts directory.
    """
    corpus_id = f"domain:{domain}"

    # Return cached stats if already computed this process lifetime.
    cached = get_cached_stats(corpus_id)
    if cached is not None:
        return cached

    # Try to locate a corpus file.
    corpus_file = None
    if corpus_path and Path(corpus_path).is_file():
        corpus_file = Path(corpus_path)
    elif corpus_path and Path(corpus_path).is_dir():
        corpus_file = _corpus_file_path(domain, corpus_path)
    else:
        corpus_file = _corpus_file_path(domain, corpus_path)

    if corpus_file is None:
        logger.info(
            "No corpus file found for domain '%s'. "
            "Features F11/F12/F13 will be unavailable for this request. "
            "Run scripts/bert_completeness/prepare_dataset.py to build a corpus.",
            domain,
        )
        return None

    try:
        documents = _load_corpus_file(corpus_file)
    except Exception as exc:
        logger.warning("Failed to load corpus file '%s': %s", corpus_file, exc)
        return None

    if not documents:
        logger.warning("Corpus file '%s' contains no documents.", corpus_file)
        return None

    return compute_corpus_stats(documents, corpus_id=corpus_id)


def fetch_wikipedia_corpus(
    domain: str,
    *,
    search_terms: list[str],
    max_articles: int = 20,
    output_path: str | None = None,
) -> list[str]:
    """Fetch Wikipedia articles matching domain search terms.

    This is an OFFLINE PREPARATION function — it is not called during normal
    API requests.  Call it from scripts/bert_completeness/prepare_dataset.py.

    Private client project descriptions are never passed to this function.

    Parameters
    ----------
    domain:
        Domain label (used only for saving).
    search_terms:
        Terms to search on Wikipedia (project-agnostic domain keywords).
    max_articles:
        Maximum articles to retrieve.
    output_path:
        If provided, saves the articles as a JSON file for later use.

    Returns
    -------
    List of article text strings.
    """
    try:
        import wikipedia  # type: ignore[import]
    except ImportError as exc:
        raise RuntimeError(
            "wikipedia package is required for corpus fetching. "
            "Install it: pip install wikipedia-api"
        ) from exc

    articles: list[str] = []
    seen_titles: set[str] = set()

    for term in search_terms:
        if len(articles) >= max_articles:
            break
        try:
            results = wikipedia.search(term, results=3)
            for title in results:
                if len(articles) >= max_articles:
                    break
                if title in seen_titles:
                    continue
                try:
                    page = wikipedia.page(title)
                    articles.append(page.content)
                    seen_titles.add(title)
                    logger.info("Fetched Wikipedia article: '%s'", title)
                except Exception as exc:
                    logger.debug("Skipping Wikipedia article '%s': %s", title, exc)
        except Exception as exc:
            logger.debug("Wikipedia search failed for '%s': %s", term, exc)

    if output_path and articles:
        Path(output_path).parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as fh:
            json.dump(articles, fh, ensure_ascii=False, indent=2)
        logger.info("Saved %d articles to '%s'.", len(articles), output_path)

    return articles
