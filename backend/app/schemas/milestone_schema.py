"""Schemas for Milestone Negotiation Proposals, Execution Lifecycle, Change Requests & Disputes."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

MilestoneProposalStatus = Literal[
    "DRAFT",
    "SUBMITTED",
    "COUNTER_PROPOSED",
    "ACCEPTED",
    "REJECTED",
    "SUPERSEDED",
]

MilestoneExecutionStatus = Literal[
    "UPCOMING",
    "READY_TO_START",
    "IN_PROGRESS",
    "SUBMITTED",
    "UNDER_REVIEW",
    "REVISION_REQUESTED",
    "APPROVED",
    "COMPLETED",
    "DISPUTED",
    "CANCELLED",
]

MilestonePaymentState = Literal[
    "NOT_DUE",
    "PAYMENT_PENDING",
    "PAYMENT_PROCESSING",
    "FUNDED",
    "RELEASE_PENDING",
    "RELEASED",
    "REFUND_PENDING",
    "REFUNDED",
    "FAILED",
    "DISPUTED",
]

DisputeStatus = Literal[
    "OPEN",
    "UNDER_REVIEW",
    "INFORMATION_REQUESTED",
    "RESOLVED",
    "CLOSED",
]


class MilestoneProposalItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    milestone_id: str | None = Field(default=None, max_length=64)
    sequence: int | None = Field(default=None, ge=1, le=30)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=160)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=2000)]
    deliverables: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]] = Field(
        min_length=1, max_length=20
    )
    amount: str | int | float
    start_date: str | None = Field(default=None, max_length=32)
    due_date: str | None = Field(default=None, max_length=32)
    acceptance_criteria: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]] = Field(
        default_factory=list, max_length=20
    )
    dependencies: list[str] = Field(default_factory=list, max_length=20)
    revision_allowance: int = Field(default=2, ge=0, le=20)
    notes: str | None = Field(default=None, max_length=1500)


class MilestoneProposalItem(BaseModel):
    milestone_id: str
    sequence: int
    title: str
    description: str
    deliverables: list[str]
    amount: str
    percentage: str
    currency: str
    start_date: str | None = None
    due_date: str | None = None
    acceptance_criteria: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    revision_allowance: int = 2
    notes: str | None = None


class CreateMilestoneProposalPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_amount: str | int | float
    currency: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=6)] = "INR"
    milestones: list[MilestoneProposalItemInput] = Field(min_length=1, max_length=30)
    terms: str | None = Field(default=None, max_length=2000)
    change_summary: str | None = Field(default=None, max_length=1000)
    as_draft: bool = False


class MilestoneProposalDecisionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["ACCEPT", "REJECT", "REQUEST_CHANGES"]
    comment: str | None = Field(default=None, max_length=2000)


class MilestoneProposalResponse(BaseModel):
    proposal_id: str
    request_id: str
    session_id: str
    version: int
    submitted_by: str
    submitted_by_name: str | None = None
    submitted_by_role: str
    total_amount: str
    currency: str
    milestones: list[MilestoneProposalItem]
    terms: str | None = None
    change_summary: str | None = None
    status: MilestoneProposalStatus
    decision_by: str | None = None
    decision_comment: str | None = None
    decided_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class MilestoneSubmissionFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    content_type: str | None = Field(default=None, max_length=120)


class SubmitMilestoneWorkPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=4000)]
    files: list[MilestoneSubmissionFile] = Field(default_factory=list, max_length=15)
    links: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=1000)]] = Field(
        default_factory=list, max_length=10
    )
    notes: str | None = Field(default=None, max_length=1500)


class MilestoneSubmissionResponse(BaseModel):
    submission_id: str
    milestone_id: str
    session_id: str
    submitted_by: str
    submitted_by_name: str | None = None
    description: str
    files: list[MilestoneSubmissionFile] = Field(default_factory=list)
    links: list[str] = Field(default_factory=list)
    notes: str | None = None
    version: int
    review_status: Literal["PENDING_REVIEW", "APPROVED", "REVISION_REQUESTED"] = "PENDING_REVIEW"
    review_comments: str | None = None
    submitted_at: datetime
    reviewed_at: datetime | None = None


class ApproveMilestonePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comment: str | None = Field(default=None, max_length=2000)


class RequestMilestoneRevisionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]


class MilestoneExecutionItem(BaseModel):
    milestone_id: str
    session_id: str
    execution_id: str | None = None
    agreement_id: str | None = None
    accepted_proposal_id: str | None = None
    sequence: int
    title: str
    description: str = ""
    deliverables: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    amount: str
    currency: str = "INR"
    percentage: str = "0.00"
    start_date: str | None = None
    due_date: str | None = None
    dependencies: list[str] = Field(default_factory=list)
    revision_allowance: int = 2
    revision_count: int = 0
    status: MilestoneExecutionStatus = "UPCOMING"
    payment_status: MilestonePaymentState = "NOT_DUE"
    progress_percentage: int = 0
    progress_notes: str | None = None
    submissions: list[MilestoneSubmissionResponse] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class CreateMilestoneChangeRequestPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposed_changes: dict[str, Any]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]


class MilestoneChangeRequestDecisionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["APPROVE", "REJECT"]
    comment: str | None = Field(default=None, max_length=1500)


class MilestoneChangeRequestResponse(BaseModel):
    change_request_id: str
    milestone_id: str
    session_id: str
    requested_by: str
    requested_by_role: str
    proposed_changes: dict[str, Any]
    reason: str
    status: Literal["PENDING", "APPROVED", "REJECTED"] = "PENDING"
    reviewed_by: str | None = None
    review_comment: str | None = None
    agreement_amendment_id: str | None = None
    created_at: datetime
    updated_at: datetime


class CreateMilestoneDisputePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: Literal["DELIVERABLE_QUALITY", "SCOPE_MISMATCH", "PAYMENT_ISSUE", "DEADLINE_BREACH", "OTHER"]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=3000)]
    evidence_links: list[str] = Field(default_factory=list, max_length=10)
    agreement_clause: str | None = Field(default=None, max_length=500)


class AddDisputeEvidencePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=2000)]
    evidence_links: list[str] = Field(default_factory=list, max_length=10)


class ResolveDisputePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["UNDER_REVIEW", "INFORMATION_REQUESTED", "RESOLVED", "CLOSED"]
    resolution_note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]


class MilestoneDisputeResponse(BaseModel):
    dispute_id: str
    milestone_id: str
    session_id: str
    opened_by: str
    opened_by_role: str
    category: str
    description: str
    evidence_links: list[str] = Field(default_factory=list)
    agreement_clause: str | None = None
    status: DisputeStatus = "OPEN"
    evidence_history: list[dict[str, Any]] = Field(default_factory=list)
    resolution_note: str | None = None
    resolved_by: str | None = None
    created_at: datetime
    updated_at: datetime
