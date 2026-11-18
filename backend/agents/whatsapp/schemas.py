"""Pydantic schemas and enums for AgentWhatsApp."""

from enum import Enum
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class WhatsAppIntent(str, Enum):
    """Permitted client intents for WhatsApp assistant."""

    portfolio_status = "portfolio_status"
    capital_gains_request = "capital_gains_request"
    purchase_instruction = "purchase_instruction"
    statement_upload = "statement_upload"
    confirm = "confirm"
    cancel = "cancel"
    help = "help"
    human_handoff = "human_handoff"
    needs_human = "needs_human"
    unknown = "unknown"


class IntentClassificationResult(BaseModel):
    """Result of intent classification from client message."""

    intent: WhatsAppIntent = Field(
        description="The classified intent of the client from the permitted enum only."
    )
    language: Literal["English", "Hindi", "Marathi", "Hinglish"] = Field(
        default="English",
        description="The detected primary language or dialect of the client message.",
    )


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
    simulated: bool = True
    message: str
    metadata: Dict[str, Any] = Field(default_factory=dict)
