"""Pydantic schemas for REST API request and response validation."""

from datetime import datetime
import re
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_MOBILE_RE = re.compile(r"^\+91[6-9][0-9]{9}$")
_PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")


def _validate_name_value(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        raise ValueError("Full name is required")
    return cleaned


def _validate_pan_value(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    cleaned = v.strip().upper()
    if not _PAN_RE.match(cleaned):
        raise ValueError("PAN must be 10 characters in format ABCDE1234F")
    return cleaned


def _validate_email_value(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    cleaned = v.strip()
    if not cleaned:
        return None
    if not _EMAIL_RE.match(cleaned):
        raise ValueError("Invalid email address")
    return cleaned


def _validate_mobile_value(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    cleaned = re.sub(r"[\s\-()]", "", v.strip())
    if not cleaned:
        return None
    if not _MOBILE_RE.match(cleaned):
        raise ValueError(
            "Mobile number must be a valid Indian mobile (+91 followed by 10 digits starting with 6-9)"
        )
    return cleaned


# ============================================================================
# Client Schemas
# ============================================================================


class ClientBase(BaseModel):
    """Base client profile attributes."""

    full_name: str = Field(
        ..., min_length=1, max_length=255, description="Full name of client"
    )
    email: Optional[str] = Field(
        None, max_length=255, description="Client email address"
    )
    mobile_number: Optional[str] = Field(
        None, max_length=20, description="Contact mobile number"
    )
    risk_profile: Literal["Aggressive", "Moderate", "Conservative", "Unassigned"] = (
        "Unassigned"
    )
    kyc_status: str = Field("Pending", description="KYC compliance status")


class ClientCreate(ClientBase):
    """Payload to create a new client. Raw PAN is hashed server-side and never saved raw."""

    pan: str = Field(
        ...,
        description="10-character Permanent Account Number (PAN)",
    )

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        return _validate_name_value(v) or ""

    @field_validator("pan")
    @classmethod
    def validate_pan(cls, v: str) -> str:
        return _validate_pan_value(v) or ""

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: Optional[str]) -> Optional[str]:
        return _validate_email_value(v)

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile_number(cls, v: Optional[str]) -> Optional[str]:
        return _validate_mobile_value(v)


class ClientUpdate(BaseModel):
    """Payload to update an existing client."""

    full_name: Optional[str] = Field(None, min_length=1, max_length=255)
    pan: Optional[str] = None
    email: Optional[str] = None
    mobile_number: Optional[str] = None
    risk_profile: Optional[
        Literal["Aggressive", "Moderate", "Conservative", "Unassigned"]
    ] = None
    kyc_status: Optional[str] = None

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: Optional[str]) -> Optional[str]:
        return _validate_name_value(v)

    @field_validator("pan")
    @classmethod
    def validate_pan(cls, v: Optional[str]) -> Optional[str]:
        return _validate_pan_value(v)

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: Optional[str]) -> Optional[str]:
        return _validate_email_value(v)

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile_number(cls, v: Optional[str]) -> Optional[str]:
        return _validate_mobile_value(v)


class ClientResponse(ClientBase):
    """Client profile representation returned to callers (never exposes raw PAN)."""

    client_id: UUID
    advisor_id: UUID
    firm_id: Optional[UUID] = None
    auth_user_id: Optional[UUID] = None
    pan_masked: Optional[str] = None
    portal_status: Optional[Literal["not_invited", "invited", "active"]] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PortalAccessRequest(BaseModel):
    """Request payload for provisioning or resetting client portal access."""

    mode: Literal["temp_password"] = "temp_password"


class PortalAccessResponse(BaseModel):
    """Response returned after provisioning client portal access."""

    status: Literal["temp_password"] = "temp_password"
    temp_password: Optional[str] = None


class ClientListResponse(BaseModel):
    """Paginated list of clients."""

    items: List[ClientResponse]
    total: int
    page: int
    limit: int


# ============================================================================
# Holdings Schemas
# ============================================================================


class HoldingBase(BaseModel):
    """Base mutual fund holding attributes."""

    folio_number: str = Field(..., min_length=1, description="Folio number at AMC")
    isin: str = Field(
        ..., min_length=12, max_length=12, description="12-character ISIN code"
    )
    amc_code: str = Field(
        ..., min_length=1, description="Asset Management Company code"
    )
    scheme_name: str = Field(
        ..., min_length=1, description="Full mutual fund scheme name"
    )
    total_units: float = Field(..., ge=0, description="Total units accumulated")
    current_nav: float = Field(..., ge=0, description="Current Net Asset Value")


class HoldingCreate(HoldingBase):
    """Payload to add a new holding to a client's portfolio."""

    valuation_timestamp: Optional[datetime] = None


class HoldingResponse(HoldingBase):
    """Holding response schema with database identifiers and timestamps."""

    holding_id: UUID
    client_id: UUID
    valuation_timestamp: datetime
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PortfolioSummaryResponse(BaseModel):
    """Consolidated portfolio valuation summary for a client."""

    client_id: UUID
    total_portfolio_value: float = Field(
        ..., description="Sum of total_units * current_nav across holdings"
    )
    holdings_count: int = Field(..., description="Total number of unique holdings")
    holdings: List[HoldingResponse] = Field(default_factory=list)


# ============================================================================
# Interaction Schemas
# ============================================================================


class InteractionCreate(BaseModel):
    """Payload to record an omnichannel communication interaction."""

    client_id: UUID
    channel_source: Literal["WhatsApp", "VoiceCall", "Email"]
    raw_content_text: str = Field(
        ..., min_length=1, description="Raw interaction transcript or text"
    )
    summary_json: Optional[Dict[str, Any]] = None
    interaction_sentiment: Optional[str] = None


class InteractionResponse(BaseModel):
    """Interaction response schema."""

    interaction_id: UUID
    client_id: UUID
    channel_source: str
    raw_content_text: str
    summary_json: Optional[Dict[str, Any]] = None
    interaction_sentiment: Optional[str] = None
    logged_timestamp: datetime
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ============================================================================
# Search & Agent Schemas
# ============================================================================


class SearchRequest(BaseModel):
    """Semantic vector search query request."""

    query: str = Field(
        ..., min_length=1, description="Search terms or natural language query"
    )
    limit: Optional[int] = Field(5, ge=1, le=50, description="Max matches to return")


class SearchMatch(BaseModel):
    """Single semantic search match result."""

    interaction_id: UUID
    client_id: UUID
    client_name: Optional[str] = None
    channel_source: str
    raw_content_text: str
    summary_json: Optional[Dict[str, Any]] = None
    interaction_sentiment: Optional[str] = None
    logged_timestamp: Optional[datetime] = None
    similarity: float


class SearchResponse(BaseModel):
    """Semantic search response containing matches and grounded LLM answer."""

    query: str
    matches: List[SearchMatch] = Field(default_factory=list)
    short_answer: Optional[str] = None
    count: int
    search_mode: str = "semantic"
    note: Optional[str] = None


class CRMRunResponse(BaseModel):
    """Response returned by AgentCRM execution."""

    job_id: Optional[str] = None
    interaction_id: Optional[UUID] = None
    client_id: UUID
    channel: str
    transcript: Optional[str] = None
    labeled_transcript: Optional[str] = None
    summary: Dict[str, Any]
    embedding_stored: bool
    warning: Optional[str] = None
    opportunities: List[Dict[str, Any]] = Field(default_factory=list)


class BackfillEmbeddingsResponse(BaseModel):
    """Summary of vector backfill execution."""

    status: Literal["completed", "partial", "failed"] = "completed"
    total_processed: int
    backfilled: int
    failed: int
    message: str
    reasons: List[Dict[str, Any]] = Field(default_factory=list)


class OpportunityResponse(BaseModel):
    """Sales or advisory opportunity representation."""

    id: UUID
    advisor_id: UUID
    client_id: UUID
    client_name: Optional[str] = None
    opportunity_type: str
    reason: str
    suggested_message: str
    status: Literal["new", "dismissed", "done"]
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class OpportunityStatusUpdate(BaseModel):
    """Payload to update opportunity workflow status."""

    status: Literal["new", "dismissed", "done"]


class OpportunityScanResponse(BaseModel):
    """Summary of batch opportunities scan across advisor clients."""

    clients_scanned: int
    opportunities_created: int
    opportunities: List[Dict[str, Any]] = Field(default_factory=list)


class AgentRunRequest(BaseModel):
    """Generic payload for triggering agent tasks."""

    payload: Optional[Dict[str, Any]] = Field(default_factory=dict)


# ============================================================================
# Review Queue & Auditor Schemas
# ============================================================================


class ReviewQueueItemResponse(BaseModel):
    """Review queue item representation."""

    id: UUID
    source_table: str
    source_id: Optional[UUID] = None
    reason: str
    confidence: float
    status: str
    advisor_id: Optional[UUID] = None
    suggested_client_id: Optional[UUID] = None
    payload: Optional[Dict[str, Any]] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ResolveReviewRequest(BaseModel):
    """Payload to resolve an item in the human-in-the-loop review queue."""

    action: Literal["approve", "reject"]
    client_id: Optional[UUID] = Field(
        None, description="Optional override client UUID for resolution"
    )


class AuditorRunResponse(BaseModel):
    """Auditor execution run summary."""

    job_id: Optional[str] = None
    run_id: Optional[str] = None
    status: Optional[str] = None
    rows_read: int
    auto_applied: int
    queued: int
    duplicates_skipped: int
    duplicates_in_file: int = 0
    duplicates_existing: int = 0
    rows_failed: int = 0
    commission_totals: Dict[str, Any]
    ai_calls: int = 0
    ai_unavailable_rows: int = 0
    duration_seconds: float = 0.0
    time_budget_hit: bool = False
    timings: Optional[Dict[str, Any]] = None

    model_config = ConfigDict(extra="allow")


# ============================================================================
# Orchestrator & Agent Runs Schemas
# ============================================================================


class AgentRunRecordResponse(BaseModel):
    """Historical agent execution record with step traces."""

    id: UUID
    advisor_id: UUID
    agent_name: str
    status: str
    input_summary: Optional[Dict[str, Any]] = None
    result_summary: Optional[Dict[str, Any]] = None
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    created_at: Optional[datetime] = None
    steps: Optional[List[Dict[str, Any]]] = None

    model_config = ConfigDict(from_attributes=True, extra="allow")


class JobResponse(BaseModel):
    """Unified background/async job status and plain-language result."""

    id: str
    job_type: Literal["import", "audio_note", "statement_upload"]
    status: Literal["queued", "running", "done", "failed"]
    progress: int = Field(0, ge=0, le=100)
    file_name: Optional[str] = None
    message: Optional[str] = None
    summary: Optional[str] = None
    rows_imported: int = 0
    rows_need_review: int = 0
    rows_duplicates: int = 0
    error_message: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
