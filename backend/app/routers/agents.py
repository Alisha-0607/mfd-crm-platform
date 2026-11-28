"""Autonomous agent triggering endpoints."""

import base64
from datetime import date, datetime
from decimal import Decimal
import logging
from pathlib import Path
import time
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from agents.auditor.graph import run_auditor
from agents.crm.graph import run_crm_agent
from agents.crm.schemas import OpportunitiesResult
from agents.crm.transcribe import ALLOWED_AUDIO_EXTENSIONS, MAX_AUDIO_BYTES
from agents.orchestrator import (
    ConfirmationExecutionResponse,
    OrchestratorRunResponse,
    PendingConfirmationObject,
    ScheduledJobsResponse,
    StepTrace,
    execute_confirmed_action,
    run_orchestrator,
    run_scheduled_jobs,
)
from agents.whatsapp.graph import run_whatsapp_agent as execute_whatsapp_agent
from app.agent_run_helper import record_agent_run
from app.config import settings
from app.db import supabase
from app import cache
from app.llm import embed_text, generate_json, is_embedding_healthy
from app.schemas import (
    AgentRunRecordResponse,
    AuditorRunResponse,
    BackfillEmbeddingsResponse,
    CRMRunResponse,
    OpportunityScanResponse,
)
from app.security import verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/agents", tags=["Agents"])


def _verify_client_ownership(client_id: UUID, advisor_id: str) -> None:
    """Verifies that the target client exists and belongs to the authenticated advisor."""
    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id")
            .eq("client_id", str(client_id))
            .eq("advisor_id", advisor_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database error while verifying client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Client profile '{client_id}' not found for the authenticated advisor; list clients with GET /v1/clients first",
        )


@router.post("/auditor/run", response_model=AuditorRunResponse)
async def run_auditor_agent(
    file: UploadFile = File(
        ..., description="RTA transaction feed file (CSV, TXT, XLSX, DBF)"
    ),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Trigger AgentAuditor to ingest, clean, match, and calculate commissions
    from an uploaded RTA transaction feed file.
    """
    try:
        file_bytes = await file.read()
        file_name = file.filename or "uploaded_rta_feed.csv"
        with record_agent_run(
            agent_name="AgentAuditor",
            advisor_id=advisor_id,
            input_summary={"file_name": file_name, "file_size_bytes": len(file_bytes)},
        ) as tracker:
            summary = run_auditor(
                advisor_id=advisor_id, file_name=file_name, file_bytes=file_bytes
            )
            cache.invalidate_all_for_advisor(advisor_id)
            res_dict = (
                summary.model_dump()
                if hasattr(summary, "model_dump")
                else (summary if isinstance(summary, dict) else {})
            )
            tracker.complete(result_summary=res_dict)
            return summary
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AgentAuditor execution failed: {str(exc)}",
        ) from exc


@router.post("/crm/run", response_model=CRMRunResponse)
async def run_crm_agent_endpoint(
    client_id: UUID = Form(..., description="Target client profile UUID"),
    channel: Literal["WhatsApp", "VoiceCall", "Email"] = Form(
        ..., description="Communication channel"
    ),
    text: Optional[str] = Form(
        None, description="Raw textual conversation or email transcript"
    ),
    file: Optional[UploadFile] = File(
        None, description="Audio file (mp3, wav, m4a, ogg; max 20MB)"
    ),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Trigger AgentCRM on a client conversation (raw text or recorded audio).
    Extracts structured memory, generates semantic embeddings, and identifies draft opportunities.
    """
    # 1. Require either text or audio file (not both, not neither)
    clean_text = (text or "").strip()
    has_text = bool(clean_text)
    has_file = file is not None

    if has_text and has_file:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Both 'text' and audio 'file' were provided. Provide either 'text' or audio 'file', not both.",
        )
    if not has_text and not has_file:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Either 'text' or audio 'file' must be provided",
        )

    audio_bytes: Optional[bytes] = None
    audio_filename: Optional[str] = None

    if file is not None:
        filename = file.filename or "audio_input.mp3"
        ext = Path(filename).suffix.lower()
        if ext not in ALLOWED_AUDIO_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Unsupported audio format '{ext}'. Allowed extensions are: {', '.join(sorted(ALLOWED_AUDIO_EXTENSIONS))}",
            )
        audio_bytes = await file.read()
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            size_mb = len(audio_bytes) / (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Audio file size ({size_mb:.2f} MB) exceeds maximum 20 MB limit",
            )
        audio_filename = filename

    # 2. Enforce client ownership
    _verify_client_ownership(client_id, advisor_id)

    # 3. Execute LangGraph CRM Agent
    try:
        with record_agent_run(
            agent_name="AgentCRM",
            advisor_id=advisor_id,
            input_summary={"client_id": str(client_id), "channel": channel},
        ) as tracker:
            final_state = run_crm_agent(
                advisor_id=advisor_id,
                client_id=str(client_id),
                channel_source=channel,
                raw_text=clean_text if clean_text else None,
                audio_bytes=audio_bytes,
                audio_filename=audio_filename,
            )
            tracker.complete(
                result_summary={
                    "interaction_id": final_state.get("interaction_id"),
                    "opportunities_count": len(final_state.get("opportunities") or []),
                }
            )
    except Exception as exc:
        logger.error("AgentCRM workflow failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AgentCRM workflow failed: {str(exc)}",
        ) from exc

    embedding_stored = final_state.get("embedding_vector") is not None
    warning = (
        None
        if embedding_stored
        else "Embedding generation failed; interaction stored with null embedding"
    )

    return CRMRunResponse(
        interaction_id=(
            UUID(final_state["interaction_id"])
            if final_state.get("interaction_id")
            else None
        ),
        client_id=client_id,
        channel=channel,
        transcript=final_state.get("transcript"),
        labeled_transcript=final_state.get("labeled_transcript"),
        summary=final_state.get("extraction", {}),
        embedding_stored=embedding_stored,
        warning=warning,
        opportunities=final_state.get("opportunities", []),
    )


