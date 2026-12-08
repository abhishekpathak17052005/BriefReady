"""BERT Masked Language Model prediction.

For each masked sentence produced by the masking stage, this module runs BERT's
MLM head and returns the top-k predicted tokens for the [MASK] position.

Alignment with Luitel et al. (2023)
------------------------------------
- Default top-k = 15 predictions per masked word (matches the paper's setting).
- Predictions are batched for throughput; per-input alignment is maintained.
- Each prediction carries full provenance: requirement_id, sentence, masked word,
  POS tag, rank, and probability.
- WordPiece fragments (## tokens) are explicitly excluded — they are not complete
  domain terms.
- Special tokens [CLS], [SEP], [UNK], [PAD] are excluded.
- Purely non-alphabetic predictions (numbers, bare punctuation) are excluded.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BertPrediction:
    """One top-k candidate predicted by BERT for a single masked position."""

    requirement_id: str
    sentence_id: str
    sentence: str            # original unchanged sentence
    masked_word: str         # surface form that was replaced by [MASK]
    masked_pos: str          # spaCy coarse POS tag: NOUN, VERB, PROPN
    masked_lemma: str
    prediction: str          # predicted token (whole word, not a fragment)
    prediction_probability: float
    prediction_rank: int     # 1-indexed; 1 = highest probability


@dataclass
class MaskedInput:
    """One masked sentence ready for BERT inference.

    This dataclass mirrors the one in noun_verb_masker but lives here so the
    predictor is importable without pulling in the full NLP stack.
    """

    requirement_id: str
    sentence_id: str
    original_sentence: str
    masked_sentence: str
    masked_word: str
    masked_pos: str
    masked_lemma: str


def _is_valid_prediction(token: str) -> bool:
    """Return False for WordPiece fragments, special tokens, and non-words."""
    if not token or not token.strip():
        return False
    # WordPiece continuation sub-tokens (e.g. '##ing')
    if token.startswith("##"):
        return False
    # Special tokens
    if token.startswith("[") and token.endswith("]"):
        return False
    # Must contain at least one alphabetic character
    if not any(ch.isalpha() for ch in token):
        return False
    return True


def predict_masked_tokens(
    masked_inputs: list[MaskedInput],
    *,
    top_k: int = 15,
    batch_size: int = 16,
    model_name: str = "bert-base-cased",
    cache_dir: str | None = None,
    device: str = "auto",
    max_sequence_length: int = 512,
) -> list[BertPrediction]:
    """Run BERT inference on batches of masked inputs and return top-k predictions.

    Parameters
    ----------
    masked_inputs:
        Outputs from noun_verb_masker.  Each item corresponds to one [MASK] position.
    top_k:
        Number of valid predictions to generate per masked position.  Paper uses 15.
    batch_size:
        Masked sentences to process per forward pass.
    max_sequence_length:
        Sequences that tokenise longer than this are skipped with a warning to
        prevent OOM and [MASK] misalignment after truncation.

    Returns
    -------
    Flat list of BertPrediction objects ordered by (input index, rank).
    """
    if not masked_inputs:
        return []

    try:
        import torch
        from torch.nn.functional import softmax
    except ImportError as exc:
        raise RuntimeError(
            "torch is required for BERT predictions. Install: pip install torch"
        ) from exc

    from ai_engine.app.bert_completeness.bert.model import get_bert

    model, tokenizer, dev = get_bert(
        model_name=model_name,
        cache_dir=cache_dir,
        device=device,
    )

    predictions: list[BertPrediction] = []
    mask_token_id: int = tokenizer.mask_token_id  # type: ignore[assignment]

    for batch_start in range(0, len(masked_inputs), batch_size):
        batch = masked_inputs[batch_start: batch_start + batch_size]

        # Tokenise each sentence independently to find each [MASK] position.
        encodings: list[tuple] = []
        for item in batch:
            enc = tokenizer(
                item.masked_sentence,
                return_tensors="pt",
                truncation=True,
                max_length=max_sequence_length,
                padding=False,
            )
            ids: list[int] = enc["input_ids"][0].tolist()

            if enc["input_ids"].shape[1] >= max_sequence_length:
                logger.warning(
                    "Masked sentence for requirement '%s' exceeds max_sequence_length=%d; "
                    "skipping to avoid [MASK] misalignment.",
                    item.requirement_id,
                    max_sequence_length,
                )
                continue

            if mask_token_id not in ids:
                logger.warning(
                    "Masked sentence for requirement '%s' lost its [MASK] token "
                    "after tokenisation; skipping.",
                    item.requirement_id,
                )
                continue

            encodings.append((enc, ids, item))

        if not encodings:
            continue

        # Pad all encodings in this sub-batch to equal length.
        max_len = max(enc["input_ids"].shape[1] for enc, _, _ in encodings)
        input_ids_list = []
        attention_mask_list = []
        for enc, _, _ in encodings:
            ids_t = enc["input_ids"]           # (1, seq_len)
            attn_t = enc["attention_mask"]
            pad_len = max_len - ids_t.shape[1]
            if pad_len > 0:
                pad_ids = torch.full((1, pad_len), tokenizer.pad_token_id, dtype=torch.long)
                pad_attn = torch.zeros((1, pad_len), dtype=torch.long)
                ids_t = torch.cat([ids_t, pad_ids], dim=1)
                attn_t = torch.cat([attn_t, pad_attn], dim=1)
            input_ids_list.append(ids_t)
            attention_mask_list.append(attn_t)

        input_ids = torch.cat(input_ids_list, dim=0).to(dev)        # (B, max_len)
        attention_mask = torch.cat(attention_mask_list, dim=0).to(dev)

        with torch.inference_mode():
            logits = model(input_ids=input_ids, attention_mask=attention_mask).logits
            # logits: (B, seq_len, vocab_size)

        probs = softmax(logits, dim=-1)   # (B, seq_len, vocab_size)

        for batch_idx, (enc, ids, item) in enumerate(encodings):
            mask_positions = [i for i, t in enumerate(ids) if t == mask_token_id]
            if len(mask_positions) != 1:
                logger.warning(
                    "Expected exactly one [MASK] token for requirement '%s'; "
                    "found %d.  Skipping.",
                    item.requirement_id,
                    len(mask_positions),
                )
                continue

            mask_pos = mask_positions[0]
            token_probs = probs[batch_idx, mask_pos]   # (vocab_size,)

            # Fetch more candidates than top_k so invalid tokens can be filtered out.
            fetch_k = min(top_k * 4, int(token_probs.shape[0]))
            top_values, top_indices = torch.topk(token_probs, fetch_k)

            rank = 1
            for prob_tensor, token_idx_tensor in zip(top_values, top_indices):
                if rank > top_k:
                    break
                token = tokenizer.convert_ids_to_tokens(int(token_idx_tensor))
                if not _is_valid_prediction(token):
                    continue
                predictions.append(
                    BertPrediction(
                        requirement_id=item.requirement_id,
                        sentence_id=item.sentence_id,
                        sentence=item.original_sentence,
                        masked_word=item.masked_word,
                        masked_pos=item.masked_pos,
                        masked_lemma=item.masked_lemma,
                        prediction=token,
                        prediction_probability=float(prob_tensor),
                        prediction_rank=rank,
                    )
                )
                rank += 1

    return predictions
