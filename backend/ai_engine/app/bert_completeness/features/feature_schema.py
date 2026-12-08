"""Typed feature vector schema for the 13 research features.

Implements Table 1 from Luitel et al. (2023).  Feature ordering is stable and
explicit — the classifier training and inference code must both use this schema.

Feature definitions
-------------------
F1   POS tag of the masked word (integer-encoded)
F2   POS tag of the predicted word in the resulting sentence (integer-encoded)
F3   Boolean indicator: F1 == F2 (1 if match, 0 otherwise)
F4   Character length of the masked word
F5   Character length of the prediction
F6   Ratio between shorter and longer word lengths (shorter / longer)
F7   BERT prediction confidence score (softmax probability)
F8   Levenshtein distance between masked word and prediction
F9   Cosine similarity of GloVe 50-dim word embeddings
F10  Quantile bucket of prediction frequency across all BERT predictions (0–9)
F11  Quantile bucket of prediction frequency in the domain corpus (0–9)
F12  Average normalised TF-IDF rank in the domain corpus
F13  Maximum normalised TF-IDF rank in the domain corpus

Quantile buckets (F10, F11)
----------------------------
- 0 = most frequent (top 10 %), 9 = least frequent (bottom 10 %).
- Ties are assigned the lower bucket number (consistent with the paper).

Missing values
--------------
When corpus statistics are unavailable (F11, F12, F13), the corresponding
fields are set to MISSING_VALUE = -1.0.  The classifier must have been trained
with the same MISSING_VALUE convention — see classifier/training.py.
"""

from __future__ import annotations

from dataclasses import dataclass

MISSING_VALUE: float = -1.0

# POS tag → integer encoding.  Unknown/other tags map to 0.
_POS_ENCODING: dict[str, int] = {
    "NOUN":  1,
    "VERB":  2,
    "PROPN": 3,
    "ADJ":   4,
    "ADV":   5,
    "NUM":   6,
    "X":     7,
}


def encode_pos(pos_tag: str) -> int:
    """Encode a spaCy coarse POS tag as an integer."""
    return _POS_ENCODING.get(pos_tag.upper(), 0)


# Stable feature name order — matches the column order in the training matrix.
FEATURE_NAMES: list[str] = [
    "f1_masked_pos",
    "f2_predicted_pos",
    "f3_pos_match",
    "f4_masked_length",
    "f5_predicted_length",
    "f6_length_ratio",
    "f7_bert_probability",
    "f8_levenshtein",
    "f9_glove_cosine",
    "f10_prediction_freq_bucket",
    "f11_corpus_freq_bucket",
    "f12_avg_tfidf_rank",
    "f13_max_tfidf_rank",
]

FEATURE_SCHEMA_VERSION = "1.0.0"


@dataclass
class FeatureVector:
    """Typed container for one prediction's 13 features.

    Use .to_list() to get the ordered numeric vector for the classifier.
    """

    f1_masked_pos: float              # integer-encoded POS of masked word
    f2_predicted_pos: float           # integer-encoded POS of predicted word
    f3_pos_match: float               # 1.0 if f1 == f2, else 0.0
    f4_masked_length: float           # character length of masked word
    f5_predicted_length: float        # character length of prediction
    f6_length_ratio: float            # shorter / longer length
    f7_bert_probability: float        # BERT softmax confidence score
    f8_levenshtein: float             # Levenshtein distance
    f9_glove_cosine: float            # GloVe cosine similarity; MISSING_VALUE if unavailable
    f10_prediction_freq_bucket: float  # 0–9 quantile; 0 = most frequent
    f11_corpus_freq_bucket: float     # 0–9 quantile; MISSING_VALUE if corpus unavailable
    f12_avg_tfidf_rank: float         # normalised [0,1]; MISSING_VALUE if unavailable
    f13_max_tfidf_rank: float         # normalised [0,1]; MISSING_VALUE if unavailable

    def to_list(self) -> list[float]:
        """Return features in the stable order defined by FEATURE_NAMES."""
        return [
            self.f1_masked_pos,
            self.f2_predicted_pos,
            self.f3_pos_match,
            self.f4_masked_length,
            self.f5_predicted_length,
            self.f6_length_ratio,
            self.f7_bert_probability,
            self.f8_levenshtein,
            self.f9_glove_cosine,
            self.f10_prediction_freq_bucket,
            self.f11_corpus_freq_bucket,
            self.f12_avg_tfidf_rank,
            self.f13_max_tfidf_rank,
        ]