def _sanitize_error_message(err: Exception) -> str:
    """Strips secrets and sensitive tokens from error strings."""
    msg = str(err)
    if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY in msg:
        msg = msg.replace(settings.GEMINI_API_KEY, "[REDACTED]")
    if settings.GROQ_API_KEY and settings.GROQ_API_KEY in msg:
        msg = msg.replace(settings.GROQ_API_KEY, "[REDACTED]")
    if settings.SUPABASE_SECRET_KEY and settings.SUPABASE_SECRET_KEY in msg:
        msg = msg.replace(settings.SUPABASE_SECRET_KEY, "[REDACTED]")
    return msg


@router.post("/crm/backfill-embeddings", response_model=BackfillEmbeddingsResponse)
async def backfill_crm_embeddings(
    batch_size: int = 20,
    delay_seconds: float = 0.5,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Backfills semantic embeddings for any interactions belonging to this advisor's clients
    where embedding_vector is currently null.
    Processes in small batches with rate-limit pacing.
    Stops batch early if embeddings are unhealthy.
    Returns status 'completed', 'partial', or 'failed' with per-item reasons (no secrets).
    Returns HTTP 503 if every item failed because the embedding service was unreachable.
    """
    if not is_embedding_healthy():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Embedding service is currently unreachable or unhealthy. Circuit breaker is active.",
        )

    try:
        # Retrieve clients belonging to this advisor
        clients_res = (
            supabase.table("client_profiles")
            .select("client_id")
            .eq("advisor_id", advisor_id)
            .execute()
        )
        client_ids = [str(c["client_id"]) for c in (clients_res.data or [])]
        if not client_ids:
            return BackfillEmbeddingsResponse(
                status="completed",
                total_processed=0,
                backfilled=0,
                failed=0,
                message="No clients found for authenticated advisor",
                reasons=[],
            )

        # Retrieve interactions with null embedding for this advisor's clients
        int_res = (
            supabase.table("crm_interaction_vectors")
            .select("interaction_id, client_id, raw_content_text, summary_json")
            .in_("client_id", client_ids)
            .is_("embedding_vector", "null")
            .limit(batch_size)
            .execute()
        )
        records = int_res.data or []
        if not records:
            return BackfillEmbeddingsResponse(
                status="completed",
                total_processed=0,
                backfilled=0,
                failed=0,
                message="No missing embeddings found for this advisor's interactions",
                reasons=[],
            )

        backfilled_count = 0
        failed_count = 0
        per_item_reasons: List[Dict[str, Any]] = []
        all_failed_unreachable = True

        for row in records:
            # Stop the batch early if embeddings are unhealthy
            if not is_embedding_healthy():
                logger.warning(
                    "Embeddings became unhealthy during backfill batch. Stopping early."
                )
                break

            summary_data = row.get("summary_json") or {}
            summary = (
                summary_data.get("summary", "")
                if isinstance(summary_data, dict)
                else ""
            )
            raw_text = (row.get("raw_content_text") or "")[:800]
            embed_text_input = f"Summary: {summary}\nContent: {raw_text}".strip()
            if not embed_text_input:
                embed_text_input = "Client interaction record"

            try:
                vec = embed_text(embed_text_input)
                if len(vec) == 1536:
                    supabase.table("crm_interaction_vectors").update(
                        {"embedding_vector": vec}
                    ).eq("interaction_id", row["interaction_id"]).execute()
                    backfilled_count += 1
                    all_failed_unreachable = False
                else:
                    failed_count += 1
                    all_failed_unreachable = False
                    per_item_reasons.append(
                        {
                            "interaction_id": str(row["interaction_id"]),
                            "reason": f"Embedding dimension {len(vec)} != 1536",
                        }
                    )
            except Exception as exc:
                failed_count += 1
                sanitized_reason = _sanitize_error_message(exc)
                per_item_reasons.append(
                    {
                        "interaction_id": str(row["interaction_id"]),
                        "reason": sanitized_reason,
                    }
                )
                logger.warning(
                    "Backfill embedding failed for interaction %s: %s",
                    row.get("interaction_id"),
                    sanitized_reason,
                )
                # If circuit breaker tripped, stop the batch early
                if not is_embedding_healthy():
                    logger.warning(
                        "Embeddings became unhealthy after failure on interaction %s. Stopping early.",
                        row.get("interaction_id"),
                    )
                    break

            if delay_seconds > 0:
                time.sleep(delay_seconds)

        total_processed = backfilled_count + failed_count

        # If every item failed because the embedding service was unreachable -> HTTP 503
        if total_processed > 0 and backfilled_count == 0 and all_failed_unreachable:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Embedding service unreachable: all {total_processed} items failed to backfill.",
            )

        if backfilled_count == total_processed and total_processed > 0:
            status_val = "completed"
            message_val = (
                f"Backfilled {backfilled_count} interaction embeddings successfully"
            )
        elif backfilled_count > 0:
            status_val = "partial"
            message_val = f"Backfilled {backfilled_count} interaction embeddings with {failed_count} failures"
        else:
            status_val = "failed"
            message_val = f"Failed to backfill {failed_count} interaction embeddings"

        return BackfillEmbeddingsResponse(
            status=status_val,
            total_processed=total_processed,
            backfilled=backfilled_count,
            failed=failed_count,
            message=message_val,
            reasons=per_item_reasons,
        )

    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Backfill embeddings error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Backfill embeddings failed: {str(exc)}",
        ) from exc


@router.post("/crm/opportunities/scan", response_model=OpportunityScanResponse)
async def scan_opportunities_for_advisor(
    advisor_id: str = Depends(verify_api_key),
):
    """
    Analyzes all clients belonging to the authenticated advisor and surfaces new sales
    and advisory opportunities grounded in their recent interactions, notes, and portfolio holdings.
    """
    try:
        clients_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name, risk_profile")
            .eq("advisor_id", advisor_id)
            .execute()
        )
        clients = clients_res.data or []
        if not clients:
            return OpportunityScanResponse(
                clients_scanned=0,
                opportunities_created=0,
                opportunities=[],
            )

        total_created: List[Dict[str, Any]] = []

        for client in clients:
            c_id = str(client["client_id"])
            c_name = client.get("full_name", "Client")
            c_risk = client.get("risk_profile", "Unassigned")

            # Fetch client holdings
            h_res = (
                supabase.table("mutual_fund_holdings")
                .select("scheme_name, amc_code, total_units, current_nav")
                .eq("client_id", c_id)
                .execute()
            )
            holdings = h_res.data or []
            holdings_lines = [
                f"- {h['scheme_name']} ({h['amc_code']}): {h['total_units']} units @ ₹{h['current_nav']}"
                for h in holdings
            ]
            holdings_text = (
                "\n".join(holdings_lines)
                if holdings_lines
                else "No mutual fund holdings currently recorded."
            )

            # Fetch recent interactions
            int_res = (
                supabase.table("crm_interaction_vectors")
                .select(
                    "channel_source, logged_timestamp, summary_json, raw_content_text"
                )
                .eq("client_id", c_id)
                .order("logged_timestamp", desc=True)
                .limit(3)
                .execute()
            )
            interactions = int_res.data or []
            interaction_lines = []
            for item in interactions:
                s_dict = item.get("summary_json") or {}
                summary_text = (
                    s_dict.get("summary") or item.get("raw_content_text", "")[:200]
                )
                interaction_lines.append(
                    f"[{item.get('channel_source')}] {summary_text}"
                )
            interaction_text = (
                "\n".join(interaction_lines)
                if interaction_lines
                else "No recent interactions on record."
            )

            # Analyze opportunities for this client
            prompt = (
                "You are an investment advisory intelligence agent for an Indian Mutual Fund Distributor (MFD).\n"
                "Analyze the following client context to identify sales or financial advisory opportunities.\n\n"
                "COMPLIANCE & REGULATORY RULES:\n"
                "- Suggested messages are strictly DRAFTS for advisor review.\n"
                "- NEVER auto-send to clients.\n"
                "- NEVER promise guaranteed returns or assured profits under SEBI regulations.\n"
                "- NEVER claim statements are official, prepared, or attached, and NEVER imply tax advice or guaranteed outcomes.\n"
                "- Only return genuine opportunities supported by client holdings, risk profile, or conversation history.\n"
                "- Return an empty list if no clear opportunity is justified.\n\n"
                f"Client: {c_name} (Risk Profile: {c_risk})\n"
                f"Holdings Snapshot:\n{holdings_text}\n\n"
                f"Recent Interactions:\n{interaction_text}\n"
            )

            try:
                opp_res = generate_json(prompt, OpportunitiesResult)
                for opp in opp_res.opportunities:
                    opp_record = {
                        "advisor_id": advisor_id,
                        "client_id": c_id,
                        "opportunity_type": opp.opportunity_type,
                        "reason": opp.reason,
                        "suggested_message": opp.suggested_message,
                        "status": "new",
                    }
                    res = supabase.table("opportunities").insert(opp_record).execute()
                    if res.data:
                        total_created.append(res.data[0])
                    else:
                        total_created.append(opp_record)
            except Exception as client_err:
                logger.warning(
                    "Opportunity analysis skipped for client %s: %s", c_id, client_err
                )
                continue

        return OpportunityScanResponse(
            clients_scanned=len(clients),
            opportunities_created=len(total_created),
            opportunities=total_created,
        )

    except Exception as exc:
        logger.error("Opportunity scan failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Opportunity scan failed: {str(exc)}",
        ) from exc


def _has_bytes(obj: Any) -> bool:
    """Check if an object contains bytes anywhere in its structure."""
    if isinstance(obj, (bytes, bytearray)):
        return True
    if isinstance(obj, dict):
        return any(_has_bytes(v) for v in obj.values())
    if isinstance(obj, (list, tuple)):
        return any(_has_bytes(x) for x in obj)
    return False


def _sanitize_simulated_reply_item(item: Any) -> Any:
    """
    Recursively converts bytes to base64, Decimal to float,
    datetime/date to isoformat, and UUID to str.
    """
    if isinstance(item, (bytes, bytearray)):
        return base64.b64encode(item).decode("utf-8")
    elif isinstance(item, Decimal):
        return float(item)
    elif isinstance(item, (datetime, date)):
        return item.isoformat()
    elif isinstance(item, UUID):
        return str(item)
    elif isinstance(item, dict):
        out = {}
        had_bytes = False
        for k, v in item.items():
            if isinstance(v, (bytes, bytearray)):
                had_bytes = True
                out["image_base64"] = base64.b64encode(v).decode("utf-8")
            else:
                sanitized_v = _sanitize_simulated_reply_item(v)
                out[k] = sanitized_v
                if k == "image_base64" and isinstance(sanitized_v, str):
                    had_bytes = True
        if had_bytes or _has_bytes(item):
            out["type"] = "image"
        return out
    elif isinstance(item, (list, tuple)):
        return [_sanitize_simulated_reply_item(x) for x in item]
    return item


def _to_serializable_str(val: Any) -> Optional[str]:
    """Ensures UUID, datetime, date, and Decimal are string-serializable."""
    if val is None:
        return None
    if isinstance(val, UUID):
        return str(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    if isinstance(val, Decimal):
        return str(float(val))
    return str(val)


class WhatsAppSimulateRequest(BaseModel):
    from_number: Optional[str] = Field(
        None, description="Sender WhatsApp mobile number with country code"
    )
    client_id: Optional[str] = Field(None, description="Client profile UUID")
    text: Optional[str] = Field(None, description="Inbound text message body")
    message: Optional[str] = Field(None, description="Alias for text")
    msg_type: Optional[str] = Field(
        "text",
        description="Message type: text, audio, image, document, interactive",
    )
    message_type: Optional[str] = Field(None, description="Alias for msg_type")
    media_id: Optional[str] = Field(None, description="Optional Meta media ID")
    interactive_id: Optional[str] = Field(
        None, description="Optional interactive button reply ID"
    )
    button_id: Optional[str] = Field(None, description="Alias for interactive_id")

    model_config = {"extra": "allow"}


class WhatsAppSimulateReply(BaseModel):
    type: str = "text"
    text: Optional[str] = None
    caption: Optional[str] = None
    image_base64: Optional[str] = None

    model_config = {"extra": "allow"}


class WhatsAppSimulateResponse(BaseModel):
    client_id: Optional[str] = None
    advisor_id: Optional[str] = None
    is_registered: bool = False
    intent: Optional[str] = None
    status: str
    response_text: str
    replies: List[WhatsAppSimulateReply] = Field(default_factory=list)

    model_config = {"extra": "allow"}


def _resolve_whatsapp_sender(
    payload: WhatsAppSimulateRequest,
) -> tuple[str, str, str, Optional[str]]:
    """Resolves phone number, message text, message type, and button id from request."""
    from_num = payload.from_number
    if not from_num and payload.client_id:
        try:
            c_res = (
                supabase.table("client_profiles")
                .select("mobile_number")
                .eq("client_id", str(payload.client_id))
                .limit(1)
                .execute()
            )
            if c_res.data:
                from_num = c_res.data[0].get("mobile_number")
        except Exception:
            pass
    from_num = from_num or "919000000001"
    raw_text = payload.text if payload.text is not None else (payload.message or "")
    m_type = payload.msg_type or payload.message_type or "text"
    btn_id = payload.interactive_id or payload.button_id
    return from_num, raw_text, m_type, btn_id


@router.post("/whatsapp/simulate", response_model=WhatsAppSimulateResponse)
async def simulate_whatsapp_agent(
    payload: WhatsAppSimulateRequest,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Simulate full AgentWhatsApp pipeline without requiring Meta Cloud API.
    Executes intent routing, portfolio lookup, FIFO capital gains,
    or purchase state machine, and returns simulated replies directly.
    """
    from_num, raw_text, m_type, btn_id = _resolve_whatsapp_sender(payload)
    try:
        with record_agent_run(
            agent_name="AgentWhatsApp",
            advisor_id=advisor_id,
            input_summary={
                "from_number": from_num,
                "text": raw_text,
                "simulation": True,
            },
        ) as tracker:
            result = execute_whatsapp_agent(
                from_number=from_num,
                raw_text=raw_text,
                msg_type=m_type,
                media_id=payload.media_id,
                interactive_id=btn_id,
                is_simulation=True,
            )
            tracker.complete(
                result_summary={
                    "intent": result.get("intent"),
                    "status": result.get("status"),
                    "response_text": result.get("response_text"),
                }
            )
            raw_replies = result.get("replies") or []
            sanitized_replies = _sanitize_simulated_reply_item(raw_replies)
            return WhatsAppSimulateResponse(
                client_id=_to_serializable_str(result.get("client_id")),
                advisor_id=_to_serializable_str(result.get("advisor_id")),
                is_registered=bool(result.get("is_registered", False)),
                intent=result.get("intent"),
                status=str(result.get("status", "processed")),
                response_text=str(result.get("response_text", "")),
                replies=sanitized_replies,
            )
    except Exception as exc:
        logger.exception("WhatsApp simulation failed: %s", exc)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "detail": f"Simulation failed: {str(exc)}",
                "error": str(exc),
            },
        )


