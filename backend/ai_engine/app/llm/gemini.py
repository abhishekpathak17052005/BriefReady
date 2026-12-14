"""AI model provider chain.

Fallback order for every structured-output call:

  Tier 1 — gemini-3.5-flash-lite   (primary: fast, low-latency)
  Tier 2 — gemini-3.8-flash        (Gemini fallback: more capable, kicks in on 503/quota)
  Tier 3 — Groq openai/gpt-oss-120b (last resort: very fast ~1s, used when both Gemini tiers fail)

Each tier retries twice with exponential jitter before the chain advances to the next provider.
Groq uses json_mode structured output because its models don't support tool-calling reliably.
"""

from __future__ import annotations

import json
import logging
from functools import lru_cache

from langchain_core.runnables import RunnableLambda
from langchain_google_genai import ChatGoogleGenerativeAI

from ai_engine.app.config.settings import get_ai_settings

logger = logging.getLogger(__name__)

_GEMINI_FALLBACK_MODEL = "gemini-3.8-flash"


# ---------------------------------------------------------------------------
# Gemini
# ---------------------------------------------------------------------------

@lru_cache
def _build_gemini_model(model_name: str) -> ChatGoogleGenerativeAI:
    settings = get_ai_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        raise RuntimeError("GEMINI_API_KEY is not configured")
    return ChatGoogleGenerativeAI(
        model=model_name,
        google_api_key=settings.gemini_api_key.get_secret_value(),
        temperature=settings.ai_temperature,
        max_tokens=settings.ai_max_output_tokens,
        max_retries=1,
        timeout=40,
        request_timeout=40,
    )


@lru_cache
def get_gemini_model() -> ChatGoogleGenerativeAI:
    return _build_gemini_model(get_ai_settings().gemini_model)


# ---------------------------------------------------------------------------
# Groq
# ---------------------------------------------------------------------------

def _build_groq_chain(schema):
    """Return a Groq structured-output chain or None if Groq is not configured."""
    settings = get_ai_settings()
    if settings.groq_api_key is None or not settings.groq_api_key.get_secret_value().strip():
        return None
    try:
        from langchain_groq import ChatGroq
    except ImportError:
        logger.warning("langchain-groq is not installed; Groq fallback unavailable. "
                       "Install with: pip install langchain-groq")
        return None

    try:
        llm = ChatGroq(
            api_key=settings.groq_api_key.get_secret_value(),
            model=settings.groq_model,
            temperature=0,                   # json_mode works best with deterministic output
            max_tokens=settings.ai_max_output_tokens,
            timeout=30,
        )
        # Groq json_mode requires schema instructions in the prompt so PydanticOutputParser matches exact field names
        schema_json = json.dumps(schema.model_json_schema(), ensure_ascii=False)

        def _with_groq_schema_prompt(inp):
            instruction = (
                "Return ONLY a valid JSON object matching this exact JSON Schema "
                "(do not invent or rename keys):\n"
                f"{schema_json}\n\n"
            )
            if isinstance(inp, str):
                return f"{instruction}{inp}"
            return inp

        return (
            RunnableLambda(_with_groq_schema_prompt)
            | llm.with_structured_output(schema, method="json_mode")
        ).with_retry(
            stop_after_attempt=2,
            wait_exponential_jitter=True,
        )
    except Exception as exc:
        logger.warning("Failed to build Groq chain: %s", exc)
        return None


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

@lru_cache(maxsize=64)
def structured_model(schema):
    """Return a three-tier fallback chain for structured AI output.

    Tier 1  gemini-3.5-flash-lite — fast primary
    Tier 2  gemini-3.8-flash      — reliable Gemini fallback
    Tier 3  Groq (gpt-oss-120b)   — last resort, ~1s latency
    """
    settings = get_ai_settings()

    # Tier 1 — primary Gemini
    primary = get_gemini_model().with_structured_output(schema).with_retry(
        stop_after_attempt=2,
        wait_exponential_jitter=True,
    )

    fallbacks = []

    # Tier 2 — second Gemini model (skip if primary IS already the fallback model)
    if settings.gemini_model != _GEMINI_FALLBACK_MODEL:
        gemini_fallback = _build_gemini_model(_GEMINI_FALLBACK_MODEL).with_structured_output(schema).with_retry(
            stop_after_attempt=2,
            wait_exponential_jitter=True,
        )
        fallbacks.append(gemini_fallback)

    # Tier 3 — Groq (built lazily; returns None if unconfigured)
    groq_chain = _build_groq_chain(schema)
    if groq_chain is not None:
        fallbacks.append(groq_chain)

    if fallbacks:
        return primary.with_fallbacks(fallbacks)
    return primary
