#!/usr/bin/env python
"""Download and cache the bert-base-cased checkpoint and GloVe 50d vectors.

Run this once before enabling BERT_COMPLETENESS_ENABLED=true.

Usage
-----
  cd backend
  python scripts/bert_completeness/download_model.py

The script downloads:
  1. bert-base-cased from Hugging Face (AutoTokenizer + AutoModelForMaskedLM).
  2. GloVe 6B 50d vectors from Stanford NLP (required for feature F9).
  3. Verifies a spaCy English model is installed.

Environment variables read from .env:
  BERT_MODEL_NAME        default: bert-base-cased
  BERT_MODEL_CACHE_DIR   default: HF default cache
  BERT_GLOVE_PATH        default: artifacts/bert_completeness/glove.6B.50d.txt
"""

from __future__ import annotations

import os
import sys
import urllib.request
import zipfile
from pathlib import Path

# Allow running from the backend directory.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai_engine.app.bert_completeness.config import get_bert_settings

GLOVE_URL = "https://nlp.stanford.edu/data/glove.6B.zip"
ARTIFACTS_DIR = Path(__file__).resolve().parents[2] / "artifacts" / "bert_completeness"


def download_bert() -> None:
    settings = get_bert_settings()
    model_name = settings.bert_model_name
    cache_dir = settings.bert_model_cache_dir or None

    print(f"Downloading BERT checkpoint: {model_name}")
    try:
        from transformers import AutoModelForMaskedLM, AutoTokenizer
        AutoTokenizer.from_pretrained(model_name, cache_dir=cache_dir)
        AutoModelForMaskedLM.from_pretrained(model_name, cache_dir=cache_dir)
        print(f"  ✓ {model_name} downloaded successfully.")
    except ImportError:
        print("  ✗ transformers is not installed.  Run: pip install transformers torch")
        sys.exit(1)
    except Exception as exc:
        print(f"  ✗ Failed: {exc}")
        sys.exit(1)


def download_glove() -> None:
    settings = get_bert_settings()
    glove_path = Path(settings.bert_glove_path) if settings.bert_glove_path else None
    if glove_path is None:
        glove_path = ARTIFACTS_DIR / "glove.6B.50d.txt"

    if glove_path.exists():
        print(f"  ✓ GloVe vectors already present at {glove_path}")
        return

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = ARTIFACTS_DIR / "glove.6B.zip"

    print(f"Downloading GloVe 6B vectors from {GLOVE_URL} …")
    print("  (This is ~822 MB.  Press Ctrl+C to skip.)")
    try:
        def _progress(block_num: int, block_size: int, total_size: int) -> None:
            downloaded = block_num * block_size
            if total_size > 0:
                pct = min(downloaded / total_size * 100, 100)
                print(f"\r  {pct:.1f}%", end="", flush=True)

        urllib.request.urlretrieve(GLOVE_URL, zip_path, reporthook=_progress)
        print()
        print("  Extracting glove.6B.50d.txt …")
        with zipfile.ZipFile(zip_path) as zf:
            zf.extract("glove.6B.50d.txt", ARTIFACTS_DIR)
        zip_path.unlink()
        print(f"  ✓ GloVe vectors saved to {glove_path}")
    except KeyboardInterrupt:
        print("\n  Skipped GloVe download.  Feature F9 will return MISSING_VALUE.")
    except Exception as exc:
        print(f"\n  ✗ Failed: {exc}")


def check_spacy() -> None:
    print("Checking spaCy English model …")
    try:
        import spacy
        for model_name in ["en_core_web_trf", "en_core_web_lg", "en_core_web_md", "en_core_web_sm"]:
            try:
                spacy.load(model_name)
                print(f"  ✓ spaCy model '{model_name}' is available.")
                return
            except OSError:
                continue
        print("  ✗ No spaCy English model found.  Install one with:")
        print("       python -m spacy download en_core_web_sm")
        print("    or for better accuracy:")
        print("       python -m spacy download en_core_web_md")
    except ImportError:
        print("  ✗ spaCy is not installed.  Run: pip install spacy")


if __name__ == "__main__":
    download_bert()
    download_glove()
    check_spacy()
    print("\nSetup complete.  Set BERT_COMPLETENESS_ENABLED=true in .env to activate.")
