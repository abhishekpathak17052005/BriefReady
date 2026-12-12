from functools import lru_cache

from langchain_google_genai import ChatGoogleGenerativeAI

from ai_engine.app.config.settings import get_ai_settings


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
        timeout=30,
        request_timeout=30,
    )


@lru_cache
def get_gemini_model() -> ChatGoogleGenerativeAI:
    return _build_gemini_model(get_ai_settings().gemini_model)


def structured_model(schema):
    primary = get_gemini_model().with_structured_output(schema).with_retry(
        stop_after_attempt=2,
        wait_exponential_jitter=True,
    )
    settings = get_ai_settings()
    # Keep the fallback on a currently supported model; 2.5 access is no longer
    # reliable for new projects and can turn primary-provider retries into a 503.
    fallback_model = "gemini-3.8-flash"
    if settings.gemini_model != fallback_model:
        fallback = _build_gemini_model(fallback_model).with_structured_output(schema).with_retry(
            stop_after_attempt=2,
            wait_exponential_jitter=True,
        )
        return primary.with_fallbacks([fallback])
    return primary
