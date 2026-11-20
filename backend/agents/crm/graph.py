"""LangGraph state graph for AgentCRM: turns conversations into searchable memory and opportunities."""

from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, Optional
from langgraph.graph import END, StateGraph

from app.db import supabase
from app.llm import embed_text, generate_json, is_embedding_healthy
from agents.crm.schemas import (
    CRMExtractionResult,
    OpportunitiesResult,
    SpeakerDiarizationResult,
)
from agents.crm.state import CRMState
from agents.crm.transcribe import transcribe_audio

logger = logging.getLogger(__name__)


# =============================================================================
# Node A: Transcribe Audio (if audio input is present)
# =============================================================================
def node_transcribe(state: CRMState) -> Dict[str, Any]:
    """Transcribes audio using Groq hosted Whisper if audio bytes are supplied."""
    audio_bytes = state.get("audio_bytes")
    if audio_bytes:
        filename = state.get("audio_filename") or "audio_input.mp3"
        logger.info("Node 'transcribe': Transcribing audio file '%s'", filename)
        transcript = transcribe_audio(file_bytes=audio_bytes, filename=filename)
        return {"transcript": transcript}

    raw_text = state.get("raw_text")
    if raw_text:
        return {"transcript": raw_text.strip()}

    raise ValueError(
        "AgentCRM requires either 'raw_text' or 'audio_bytes' in execution state"
    )


# =============================================================================
# Node B: Label Speakers (LLM-based linguistic diarization)
# =============================================================================
def node_label_speakers(state: CRMState) -> Dict[str, Any]:
    """
    Labels conversational turns as Relationship Manager (RM) or Client.
    NOTE: This is approximate LLM-based linguistic tagging grounded in dialogue context,
    not acoustic voiceprint analysis.
    """
    transcript = state.get("transcript", "")
    logger.info("Node 'label_speakers': Performing LLM conversational turn tagging")

    prompt = (
        "You are an intelligent financial CRM assistant for a Mutual Fund Distributor (MFD).\n"
        "Analyze the following conversation transcript between a Relationship Manager (RM/advisor) and an investor client.\n"
        "Label each conversational turn as either 'RM' or 'Client' based on linguistic cues, role, questions, and advice given.\n"
        "Return the structured turns and a formatted transcript where each turn begins with [RM]: or [Client]:.\n"
        "If the input is an email, voice memo from client, or single message, assign the appropriate speaker tag.\n\n"
        f"--- TRANSCRIPT ---\n{transcript}\n------------------"
    )

    try:
        diarization = generate_json(prompt, SpeakerDiarizationResult)
        formatted = diarization.formatted_transcript.strip()
        if not formatted:
            formatted = transcript
        return {"labeled_transcript": formatted}
    except Exception as exc:
        logger.warning(
            "LLM speaker labeling failed, falling back to raw transcript: %s", exc
        )
        return {"labeled_transcript": transcript}


# =============================================================================
# Node C: Extract Structured Insights
# =============================================================================
def node_extract(state: CRMState) -> Dict[str, Any]:
    """
    Extracts structured memory: summary, topics, sentiment, concerns,
    action items, life events, product interests, and follow-up date.
    """
    content = state.get("labeled_transcript") or state.get("transcript", "")
    logger.info("Node 'extract': Extracting structured insights and sentiment")

    prompt = (
        "You are an expert Mutual Fund Distributor CRM analyst.\n"
        "Extract structured intelligence from the following client conversation.\n\n"
        "Extraction requirements:\n"
        "- summary: Concise, multi-sentence executive summary of the conversation and client intentions.\n"
        "- topics: List of key financial or life themes discussed (e.g. tax saving, ELSS, FD maturity, retirement).\n"
        "- sentiment: Must be strictly one of 'positive', 'neutral', or 'negative'.\n"
        "- concerns: Client hesitations, complaints, risk fears, or market worries.\n"
        "- action_items: Concrete follow-up commitments made by advisor or client.\n"
        "- life_events: Major personal/family events mentioned (e.g. child education, marriage, home purchase, retirement, job switch).\n"
        "- product_interests: Financial products discussed with interest (e.g. ELSS, Liquid Funds, Hybrid/Balanced, Gold ETF).\n"
        "- follow_up_date: Specific follow-up date in YYYY-MM-DD format if agreed or explicitly relevant, else null.\n\n"
        f"--- CONVERSATION ---\n{content}\n--------------------"
    )

    extracted = generate_json(prompt, CRMExtractionResult)
    return {"extraction": extracted.model_dump()}


