"""Webhooks router for WhatsApp Cloud API events and verification."""

import hashlib
import hmac
from typing import Optional
from fastapi import APIRouter, HTTPException, Query, Request, Response, status
from app.config import settings

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


@router.get("/whatsapp")
async def verify_whatsapp_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
):
    """
    Handles Meta webhook challenge verification for WhatsApp Cloud API.
    Matches hub.verify_token with WHATSAPP_VERIFY_TOKEN and returns hub.challenge.
    """
    if (
        hub_mode == "subscribe"
        and hub_verify_token
        and settings.WHATSAPP_VERIFY_TOKEN
        and hub_verify_token == settings.WHATSAPP_VERIFY_TOKEN
    ):
        return Response(content=hub_challenge or "", media_type="text/plain")

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Verification token mismatch or invalid subscription mode",
    )


@router.post("/whatsapp", status_code=status.HTTP_200_OK)
async def handle_whatsapp_webhook(request: Request):
    """
    Receives incoming WhatsApp webhook events from Meta.
    Verifies payload integrity using X-Hub-Signature-256 HMAC header.
    Returns HTTP 200 immediately to acknowledge receipt.
    """
    if settings.WHATSAPP_APP_SECRET:
        signature_header = request.headers.get("X-Hub-Signature-256")
        if not signature_header:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Missing X-Hub-Signature-256 signature header",
            )

        body = await request.body()
        expected_hash = hmac.new(
            settings.WHATSAPP_APP_SECRET.encode("utf-8"),
            body,
            hashlib.sha256,
        ).hexdigest()
        expected_signature = f"sha256={expected_hash}"

        if not hmac.compare_digest(signature_header, expected_signature):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid webhook payload signature",
            )

    # =========================================================================
    # TODO (Stage 7): Call WhatsApp Orchestrator Agent here
    # Dispatch payload to the asynchronous background worker / agent pipeline
    # e.g., await orchestrator.handle_incoming_message(await request.json())
    # =========================================================================

    return {"status": "ok", "message": "Event received successfully"}
