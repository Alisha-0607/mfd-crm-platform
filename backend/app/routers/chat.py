"""Chat Router: Unified in-app conversational endpoint for staff and portal clients."""

import logging
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from agents.orchestrator import (
    cancel_chat_action,
    confirm_chat_action,
    get_chat_messages_history,
    get_pending_handoffs,
    run_chat_turn,
    store_uploaded_file,
)
from app.agent_run_helper import record_agent_run
from app.db import supabase
from app.security import AuthContext, require_staff, verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/chat", tags=["Chat"])


# ============================================================================
# Schemas
# ============================================================================


class ChatRequest(BaseModel):
    """Chat message request."""

    message: str = Field(
        ..., min_length=1, max_length=5000, description="User prompt or instruction"
    )
    file_id: Optional[str] = Field(
        None, description="Optional uploaded file identifier"
    )
    client_id: Optional[UUID] = Field(
        None, description="Optional target client UUID for staff-scoped chat"
    )


class ConfirmationCard(BaseModel):
    """Action confirmation card for state-changing write operations."""

    action_id: str
    action_type: str
    title: str
    description: Optional[str] = None
    details: Dict[str, Any] = Field(default_factory=dict)
    message: str
    status: str = "awaiting_confirmation"


class JobProgressInfo(BaseModel):
    """Background import job progress information."""

    job_id: str
    status: str
    progress: int = 0
    summary: Optional[str] = None
    file_name: Optional[str] = None
    message: Optional[str] = None
    rows_imported: int = 0
    rows_need_review: int = 0
    rows_duplicates: int = 0


class ChatResponse(BaseModel):
    """Unified chat response."""

    reply: str
    role: str
    confirmation_card: Optional[ConfirmationCard] = None
    job: Optional[JobProgressInfo] = None
    image_base64: Optional[str] = None
    status: str = "success"


class FileUploadResponse(BaseModel):
    """Response returned after uploading a file for chat processing."""

    file_id: str
    file_name: str
    file_size_bytes: int


# ============================================================================
# Helpers
# ============================================================================


def _verify_client_accessible(client_id: UUID, ctx: AuthContext) -> None:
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
            detail=f"Client profile '{client_id}' not found for the authenticated advisor",
        )


# ============================================================================
# Endpoints
# ============================================================================


@router.post("/upload", response_model=FileUploadResponse)
async def upload_chat_file(
    file: UploadFile = File(..., description="Uploaded document or feed file"),
    ctx: AuthContext = Depends(verify_api_key),
):
    """Uploads a file to attach to subsequent chat turns or trigger background import."""
    try:
        file_bytes = await file.read()
        file_name = file.filename or "uploaded_file"
        file_id = store_uploaded_file(file_name, file_bytes)
        return FileUploadResponse(
            file_id=file_id,
            file_name=file_name,
            file_size_bytes=len(file_bytes),
        )
    except Exception as exc:
        logger.error("File upload failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to process file upload: {str(exc)}",
        ) from exc


@router.post("", response_model=ChatResponse)
async def process_chat_message(
    payload: ChatRequest,
    ctx: AuthContext = Depends(verify_api_key),
):
    """
    Main in-app conversational agent endpoint (Qwen-backed via LiteLLM chain).
    Handles intent routing, confirmation cards, order staging, portfolio & statement replies,
    advisor handoff, background RTA imports, and persists conversation history.
    """
    target_cid: Optional[str] = None
    if ctx.role == "client":
        target_cid = ctx.client_id
    elif payload.client_id is not None:
        await run_in_threadpool(_verify_client_accessible, payload.client_id, ctx)
        target_cid = str(payload.client_id)

    advisor_id = (
        ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
    )

    with record_agent_run(
        agent_name="AgentAssistant",
        advisor_id=advisor_id,
        input_summary={
            "role": ctx.role,
            "has_file": bool(payload.file_id),
            "text_length": len(payload.message.strip()),
        },
    ) as tracker:
        result = await run_in_threadpool(
            run_chat_turn,
            ctx=ctx,
            message=payload.message,
            file_id=payload.file_id,
            target_client_id=target_cid,
        )
        tracker.complete(
            result_summary={
                "status": result.get("status", "success"),
                "has_confirmation_card": bool(result.get("confirmation_card")),
            }
        )

    conf_card_raw = result.get("confirmation_card")
    conf_card_obj = None
    if conf_card_raw:
        conf_card_obj = ConfirmationCard(
            action_id=conf_card_raw.get("action_id", ""),
            action_type=conf_card_raw.get("action_type", ""),
            title=conf_card_raw.get("title", "Action Confirmation"),
            description=conf_card_raw.get("description"),
            details=conf_card_raw.get("details", {}),
            message=conf_card_raw.get(
                "message", "Please confirm to execute this action."
            ),
            status="awaiting_confirmation",
        )

    job_raw = result.get("job")
    job_obj = JobProgressInfo(**job_raw) if job_raw else None

    return ChatResponse(
        reply=result.get("reply", "I have processed your request."),
        role=result.get("role", ctx.role),
        confirmation_card=conf_card_obj,
        job=job_obj,
        image_base64=result.get("image_base64"),
        status=result.get("status", "success"),
    )


