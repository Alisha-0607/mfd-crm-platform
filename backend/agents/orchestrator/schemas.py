"""Pydantic schemas and tool definitions for the Orchestrator Agent."""

from enum import Enum
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class AllowedToolName(str, Enum):
    """FIXED allow-list of tools available to the Orchestrator."""

    LIST_CLIENTS = "list_clients"
    GET_PORTFOLIO = "get_portfolio"
    SEARCH_INTERACTIONS = "search_interactions"
    RUN_AUDITOR = "run_auditor"
    LIST_REVIEW_QUEUE = "list_review_queue"
    RESOLVE_REVIEW_ITEM = "resolve_review_item"
    LIST_OPPORTUNITIES = "list_opportunities"
    SCAN_OPPORTUNITIES = "scan_opportunities"
    DRAFT_WHATSAPP_MESSAGE = "draft_whatsapp_message"
    REQUEST_CODE_CHANGE = "request_code_change"
    FINISH = "finish"


class ToolSelection(BaseModel):
    """
    LLM structured output schema for selecting the next step.
    CRITICAL: advisor_id is NOT included in this schema.
    advisor_id is ALWAYS injected by backend authentication code and never model output.
    """

    tool_name: AllowedToolName = Field(
        ...,
        description="The fixed allow-listed tool to execute, or 'finish' if the goal is complete.",
    )
    reasoning: str = Field(
        ..., description="Short, grounded rationale for selecting this tool."
    )
    client_id: Optional[str] = Field(
        None, description="Client UUID if relevant to the tool."
    )
    search_query: Optional[str] = Field(
        None, description="Query string for searching interactions or clients."
    )
    limit: Optional[int] = Field(None, description="Optional limit for list queries.")
    status_filter: Optional[str] = Field(
        None, description="Filter status (e.g., 'pending', 'new', 'done')."
    )
    item_id: Optional[str] = Field(
        None, description="Review queue item UUID to resolve."
    )
    action: Optional[str] = Field(
        None, description="'approve' or 'reject' when resolving review items."
    )
    message_topic_or_intent: Optional[str] = Field(
        None, description="Topic or context when drafting a WhatsApp message."
    )
    final_answer: Optional[str] = Field(
        None,
        description="Final concise answer to provide to the advisor when finishing.",
    )

    model_config = {
        "extra": "forbid",  # Strictly forbid any unexpected fields (e.g. injected SQL, injected advisor_id)
    }


class StepTrace(BaseModel):
    """Audit trace for each tool step executed in a run."""

    step: int
    tool: str
    input_summary: str
    outcome: str
    duration_ms: float


class PendingConfirmationObject(BaseModel):
    """Object returned by state-changing tools before user confirmation."""

    action_id: str
    action_type: str
    status: str = "awaiting_confirmation"
    message: str
    payload: Dict[str, Any]
    expires_at: Optional[str] = None


class OrchestratorRunResponse(BaseModel):
    """Response returned by the Orchestrator run API."""

    run_id: str
    advisor_id: str
    status: str
    final_output: str
    step_count: int
    step_traces: List[StepTrace] = Field(default_factory=list)
    tool_results: List[Dict[str, Any]] = Field(default_factory=list)
    pending_confirmation: Optional[PendingConfirmationObject] = None


class ConfirmationExecutionResponse(BaseModel):
    """Response returned upon confirming a pending action."""

    status: str
    action_id: str
    action_type: str
    executed_result: Dict[str, Any]


class ScheduledJobsResponse(BaseModel):
    """Response returned by the scheduled maintenance jobs endpoint."""

    run_id: str
    advisor_id: str
    status: str
    started_at: str
    finished_at: str
    jobs: Dict[str, Any]


class PurchaseExtractionResult(BaseModel):
    """Structured extraction of client's purchase instruction."""

    scheme_query: str = Field(
        description="The fund or scheme name/keywords mentioned by the client."
    )
    amount: float = Field(description="The numeric investment amount in INR.")
    order_type: Literal["lumpsum", "sip"] = Field(
        default="lumpsum",
        description="Whether the instruction is for a one-time lumpsum or recurring SIP.",
    )


class StatementEntry(BaseModel):
    """Single mutual fund holding extracted from CAS statement or image."""

    folio: Optional[str] = Field(default=None, description="Folio number if available")
    isin: Optional[str] = Field(
        default=None, description="12-character ISIN if available"
    )
    scheme: str = Field(description="Full or recognized mutual fund scheme name")
    units: float = Field(description="Total units held")
    value: float = Field(description="Current value or valuation amount in INR")
    date: Optional[str] = Field(
        default=None, description="Valuation or statement date (YYYY-MM-DD)"
    )


class StatementOCRResult(BaseModel):
    """Collection of holding entries extracted via vision LLM."""

    holdings: List[StatementEntry] = Field(
        default_factory=list,
        description="List of mutual fund holdings found on the statement document/image.",
    )


class OrderExecutionResult(BaseModel):
    """Result returned by execution adapters."""

    success: bool
    exchange_ref: str
    status: str
    message: str
    metadata: Dict[str, Any] = Field(default_factory=dict)
