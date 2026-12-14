"""Pydantic schemas for Client-to-Freelancer Project Requests, Negotiation Offers, and Request Chat."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

MAX_COUNTER_OFFERS = 2

ProjectRequestStatus = Literal[
    "DRAFT",
    "PENDING",
    "NEGOTIATING",
    "COUNTER_LIMIT_REACHED",
    "READY_FOR_AGREEMENT",
    "ACCEPTED",
    "REJECTED",
    "WITHDRAWN",
    "WITHDRAWN_BY_CLIENT",
    "FREELANCER_CHANGED",
    "EXPIRED",
]

ProposalWorkflowStep = Literal[
    "proposal_details",
    "review_proposal",
    "freelancer_response",
    "negotiation",
    "final_terms",
    "agreement",
    "summary",
]

ProposalSectionStep = Literal[
    "scope",
    "budget",
    "timeline",
    "conditions",
    "review",
]

OfferDecisionStatus = Literal["PENDING", "ACCEPTED", "REJECTED", "SUPERSEDED"]


class RequestBudgetInput(BaseModel):
    amount: float = Field(gt=0, le=100_000_000)
    currency: str = Field(default="INR", min_length=3, max_length=8)


class RequestTimelineInput(BaseModel):
    duration: int | None = Field(default=None, ge=1, le=3650)
    unit: Literal["days", "weeks", "months"] = "days"
    target_date: str | None = Field(default=None, max_length=64)


class RequestMilestoneSuggestion(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    duration_days: int | None = Field(default=None, ge=1, le=3650)
    amount: float | None = Field(default=None, ge=0, le=100_000_000)
    deliverables: str | None = Field(default=None, max_length=600)


class WorkProposalConditions(BaseModel):
    payment_type: Literal["FIXED", "MILESTONE", "HOURLY", "RETAINER"] = "FIXED"
    advance_terms: str | None = Field(default=None, max_length=400)
    remaining_payment_conditions: str | None = Field(default=None, max_length=600)
    additional_expenses: str | None = Field(default=None, max_length=600)
    proposed_start_date: str | None = Field(default=None, max_length=64)
    delivery_expectations: str | None = Field(default=None, max_length=1000)
    revision_rounds: int | None = Field(default=None, ge=0, le=50)
    communication_expectations: str | None = Field(default=None, max_length=600)
    meeting_expectations: str | None = Field(default=None, max_length=600)
    availability_expectations: str | None = Field(default=None, max_length=600)
    support_maintenance_conditions: str | None = Field(default=None, max_length=600)
    required_integrations: str | None = Field(default=None, max_length=600)
    ip_expectations: str | None = Field(default=None, max_length=600)
    confidentiality_expectations: str | None = Field(default=None, max_length=600)
    other_conditions: str | None = Field(default=None, max_length=1000)


class CreateProjectRequestPayload(BaseModel):
    freelancer_id: str = Field(min_length=1, max_length=128)
    client_budget: RequestBudgetInput | None = None
    client_target_timeline: RequestTimelineInput | None = None
    milestones: list[RequestMilestoneSuggestion] = Field(default_factory=list, max_length=20)
    conditions: WorkProposalConditions | None = None
    project_category: str | None = Field(default=None, max_length=120)
    project_location: str | None = Field(default=None, max_length=160)
    message: str | None = Field(default=None, max_length=2000)
    expires_in_days: int | None = Field(default=None, ge=1, le=90)


class RejectProjectRequestPayload(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class WithdrawProjectRequestPayload(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class ChangeFreelancerPayload(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


class CreateProjectRequestOfferPayload(BaseModel):
    proposed_budget: float = Field(gt=0, le=100_000_000)
    currency: str = Field(default="INR", min_length=3, max_length=8)
    proposed_duration: int = Field(ge=1, le=3650)
    proposed_duration_unit: Literal["days", "weeks", "months"] = "days"
    proposed_completion_date: str | None = Field(default=None, max_length=64)
    milestones: list[RequestMilestoneSuggestion] = Field(default_factory=list, max_length=20)
    scope_adjustments: str | None = Field(default=None, max_length=2000)
    assumptions: str | None = Field(default=None, max_length=2000)
    exclusions: str | None = Field(default=None, max_length=2000)
    conditions: WorkProposalConditions | None = None
    message: str = Field(min_length=2, max_length=2000)


class OfferDecisionPayload(BaseModel):
    decision: Literal["ACCEPTED", "REJECTED"]
    note: str | None = Field(default=None, max_length=1000)


class SendProjectRequestMessagePayload(BaseModel):
    content: str = Field(min_length=1, max_length=2000)
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)


class ProjectRequestOfferResponse(BaseModel):
    offer_id: str
    request_id: str
    version: int
    sender_id: str
    sender_name: str
    sender_role: Literal["CLIENT", "FREELANCER", "ADMIN"]
    proposed_budget: float
    currency: str
    proposed_duration: int
    proposed_duration_unit: Literal["days", "weeks", "months"] = "days"
    proposed_completion_date: str | None = None
    milestones: list[RequestMilestoneSuggestion] = Field(default_factory=list)
    scope_adjustments: str | None = None
    assumptions: str | None = None
    exclusions: str | None = None
    conditions: WorkProposalConditions | None = None
    message: str
    decision_status: OfferDecisionStatus = "PENDING"
    decision_by_id: str | None = None
    decision_note: str | None = None
    decision_at: datetime | None = None
    created_at: datetime


class ProjectRequestMessageResponse(BaseModel):
    id: str
    request_id: str
    session_id: str
    sender_id: str
    sender_name: str
    sender_role: Literal["CLIENT", "FREELANCER", "ADMIN"]
    content: str
    created_at: datetime
    read_by_user_ids: list[str] = Field(default_factory=list)


class ProjectRequestMessageListResponse(BaseModel):
    request_id: str
    items: list[ProjectRequestMessageResponse] = Field(default_factory=list)
    unread_count: int = 0


class ProjectRequestOfferListResponse(BaseModel):
    request_id: str
    items: list[ProjectRequestOfferResponse] = Field(default_factory=list)


class ProjectRequestFeasibilitySnapshot(BaseModel):
    report_id: str | None = None
    overall_verdict: str | None = None
    technical_feasibility: str | None = None
    budget_estimate: str | None = None
    budget_currency: str | None = None
    estimated_duration: str | None = None
    estimated_hours: str | None = None
    risks: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    timeline_milestones: list[str] = Field(default_factory=list)
    evidence: list[str] = Field(default_factory=list)
    is_current: bool = True
    full_report: dict[str, Any] | None = None


class ProjectRequestScopeSnapshot(BaseModel):
    confirmed_requirements: list[dict[str, Any]] = Field(default_factory=list)
    unclear_requirements: list[dict[str, Any]] = Field(default_factory=list)
    missing_requirements: list[dict[str, Any]] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    technical_stack: list[str] = Field(default_factory=list)
    scope_exclusions: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)


class ProjectRequestClientPreview(BaseModel):
    user_id: str
    full_name: str
    organization_name: str | None = None
    headline: str | None = None
    location: str | None = None


class ProjectRequestSummary(BaseModel):
    request_id: str
    session_id: str
    client_id: str
    freelancer_id: str
    freelancer_name: str | None = None
    freelancer_email: str | None = None
    status: ProjectRequestStatus
    project_title: str
    short_description: str
    project_category: str | None = None
    project_location: str | None = None
    technologies: list[str] = Field(default_factory=list)
    client: ProjectRequestClientPreview
    client_budget: RequestBudgetInput | None = None
    client_target_timeline: RequestTimelineInput | None = None
    feasibility_summary: ProjectRequestFeasibilitySnapshot | None = None
    latest_offer: ProjectRequestOfferResponse | None = None
    unread_messages_count: int = 0
    requested_at: datetime
    responded_at: datetime | None = None
    expires_at: datetime | None = None
    updated_at: datetime
    version: int = 1
    counter_offer_count: int = 0
    max_counter_offers: int = MAX_COUNTER_OFFERS
    negotiation_limit_reached: bool = False
    final_decision: str | None = None


class ProjectRequestDetailResponse(ProjectRequestSummary):
    project_description: str
    source_brief_id: str | None = None
    source_feasibility_report_id: str | None = None
    source_session_revision: int = 0
    feasibility_is_current: bool = True
    scope: ProjectRequestScopeSnapshot
    offers: list[ProjectRequestOfferResponse] = Field(default_factory=list)
    messages_count: int = 0
    decision_reason: str | None = None
    initial_offer_id: str | None = None
    agreed_offer_id: str | None = None
    current_offer_version: int = 0
    agreed_terms_snapshot: dict[str, Any] | None = None
    conditions: WorkProposalConditions | None = None
    can_freelancer_access_full_brief: bool = False
    current_step: ProposalWorkflowStep | None = None
    active_section: ProposalSectionStep | None = None
    workflow_status: str | None = None
    completion_state: dict[str, bool] = Field(default_factory=dict)
    last_visited_at: datetime | None = None
    last_saved_at: datetime | None = None
    proposal_draft: dict[str, Any] | None = None
    latest_offer_id: str | None = None
    negotiation_status: str | None = None
    client_decision: str | None = None
    freelancer_decision: str | None = None
    next_action: str | None = None
    agreement_id: str | None = None


class ProposalDraftPayload(BaseModel):
    selected_section: ProposalSectionStep | None = None
    completed_sections: list[ProposalSectionStep] = Field(default_factory=list)
    scope_reviewed: bool = False
    budget_amount: float | None = Field(default=None, ge=0, le=100_000_000)
    currency: str | None = Field(default="INR", max_length=8)
    payment_type: Literal["FIXED", "MILESTONE", "HOURLY", "RETAINER"] | None = "FIXED"
    advance_terms: str | None = Field(default=None, max_length=400)
    milestone_preferences: str | None = Field(default=None, max_length=600)
    remaining_payment_conditions: str | None = Field(default=None, max_length=600)
    proposed_start_date: str | None = Field(default=None, max_length=64)
    target_completion_date: str | None = Field(default=None, max_length=64)
    estimated_duration: int | None = Field(default=None, ge=1, le=3650)
    duration_unit: Literal["days", "weeks", "months"] | None = "days"
    milestone_dates: str | None = Field(default=None, max_length=600)
    delivery_expectations: str | None = Field(default=None, max_length=1000)
    revision_rounds: int | None = Field(default=None, ge=0, le=50)
    communication_expectations: str | None = Field(default=None, max_length=600)
    meeting_expectations: str | None = Field(default=None, max_length=600)
    support_requirements: str | None = Field(default=None, max_length=600)
    conditions_note: str | None = Field(default=None, max_length=1000)
    message: str | None = Field(default=None, max_length=2000)
    milestones: list[RequestMilestoneSuggestion] = Field(default_factory=list, max_length=20)
    project_category: str | None = Field(default=None, max_length=120)
    project_location: str | None = Field(default=None, max_length=160)
    expected_version: int | None = Field(default=None, ge=1)


class CreateProposalDraftPayload(BaseModel):
    freelancer_id: str = Field(min_length=1, max_length=128)
    draft: ProposalDraftPayload | None = None
    reuse_from_request_id: str | None = Field(default=None, max_length=128)


class WorkflowStateUpdatePayload(BaseModel):
    current_step: ProposalWorkflowStep | None = None
    active_section: ProposalSectionStep | None = None
    mark_visited: bool = True


class ProposalResumeTarget(BaseModel):
    path: str
    step: ProposalWorkflowStep
    section: ProposalSectionStep | None = None
    label: str
    description: str


class ProposalWorkflowStateResponse(BaseModel):
    request_id: str
    session_id: str
    status: ProjectRequestStatus
    current_step: ProposalWorkflowStep
    active_section: ProposalSectionStep | None = None
    workflow_status: str
    completion_state: dict[str, bool] = Field(default_factory=dict)
    completed_sections: list[ProposalSectionStep] = Field(default_factory=list)
    first_incomplete_section: ProposalSectionStep | None = None
    last_visited_at: datetime | None = None
    last_saved_at: datetime | None = None
    proposal_draft: dict[str, Any] | None = None
    latest_offer_id: str | None = None
    latest_offer_version: int = 0
    negotiation_status: str
    client_decision: str | None = None
    freelancer_decision: str | None = None
    next_action: str
    resume_target: ProposalResumeTarget
    unread_messages_count: int = 0
    agreement_id: str | None = None
    counter_offer_count: int = 0
    max_counter_offers: int = MAX_COUNTER_OFFERS
    negotiation_limit_reached: bool = False
    final_decision: str | None = None
    updated_at: datetime
    version: int = 1


class ClientProposalSummaryItem(BaseModel):
    request_id: str
    session_id: str
    project_title: str
    freelancer_id: str
    freelancer_name: str | None = None
    freelancer_email: str | None = None
    freelancer_avatar_url: str | None = None
    latest_budget: float | None = None
    latest_currency: str | None = None
    latest_duration: int | None = None
    latest_duration_unit: str | None = None
    latest_completion_date: str | None = None
    status: ProjectRequestStatus
    workflow_status: str
    current_step: ProposalWorkflowStep
    next_action: str
    resume_target: ProposalResumeTarget
    unread_messages_count: int = 0
    needs_client_action: bool = False
    agreement_id: str | None = None
    counter_offer_count: int = 0
    max_counter_offers: int = MAX_COUNTER_OFFERS
    negotiation_limit_reached: bool = False
    final_decision: str | None = None
    last_activity_at: datetime
    updated_at: datetime


class ClientProposalListResponse(BaseModel):
    items: list[ClientProposalSummaryItem] = Field(default_factory=list)
    total: int
    action_required_count: int = 0


class FreelancerProjectRequestListResponse(BaseModel):
    items: list[ProjectRequestSummary] = Field(default_factory=list)
    total: int
    pending_count: int
    negotiating_count: int = 0


class ClientProjectRequestListResponse(BaseModel):
    session_id: str
    items: list[ProjectRequestSummary] = Field(default_factory=list)
    total: int
