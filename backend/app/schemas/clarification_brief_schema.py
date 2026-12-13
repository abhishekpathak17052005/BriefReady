from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from typing_extensions import Annotated

from app.schemas.brief_schema import BriefResponse

ApprovalState = Literal["draft", "approved", "needs_revision"]
ALLOWED_APPROVAL_SECTIONS = frozenset({
    "overview",
    "scope",
    "requirements",
    "deliverables",
    "acceptance_criteria",
    "technical_spec",
})


class BriefUnresolvedDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: str
    description: str
    status: Literal["unclear", "missing"]
    reason: str
    skipped: bool = False
    question_id: str | None = None


class WorkflowEvidenceReference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requirement_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    information_source: Literal["original_request", "client_answer"]
    excerpt: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    question_id: str | None = None


class WorkflowStatement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=800)]
    evidence: list[WorkflowEvidenceReference] = Field(default_factory=list, max_length=12)
    support_status: Literal["supported", "suggested", "client_edited"] = "suggested"
    provenance: Literal["ai_generated", "client_edited"] = "ai_generated"


class BriefWorkflowStep(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    action: WorkflowStatement
    system_response: WorkflowStatement | None = None


class BriefWorkflowAlternative(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    condition: WorkflowStatement
    steps: list[BriefWorkflowStep] = Field(min_length=1, max_length=20)
    expected_outcome: WorkflowStatement


class BriefWorkflowOpenQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    decision: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]
    related_requirement_id: str | None = None
    question_id: str | None = None
    status: Literal["unresolved", "suggested"] = "suggested"


class BriefUserWorkflow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    actor_role_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
    goal: WorkflowStatement
    trigger: WorkflowStatement | None = None
    preconditions: list[WorkflowStatement] = Field(default_factory=list, max_length=12)
    steps: list[BriefWorkflowStep] = Field(min_length=1, max_length=30)
    expected_outcome: WorkflowStatement
    alternatives: list[BriefWorkflowAlternative] = Field(default_factory=list, max_length=10)
    open_questions: list[BriefWorkflowOpenQuestion] = Field(default_factory=list, max_length=10)
    grounding_status: Literal["supported", "partially_supported", "suggested"] = "suggested"
    provenance: Literal["ai_generated", "client_edited"] = "ai_generated"

    @model_validator(mode="after")
    def validate_unique_steps(self):
        step_ids = [step.id for step in self.steps]
        if len(step_ids) != len(set(step_ids)):
            raise ValueError("Workflow step ids must be unique")
        alternative_ids = [flow.id for flow in self.alternatives]
        if len(alternative_ids) != len(set(alternative_ids)):
            raise ValueError("Alternative flow ids must be unique")
        titles = [flow.label.casefold() for flow in self.alternatives]
        if len(titles) != len(set(titles)):
            raise ValueError("Alternative flows must not be duplicated")
        return self


class BriefUserRole(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    description: WorkflowStatement
    responsibilities: list[WorkflowStatement] = Field(default_factory=list, max_length=12)
    permissions: list[WorkflowStatement] = Field(default_factory=list, max_length=12)
    actions: list[WorkflowStatement] = Field(default_factory=list, max_length=20)
    relevant_features: list[WorkflowStatement] = Field(default_factory=list, max_length=20)
    evidence: list[WorkflowEvidenceReference] = Field(default_factory=list, max_length=12)
    source_status: Literal["confirmed", "suggested", "client_edited"] = "suggested"
    provenance: Literal["ai_generated", "client_edited"] = "ai_generated"
    workflows: list[BriefUserWorkflow] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_unique_workflows_and_actor(self):
        if len({workflow.title.casefold() for workflow in self.workflows}) != len(self.workflows):
            raise ValueError("Workflow titles must be unique within a role")
        if len({workflow.id for workflow in self.workflows}) != len(self.workflows):
            raise ValueError("Workflow ids must be unique within a role")
        if any(workflow.actor_role_id != self.id for workflow in self.workflows):
            raise ValueError("Workflow actor must match its containing role")
        return self


def validate_unique_user_roles(roles: list[BriefUserRole]) -> list[BriefUserRole]:
    names = [role.name.casefold() for role in roles]
    ids = [role.id for role in roles]
    if len(names) != len(set(names)):
        raise ValueError("User roles must not be duplicated")
    if len(ids) != len(set(ids)):
        raise ValueError("User role ids must be unique")
    return roles


class BriefSectionApproval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: ApprovalState = "draft"
    updated_by_id: str | None = None
    updated_by_name: str | None = None
    updated_by_role: str | None = None
    note: str | None = None
    updated_at: datetime | None = None


class BriefChangeEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = 1
    actor_id: str
    actor_name: str
    actor_role: str
    action: Literal["generated", "updated", "section_approval_updated"]
    sections_changed: list[str] = Field(default_factory=list)
    summary: str
    changed_at: datetime


class UpdateBriefSectionApprovalsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_approvals: dict[str, ApprovalState] = Field(min_length=1, max_length=12)
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


class DesignParameterSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: Literal["theme_colors", "font_style", "animation_3d"]
    label: str
    status: Literal["confirmed", "missing_rollback_to_client", "not_specified"]
    selected_value: str | None = None
    question_id: str | None = None
    note: str


class ClarificationBriefResponse(BriefResponse):
    """Session-generated brief with explicit review, spec sections, approvals, and change history."""

    clarification_session_id: str
    brief_version: int = 1
    draft_status: Literal["draft_awaiting_client_review", "approved"] = "draft_awaiting_client_review"
    out_of_scope: list[str] = Field(default_factory=list)
    problem_statement: str = ""
    objectives: list[str] = Field(default_factory=list)
    target_users: list[str] = Field(default_factory=list)
    user_roles_and_permissions: list[str] = Field(default_factory=list)
    user_roles: list[BriefUserRole] = Field(default_factory=list, max_length=12)
    features_and_modules: list[str] = Field(default_factory=list)
    non_functional_requirements: list[str] = Field(default_factory=list)
    technical_requirements: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    proceeded_with_unresolved: bool = False
    design_parameters: list[DesignParameterSpec] = Field(default_factory=list)
    section_approvals: dict[str, BriefSectionApproval] = Field(default_factory=dict)
    change_history: list[BriefChangeEntry] = Field(default_factory=list)
    unresolved_decisions: list[BriefUnresolvedDecision] = Field(default_factory=list)
    missing_information: list[BriefUnresolvedDecision] = Field(default_factory=list)
    technical_suggestions: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_user_role_collection(self):
        validate_unique_user_roles(self.user_roles)
        return self
