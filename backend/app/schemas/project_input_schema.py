"""Schemas for Multi-Modal Project Input (Files, Voice Transcripts, Images, Documents, Website References)."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

InputFileCategory = Literal["document", "image", "audio"]


class UploadProjectFilePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(min_length=3, max_length=120)
    category: InputFileCategory
    data_base64: str = Field(min_length=4, max_length=8_000_000)


class ProjectInputFileResponse(BaseModel):
    file_id: str
    owner_id: str
    filename: str
    content_type: str
    category: InputFileCategory
    size_bytes: int
    extracted_text: str | None = None
    extraction_status: Literal["extracted", "transcribed", "analyzed", "stored_only"] = "stored_only"
    extraction_note: str | None = None
    download_url: str
    created_at: datetime


class AnalyzeWebsiteReferencePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: str = Field(min_length=8, max_length=500)


class WebsiteReferenceSummary(BaseModel):
    url: str
    title: str | None = None
    typography: list[str] = Field(default_factory=list)
    color_palette: list[str] = Field(default_factory=list)
    navigation_items: list[str] = Field(default_factory=list)
    layout_patterns: list[str] = Field(default_factory=list)
    visual_direction: str | None = None
    fetched_at: datetime | None = None


class StructuredProjectInputs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    objectives: str | None = Field(default=None, max_length=4000)
    expected_functionalities: str | None = Field(default=None, max_length=4000)
    target_audience: str | None = Field(default=None, max_length=2000)
    business_requirements: str | None = Field(default=None, max_length=4000)
    additional_instructions: str | None = Field(default=None, max_length=2000)
