from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

KnowledgeCategory = Literal[
    "clinic_appointments",
    "ecommerce",
    "portfolio_business",
    "auth_authorization",
    "api_database",
    "deployment_hosting",
]

KnowledgeSourceType = Literal[
    "internal_template",
    "technical_reference",
    "industry_workflow",
]

KnowledgeContentFormat = Literal["text", "markdown", "json"]

ApprovalStatus = Literal["approved", "draft", "deprecated"]

RetrievalStatus = Literal["ok", "empty", "unavailable", "unconfigured", "error"]


class KnowledgeDocumentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
    source: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=240)]
    source_type: KnowledgeSourceType
    category: KnowledgeCategory
    version: int = Field(default=1, ge=1)
    approval_status: ApprovalStatus = "draft"
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=50000)]
    content_format: KnowledgeContentFormat = "text"
    tags: list[str] = Field(default_factory=list, max_length=20)
    is_client_project: Literal[False] = False


class KnowledgeChunkPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: str
    title: str
    source: str
    source_type: KnowledgeSourceType
    category: KnowledgeCategory
    version: int = Field(ge=1)
    chunk_index: int = Field(ge=0)
    total_chunks: int = Field(ge=1)
    approval_status: ApprovalStatus
    content_hash: str
    text: str
    tags: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str


class IngestionDocumentResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: str
    status: Literal["ingested", "updated", "skipped_duplicate"]
    chunks_count: int = Field(ge=0)
    content_hash: str
    version: int = Field(ge=1)


class KnowledgeRetrievalHit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doc_id: str
    title: str
    source: str
    source_type: KnowledgeSourceType
    category: KnowledgeCategory
    version: int
    chunk_index: int
    approval_status: ApprovalStatus
    content_hash: str
    score: float
    text: str


class KnowledgeRetrievalResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: RetrievalStatus
    query: str
    threshold_applied: float | None = None
    hits: list[KnowledgeRetrievalHit] = Field(default_factory=list)
    message: str | None = None
