from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "BriefReady API"
    app_env: Literal["development", "test", "production"] = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"
    frontend_origins: list[str] = ["http://localhost:5173"]
    frontend_url: str = "http://localhost:5173"
    cors_origins: str | None = None
    ai_module: str = "ai_engine.app.services.ai_service"
    ai_function: str = "generate_project_brief"
    clarification_ai_function: str = "analyze_clarification_session"
    clarification_followup_ai_function: str = "generate_clarification_followups"
    clarification_brief_ai_function: str = "generate_clarification_project_brief"
    evidence_module: str = "evidence_module"
    evidence_function: str = "validate_requirements"
    mongodb_uri: str | None = None
    mongodb_database: str = "briefready"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_temperature: float = 0.2
    ai_max_output_tokens: int = 8192
    qdrant_url: str | None = None
    qdrant_api_key: SecretStr | None = None
    qdrant_collection: str = "briefready_knowledge"
    gemini_embedding_model: str | None = None
    embedding_dimension: int | None = None
    log_level: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("frontend_origins", mode="before")
    @classmethod
    def parse_origins(cls, value):
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.cors_origins:
        settings.frontend_origins = [
            origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()
        ]
    elif settings.frontend_url:
        settings.frontend_origins = [settings.frontend_url]
    return settings
