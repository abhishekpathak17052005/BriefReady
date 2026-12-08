"""Load and cache the trained relevance classifier artifact.

The classifier is serialised by scripts/bert_completeness/train_filter.py as a
joblib file containing:
  {
    "model":           sklearn estimator,
    "model_type":      str,                 # e.g. "RandomForest"
    "feature_schema":  str,                 # feature schema version
    "training_info":   dict,
    "evaluation":      dict,
    "created_at":      str,
    "version":         str,
    "filtering_mode":  str,                 # "strict" | "balanced" | "lenient"
  }

Feature-schema version is verified on load: a mismatch raises
ClassifierCompatibilityError rather than silently producing wrong predictions.

If no classifier file is available the loader returns None cleanly.
The calling service logs the absence and skips ML filtering — it does NOT
fall back to a heuristic and claim ML filtering was applied.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_classifier_artifact: dict[str, Any] | None = None
_classifier_path_loaded: str | None = None
_load_attempted: bool = False


class ClassifierCompatibilityError(RuntimeError):
    """Raised when the loaded artifact is incompatible with the current feature schema."""


_ARTIFACTS_DIR = (
    Path(__file__).resolve().parents[6]
    / "artifacts" / "bert_completeness"
)


def _default_classifier_path() -> Path | None:
    """Return the most recently created classifier artifact, if any."""
    if not _ARTIFACTS_DIR.exists():
        return None
    candidates = sorted(_ARTIFACTS_DIR.glob("classifier_*.joblib"), reverse=True)
    return candidates[0] if candidates else None


def load_classifier(
    classifier_path: str | None = None,
) -> dict[str, Any] | None:
    """Load the classifier artifact, returning None when unavailable.

    Parameters
    ----------
    classifier_path:
        Explicit path to the .joblib artifact.  When None, the most recently
        created artifact in artifacts/bert_completeness/ is used.

    Returns
    -------
    Artifact dict or None.  Raises ClassifierCompatibilityError on schema mismatch.
    """
    global _classifier_artifact, _classifier_path_loaded, _load_attempted

    with _lock:
        # Already loaded (or already attempted and failed).
        if _load_attempted:
            return _classifier_artifact

        _load_attempted = True

        # Determine path.
        path: Path | None
        if classifier_path:
            path = Path(classifier_path)
        else:
            path = _default_classifier_path()

        if path is None or not path.exists():
            logger.info(
                "No BERT classifier artifact found.  ML filtering will be skipped. "
                "Train a classifier with: python scripts/bert_completeness/train_filter.py"
            )
            return None

        try:
            import joblib
        except ImportError as exc:
            logger.warning(
                "joblib is required to load the BERT classifier: %s", exc
            )
            return None

        try:
            artifact = joblib.load(path)
        except Exception as exc:
            logger.warning("Failed to load classifier from '%s': %s", path, exc)
            return None

        # Verify feature schema version.
        from ai_engine.app.bert_completeness.features.feature_schema import FEATURE_SCHEMA_VERSION

        artifact_schema = artifact.get("feature_schema", "")
        if artifact_schema != FEATURE_SCHEMA_VERSION:
            msg = (
                f"Classifier artifact at '{path}' was trained with feature schema "
                f"'{artifact_schema}' but the current schema is '{FEATURE_SCHEMA_VERSION}'. "
                f"Retrain the classifier with: python scripts/bert_completeness/train_filter.py"
            )
            raise ClassifierCompatibilityError(msg)

        _classifier_artifact = artifact
        _classifier_path_loaded = str(path)
        logger.info(
            "Loaded BERT classifier: type=%s, mode=%s, version=%s from '%s'.",
            artifact.get("model_type"),
            artifact.get("filtering_mode"),
            artifact.get("version"),
            path,
        )
        return artifact


def get_classifier() -> dict[str, Any] | None:
    """Return the cached classifier artifact (loads it on first call)."""
    return load_classifier()


def classifier_available() -> bool:
    """Return True when a compatible classifier artifact has been loaded."""
    return _classifier_artifact is not None


def reset_for_testing() -> None:
    """Reset loader state.  Only call from test tear-down."""
    global _classifier_artifact, _classifier_path_loaded, _load_attempted
    with _lock:
        _classifier_artifact = None
        _classifier_path_loaded = None
        _load_attempted = False
