from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator
from typing_extensions import Annotated


PublicRole = Literal["CLIENT", "FREELANCER"]
UserRole = Literal["CLIENT", "FREELANCER", "ADMIN"]
UserAccountStatus = Literal["ACTIVE", "INACTIVE"]


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    account_type: PublicRole

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) < 2:
            raise ValueError("Full name must contain at least 2 non-whitespace characters")
        return stripped

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not value.strip() or len(value.strip()) < 8:
            raise ValueError("Password must contain at least 8 non-whitespace characters")
        if len(set(value)) < 3:
            raise ValueError("Password is too weak")
        return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class PasswordResetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr


class PasswordResetConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=32, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not value.strip() or len(value.strip()) < 8:
            raise ValueError("Password must contain at least 8 non-whitespace characters")
        if len(set(value)) < 3:
            raise ValueError("Password is too weak")
        return value


class AuthUser(BaseModel):
    id: str
    full_name: str
    email: EmailStr
    role: UserRole
    status: Literal["ACTIVE"]
    mfa_enabled: bool = False


class AuthUserResponse(BaseModel):
    user: AuthUser


class AuthLoginResponse(BaseModel):
    user: AuthUser | None = None
    mfa_required: bool = False
    challenge_token: str | None = None
    masked_email: str | None = None
    expires_in_seconds: int | None = None


class MfaVerifyLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=24, max_length=256)]
    code: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6}$")]


class MfaChallengeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=24, max_length=256)]


class MfaChallengeResponse(BaseModel):
    challenge_token: str
    masked_email: str
    expires_in_seconds: int
    message: str


class MfaSetupConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=24, max_length=256)]
    code: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6}$")]


class MfaDisableRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=1, max_length=128)


class AuthSessionItem(BaseModel):
    session_id: str
    created_at: datetime
    expires_at: datetime
    last_seen_at: datetime | None = None
    device_label: str = "Web browser"
    is_current: bool = False


class AuthSessionListResponse(BaseModel):
    items: list[AuthSessionItem] = Field(default_factory=list)


class MessageResponse(BaseModel):
    message: str


class CsrfResponse(BaseModel):
    csrf_token: str


class FreelancerAssignmentsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assigned_freelancer_ids: list[str] = Field(default_factory=list, max_length=1)

    @field_validator("assigned_freelancer_ids")
    def unique_freelancer_ids(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError("Freelancer assignments must not contain duplicate user IDs")
        if any(not item.strip() for item in value):
            raise ValueError("Freelancer user IDs must not be empty")
        return value


class FreelancerPublicProfile(BaseModel):
    id: str
    full_name: str


class FreelancerPortfolioPreview(BaseModel):
    title: str
    description: str
    domain: str
    technologies: list[str] = Field(default_factory=list)
    project_url: str | None = None
    role_and_contribution: str


class FreelancerTeam(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)]
    size: int = Field(ge=2, le=100, strict=True)
    summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""


class FreelancerDiscoveryProfile(FreelancerPublicProfile):
    team: FreelancerTeam | None = None
    rating_average: float | None = None
    rating_count: int = 0
    joined_at: datetime | None = None
    photo_url: str | None = None
    headline: str = ""
    primary_domains: list[str] = Field(default_factory=list)
    secondary_domains: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    technologies_and_tools: list[str] = Field(default_factory=list)
    years_of_experience: int | None = None
    preferred_project_types: list[str] = Field(default_factory=list)
    portfolio_preview: list[FreelancerPortfolioPreview] = Field(default_factory=list)


class FreelancerDirectoryResponse(BaseModel):
    items: list[FreelancerDiscoveryProfile]
    total: int
    offset: int
    limit: int


class ProjectAssignedFreelancer(FreelancerPublicProfile):
    active: bool


class ProjectAssignmentsResponse(BaseModel):
    assigned_freelancers: list[ProjectAssignedFreelancer]


class AdminUserItem(BaseModel):
    id: str
    full_name: str
    email: EmailStr
    role: UserRole
    status: UserAccountStatus
    created_at: datetime | None = None
    updated_at: datetime | None = None
    assigned_project_count: int = 0
    owned_project_count: int = 0


class AdminUserDirectoryResponse(BaseModel):
    items: list[AdminUserItem]
    total: int
    offset: int
    limit: int


class AccountStatusUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: UserAccountStatus
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None


class LegacyOwnerAdoptionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]


class SecurityAuditEvent(BaseModel):
    audit_id: str
    event: str
    actor_id: str
    actor_role: str | None = None
    session_id: str | None = None
    target_user_id: str | None = None
    outcome: str | None = None
    reason: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime


class SecurityAuditResponse(BaseModel):
    items: list[SecurityAuditEvent]
    total: int
    offset: int
    limit: int
