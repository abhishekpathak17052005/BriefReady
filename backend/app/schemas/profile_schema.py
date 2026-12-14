"""Phase 1 schemas for two-sided Freelancer/Client public profiles and freelancer availability."""

from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.auth_schema import FreelancerDiscoveryProfile, FreelancerTeam, UserRole

AvailabilityStatus = Literal["ACTIVE", "INACTIVE"]


def _clean_optional_text(value: str | None, *, max_length: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"Value must be at most {max_length} characters")
    return cleaned


def _clean_text(value: str, *, max_length: int) -> str:
    cleaned = value.strip()
    if len(cleaned) > max_length:
        raise ValueError(f"Value must be at most {max_length} characters")
    return cleaned


def _validate_http_url(value: str | None, *, field_label: str) -> str | None:
    cleaned = _clean_optional_text(value, max_length=500)
    if cleaned is None:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"{field_label} must be a valid http:// or https:// URL")
    return cleaned


def _normalize_tag_list(
    values: list[str],
    *,
    max_items: int,
    max_item_length: int = 80,
) -> list[str]:
    if len(values) > max_items:
        raise ValueError(f"List may contain at most {max_items} items")
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in values:
        item = raw.strip()
        if not item:
            continue
        if len(item) > max_item_length:
            raise ValueError(f"Each item must be at most {max_item_length} characters")
        key = item.casefold()
        if key not in seen:
            seen.add(key)
            normalized.append(item)
    return normalized


class PortfolioProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=2, max_length=140)
    description: str = Field(min_length=10, max_length=2000)
    domain: str = Field(min_length=2, max_length=100)
    technologies: list[str] = Field(default_factory=list, max_length=25)
    project_url: str | None = None
    role_and_contribution: str = Field(min_length=3, max_length=600)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = _clean_text(value, max_length=140)
        if len(cleaned) < 2:
            raise ValueError("Project title must contain at least 2 characters")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        cleaned = _clean_text(value, max_length=2000)
        if len(cleaned) < 10:
            raise ValueError("Project description must contain at least 10 characters")
        return cleaned

    @field_validator("domain")
    @classmethod
    def validate_domain(cls, value: str) -> str:
        cleaned = _clean_text(value, max_length=100)
        if len(cleaned) < 2:
            raise ValueError("Project domain must contain at least 2 characters")
        return cleaned

    @field_validator("role_and_contribution")
    @classmethod
    def validate_role(cls, value: str) -> str:
        cleaned = _clean_text(value, max_length=600)
        if len(cleaned) < 3:
            raise ValueError("Role and contribution must contain at least 3 characters")
        return cleaned

    @field_validator("technologies")
    @classmethod
    def validate_technologies(cls, value: list[str]) -> list[str]:
        return _normalize_tag_list(value, max_items=25, max_item_length=60)

    @field_validator("project_url")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        return _validate_http_url(value, field_label="Project URL")


class PortfolioProject(BaseModel):
    title: str
    description: str
    domain: str
    technologies: list[str] = Field(default_factory=list)
    project_url: str | None = None
    role_and_contribution: str


class FreelancerProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    photo_url: str | None = None
    headline: str = ""
    about_me: str = ""
    location: str | None = None
    primary_domains: list[str] = Field(default_factory=list)
    secondary_domains: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    technologies_and_tools: list[str] = Field(default_factory=list)
    years_of_experience: int | None = Field(default=None, ge=0, le=60)
    preferred_project_types: list[str] = Field(default_factory=list)
    portfolio: list[PortfolioProjectInput] = Field(default_factory=list, max_length=12)
    availability_status: AvailabilityStatus = "ACTIVE"
    team: FreelancerTeam | None = None
    preferred_budget_range: str | None = None
    preferred_project_duration: str | None = None
    weekly_capacity: str | None = None

    # Pricing & Rate Card
    preferred_currency: str | None = Field(default="USD", max_length=3)
    hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    ui_ux_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    frontend_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    backend_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    database_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    security_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    ai_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    integration_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    infra_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    qa_devops_hourly_rate: float | None = Field(default=None, ge=1.0, le=10000.0)
    maintenance_monthly_rate: float | None = Field(default=None, ge=0.0, le=100000.0)

    @field_validator("photo_url")
    @classmethod
    def validate_photo_url(cls, value: str | None) -> str | None:
        return _validate_http_url(value, field_label="Profile photo URL")

    @field_validator("headline")
    @classmethod
    def validate_headline(cls, value: str) -> str:
        return _clean_text(value, max_length=160)

    @field_validator("about_me")
    @classmethod
    def validate_about_me(cls, value: str) -> str:
        return _clean_text(value, max_length=3000)

    @field_validator("location")
    @classmethod
    def validate_location(cls, value: str | None) -> str | None:
        return _clean_optional_text(value, max_length=120)

    @field_validator("primary_domains", "secondary_domains", "preferred_project_types")
    @classmethod
    def validate_domains(cls, value: list[str]) -> list[str]:
        return _normalize_tag_list(value, max_items=15, max_item_length=80)

    @field_validator("skills", "technologies_and_tools")
    @classmethod
    def validate_skills(cls, value: list[str]) -> list[str]:
        return _normalize_tag_list(value, max_items=40, max_item_length=60)

    @field_validator("preferred_budget_range", "preferred_project_duration", "weekly_capacity")
    @classmethod
    def validate_work_preference_text(cls, value: str | None) -> str | None:
        return _clean_optional_text(value, max_length=120)

    @field_validator("preferred_currency")
    @classmethod
    def validate_currency(cls, value: str | None) -> str | None:
        if value is None:
            return "USD"
        value = value.strip().upper()
        # Common currencies
        valid_currencies = {
            "USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "CNY", "CHF", "SGD",
            "AED", "BRL", "MXN", "ZAR", "NZD", "SEK", "NOK", "DKK", "PLN", "RUB"
        }
        if value not in valid_currencies:
            raise ValueError(f"Currency must be one of: {', '.join(sorted(valid_currencies))}")
        return value


class ClientProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    photo_url: str | None = None
    headline: str = ""
    about: str = ""
    organization_name: str | None = None
    industry: str | None = None
    location: str | None = None
    website: str | None = None
    preferred_project_categories: list[str] = Field(default_factory=list)

    @field_validator("photo_url")
    @classmethod
    def validate_photo_url(cls, value: str | None) -> str | None:
        return _validate_http_url(value, field_label="Profile photo URL")

    @field_validator("website")
    @classmethod
    def validate_website(cls, value: str | None) -> str | None:
        return _validate_http_url(value, field_label="Website URL")

    @field_validator("headline")
    @classmethod
    def validate_headline(cls, value: str) -> str:
        return _clean_text(value, max_length=160)

    @field_validator("about")
    @classmethod
    def validate_about(cls, value: str) -> str:
        return _clean_text(value, max_length=3000)

    @field_validator("organization_name", "industry", "location")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return _clean_optional_text(value, max_length=140)

    @field_validator("preferred_project_categories")
    @classmethod
    def validate_categories(cls, value: list[str]) -> list[str]:
        return _normalize_tag_list(value, max_items=20, max_item_length=80)


class AvailabilityUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    availability_status: AvailabilityStatus


class AvailabilityStatusResponse(BaseModel):
    freelancer_id: str
    availability_status: AvailabilityStatus
    availability_updated_at: datetime | None = None


class FreelancerProfileResponse(BaseModel):
    user_id: str
    full_name: str
    photo_url: str | None = None
    headline: str = ""
    about_me: str = ""
    location: str | None = None
    primary_domains: list[str] = Field(default_factory=list)
    secondary_domains: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    technologies_and_tools: list[str] = Field(default_factory=list)
    years_of_experience: int | None = None
    preferred_project_types: list[str] = Field(default_factory=list)
    portfolio: list[PortfolioProject] = Field(default_factory=list)
    availability_status: AvailabilityStatus = "ACTIVE"
    team: FreelancerTeam | None = None
    rating_average: float | None = None
    rating_count: int = 0
    availability_updated_at: datetime | None = None
    preferred_budget_range: str | None = None
    preferred_project_duration: str | None = None
    weekly_capacity: str | None = None
    
    # Pricing & Rate Card
    preferred_currency: str = "USD"
    hourly_rate: float | None = None
    ui_ux_hourly_rate: float | None = None
    frontend_hourly_rate: float | None = None
    backend_hourly_rate: float | None = None
    database_hourly_rate: float | None = None
    security_hourly_rate: float | None = None
    ai_hourly_rate: float | None = None
    integration_hourly_rate: float | None = None
    infra_hourly_rate: float | None = None
    qa_devops_hourly_rate: float | None = None
    maintenance_monthly_rate: float | None = None
    rate_card_configured: bool = False
    
    profile_completed: bool = False
    completion_percentage: int = 0
    missing_required_fields: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ClientProfileResponse(BaseModel):
    user_id: str
    full_name: str
    photo_url: str | None = None
    headline: str = ""
    about: str = ""
    organization_name: str | None = None
    industry: str | None = None
    location: str | None = None
    website: str | None = None
    preferred_project_categories: list[str] = Field(default_factory=list)
    profile_completed: bool = False
    completion_percentage: int = 0
    missing_required_fields: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class MyProfileResponse(BaseModel):
    role: UserRole
    full_name: str
    freelancer_profile: FreelancerProfileResponse | None = None
    client_profile: ClientProfileResponse | None = None


class ProjectRequirementExtraction(BaseModel):
    """AI-derived discovery hints; only explicit fields were stated by the client."""

    model_config = ConfigDict(extra="forbid")

    project_domain: str | None = Field(default=None, max_length=100)
    explicit_skills: list[str] = Field(default_factory=list, max_length=20)
    explicit_technologies: list[str] = Field(default_factory=list, max_length=20)
    suggested_skills: list[str] = Field(default_factory=list, max_length=20)
    suggested_technologies: list[str] = Field(default_factory=list, max_length=20)
    project_type: str | None = Field(default=None, max_length=100)
    complexity_indicators: list[str] = Field(default_factory=list, max_length=12)
    minimum_years_experience: int | None = Field(default=None, ge=0, le=60)

    @field_validator("explicit_skills", "explicit_technologies", "suggested_skills", "suggested_technologies")
    @classmethod
    def validate_requirement_terms(cls, values: list[str]) -> list[str]:
        return _normalize_tag_list(values, max_items=20, max_item_length=80)

    @field_validator("complexity_indicators")
    @classmethod
    def validate_complexity_terms(cls, values: list[str]) -> list[str]:
        return _normalize_tag_list(values, max_items=12, max_item_length=120)


class FreelancerRecommendationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_description: str = Field(min_length=20, max_length=5000)

    @field_validator("project_description")
    @classmethod
    def clean_project_description(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 20:
            raise ValueError("Project description must contain at least 20 non-whitespace characters")
        return value


class FreelancerRecommendation(BaseModel):
    freelancer: FreelancerDiscoveryProfile
    reasons: list[str] = Field(min_length=1, max_length=8)


class FreelancerRecommendationResponse(BaseModel):
    requirements: ProjectRequirementExtraction
    extraction_method: Literal["gemini", "deterministic_fallback"]
    recommendations: list[FreelancerRecommendation]
