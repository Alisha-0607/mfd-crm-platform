"""Pydantic schemas used for AgentCRM LLM structured extraction, diarization, and opportunities."""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

# =============================================================================
# Speaker Diarization Schemas (LLM-based linguistic tagging)
# =============================================================================


class SpeakerTurn(BaseModel):
    """Single conversational turn tagged by speaker role."""

    speaker: Literal["RM", "Client"] = Field(
        ..., description="Role of the speaker: RM (advisor) or Client"
    )
    text: str = Field(..., description="Content spoken during this conversational turn")


class SpeakerDiarizationResult(BaseModel):
    """
    LLM-based approximate conversational diarization.
    NOTE: This is semantic/linguistic turn labeling performed by the LLM,
    not acoustic voiceprint diarization.
    """

    turns: List[SpeakerTurn] = Field(
        default_factory=list, description="Ordered conversational turns"
    )
    formatted_transcript: str = Field(
        ...,
        description="Full dialogue text formatted with [RM]: ... and [Client]: ... prefixes",
    )


# =============================================================================
# Structured Information Extraction Schemas
# =============================================================================


class CRMExtractionResult(BaseModel):
    """Structured memory extracted from client communication."""

    summary: str = Field(
        ...,
        description="Concise multi-sentence summary of the conversation and client intent",
    )
    topics: List[str] = Field(
        default_factory=list,
        description="Key financial and personal topics discussed (e.g. tax planning, ELSS, FD maturity)",
    )
    sentiment: Literal["positive", "neutral", "negative"] = Field(
        ...,
        description="Overall client sentiment during the interaction",
    )
    concerns: List[str] = Field(
        default_factory=list,
        description="Specific client hesitations, worries, complaints, or risk fears",
    )
    action_items: List[str] = Field(
        default_factory=list,
        description="Commitments or next steps agreed upon between advisor and client",
    )
    life_events: List[str] = Field(
        default_factory=list,
        description="Significant personal/family life milestones mentioned (e.g. marriage, retirement, home buying, job change)",
    )
    product_interests: List[str] = Field(
        default_factory=list,
        description="Financial products or schemes mentioned with interest (e.g. ELSS, Liquid Fund, Balanced Advantage, Gold ETF)",
    )
    follow_up_date: Optional[str] = Field(
        None,
        description="Agreed or recommended follow-up date in YYYY-MM-DD format if detected, otherwise null",
    )


# =============================================================================
# Sales & Advisory Opportunities Schemas
# =============================================================================


class OpportunityCandidate(BaseModel):
    """Advisory or sales opportunity identified by AgentCRM."""

    opportunity_type: str = Field(
        ...,
        description="Category: e.g. tax_saving, fd_reinvestment, portfolio_rebalancing, sip_topup, retirement_planning",
    )
    reason: str = Field(
        ...,
        description="Grounded business rationale connecting interaction signals to client holdings and goals",
    )
    suggested_message: str = Field(
        ...,
        description="Draft message for advisor review. Must NEVER promise guaranteed returns or assured gains under SEBI rules.",
    )


class OpportunitiesResult(BaseModel):
    """Collection of detected advisor opportunities."""

    opportunities: List[OpportunityCandidate] = Field(
        default_factory=list,
        description="List of actionable advisory opportunities surfaced for advisor review",
    )


# =============================================================================
# Semantic Search Synthesis Schemas
# =============================================================================


class SearchAnswerResult(BaseModel):
    """Concise answer synthesized from matched CRM interactions."""

    short_answer: str = Field(
        ...,
        description="Short direct answer strictly derived from matched interactions. States 'No relevant interactions found.' when absent.",
    )
