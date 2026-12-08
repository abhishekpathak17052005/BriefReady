"""Lazy singleton loader for the BERT checkpoint.

Loads bert-base-cased through Hugging Face Transformers using
AutoModelForMaskedLM — the Masked Language Model head required by the
Luitel et al. (2023) completeness methodology.

Design decisions
----------------
- Lazy singleton: the checkpoint is loaded once on first use, not at import time
  or during every request.
- Thread-safe initialisation via a module-level lock so concurrent async tasks do
  not trigger a double load.
- CPU / CUDA / MPS selection via BERT_DEVICE=auto|cpu|cuda|mps.
- Offline loading: once the checkpoint is in BERT_MODEL_CACHE_DIR, no network
  access is needed.
- Cached failure: a failed load stores the error message and surfaces it on
  subsequent calls rather than retrying the expensive checkpoint download.
- Clear errors: missing checkpoint, misconfigured device, and OOM conditions each
  produce a BertLoadError with an actionable message.
- Module-level AutoTokenizer / AutoModelForMaskedLM are exposed so unit tests
  can patch them without importing the full HF stack.
"""

from __future__ import annotations

import logging
import threading
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # pragma: no cover
    import torch
    from transformers import AutoModelForMaskedLM, AutoTokenizer

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_model: "AutoModelForMaskedLM | None" = None
_tokenizer: "AutoTokenizer | None" = None
_device: "torch.device | None" = None
_load_error: str | None = None   # cached failure — do not retry on every request

# Exposed at module level so unit tests can patch them directly.
AutoTokenizer = None          # type: ignore[assignment]
AutoModelForMaskedLM = None   # type: ignore[assignment]


def _ensure_imports() -> None:
    """Import heavy HF classes once and store them on the module for testability."""
    global AutoTokenizer, AutoModelForMaskedLM
    if AutoTokenizer is not None:
        return
    try:
        from transformers import AutoModelForMaskedLM as _M  # noqa: N814
        from transformers import AutoTokenizer as _T  # noqa: N814
        AutoTokenizer = _T
        AutoModelForMaskedLM = _M
    except ImportError as exc:
        raise ImportError(
            "transformers is required for BERT completeness analysis. "
            "Install: pip install transformers torch"
        ) from exc


class BertLoadError(RuntimeError):
    """Raised when the BERT checkpoint cannot be loaded."""


def _resolve_device(device_str: str) -> "torch.device":
    import torch

    s = device_str.strip().lower()
    if s == "auto":
        if torch.cuda.is_available():
            return torch.device("cuda")
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return torch.device("mps")
        return torch.device("cpu")
    return torch.device(s)


def _load(model_name: str, cache_dir: str | None, device_str: str) -> None:
    """Load checkpoint into module globals. Called once, inside _lock."""
    global _model, _tokenizer, _device, _load_error

    try:
        import torch  # noqa: F401
        _ensure_imports()
    except ImportError as exc:
        msg = (
            "transformers and torch are required for BERT completeness analysis. "
            "Install them: pip install transformers torch"
        )
        _load_error = msg
        raise BertLoadError(msg) from exc

    logger.info("Loading BERT checkpoint '%s' …", model_name)

    try:
        tokenizer = AutoTokenizer.from_pretrained(  # type: ignore[union-attr]
            model_name,
            cache_dir=cache_dir or None,
            local_files_only=False,
        )
    except Exception as exc:
        msg = (
            f"Failed to load BERT tokenizer for '{model_name}'. "
            f"If running offline, ensure the checkpoint is cached in "
            f"BERT_MODEL_CACHE_DIR. Error: {exc}"
        )
        _load_error = msg
        raise BertLoadError(msg) from exc

    try:
        model = AutoModelForMaskedLM.from_pretrained(  # type: ignore[union-attr]
            model_name,
            cache_dir=cache_dir or None,
            local_files_only=False,
        )
    except Exception as exc:
        msg = f"Failed to load BERT model for '{model_name}'. Error: {exc}"
        _load_error = msg
        raise BertLoadError(msg) from exc

    try:
        device = _resolve_device(device_str)
    except Exception as exc:
        msg = f"Cannot resolve BERT device '{device_str}': {exc}"
        _load_error = msg
        raise BertLoadError(msg) from exc

    try:
        model = model.to(device)
    except Exception as exc:
        msg = (
            f"Failed to move BERT model to device '{device}'. "
            f"If you requested CUDA but it is unavailable, set BERT_DEVICE=cpu. "
            f"Error: {exc}"
        )
        _load_error = msg
        raise BertLoadError(msg) from exc

    model.eval()
    _tokenizer = tokenizer
    _device = device
    _model = model
    _load_error = None
    logger.info("BERT checkpoint '%s' loaded on %s.", model_name, device)


def get_bert(
    *,
    model_name: str = "bert-base-cased",
    cache_dir: str | None = None,
    device: str = "auto",
) -> "tuple[AutoModelForMaskedLM, AutoTokenizer, torch.device]":
    """Return (model, tokenizer, device), loading the checkpoint once if needed."""
    global _model, _tokenizer, _device

    if _model is not None and _tokenizer is not None and _device is not None:
        return _model, _tokenizer, _device

    if _load_error is not None:
        raise BertLoadError(_load_error)

    with _lock:
        if _model is not None and _tokenizer is not None and _device is not None:
            return _model, _tokenizer, _device
        if _load_error is not None:
            raise BertLoadError(_load_error)
        _load(model_name, cache_dir, device)

    assert _model is not None and _tokenizer is not None and _device is not None
    return _model, _tokenizer, _device


def is_loaded() -> bool:
    return _model is not None


def reset_for_testing() -> None:
    """Unload the singleton. Only call from test tear-down."""
    global _model, _tokenizer, _device, _load_error, AutoTokenizer, AutoModelForMaskedLM
    with _lock:
        _model = None
        _tokenizer = None
        _device = None
        _load_error = None
        AutoTokenizer = None          # type: ignore[assignment]
        AutoModelForMaskedLM = None   # type: ignore[assignment]
