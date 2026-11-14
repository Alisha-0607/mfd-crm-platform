"""Interactions API router for logging and fetching omnichannel communications."""

from datetime import datetime, timezone
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from app.db import supabase
from app.schemas import InteractionCreate, InteractionResponse
from app.security import verify_api_key

router = APIRouter(tags=["Interactions"])


async def _verify_client_ownership(client_id: UUID, advisor_id: str) -> None:
    """Verifies client exists and belongs to the authenticated advisor."""
    try:
        client_res = (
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
            detail="Failed to verify client ownership",
        ) from exc

    if not client_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )


@router.get("/clients/{client_id}/interactions", response_model=List[InteractionResponse])
async def list_client_interactions(
    client_id: UUID,
    advisor_id: str = Depends(verify_api_key),
):
    """List historical omnichannel interactions for a client."""
    await _verify_client_ownership(client_id, advisor_id)

    try:
        response = (
            supabase.table("crm_interaction_vectors")
            .select(
                "interaction_id, client_id, channel_source, raw_content_text, summary_json, interaction_sentiment, logged_timestamp, created_at, updated_at"
            )
            .eq("client_id", str(client_id))
            .order("logged_timestamp", desc=True)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve interaction history",
        ) from exc

    return response.data or []


@router.post("/interactions", response_model=InteractionResponse, status_code=status.HTTP_201_CREATED)
async def create_interaction(
    payload: InteractionCreate,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Log a new raw client communication interaction.
    Vector embeddings and semantic analysis will be enriched asynchronously by background agents.
    """
    await _verify_client_ownership(payload.client_id, advisor_id)

    insert_data = {
        "client_id": str(payload.client_id),
        "channel_source": payload.channel_source,
        "raw_content_text": payload.raw_content_text,
        "summary_json": payload.summary_json,
        "interaction_sentiment": payload.interaction_sentiment,
        "logged_timestamp": datetime.now(timezone.utc).isoformat(),
    }

    try:
        response = (
            supabase.table("crm_interaction_vectors")
            .insert(insert_data)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to record interaction",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to log interaction record",
        )

    return response.data[0]
