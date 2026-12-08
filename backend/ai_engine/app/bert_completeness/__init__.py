"""BERT-based requirements completeness analysis module.

Implements the methodology from:
  Luitel, Hassani, Sabetzadeh (2023) — https://arxiv.org/abs/2308.03784
  "Improving Requirements Completeness: Automated Assistance through Large Language Models"

BERT's Masked Language Model proposes alternative terms for nouns and verbs found in
requirements text.  Terms absent from the original specification are candidate
indicators of potentially missing terminology.

IMPORTANT: Candidates are suggestions for human review — never confirmed requirements.
"""