# =============================================================================
# Node D: Embed Summary & Key Text (1536 dimensions)
# =============================================================================
def node_embed(state: CRMState) -> Dict[str, Any]:
    """
    Generates a 1536-dimensional semantic vector embedding.
    If embedding fails (e.g. due to rate limits or API downtime), returns None
    so the row is safely stored with a null embedding.
    """
    extraction = state.get("extraction", {})
    summary = extraction.get("summary", "")
    topics = ", ".join(extraction.get("topics", []))
    interests = ", ".join(extraction.get("product_interests", []))
    concerns = ", ".join(extraction.get("concerns", []))
    raw_content = state.get("labeled_transcript", "")[:800]

    embed_payload = (
        f"Summary: {summary}\n"
        f"Topics: {topics}\n"
        f"Interests: {interests}\n"
        f"Concerns: {concerns}\n"
        f"Excerpt: {raw_content}"
    ).strip()

    logger.info("Node 'embed': Attempting 1536d text embedding")
    try:
        if not is_embedding_healthy():
            logger.warning("Embedding service is unhealthy; setting null embedding")
            return {"embedding_vector": None}
        vector = embed_text(embed_payload)
        if len(vector) != 1536:
            logger.warning(
                "Embedding dimension %d != 1536; setting null embedding", len(vector)
            )
            return {"embedding_vector": None}
        return {"embedding_vector": vector}
    except Exception as exc:
        logger.warning(
            "Embedding generation encountered rate-limit or error (%s); storing with null embedding",
            exc,
        )
        return {"embedding_vector": None}


# =============================================================================
# Node E: Store in crm_interaction_vectors
# =============================================================================
def node_store(state: CRMState) -> Dict[str, Any]:
    """Persists the interaction record into the Supabase database."""
    client_id = state["client_id"]
    channel = state.get("channel_source", "WhatsApp")
    content = state.get("labeled_transcript") or state.get("transcript", "")
    extraction = state.get("extraction", {})
    sentiment = extraction.get("sentiment", "neutral")
    embedding = state.get("embedding_vector")

    insert_record = {
        "client_id": str(client_id),
        "channel_source": channel,
        "raw_content_text": content,
        "summary_json": extraction,
        "interaction_sentiment": sentiment,
        "embedding_vector": embedding,
        "logged_timestamp": datetime.now(timezone.utc).isoformat(),
    }

    logger.info("Node 'store': Inserting interaction into crm_interaction_vectors")
    res = supabase.table("crm_interaction_vectors").insert(insert_record).execute()
    created_id = None
    if res.data and len(res.data) > 0 and res.data[0].get("interaction_id") is not None:
        created_id = str(res.data[0].get("interaction_id"))

    return {"interaction_id": created_id}


