"""Pydantic schemas for Client-Freelancer Project Services Agreements."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]
MediumText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
SignatureName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]

AgreementStatus = Literal[
    "PENDING",
    "ACCEPTED_BY_CLIENT",
    "ACCEPTED_BY_FREELANCER",
    "FULLY_EXECUTED",
]
PricingMethod = Literal["FIXED_PRICE", "HOURLY", "DAILY"]
ProjectType = Literal["WEBSITE", "SOFTWARE", "DESIGN", "OTHER"]


class ProjectAgreementQuotation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_fee: ShortText = ""
    pricing_method: PricingMethod = "FIXED_PRICE"
    advance_payment: ShortText = "40%"
    milestone_payments: ShortText = "30%"
    final_payment: ShortText = "30%"
    estimated_duration: ShortText = ""
    revisions_included: int = Field(default=2, ge=0, le=50)
    additional_hourly_rate: ShortText = ""
    applicable_taxes: ShortText = ""
    quotation_validity_days: int = Field(default=14, ge=1, le=365)
    included_expenses: MediumText = ""
    excluded_expenses: MediumText = "Domain registration, hosting, paid APIs, and third-party licences unless specified."
    payment_method: ShortText = "Bank Transfer / UPI"
    payment_beneficiary: MediumText = ""
    cancellation_amount: ShortText = ""


class ProjectAgreementMilestone(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: ShortText
    trigger: MediumText
    fee: ShortText
    due_date: ShortText = ""


class ProjectAgreementScheduleA(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_title: ShortText = ""
    project_description: LongText = ""
    client_requirements: LongText = ""
    deliverables: LongText = ""
    tech_stack: MediumText = ""
    exclusions: MediumText = ""
    start_date: ShortText = ""
    estimated_completion: ShortText = ""
    warranty_days: int = Field(default=14, ge=0, le=365)
    maintenance_included: bool = False
    client_dependencies: MediumText = ""


class ProjectAgreementScheduleC(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identified_work: MediumText = "Agreed final project deliverables in Schedule A"
    rights_assigned: MediumText = "Reproduction, distribution, adaptation, and commercial use upon full payment"
    territory: ShortText = "Worldwide"
    duration: ShortText = "Full term of copyright, as legally permitted"
    consideration: ShortText = "Included within total project fee"
    effective_date: ShortText = "Upon full payment and execution"
    excluded_background_materials: MediumText = "Pre-existing freelancer tools, frameworks, and reusable components"
    third_party_materials: MediumText = "Open-source libraries and third-party services remain subject to their licences"


class ProjectAgreementAcceptanceRecord(BaseModel):
    party_role: Literal["CLIENT", "FREELANCER"]
    user_id: str
    full_name: str
    signature_name: str
    accepted_at: datetime


class ProjectAgreementUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_type: ProjectType = "SOFTWARE"
    city_state: ShortText = ""
    quotation: ProjectAgreementQuotation
    schedule_a: ProjectAgreementScheduleA
    milestones: list[ProjectAgreementMilestone] = Field(default_factory=list, max_length=12)
    schedule_c: ProjectAgreementScheduleC


class ProjectAgreementAcceptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    signature_name: SignatureName
    declared_accepted: Literal[True]


class ProjectAgreementResponse(BaseModel):
    agreement_id: str
    session_id: str
    version: int = 1
    status: AgreementStatus = "PENDING"
    project_type: ProjectType = "SOFTWARE"
    city_state: str = ""
    client_name: str = ""
    freelancer_names: list[str] = Field(default_factory=list)
    has_assigned_freelancer: bool = False
    quotation: ProjectAgreementQuotation
    schedule_a: ProjectAgreementScheduleA
    milestones: list[ProjectAgreementMilestone] = Field(default_factory=list)
    schedule_c: ProjectAgreementScheduleC
    client_acceptance: ProjectAgreementAcceptanceRecord | None = None
    freelancer_acceptance: ProjectAgreementAcceptanceRecord | None = None
    updated_at: datetime
