from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "BriefReady API"
    app_env: Literal["development", "test", "production"] = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"
    frontend_origins: list[str] = ["http://localhost:5173"]
    frontend_url: str = "http://localhost:5173"
    app_url: str | None = None
    render_external_url: str | None = None
    cors_origins: str | None = None
    ai_module: str = "ai_engine.app.services.ai_service"
    ai_function: str = "generate_project_brief"
    clarification_ai_function: str = "analyze_clarification_session"
    clarification_followup_ai_function: str = "generate_clarification_followups"
    clarification_brief_ai_function: str = "generate_clarification_project_brief"
    clarification_technology_suggestions_ai_function: str = "generate_clarification_technology_suggestions"
    clarification_explanation_ai_function: str = "explain_clarification_term"
    feasibility_ai_function: str = "assess_project_feasibility"
    implementation_plan_ai_function: str = "generate_implementation_plan"
    cost_proposal_ai_function: str = "generate_project_cost_proposal"
    evidence_module: str = "evidence_module"
    evidence_function: str = "validate_requirements"
    mongodb_uri: str | None = None
    mongodb_database: str = "briefready"
    gemini_api_key: SecretStr | None = None
    resend_api_key: SecretStr | None = None
    resend_from_email: str | None = None
    resend_from_name: str = "BriefReady"
    support_email: str | None = None
    enable_demo_accounts: bool = False
    enable_public_demo: bool = False
    demo_client_password: SecretStr | None = None
    demo_freelancer_password: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_temperature: float = 0.2
    ai_max_output_tokens: int = 8192
    qdrant_url: str | None = None
    qdrant_api_key: SecretStr | None = None
    qdrant_collection: str = "briefready_knowledge"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dimension: int = 768
    knowledge_retrieval_top_k: int = Field(default=4, ge=1, le=20)
    knowledge_retrieval_timeout_seconds: float = Field(default=5.0, gt=0, le=60)
    knowledge_similarity_threshold: float | None = Field(default=None, ge=0.0, le=1.0)
    auth_session_ttl_hours: int = Field(default=12, ge=1, le=720)
    auth_cookie_secure: bool | None = None
    auth_cookie_domain: str | None = None
    auth_session_samesite: Literal["strict", "lax", "none"] = "lax"
    auth_csrf_samesite: Literal["strict", "lax", "none"] = "strict"
    auth_csrf_secret: SecretStr | None = None
    auth_encryption_key: SecretStr | None = None
    auth_login_max_attempts: int = Field(default=5, ge=3, le=20)
    auth_login_lockout_minutes: int = Field(default=15, ge=1, le=1440)
    auth_password_hash_concurrency: int = Field(default=2, ge=1)
    auth_mfa_otp_ttl_seconds: int = Field(default=600, ge=60, le=1800)
    payment_provider: Literal["razorpay"] = "razorpay"
    razorpay_key_id: str | None = None
    razorpay_key_secret: SecretStr | None = None
    razorpay_webhook_secret: SecretStr | None = None
    razorpay_route_enabled: bool = False
    platform_fee_percent: float = Field(default=0.0, ge=0.0, le=30.0)
    log_level: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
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
    elif "frontend_origins" in settings.model_fields_set:
        settings.frontend_origins = list(settings.frontend_origins)
    elif (
        settings.app_url
        and settings.app_url.strip()
        and (
            "frontend_url" not in settings.model_fields_set
            or (
                settings.app_env == "production"
                and settings.frontend_url.startswith(("http://localhost", "http://127.0.0.1"))
            )
        )
    ):
        settings.frontend_origins = [settings.app_url.strip().rstrip("/")]
    elif public_demo_enabled(settings) and settings.render_external_url:
        settings.frontend_origins = [settings.render_external_url.strip().rstrip("/")]
    elif settings.frontend_url:
        settings.frontend_origins = [settings.frontend_url]
    if public_demo_enabled(settings) and settings.render_external_url:
        # Render serves the judge demo frontend and API on the same configured service origin.
        origin = settings.render_external_url.strip().rstrip("/")
        if origin and origin not in settings.frontend_origins:
            settings.frontend_origins = [*settings.frontend_origins, origin]
    if (
        settings.app_env == "production"
        and not public_demo_enabled(settings)
        and (
            "https://briefready-1-fa52.onrender.com" in settings.frontend_origins
            or (settings.render_external_url or "").strip().rstrip("/") == "https://briefready-ohq7.onrender.com"
        )
    ):
        for custom_origin in ("https://gobriefready.xyz", "https://www.gobriefready.xyz"):
            if custom_origin not in settings.frontend_origins:
                settings.frontend_origins = [*settings.frontend_origins, custom_origin]
    return settings


def public_demo_enabled(settings: Settings) -> bool:
    return (
        settings.enable_public_demo
        and settings.app_env == "production"
        and settings.mongodb_database == "briefready_public_demo"
        and settings.auth_cookie_secure is not False
        and settings.auth_cookie_domain is None
        and not settings.resend_api_key
    )


def _has_nonempty_secret(value: object) -> bool:
    if value is None:
        return False
    if hasattr(value, "get_secret_value"):
        return bool(str(value.get_secret_value()).strip())
    return bool(str(value).strip())


