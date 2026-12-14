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

WorkflowAgreementState = Literal[
    "DRAFT",
    "IN_REVIEW",
    "REVISION_REQUESTED",
    "READY_TO_SIGN",
    "PARTIALLY_SIGNED",
    "EXECUTED",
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


class ProjectAgreementAmendmentEntry(BaseModel):
    version: int
    amended_by_id: str
    amended_by_name: str
    reason: str
    amended_at: datetime


class ProjectAgreementAmendmentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=600)
    agreement: ProjectAgreementUpdateRequest


class AgreementRevisionRequestPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    section: str = Field(min_length=2, max_length=120)
    description: str = Field(min_length=3, max_length=1000)
    requested_correction: str = Field(min_length=3, max_length=1000)


class AgreementRevisionRequestDetail(BaseModel):
    revision_request_id: str
    section: str
    description: str
    requested_correction: str
    requested_by_id: str
    requested_by_name: str
    requested_by_role: str
    status: Literal["OPEN", "RESOLVED"] = "OPEN"
    created_at: datetime


class AgreementSigningSessionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    signature_name: SignatureName
    declared_accepted: Literal[True]
    expected_version: int = Field(ge=1)
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)


class AgreementSignatureDetail(BaseModel):
    signature_id: str
    agreement_id: str
    agreement_version: int
    signer_id: str
    signer_role: Literal["CLIENT", "FREELANCER"]
    signer_name: str
    signature_provider: str
    provider_transaction_id: str
    document_hash: str
    verification_status: str
    evidence_ref: str
    signed_at: datetime


class AgreementVersionDetail(BaseModel):
    agreement_id: str
    version: int
    workflow_state: WorkflowAgreementState
    document_hash: str
    created_at: datetime
    frozen_at: datetime | None = None
    executed_at: datetime | None = None


class AgreementEventDetail(BaseModel):
    event_id: str
    agreement_id: str
    version: int
    actor_id: str
    actor_role: str
    event_type: str
    event_metadata: dict = Field(default_factory=dict)
    timestamp: datetime


class CreateFormalAmendmentPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposed_changes: str = Field(min_length=5, max_length=2000)
    affected_sections: list[str] = Field(default_factory=list, max_length=12)
    cost_impact: str | None = Field(default=None, max_length=400)
    timeline_impact: str | None = Field(default=None, max_length=400)


class FormalAmendmentDetail(BaseModel):
    amendment_id: str
    original_agreement_id: str
    amendment_version: int
    request_id: str | None = None
    proposed_changes: str
    affected_sections: list[str] = Field(default_factory=list)
    cost_impact: str | None = None
    timeline_impact: str | None = None
    status: Literal["PENDING_SIGNATURES", "EXECUTED"] = "PENDING_SIGNATURES"
    document_hash: str
    client_signed_at: datetime | None = None
    freelancer_signed_at: datetime | None = None
    executed_at: datetime | None = None
    created_at: datetime


class ExecutionStatusResponse(BaseModel):
    session_id: str
    execution_locked: bool = False
    activation_status: Literal["NOT_ACTIVATED", "ACTIVE"] = "NOT_ACTIVATED"
    agreement_id: str | None = None
    agreement_version: int | None = None
    request_id: str | None = None
    assigned_freelancer_ids: list[str] = Field(default_factory=list)
    activated_at: datetime | None = None


class ProjectAgreementResponse(BaseModel):
    agreement_id: str
    session_id: str
    request_id: str | None = None
    agreed_offer_id: str | None = None
    version: int = 1
    status: AgreementStatus = "PENDING"
    workflow_state: WorkflowAgreementState = "DRAFT"
    template_id: str = "briefready-psa-v1"
    template_version: str = "1.0"
    document_hash: str | None = None
    frozen_at: datetime | None = None
    locked_at: datetime | None = None
    execution_locked: bool = False
    client_reviewed_at: datetime | None = None
    freelancer_reviewed_at: datetime | None = None
    revision_requests: list[AgreementRevisionRequestDetail] = Field(default_factory=list)
    amendment_history: list[ProjectAgreementAmendmentEntry] = Field(default_factory=list)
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
