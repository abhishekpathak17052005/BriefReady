"""Application configuration loaded from environment variables / .env file."""

from functools import lru_cache
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # App
    app_name: str = "BriefReady"
    app_env: str = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    # CORS – comma-separated in .env, e.g. "http://localhost:5173,http://localhost:3000"
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://localhost:3000"]
    )

    # Secrets / external services (used in later modules – never hardcode)
    gemini_api_key: str | None = None
    mongodb_uri: str | None = None
    mongodb_db_name: str = "briefready"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value):
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