@router.get("/history", response_model=List[Dict[str, Any]])
async def get_chat_history(
    client_id: Optional[UUID] = Query(
        None, description="Target client UUID (staff only)"
    ),
    limit: int = Query(100, ge=1, le=500),
    ctx: AuthContext = Depends(verify_api_key),
):
    """Retrieve in-app chat message history for the authenticated client or selected staff client."""
    if ctx.role == "client":
        if not ctx.client_id:
            return []
        return await run_in_threadpool(
            get_chat_messages_history, client_id=ctx.client_id, limit=limit
        )

    if not client_id:
        return []
    await run_in_threadpool(_verify_client_accessible, client_id, ctx)
    return await run_in_threadpool(
        get_chat_messages_history,
        client_id=str(client_id),
        advisor_ids=ctx.accessible_advisor_ids,
        limit=limit,
    )


@router.get("/conversations/{client_id}/messages", response_model=List[Dict[str, Any]])
async def get_client_chat_messages(
    client_id: UUID,
    limit: int = Query(100, ge=1, le=500, description="Maximum messages to retrieve"),
    ctx: AuthContext = Depends(require_staff),
):
    """Retrieve in-app chat message thread for a specific client profile."""
    await run_in_threadpool(_verify_client_accessible, client_id, ctx)
    return await run_in_threadpool(
        get_chat_messages_history,
        client_id=str(client_id),
        advisor_ids=ctx.accessible_advisor_ids,
        limit=limit,
    )


@router.get("/handoffs", response_model=List[Dict[str, Any]])
async def get_chat_handoffs(
    limit: int = Query(
        50, ge=1, le=200, description="Maximum pending handoffs to retrieve"
    ),
    ctx: AuthContext = Depends(require_staff),
):
    """Retrieve pending client advisor handoffs scoped to the authenticated advisor."""
    return await run_in_threadpool(
        get_pending_handoffs, advisor_ids=ctx.accessible_advisor_ids, limit=limit
    )


@router.post("/confirm/{action_id}")
async def confirm_action_endpoint(
    action_id: UUID,
    ctx: AuthContext = Depends(verify_api_key),
):
    """Confirms and executes a staged state-changing action."""
    result = await run_in_threadpool(confirm_chat_action, str(action_id), ctx)
    st = result.get("status")
    if st == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Action not found."
        )
    elif st == "forbidden":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Access denied."
        )
    elif st == "invalid_state":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=result.get("message")
        )
    elif st == "error":
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=result.get("message"),
        )

    return result


@router.post("/cancel/{action_id}")
async def cancel_action_endpoint(
    action_id: UUID,
    ctx: AuthContext = Depends(verify_api_key),
):
    """Cancels a staged state-changing action."""
    result = await run_in_threadpool(cancel_chat_action, str(action_id), ctx)
    st = result.get("status")
    if st == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Action not found."
        )
    elif st == "forbidden":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Access denied."
        )
    return result


@router.get("/jobs/{job_id}", response_model=JobProgressInfo)
async def get_job_progress_endpoint(
    job_id: UUID,
    ctx: AuthContext = Depends(verify_api_key),
):
    """Polls background import job progress and plain-language summary."""
    try:
        res = await run_in_threadpool(
            lambda: (
                supabase.table("agent_runs")
                .select("*")
                .eq("id", str(job_id))
                .limit(1)
                .execute()
            )
        )
        if not res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Job not found."
            )

        row = res.data[0]
        run_status = row.get("status", "running")
        res_summary = row.get("result_summary") or {}
        inp_summary = row.get("input_summary") or {}
        file_name = inp_summary.get("file_name", "Uploaded feed")

        if run_status == "running":
            return JobProgressInfo(
                job_id=str(job_id),
                status="running",
                progress=60,
                file_name=file_name,
                message="Processing transactions and validating records...",
            )
        elif run_status in ("completed", "partial"):
            rows_read = res_summary.get("rows_read", 0)
            auto_applied = res_summary.get("auto_applied", 0)
            queued = res_summary.get("queued", 0)
            duplicates = res_summary.get("duplicates_skipped", 0)
            comm_totals = res_summary.get("commission_totals") or {}
            net_comm = comm_totals.get("net", 0.0)

            plain_summary = (
                f"Completed import of '{file_name}': {rows_read} rows processed. "
                f"{auto_applied} transactions successfully recorded, {queued} queued for review, "
                f"and {duplicates} duplicates safely skipped. Net commission: ₹{net_comm:,.2f}."
            )

            return JobProgressInfo(
                job_id=str(job_id),
                status="completed",
                progress=100,
                file_name=file_name,
                summary=plain_summary,
            )
        else:
            return JobProgressInfo(
                job_id=str(job_id),
                status="failed",
                progress=100,
                file_name=file_name,
                message=res_summary.get("error", "Import job failed during execution."),
            )

    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error reading job status: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Could not read job status: {exc}",
        ) from exc