@router.post("/whatsapp/run", response_model=WhatsAppSimulateResponse)
async def run_whatsapp_agent_endpoint(
    payload: WhatsAppSimulateRequest,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Trigger WhatsApp orchestrator agent directly for a given sender number and text.
    """
    from_num, raw_text, m_type, btn_id = _resolve_whatsapp_sender(payload)
    try:
        with record_agent_run(
            agent_name="AgentWhatsApp",
            advisor_id=advisor_id,
            input_summary={
                "from_number": from_num,
                "text": raw_text,
                "simulation": False,
            },
        ) as tracker:
            result = execute_whatsapp_agent(
                from_number=from_num,
                raw_text=raw_text,
                msg_type=m_type,
                media_id=payload.media_id,
                interactive_id=btn_id,
                is_simulation=False,
            )
            tracker.complete(
                result_summary={
                    "intent": result.get("intent"),
                    "status": result.get("status"),
                    "response_text": result.get("response_text"),
                }
            )
            return WhatsAppSimulateResponse(
                client_id=result.get("client_id"),
                advisor_id=result.get("advisor_id"),
                is_registered=result.get("is_registered", False),
                intent=result.get("intent"),
                status=result.get("status", "processed"),
                response_text=result.get("response_text", ""),
                replies=result.get("replies", []),
            )
    except Exception as exc:
        logger.error("WhatsApp agent execution failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"WhatsApp agent execution failed: {str(exc)}",
        ) from exc


# ============================================================================
# Orchestrator Agent Endpoints
# ============================================================================


@router.post("/orchestrator/run", response_model=OrchestratorRunResponse)
async def run_orchestrator_agent(
    text: Optional[str] = Form(
        None, description="Advisor plain-language instruction or query"
    ),
    prompt: Optional[str] = Form(None, description="Alternative field for text"),
    file: Optional[UploadFile] = File(
        None, description="Optional uploaded file (RTA feed, statement, audio)"
    ),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Central entry point for the Orchestrator Agent.
    Routes advisor plain-language text or uploaded file to the right tool/agent
    using a fixed allow-list and prompt-injection defense.
    advisor_id is injected strictly from authentication.
    """
    instruction_text = text or prompt
    file_bytes: Optional[bytes] = None
    file_name: Optional[str] = None
    file_mime_type: Optional[str] = None

    if file is not None:
        file_bytes = await file.read()
        file_name = file.filename or "uploaded_file"
        file_mime_type = file.content_type

    try:
        with record_agent_run(
            agent_name="Orchestrator",
            advisor_id=advisor_id,
            input_summary={
                "instruction": instruction_text,
                "has_file": file is not None,
            },
        ) as tracker:
            final_state = run_orchestrator(
                advisor_id=advisor_id,
                text=instruction_text,
                file_bytes=file_bytes,
                file_name=file_name,
                file_mime_type=file_mime_type,
            )

            pending_conf = None
            if final_state.get("pending_confirmation"):
                raw_conf = final_state["pending_confirmation"]
                pending_conf = PendingConfirmationObject(
                    action_id=raw_conf["action_id"],
                    action_type=raw_conf["action_type"],
                    status=raw_conf.get("status", "awaiting_confirmation"),
                    message=raw_conf.get("message", ""),
                    payload=raw_conf.get("payload", {}),
                    expires_at=raw_conf.get("expires_at"),
                )

            step_traces = [
                StepTrace(
                    step=t["step"],
                    tool=t["tool"],
                    input_summary=t["input_summary"],
                    outcome=t["outcome"],
                    duration_ms=t["duration_ms"],
                )
                for t in final_state.get("step_traces", [])
            ]

            tracker.complete(
                result_summary={
                    "final_output": final_state.get("final_output"),
                    "step_count": final_state.get("step_count", 0),
                }
            )

            return OrchestratorRunResponse(
                run_id=final_state["run_id"],
                advisor_id=advisor_id,
                status=final_state.get("status", "completed"),
                final_output=final_state.get("final_output", ""),
                step_count=final_state.get("step_count", 0),
                step_traces=step_traces,
                tool_results=final_state.get("tool_results", []),
                pending_confirmation=pending_conf,
            )
    except Exception as exc:
        logger.error("Orchestrator execution error: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Orchestrator execution failed: {str(exc)}",
        ) from exc


@router.post(
    "/orchestrator/confirm/{action_id}", response_model=ConfirmationExecutionResponse
)
async def confirm_orchestrator_action(
    action_id: UUID,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Confirms and executes a pending state-changing action staged by the Orchestrator.
    Guarantees strict tenant isolation: an advisor cannot confirm another advisor's action.
    """
    result = execute_confirmed_action(advisor_id=advisor_id, action_id=str(action_id))

    res_status = result.get("status")
    if res_status == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=result.get("error", "Pending action not found"),
        )
    elif res_status == "forbidden":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=result.get(
                "error", "Access denied: action belongs to a different advisor"
            ),
        )
    elif res_status == "invalid_state":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=result.get("error", "Action is not in awaiting_confirmation state"),
        )
    elif res_status == "error":
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=result.get("error", "Action execution failed"),
        )

    return ConfirmationExecutionResponse(
        status="confirmed",
        action_id=str(action_id),
        action_type=result.get("action_type", "unknown"),
        executed_result=result.get("executed_result", {}),
    )


@router.post("/orchestrator/scheduled", response_model=ScheduledJobsResponse)
async def run_scheduled_maintenance(
    advisor_id: str = Depends(verify_api_key),
):
    """
    Run scheduled maintenance jobs for the calling advisor:
    embedding backfill, opportunity scan, pending-action expiry,
    and stale review-queue summary.  Results are logged to agent_runs.
    """
    try:
        result = run_scheduled_jobs(advisor_id=advisor_id)
        return ScheduledJobsResponse(**result)
    except Exception as exc:
        logger.error("Scheduled jobs failed: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Scheduled jobs failed: {str(exc)}",
        ) from exc


@router.get("/runs", response_model=List[AgentRunRecordResponse])
def list_agent_runs(
    limit: int = 20,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieves execution history and step traces from agent_runs table
    scoped strictly to the authenticated advisor.
    """
    limit = min(max(1, limit), 100)
    try:
        res = (
            supabase.table("agent_runs")
            .select(
                "id, advisor_id, agent_name, status, input_summary, result_summary, started_at, finished_at, created_at"
            )
            .eq("advisor_id", advisor_id)
            .order("started_at", desc=True)
            .limit(limit)
            .execute()
        )
        data = res.data or []
        for row in data:
            if not row.get("steps") and isinstance(row.get("result_summary"), dict):
                row["steps"] = row["result_summary"].get("steps") or []
        return data
    except Exception as exc:
        logger.error("Failed to list agent runs: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to query agent runs: {str(exc)}",
        ) from exc