# =============================================================================
# Node F: Identify & Record Opportunities
# =============================================================================
def node_opportunities(state: CRMState) -> Dict[str, Any]:
    """
    Identifies advisory and sales opportunities by comparing the interaction
    against the client's current portfolio holdings and recent history.
    Suggested messages are strictly DRAFTS for advisor review.
    Never promises guaranteed returns under SEBI compliance guidelines.
    """
    advisor_id = state["advisor_id"]
    client_id = state["client_id"]
    extraction = state.get("extraction", {})

    # 1. Fetch client profile info
    client_name = "Client"
    risk_profile = "Unassigned"
    try:
        c_res = (
            supabase.table("client_profiles")
            .select("full_name, risk_profile")
            .eq("client_id", str(client_id))
            .limit(1)
            .execute()
        )
        if c_res.data:
            client_name = c_res.data[0].get("full_name", "Client")
            risk_profile = c_res.data[0].get("risk_profile", "Unassigned")
    except Exception as exc:
        logger.warning("Failed to fetch client profile for opportunities: %s", exc)

    # 2. Fetch existing holdings snapshot
    holdings_summary = "No existing holdings recorded."
    try:
        h_res = (
            supabase.table("mutual_fund_holdings")
            .select("scheme_name, amc_code, total_units, current_nav")
            .eq("client_id", str(client_id))
            .execute()
        )
        if h_res.data:
            lines = [
                f"- {h['scheme_name']} ({h['amc_code']}): {h['total_units']} units @ NAV ₹{h['current_nav']}"
                for h in h_res.data
            ]
            holdings_summary = "\n".join(lines)
    except Exception as exc:
        logger.warning("Failed to fetch holdings for opportunities: %s", exc)

    # 3. Prompt LLM to analyze opportunities
    prompt = (
        "You are an expert sales and investment advisory intelligence agent for an Indian Mutual Fund Distributor (MFD).\n"
        "Your task is to identify actionable sales or advisory opportunities by comparing this recent conversation\n"
        "with the client's portfolio holdings and risk profile.\n\n"
        "CRITICAL COMPLIANCE AND CONDUCT RULES:\n"
        "1. Suggested messages are DRAFTS for the advisor to review and personalize.\n"
        "2. NEVER auto-send anything to clients.\n"
        "3. NEVER include promises of guaranteed returns, assured interest, or risk-free growth under SEBI regulatory guidelines.\n"
        "4. NEVER say a statement is 'official', 'prepared' or 'attached', and NEVER imply tax advice or guaranteed outcomes.\n"
        "5. Only surface opportunities with genuine rationale grounded in the conversation (e.g. maturing bank FD, upcoming tax year-end, underperforming fund, new goal or life event).\n"
        "6. If there is no meaningful opportunity, return an empty opportunities list.\n\n"
        f"Client Name: {client_name}\n"
        f"Risk Profile: {risk_profile}\n"
        f"Current Portfolio Holdings:\n{holdings_summary}\n\n"
        f"Conversation Summary:\n{extraction.get('summary', '')}\n"
        f"Topics: {', '.join(extraction.get('topics', []))}\n"
        f"Concerns: {', '.join(extraction.get('concerns', []))}\n"
        f"Product Interests: {', '.join(extraction.get('product_interests', []))}\n"
        f"Life Events: {', '.join(extraction.get('life_events', []))}\n"
        f"Action Items: {', '.join(extraction.get('action_items', []))}\n"
    )

    created_opportunities: List[Dict[str, Any]] = []
    try:
        result = generate_json(prompt, OpportunitiesResult)
        for opp in result.opportunities:
            opp_record = {
                "advisor_id": str(advisor_id),
                "client_id": str(client_id),
                "opportunity_type": opp.opportunity_type,
                "reason": opp.reason,
                "suggested_message": opp.suggested_message,
                "status": "new",
            }
            res = supabase.table("opportunities").insert(opp_record).execute()
            if res.data:
                created_opportunities.append(res.data[0])
            else:
                created_opportunities.append(opp_record)
    except Exception as exc:
        logger.warning("Opportunity generation/storage encountered error: %s", exc)

    return {"opportunities": created_opportunities}


# =============================================================================
# Graph Construction & Compilation
# =============================================================================
def build_crm_graph():
    """Builds and compiles the AgentCRM StateGraph."""
    graph = StateGraph(CRMState)

    graph.add_node("transcribe", node_transcribe)
    graph.add_node("label_speakers", node_label_speakers)
    graph.add_node("extract", node_extract)
    graph.add_node("embed", node_embed)
    graph.add_node("store", node_store)
    graph.add_node("opportunities", node_opportunities)

    graph.set_entry_point("transcribe")
    graph.add_edge("transcribe", "label_speakers")
    graph.add_edge("label_speakers", "extract")
    graph.add_edge("extract", "embed")
    graph.add_edge("embed", "store")
    graph.add_edge("store", "opportunities")
    graph.add_edge("opportunities", END)

    return graph.compile()


crm_workflow = build_crm_graph()


def run_crm_agent(
    advisor_id: str,
    client_id: str,
    channel_source: str,
    raw_text: Optional[str] = None,
    audio_bytes: Optional[bytes] = None,
    audio_filename: Optional[str] = None,
) -> CRMState:
    """Synchronous execution wrapper for AgentCRM workflow."""
    initial_state: CRMState = {
        "advisor_id": advisor_id,
        "client_id": client_id,
        "channel_source": channel_source,
        "raw_text": raw_text,
        "audio_bytes": audio_bytes,
        "audio_filename": audio_filename,
        "opportunities": [],
    }
    final_state = crm_workflow.invoke(initial_state)
    return final_state
