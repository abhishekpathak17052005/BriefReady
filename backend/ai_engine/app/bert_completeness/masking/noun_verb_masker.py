"""Noun and verb masking for BERT MLM inference.

For each eligible token (noun, proper noun, or main verb) identified by NLP
preprocessing, this module produces one masked sentence where only that single
token is replaced by BERT's [MASK] token.  All surrounding tokens remain at
their original surface forms, preserving sentence context.

Alignment with Luitel et al. (2023)
------------------------------------
- One token is masked at a time.
- Original sentences are never modified.
- Each MaskedInput records the original word, POS tag, and lemma for downstream
  provenance and feature extraction.
- WordPiece alignment: masking is done at the raw-text level (replace word in the
  string), so BERT receives the same string it would receive for normal inference.
  The tokeniser then converts [MASK] to the mask_token_id automatically.

Example
-------
Original:  "The system shall generate reports on inventory levels."
Masked 1:  "The system shall [MASK] reports on inventory levels."
Masked 2:  "The system shall generate [MASK] on inventory levels."
Masked 3:  "The system shall generate reports on [MASK] levels."
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from ai_engine.app.bert_completeness.nlp.preprocessing import AnnotatedToken

logger = logging.getLogger(__name__)

MASK_TOKEN = "[MASK]"


@dataclass(frozen=True)
class MaskedInput:
    """One masked sentence ready for BERT inference."""

    requirement_id: str
    sentence_id: str
    original_sentence: str    # the unchanged source sentence
    masked_sentence: str      # sentence with exactly one token replaced by [MASK]
    masked_word: str          # original surface form of the masked token
    masked_pos: str           # coarse POS tag
    masked_lemma: str


def _replace_first_occurrence(sentence: str, word: str) -> str | None:
    """Replace the first occurrence of `word` as a standalone token with [MASK].

    Uses character-boundary checks to avoid partial replacements inside longer
    tokens (e.g. avoiding replacing 'report' inside 'reports').

    Returns None when the word cannot be reliably located.
    """
    idx = 0
    while idx < len(sentence):
        pos = sentence.find(word, idx)
        if pos < 0:
            break
        end = pos + len(word)
        # Left boundary: start of string or non-alphanumeric / non-hyphen character.
        left_ok = pos == 0 or not (sentence[pos - 1].isalnum() or sentence[pos - 1] in ("_", "-"))
        # Right boundary: end of string or non-alphanumeric / non-hyphen character.
        right_ok = end >= len(sentence) or not (sentence[end].isalnum() or sentence[end] in ("_", "-"))
        if left_ok and right_ok:
            return sentence[:pos] + MASK_TOKEN + sentence[end:]
        idx = pos + 1
    return None


def build_masked_inputs(
    maskable_tokens: list[AnnotatedToken],
    *,
    max_masks: int = 200,
) -> list[MaskedInput]:
    """Produce one MaskedInput per maskable token, up to max_masks total.

    Parameters
    ----------
    maskable_tokens:
        Filtered output from preprocessing.get_maskable_tokens().
    max_masks:
        Hard cap on total masks for this request (bounded processing).

    Returns
    -------
    List of MaskedInput objects, one per noun/verb/propn token.
    """
    results: list[MaskedInput] = []

    for token in maskable_tokens:
        if len(results) >= max_masks:
            logger.info(
                "Reached max_masks=%d; stopping masking after %d inputs.",
                max_masks, len(results),
            )
            break

        masked_sentence = _replace_first_occurrence(token.sentence, token.token)
        if masked_sentence is None:
            logger.debug(
                "Could not reliably locate token '%s' in sentence for requirement '%s'; skipping.",
                token.token, token.requirement_id,
            )
            continue

        # Sanity: exactly one [MASK] in the produced sentence.
        if masked_sentence.count(MASK_TOKEN) != 1:
            logger.warning(
                "Produced %d [MASK] tokens for token '%s' in requirement '%s'; skipping.",
                masked_sentence.count(MASK_TOKEN), token.token, token.requirement_id,
            )
            continue

        results.append(
            MaskedInput(
                requirement_id=token.requirement_id,
                sentence_id=token.sentence_id,
                original_sentence=token.sentence,
                masked_sentence=masked_sentence,
                masked_word=token.token,
                masked_pos=token.pos,
                masked_lemma=token.lemma,
            )
        )

    return results