def evaluate_production_readiness(settings: Settings | None = None) -> dict[str, object]:
    """Return sanitized configuration readiness status without exposing secrets."""
    from urllib.parse import urlparse

    cfg = settings or get_settings()
    env = (cfg.app_env or "").strip().lower()
    is_production = env in {"prod", "production"}
    cookie_secure_effective = (
        cfg.auth_cookie_secure if cfg.auth_cookie_secure is not None else is_production
    )

    csrf_secret_val = ""
    if cfg.auth_csrf_secret is not None:
        csrf_secret_val = cfg.auth_csrf_secret.get_secret_value().strip()
    csrf_secret_ok = len(csrf_secret_val) >= 32

    encryption_key_val = ""
    if cfg.auth_encryption_key is not None:
        encryption_key_val = cfg.auth_encryption_key.get_secret_value().strip()
    encryption_key_ok = len(encryption_key_val) >= 32

    origins = list(cfg.frontend_origins or [])
    mongodb_ok = _has_nonempty_secret(getattr(cfg, "mongodb_uri", None))
    gemini_ok = _has_nonempty_secret(getattr(cfg, "gemini_api_key", None))

    common_issues: list[str] = []
    warnings: list[str] = []

    if (
        cfg.auth_session_samesite == "none" or cfg.auth_csrf_samesite == "none"
    ) and not cookie_secure_effective:
        common_issues.append(
            "AUTH_SESSION_SAMESITE='none' and AUTH_CSRF_SAMESITE='none' require AUTH_COOKIE_SECURE=true."
        )
    if any("*" in origin for origin in origins):
        common_issues.append(
            "Wildcard '*' in FRONTEND_ORIGINS/CORS_ORIGINS is unsafe with credentialed cookies."
        )
    if cfg.auth_cookie_domain:
        domain = cfg.auth_cookie_domain.strip()
        if "://" in domain or "/" in domain or ":" in domain:
            common_issues.append(
                "AUTH_COOKIE_DOMAIN must be a bare hostname without scheme, port, or path."
            )

    production_issues: list[str] = list(common_issues)
    if cfg.debug:
        production_issues.append("DEBUG must be false in production.")
    if not csrf_secret_ok:
        production_issues.append(
            "AUTH_CSRF_SECRET must be configured with at least 32 characters in production."
        )
    if cfg.auth_cookie_secure is False:
        production_issues.append(
            "AUTH_COOKIE_SECURE must not be false in production (HTTPS Secure cookies required)."
        )
    if not origins:
        production_issues.append(
            "FRONTEND_ORIGINS or CORS_ORIGINS must specify at least one explicit HTTPS origin in production."
        )
    else:
        for origin in origins:
            if "*" in origin:
                continue
            parsed = urlparse(origin)
            if parsed.scheme != "https":
                production_issues.append(
                    f"Origin '{origin}' must use https:// in production."
                )
            if not parsed.hostname or parsed.path or parsed.query or parsed.fragment:
                production_issues.append(
                    f"Origin '{origin}' must contain only a hostname and optional port, with no path, query, or fragment."
                )
            if (parsed.hostname or "").lower() in {
                "localhost",
                "127.0.0.1",
                "0.0.0.0",
                "::1",
            }:
                production_issues.append(
                    f"Origin '{origin}' references localhost/loopback and is invalid in production."
                )
    if not mongodb_ok:
        production_issues.append("MONGODB_URI must be configured in production.")
    if not gemini_ok:
        production_issues.append("GEMINI_API_KEY must be configured in production.")

    if cfg.auth_session_ttl_hours > 168:
        warnings.append(
            "AUTH_SESSION_TTL_HOURS exceeds 168h (7 days); shorter TTLs are recommended in production."
        )
    if cfg.auth_cookie_secure is None and is_production:
        warnings.append(
            "AUTH_COOKIE_SECURE is unset; explicitly set AUTH_COOKIE_SECURE=true in production."
        )
    if not encryption_key_ok:
        warnings.append(
            "AUTH_ENCRYPTION_KEY is unset; set a dedicated 32+ character key instead of deriving from AUTH_CSRF_SECRET."
        )

    active_issues = production_issues if is_production else common_issues

    return {
        "environment": cfg.app_env,
        "is_production": is_production,
        "ready": len(active_issues) == 0,
        "production_ready": len(production_issues) == 0,
        "issues": active_issues,
        "production_issues": production_issues,
        "warnings": warnings,
        "checks": {
            "debug": bool(cfg.debug),
            "cookie_secure_effective": bool(cookie_secure_effective),
            "cookie_domain_configured": bool(cfg.auth_cookie_domain),
            "session_samesite": cfg.auth_session_samesite,
            "csrf_samesite": cfg.auth_csrf_samesite,
            "csrf_secret_configured": csrf_secret_ok,
            "encryption_key_configured": encryption_key_ok,
            "session_ttl_hours": cfg.auth_session_ttl_hours,
            "origins_count": len(origins),
            "mongodb_configured": mongodb_ok,
            "gemini_configured": gemini_ok,
        },
    }


def production_readiness_issues(
    settings: Settings | None = None, *, require_production: bool = False
) -> list[str]:
    report = evaluate_production_readiness(settings)
    if require_production:
        return list(report["production_issues"])  # type: ignore[arg-type]
    return list(report["issues"])  # type: ignore[arg-type]
