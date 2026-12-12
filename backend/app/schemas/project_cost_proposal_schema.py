"""Versioned freelancer cost proposals for a project feasibility report."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated


ProjectCostCurrency = Literal["INR", "USD", "EUR", "GBP", "CAD", "AUD"]
ProjectCostProposalStatus = Literal["pending", "approved", "rejected", "superseded"]
ProjectCostWorkstream = Literal[
    "ui_ux_design",
    "frontend_development",
    "backend_development",
    "database_implementation",
    "authentication_and_security",
    "ai_integration",
    "third_party_integrations",
    "cloud_infrastructure",
    "testing_and_deployment",
    "optional_maintenance",
]


class ProjectCostProposalDocumentDraft(BaseModel):
    """Strict AI-written document text; monetary amounts remain freelancer supplied."""

    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=1600)]
    item_descriptions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
    ] = Field(min_length=1, max_length=30)
    assumptions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]
    ] = Field(default_factory=list, max_length=12)
    exclusions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]
    ] = Field(default_factory=list, max_length=12)


class ProjectCostProposalLineItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: ProjectCostWorkstream
    amount: float = Field(gt=0, le=1_000_000_000)
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class ProjectCostProposalDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_feasibility_report_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    currency: ProjectCostCurrency
    items: list[ProjectCostProposalLineItemInput] = Field(min_length=1, max_length=30)


class ProjectCostProposalCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_feasibility_report_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    currency: ProjectCostCurrency
    items: list[ProjectCostProposalLineItemInput] = Field(min_length=1, max_length=30)
    supersedes_proposal_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None = None
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)] = "Freelancer cost proposal"
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=1600)] = (
        "Line-item estimate submitted by the assigned freelancer."
    )
    assumptions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]
    ] = Field(default_factory=list, max_length=12)
    exclusions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=400)]
    ] = Field(default_factory=list, max_length=12)


class ProjectCostProposalDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int = Field(ge=1)
    decision: Literal["approved", "rejected"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class ProjectCostProposalLineItemResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Older proposal versions stored only area/amount/description. Keep them readable.
    category: ProjectCostWorkstream | None = None
    area: str
    amount: float = Field(gt=0, le=1_000_000_000)
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    is_recurring: bool = False
    necessity: Literal["required", "optional", "recurring"] = "required"
    effort_hours_min: int | None = Field(default=None, ge=0)
    effort_hours_max: int | None = Field(default=None, ge=0)
    calculation_basis: str | None = None


class ProjectCostProposalDraftResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_feasibility_report_id: str
    currency: ProjectCostCurrency
    title: str
    summary: str
    items: list[ProjectCostProposalLineItemResponse]
    total_amount: float = Field(ge=0)
    monthly_recurring_amount: float = Field(default=0, ge=0)
    assumptions: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)


class ProjectCostProposalResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: str
    session_id: str
    version: int = Field(ge=1)
    source_feasibility_report_id: str
    currency: ProjectCostCurrency
    items: list[ProjectCostProposalLineItemResponse]
    total_amount: float = Field(ge=0)
    monthly_recurring_amount: float = Field(default=0, ge=0)
    title: str = "Project cost estimate"
    summary: str = ""
    assumptions: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)
    status: ProjectCostProposalStatus
    freelancer_name: str
    submitted_at: datetime
    freelancer_approved_at: datetime | None = None
    decided_at: datetime | None = None
    decision_note: str | None = None
    is_stale: bool = False
