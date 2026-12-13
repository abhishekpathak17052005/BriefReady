from functools import lru_cache
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class AISettings(BaseSettings):
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_temperature: float = 0.2
    ai_max_output_tokens: int = 8192

    # Groq — third-tier fallback when both Gemini models are unavailable
    groq_api_key: SecretStr | None = None
    groq_model: str = "openai/gpt-oss-120b"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


@lru_cache
def get_ai_settings() -> AISettings:
    return AISettings()
