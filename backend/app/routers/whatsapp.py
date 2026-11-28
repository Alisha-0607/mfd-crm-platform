"""WhatsApp conversations and handoffs inspection API router."""

import logging
from typing import Any, Dict, List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import supabase
from app.routers.agents import (
    WhatsAppSimulateRequest,
    WhatsAppSimulateResponse,
    simulate_whatsapp_agent,
)
from app.security import verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/whatsapp", tags=["WhatsApp"])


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
            detail=f"Client profile '{client_id}' not found for the authenticated advisor",
        )


@router.get("/conversations", response_model=List[Dict[str, Any]])
def get_whatsapp_conversations(
    client_id: Optional[UUID] = Query(
        None, description="Optional target client profile UUID"
    ),
    limit: int = Query(50, ge=1, le=200, description="Maximum messages to retrieve"),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieve historical WhatsApp messages scoped to the authenticated advisor.
    Optionally filter by client_id.
    """
    if client_id:
        _verify_client_ownership(client_id, advisor_id)

    try:
        query = (
            supabase.table("whatsapp_messages")
            .select(
                "id, wa_message_id, advisor_id, client_id, direction, msg_type, body_text, media_id, intent, status, error, created_at"
            )
            .eq("advisor_id", advisor_id)
        )

        if client_id:
            query = query.eq("client_id", str(client_id))

        res = query.order("created_at", desc=True).limit(limit).execute()
        return res.data or []

    except Exception as exc:
        logger.error("Failed to retrieve WhatsApp conversations: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve conversations: {str(exc)}",
        ) from exc


@router.get("/conversations/{client_id}/messages", response_model=List[Dict[str, Any]])
def get_client_whatsapp_messages(
    client_id: UUID,
    limit: int = Query(100, ge=1, le=500, description="Maximum messages to retrieve"),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieve message thread for a specific client profile.
    Strictly verifies client ownership by the authenticated advisor.
    """
    _verify_client_ownership(client_id, advisor_id)
    try:
        res = (
            supabase.table("whatsapp_messages")
            .select(
                "id, wa_message_id, advisor_id, client_id, direction, msg_type, body_text, media_id, intent, status, error, created_at"
            )
            .eq("advisor_id", advisor_id)
            .eq("client_id", str(client_id))
            .order("created_at", desc=False)
            .limit(limit)
            .execute()
        )
        return res.data or []
    except Exception as exc:
        logger.error("Failed to retrieve client WhatsApp messages: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve messages: {str(exc)}",
        ) from exc


@router.get("/handoffs", response_model=List[Dict[str, Any]])
def get_whatsapp_handoffs(
    limit: int = Query(
        50, ge=1, le=200, description="Maximum pending handoffs to retrieve"
    ),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieve WhatsApp messages flagged with 'needs_human' status requiring advisor response.
    Scoped strictly to the authenticated advisor.
    """
    try:
        res = (
            supabase.table("whatsapp_messages")
            .select(
                "id, wa_message_id, advisor_id, client_id, direction, msg_type, body_text, media_id, intent, status, error, created_at"
            )
            .eq("advisor_id", advisor_id)
            .eq("status", "needs_human")
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        return res.data or []

    except Exception as exc:
        logger.error("Failed to retrieve WhatsApp handoffs: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve handoffs: {str(exc)}",
        ) from exc


@router.post("/simulate", response_model=WhatsAppSimulateResponse)
async def simulate_whatsapp_route(
    payload: WhatsAppSimulateRequest,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Simulate full AgentWhatsApp pipeline directly from the WhatsApp router.
    Resolves client mobile number, executes intent routing, and returns simulated replies.
    """
    return await simulate_whatsapp_agent(payload=payload, advisor_id=advisor_id)
