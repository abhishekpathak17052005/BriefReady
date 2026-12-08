"""NLP preprocessing pipeline for requirements text.

Implements the preprocessing operations used in Luitel et al. (2023):
1. Sentence segmentation
2. Tokenisation
3. Part-of-speech tagging (spaCy)
4. Lemmatisation
5. Identification of masking-eligible nouns and verbs
6. Preservation of original sentence and provenance metadata

Uses spaCy with the best available English model.

Important guarantees
--------------------
- The original text is NEVER modified.
- Each annotated token carries: original_token, token_index_in_sentence, POS,
  dependency label, lemma, requirement_id, sentence_id.
- Stopwords, auxiliary verbs (AUX / dep: aux), punctuation, spaces, and purely
  numeric tokens are excluded from masking candidates.
- If no spaCy model is available, BertNlpError is raised with actionable install
  instructions.  The module NEVER silently treats every token as a noun/verb.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)

# Coarse POS tags eligible for masking (Luitel et al. mask nouns and verbs).
_MASKABLE_POS: frozenset[str] = frozenset({"NOUN", "VERB", "PROPN"})

# Dependency labels that mark auxiliary verbs.
_AUXILIARY_DEPS: frozenset[str] = frozenset({"aux", "auxpass"})

# Preference order for spaCy model selection.
_SPACY_MODEL_CANDIDATES = [
    "en_core_web_trf",
    "en_core_web_lg",
    "en_core_web_md",
    "en_core_web_sm",
]


class BertNlpError(RuntimeError):
    """Raised when the NLP model cannot be loaded or the pipeline fails."""


@dataclass(frozen=True)
class AnnotatedToken:
    """One POS-annotated token from a requirements sentence."""

    # Provenance
    requirement_id: str
    sentence_id: str          # "{requirement_id}:S{sentence_index:03d}"
    sentence: str             # complete original sentence (unchanged)
    sentence_index: int       # 0-indexed position within the requirement

    # Token data
    token: str                # original surface form
    token_index: int          # 0-indexed position within the sentence
    pos: str                  # coarse POS tag: NOUN, VERB, PROPN, etc.
    dep: str                  # syntactic dependency label
    lemma: str                # spaCy lemma
    is_maskable: bool         # True when eligible for masking


_nlp: Any = None   # cached spaCy pipeline


def _get_nlp() -> Any:
    """Load and cache the best available spaCy English model."""
    global _nlp
    if _nlp is not None:
        return _nlp

    try:
        import spacy
    except ImportError as exc:
        raise BertNlpError(
            "spaCy is required for NLP preprocessing. "
            "Install it: pip install spacy"
        ) from exc

    for model_name in _SPACY_MODEL_CANDIDATES:
        try:
            _nlp = spacy.load(model_name)
            logger.info("Loaded spaCy model '%s' for BERT preprocessing.", model_name)
            return _nlp
        except OSError:
            continue

    raise BertNlpError(
        "No spaCy English model is available.  Install one with:\n"
        "  python -m spacy download en_core_web_sm\n"
        "For better POS accuracy:\n"
        "  python -m spacy download en_core_web_md\n"
        "This model is required for noun/verb identification in the BERT completeness module."
    )


def reset_nlp_for_testing() -> None:
    """Unload the cached spaCy pipeline.  Only call from test tear-down."""
    global _nlp
    _nlp = None


def _is_maskable(token: Any) -> bool:
    """Return True when this spaCy token is an eligible masking candidate."""
    if token.is_stop:
        return False
    if token.is_punct:
        return False
    if token.is_space:
        return False
    # Must contain at least one alphabetic character.
    if not any(ch.isalpha() for ch in token.text):
        return False
    if token.pos_ not in _MASKABLE_POS:
        return False
    # Skip auxiliary verbs (have, be, do, will, etc.)
    if token.pos_ == "VERB" and token.dep_ in _AUXILIARY_DEPS:
        return False
    # Single-character tokens are unlikely to be useful domain terms.
    if len(token.text) < 2:
        return False
    return True


def annotate_requirements(
    requirements: list[dict],
    *,
    max_sentences_per_requirement: int = 50,
) -> list[AnnotatedToken]:
    """POS-annotate a list of classified requirements.

    Parameters
    ----------
    requirements:
        Each dict must contain at least {"id": str, "requirement": str}.
    max_sentences_per_requirement:
        Safety cap; requirements with more sentences are truncated with a warning.

    Returns
    -------
    Flat list of AnnotatedToken objects covering every token in every sentence.
    Call get_maskable_tokens() on the result to filter to masking candidates only.
    """
    nlp = _get_nlp()
    results: list[AnnotatedToken] = []

    for req in requirements:
        req_id: str = req.get("id", "unknown")
        text: str = req.get("requirement", "")
        if not text.strip():
            continue

        doc = nlp(text)
        sentences = list(doc.sents)

        if len(sentences) > max_sentences_per_requirement:
            logger.warning(
                "Requirement '%s' has %d sentences; truncating to %d for BERT analysis.",
                req_id,
                len(sentences),
                max_sentences_per_requirement,
            )
            sentences = sentences[:max_sentences_per_requirement]

        for sent_idx, sent in enumerate(sentences):
            sentence_id = f"{req_id}:S{sent_idx:03d}"
            sentence_text = sent.text   # original text, never modified

            for tok_idx, token in enumerate(sent):
                results.append(
                    AnnotatedToken(
                        requirement_id=req_id,
                        sentence_id=sentence_id,
                        sentence=sentence_text,
                        sentence_index=sent_idx,
                        token=token.text,
                        token_index=tok_idx,
                        pos=token.pos_,
                        dep=token.dep_,
                        lemma=token.lemma_,
                        is_maskable=_is_maskable(token),
                    )
                )

    return results


def get_maskable_tokens(annotated: list[AnnotatedToken]) -> list[AnnotatedToken]:
    """Return only the tokens that are eligible for masking."""
    return [tok for tok in annotated if tok.is_maskable]
