"""Autonomous agent triggering endpoints."""

import logging
from pathlib import Path
import time
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from agents.auditor.graph import DuplicateFileError, run_auditor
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
from app.agent_run_helper import record_agent_run
from app.config import settings
from app.db import supabase
from app import cache
from app.jobs import create_job, format_job_summary, update_job
from app.llm import embed_text, generate_json, is_embedding_healthy
from app.schemas import (
    AgentRunRecordResponse,
    AuditorRunResponse,
    BackfillEmbeddingsResponse,
    CRMRunResponse,
    OpportunityScanResponse,
)
from app.security import AuthContext, require_staff

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/agents", tags=["Agents"])


def _verify_client_ownership(client_id: UUID, ctx: AuthContext) -> None:
    """Verifies that the target client exists and belongs to one of the caller's accessible advisors."""
    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id")
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Trigger AgentAuditor to ingest, clean, match, and calculate commissions
    from an uploaded RTA transaction feed file.
    """
    advisor_id = ctx.user_id
    job_id: Optional[str] = None
    try:
        file_bytes = await file.read()
        file_name = file.filename or "uploaded_rta_feed.csv"
        job_id = create_job(
            user_id=ctx.user_id,
            job_type="import",
            advisor_id=advisor_id,
            file_name=file_name,
            message="Queued for import...",
        )
        update_job(
            job_id,
            status="running",
            progress=30,
            message="Processing and auditing transactions...",
        )
        with record_agent_run(
            agent_name="AgentAuditor",
            advisor_id=advisor_id,
            input_summary={"file_name": file_name, "file_size_bytes": len(file_bytes)},
        ) as tracker:
            summary = run_auditor(
                advisor_id=advisor_id,
                file_name=file_name,
                file_bytes=file_bytes,
                firm_id=ctx.firm_id,
            )
            cache.invalidate_all_for_advisor(advisor_id)
            res_dict = (
                summary.model_dump()
                if hasattr(summary, "model_dump")
                else (summary if isinstance(summary, dict) else {})
            )
            tracker.complete(result_summary=res_dict)

            rows_imported = int(res_dict.get("auto_applied") or 0)
            rows_need_review = int(res_dict.get("queued") or 0)
            rows_duplicates = int(res_dict.get("duplicates_skipped") or 0)
            rows_failed = int(res_dict.get("rows_failed") or 0)
            is_failed = res_dict.get("status") == "failed" or (
                rows_failed > 0 and rows_imported == 0 and rows_need_review == 0
            )
            if is_failed:
                update_job(
                    job_id,
                    status="failed",
                    progress=100,
                    rows_imported=rows_imported,
                    rows_need_review=rows_need_review,
                    rows_duplicates=rows_duplicates,
                    result_summary=res_dict,
                    error_message="Import failed during processing.",
                )
            else:
                update_job(
                    job_id,
                    status="done",
                    progress=100,
                    rows_imported=rows_imported,
                    rows_need_review=rows_need_review,
                    rows_duplicates=rows_duplicates,
                    result_summary=res_dict,
                    message=format_job_summary(
                        rows_imported=rows_imported,
                        rows_need_review=rows_need_review,
                        rows_duplicates=rows_duplicates,
                    ),
                )

            if isinstance(summary, dict):
                summary["job_id"] = job_id
                return summary
            if hasattr(summary, "model_copy"):
                return summary.model_copy(update={"job_id": job_id})
            return summary
    except DuplicateFileError as exc:
        if job_id:
            update_job(
                job_id,
                status="failed",
                progress=100,
                error_message=str(exc),
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        if job_id:
            update_job(
                job_id,
                status="failed",
                progress=100,
                error_message=str(exc),
            )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AgentAuditor execution failed: {str(exc)}",
        ) from exc


@router.post("/crm/run", response_model=CRMRunResponse)
async def run_crm_agent_endpoint(
    client_id: UUID = Form(..., description="Target client profile UUID"),
    channel: Literal["InAppChat", "WhatsApp", "VoiceCall", "Email"] = Form(
        ..., description="Communication channel"
    ),
    text: Optional[str] = Form(
        None, description="Raw textual conversation or email transcript"
    ),
    file: Optional[UploadFile] = File(
        None, description="Audio file (mp3, wav, m4a, ogg; max 20MB)"
    ),
    ctx: AuthContext = Depends(require_staff),
):
    """
    Trigger AgentCRM on a client conversation (raw text or recorded audio).
    Extracts structured memory, generates semantic embeddings, and identifies draft opportunities.
    """
    advisor_id = ctx.user_id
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

    # 2. Enforce client ownership – uses ctx.accessible_advisor_ids
    _verify_client_ownership(client_id, ctx)

    # 3. Execute LangGraph CRM Agent
    db_channel = "WhatsApp" if channel == "InAppChat" else channel
    job_id: Optional[str] = None
    if file is not None:
        job_id = create_job(
            user_id=ctx.user_id,
            job_type="audio_note",
            advisor_id=advisor_id,
            client_id=str(client_id),
            file_name=audio_filename,
            message="Queued audio note...",
        )
        update_job(
            job_id,
            status="running",
            progress=30,
            message="Transcribing and analyzing audio note...",
        )

    try:
        with record_agent_run(
            agent_name="AgentCRM",
            advisor_id=advisor_id,
            input_summary={"client_id": str(client_id), "channel": channel},
        ) as tracker:
            final_state = run_crm_agent(
                advisor_id=advisor_id,
                client_id=str(client_id),
                channel_source=db_channel,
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
        if job_id:
            update_job(
                job_id,
                status="done",
                progress=100,
                rows_imported=1,
                rows_need_review=0,
                rows_duplicates=0,
                message=format_job_summary(
                    rows_imported=1, rows_need_review=0, rows_duplicates=0
                ),
                result_summary={
                    "opportunities_count": len(final_state.get("opportunities") or [])
                },
            )
    except Exception as exc:
        if job_id:
            update_job(
                job_id,
                status="failed",
                progress=100,
                error_message=str(exc),
            )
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
        job_id=job_id,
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
    ctx: AuthContext = Depends(require_staff),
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
        # Retrieve clients belonging to this advisor's accessible scope
        clients_res = (
            supabase.table("client_profiles")
            .select("client_id")
            .in_("advisor_id", ctx.accessible_advisor_ids)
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Analyzes all clients belonging to the authenticated advisor's accessible scope and surfaces new sales
    and advisory opportunities grounded in their recent interactions, notes, and portfolio holdings.
    """
    advisor_id = ctx.user_id
    try:
        clients_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name, risk_profile")
            .in_("advisor_id", ctx.accessible_advisor_ids)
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Central entry point for the Orchestrator Agent.
    Routes advisor plain-language text or uploaded file to the right tool/agent
    using a fixed allow-list and prompt-injection defense.
    advisor_id is injected strictly from authentication.
    """
    advisor_id = ctx.user_id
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Confirms and executes a pending state-changing action staged by the Orchestrator.
    Guarantees strict tenant isolation: an advisor cannot confirm another advisor's action.
    """
    advisor_id = ctx.user_id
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Run scheduled maintenance jobs for the calling advisor:
    embedding backfill, opportunity scan, pending-action expiry,
    and stale review-queue summary.  Results are logged to agent_runs.
    """
    advisor_id = ctx.user_id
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
    ctx: AuthContext = Depends(require_staff),
):
    """
    Retrieves execution history and step traces from agent_runs table
    scoped strictly to the authenticated advisor.
    """
    advisor_id = ctx.user_id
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
