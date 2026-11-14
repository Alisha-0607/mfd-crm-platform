"""Autonomous agent triggering endpoints."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from agents.auditor.graph import run_auditor
from app.schemas import AgentRunRequest, AuditorRunResponse
from app.security import verify_api_key

router = APIRouter(prefix="/agents", tags=["Agents"])


@router.post("/auditor/run", response_model=AuditorRunResponse)
async def run_auditor_agent(
    file: UploadFile = File(..., description="RTA transaction feed file (CSV, TXT, XLSX, DBF)"),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Trigger AgentAuditor to ingest, clean, match, and calculate commissions
    from an uploaded RTA transaction feed file.
    """
    try:
        file_bytes = await file.read()
        file_name = file.filename or "uploaded_rta_feed.csv"
        summary = run_auditor(advisor_id=advisor_id, file_name=file_name, file_bytes=file_bytes)
        return summary
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AgentAuditor execution failed: {str(exc)}",
        ) from exc


@router.post("/crm/run", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def run_crm_agent(
    payload: AgentRunRequest = None,
    advisor_id: str = Depends(verify_api_key),
):
    """Trigger CRM proactive intelligence agent (Stage 6)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="CRM agent is not implemented yet",
    )


@router.post("/whatsapp/run", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def run_whatsapp_agent(
    payload: AgentRunRequest = None,
    advisor_id: str = Depends(verify_api_key),
):
    """Trigger WhatsApp automation & orchestrator agent (Stage 7)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="WhatsApp agent is not implemented yet",
    )
