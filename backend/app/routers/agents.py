"""Autonomous agent triggering endpoints (stubbed until subsequent stages)."""

from fastapi import APIRouter, Depends, HTTPException, status
from app.schemas import AgentRunRequest
from app.security import verify_api_key

router = APIRouter(prefix="/agents", tags=["Agents"])


@router.post("/auditor/run", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def run_auditor_agent(
    payload: AgentRunRequest = None,
    advisor_id: str = Depends(verify_api_key),
):
    """Trigger portfolio compliance and auditing agent (Stage 4)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Auditor agent is not implemented yet",
    )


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
