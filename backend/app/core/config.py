from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "BriefReady API"
    api_v1_prefix: str = "/api/v1"
    frontend_origins: list[str] = ["http://localhost:3000"]
    ai_module: str = "ai_engine.app.services.ai_service"
    ai_function: str = "generate_project_brief"
    evidence_module: str = "evidence_module"
    evidence_function: str = "validate_requirements"
    mongodb_uri: str | None = None
    mongodb_database: str = "briefready"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @field_validator("frontend_origins", mode="before")
    @classmethod
    def parse_origins(cls, value):
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
