"""Settings for the BERT completeness module.

All settings are read from environment variables (via the backend .env file).
Defaults are conservative: the module is DISABLED by default and must be
explicitly enabled after the BERT checkpoint and spaCy model are confirmed
to be available.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class BertCompletenessSettings(BaseSettings):
    # Feature toggle — disabled by default until all artifacts are validated.
    bert_completeness_enabled: bool = False

    # Hugging Face checkpoint.  MUST be bert-base-cased per the paper.
    bert_model_name: str = "bert-base-cased"

    # Optional: local directory where HF Transformers caches the checkpoint.
    # Leave empty to use the HF default cache (~/.cache/huggingface).
    bert_model_cache_dir: str = ""

    # Device selection: auto | cpu | cuda | mps
    bert_device: str = "auto"

    # Number of top-k predictions per masked word (paper default: 15).
    bert_top_k: int = 15

    # Number of masked sentences to process per BERT forward pass.
    bert_batch_size: int = 16

    # Maximum BERT sequence length.  Sentences exceeding this are skipped.
    bert_max_sequence_length: int = 512

    # Filtering mode: strict | balanced | lenient
    bert_filter_mode: str = "balanced"

    # Path to the trained classifier .joblib artifact.
    # Leave empty to use the most recent artifact in artifacts/bert_completeness/.
    bert_classifier_path: str = ""

    # Path to domain corpus directory or file.
    bert_domain_corpus_path: str = ""

    # Path to glove.6B.50d.txt for feature F9.
    bert_glove_path: str = ""

    # Maximum inference wall-clock time (seconds).
    bert_inference_timeout: int = 30

    # Maximum sentences read from each classified requirement.
    bert_max_sentences_per_requirement: int = 10

    # Hard cap on masked positions per request (bounded processing).
    bert_max_masks_per_request: int = 40

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("bert_filter_mode")
    @classmethod
    def _validate_filter_mode(cls, v: str) -> str:
        allowed = {"strict", "balanced", "lenient"}
        if v not in allowed:
            raise ValueError(f"bert_filter_mode must be one of {allowed}")
        return v

    @field_validator("bert_model_name")
    @classmethod
    def _validate_model_name(cls, v: str) -> str:
        if v != "bert-base-cased":
            import warnings
            warnings.warn(
                f"bert_model_name is set to '{v}' instead of the paper's 'bert-base-cased'. "
                "Using a different model changes behaviour relative to the research methodology.",
                UserWarning,
                stacklevel=2,
            )
        return v


@lru_cache
def get_bert_settings() -> BertCompletenessSettings:
    return BertCompletenessSettings()
