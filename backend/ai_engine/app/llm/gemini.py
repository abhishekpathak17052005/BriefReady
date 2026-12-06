from functools import lru_cache

from langchain_google_genai import ChatGoogleGenerativeAI

from ai_engine.app.config.settings import get_ai_settings


@lru_cache
def get_gemini_model() -> ChatGoogleGenerativeAI:
    settings = get_ai_settings()
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        raise RuntimeError("GEMINI_API_KEY is not configured")
    return ChatGoogleGenerativeAI(
        model=settings.gemini_model,
        google_api_key=settings.gemini_api_key.get_secret_value(),
        temperature=settings.ai_temperature,
        max_tokens=settings.ai_max_output_tokens,
        max_retries=2,
    )


def structured_model(schema):
    # with_retry covers transient provider failures; max_retries above handles SDK retries.
    return get_gemini_model().with_structured_output(schema).with_retry(
        stop_after_attempt=3,
        wait_exponential_jitter=True,
    )
