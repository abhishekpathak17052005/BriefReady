"""Schemas for Project Progress Dashboard, Phase Delivery, Deliverables, and Milestone Payments."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

ProjectExecutionStatus = Literal[
    "AWAITING_AGREEMENT",
    "READY_FOR_ACTIVATION",
    "ACTIVE",
    "IN_PROGRESS",
    "UNDER_REVIEW",
    "BLOCKED",
    "COMPLETED",
    "CANCELLED",
    "DISPUTED",
]

ClientPaymentStatus = Literal[
    "NOT_DUE",
    "DUE",
    "CHECKOUT_CREATED",
    "PROCESSING",
    "PAID",
    "FAILED",
    "CANCELLED",
    "REFUNDED",
    "PARTIALLY_REFUNDED",
    "DISPUTED",
]

FreelancerTransferStatus = Literal[
    "NOT_ELIGIBLE",
    "PENDING",
    "PROCESSING",
    "TRANSFERRED",
    "FAILED",
    "REVERSED",
    "ON_HOLD",
]

DeliverableReviewStatus = Literal[
    "PENDING_REVIEW",
    "APPROVED",
    "REVISION_REQUIRED",
]

MilestonePaymentTrigger = Literal[
    "AGREEMENT_EXECUTED",
    "PHASE_SUBMITTED",
    "PHASE_APPROVED",
    "SCHEDULED_DATE",
    "FINAL_HANDOVER",
]


class ProjectMilestoneItem(BaseModel):
    milestone_id: str
    execution_id: str
    session_id: str
    order: int = Field(ge=1)
    phase_id: str | None = None
    title: str
    description: str = ""
    agreed_amount: float = Field(ge=0)
    currency: str = "INR"
    payment_trigger: MilestonePaymentTrigger = "PHASE_APPROVED"
    due_condition: str = ""
    due_date: str | None = None
    status: ClientPaymentStatus = "NOT_DUE"
    agreement_version: int = 1
    payment_obligation_id: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class DeliverableFileRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    content_type: str | None = Field(default=None, max_length=120)
    size_bytes: int | None = Field(default=None, ge=0)


class DeliverableSubmissionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=4000)]
    links: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=1000)]] = Field(
        default_factory=list, max_length=10
    )
    file_references: list[DeliverableFileRef] = Field(default_factory=list, max_length=10)
    expected_plan_version: int | None = Field(default=None, ge=1)


class DeliverableSubmissionItem(BaseModel):
    submission_id: str
    execution_id: str
    session_id: str
    phase_id: str
    freelancer_id: str
    freelancer_name: str | None = None
    description: str
    links: list[str] = Field(default_factory=list)
    file_references: list[DeliverableFileRef] = Field(default_factory=list)
    version: int = Field(ge=1)
    review_status: DeliverableReviewStatus = "PENDING_REVIEW"
    client_feedback: str | None = None
    submitted_at: datetime
    reviewed_at: datetime | None = None
    reviewed_by: str | None = None


class DeliverableReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["APPROVED", "REVISION_REQUIRED"]
    feedback: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None


class ProjectChangeRequestPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=160)]
    change_type: Literal["SCOPE", "TIMELINE", "MILESTONE", "COMMERCIAL"] = "SCOPE"
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=3000)]
    proposed_impact: str | None = Field(default=None, max_length=1000)


class ProjectExecutionSummary(BaseModel):
    execution_id: str
    session_id: str
    agreement_id: str
    agreement_reference: str | None = None
    agreement_version: int = 1
    project_title: str
    status: ProjectExecutionStatus
    client_id: str
    client_name: str | None = None
    freelancer_id: str
    freelancer_name: str | None = None
    planned_start_date: str | None = None
    planned_completion_date: str | None = None
    total_progress: int = Field(default=0, ge=0, le=100)
    total_phases: int = 0
    completed_phases: int = 0
    current_active_phase: str | None = None
    upcoming_milestone: str | None = None
    next_deadline: str | None = None
    next_payment_milestone: str | None = None
    next_payment_amount: float | None = None
    next_payment_currency: str | None = None
    payment_status: str = "NOT_DUE"
    unread_chat_count: int = 0
    last_activity_at: datetime
    activated_at: datetime
    completed_at: datetime | None = None


class ProjectProgressListResponse(BaseModel):
    items: list[ProjectExecutionSummary] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 20


class ProjectExecutionDetail(ProjectExecutionSummary):
    total_agreed_amount: float = 0.0
    currency: str = "INR"
    amount_paid: float = 0.0
    amount_pending: float = 0.0
    phases: list[dict[str, Any]] = Field(default_factory=list)
    milestones: list[ProjectMilestoneItem] = Field(default_factory=list)
    submissions: list[DeliverableSubmissionItem] = Field(default_factory=list)
    change_requests: list[dict[str, Any]] = Field(default_factory=list)
    timeline_summary: dict[str, Any] = Field(default_factory=dict)


class PaymentTransactionItem(BaseModel):
    internal_transaction_id: str
    payment_obligation_id: str
    gateway_name: str
    gateway_order_id: str | None = None
    gateway_payment_id: str | None = None
    transaction_amount: float
    currency: str
    payment_status: ClientPaymentStatus
    failure_reason: str | None = None
    provider_event_reference: str | None = None
    verified_at: datetime | None = None
    created_at: datetime


class PaymentTransferItem(BaseModel):
    transfer_id: str
    payment_transaction_id: str
    payee_id: str
    gateway_transfer_id: str | None = None
    amount: float
    currency: str
    transfer_status: FreelancerTransferStatus
    settlement_reference: str | None = None
    failure_reason: str | None = None
    settled_at: datetime | None = None
    created_at: datetime


class PaymentObligationDetail(BaseModel):
    payment_obligation_id: str
    execution_id: str
    session_id: str
    milestone_id: str
    milestone_title: str
    linked_phase_id: str | None = None
    due_condition: str = ""
    due_date: str | None = None
    payer_id: str
    payee_id: str
    gross_amount: float
    currency: str
    platform_fee: float = 0.0
    net_amount: float
    status: ClientPaymentStatus
    transfer_status: FreelancerTransferStatus = "NOT_ELIGIBLE"
    agreement_reference: str | None = None
    latest_transaction: PaymentTransactionItem | None = None
    latest_transfer: PaymentTransferItem | None = None
    created_at: datetime
    updated_at: datetime


class ProjectPaymentsOverview(BaseModel):
    session_id: str
    execution_id: str
    agreement_reference: str | None = None
    currency: str = "INR"
    total_agreed_amount: float = 0.0
    amount_paid: float = 0.0
    amount_pending: float = 0.0
    amount_refunded: float = 0.0
    failed_payments_count: int = 0
    total_transferred_to_freelancer: float = 0.0
    platform_fee_percent: float = 0.0
    payout_account_status: str = "NOT_CONFIGURED"
    upcoming_milestone: PaymentObligationDetail | None = None
    obligations: list[PaymentObligationDetail] = Field(default_factory=list)
    transactions: list[PaymentTransactionItem] = Field(default_factory=list)
    transfers: list[PaymentTransferItem] = Field(default_factory=list)


class CheckoutSessionResponse(BaseModel):
    internal_transaction_id: str
    payment_obligation_id: str
    milestone_id: str
    milestone_title: str
    gateway_name: str
    gateway_key_id: str
    gateway_order_id: str
    amount_minor: int
    amount: float
    currency: str
    status: ClientPaymentStatus


class VerifyPaymentPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    internal_transaction_id: str
    gateway_order_id: str
    gateway_payment_id: str
    gateway_signature: str


class RefundPaymentPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: float | None = Field(default=None, gt=0)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=500)]


class FreelancerPayoutAccountPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    linked_account_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=120)]
    account_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)] | None = None


class FreelancerPayoutAccountResponse(BaseModel):
    freelancer_id: str
    provider: str
    linked_account_id: str | None = None
    account_label: str | None = None
    kyc_status: Literal["NOT_CONFIGURED", "PENDING_VERIFICATION", "ACTIVE", "SUSPENDED"] = "NOT_CONFIGURED"
    updated_at: datetime | None = None


TimelineOperationStatus = Literal[
    "NOT_STARTED",
    "QUEUED",
    "PROCESSING",
    "COMPLETED",
    "FAILED",
]


class ProjectActivationStatusResponse(BaseModel):
    operation_id: str | None = None
    session_id: str
    project_activated: bool = False
    execution_id: str | None = None
    execution_status: str = "NOT_STARTED"
    timeline_operation_status: TimelineOperationStatus = "NOT_STARTED"
    plan_id: str | None = None
    plan_version: int | None = None
    plan_status: str | None = None
    agreement_id: str | None = None
    agreement_reference: str | None = None
    agreement_version: int | None = None
    attempt_count: int = 0
    safe_error: str | None = None
    error_code: str | None = None
    request_id: str | None = None
    started_at: datetime | None = None
    updated_at: datetime | None = None
    completed_at: datetime | None = None
