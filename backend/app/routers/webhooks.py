"""Webhooks router for WhatsApp Cloud API events and verification."""

import hashlib
import hmac
import json
import logging
from typing import Any, Dict, Optional
from fastapi import (
    APIRouter,
    BackgroundTasks,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)

from app.config import settings
from app.db import supabase
from agents.orchestrator.graph import route_inbound_whatsapp_event
from agents.whatsapp.graph import run_whatsapp_agent  # noqa: F401

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


def process_whatsapp_webhook_payload(payload: Dict[str, Any]) -> None:
    """
    Background worker processing Meta WhatsApp Cloud API webhook events:
    - Parses text, audio, image, document, and interactive button replies.
    - Idempotently ignores duplicate messages via wa_message_id.
    - Dispatches to AgentWhatsApp graph.
    """
    logger.info("Processing WhatsApp webhook payload in background task")
    entries = payload.get("entry", [])
    for entry in entries:
        changes = entry.get("changes", [])
        for change in changes:
            value = change.get("value", {})
            messages = value.get("messages", [])
            for msg in messages:
                wa_msg_id = msg.get("id")
                if not wa_msg_id:
                    continue

                # 1. Deduplication check: ignore if wa_message_id already logged
                try:
                    existing = (
                        supabase.table("whatsapp_messages")
                        .select("id")
                        .eq("wa_message_id", wa_msg_id)
                        .limit(1)
                        .execute()
                    )
                    if existing.data:
                        logger.info(
                            "Duplicate WhatsApp message '%s' detected; ignoring",
                            wa_msg_id,
                        )
                        continue
                except Exception as exc:
                    logger.warning("Error checking duplicate wa_message_id: %s", exc)

                from_number = msg.get("from", "")
                msg_type = msg.get("type", "text")
                raw_text = None
                media_id = None
                media_filename = None
                media_mime_type = None
                interactive_id = None

                if msg_type == "text":
                    raw_text = msg.get("text", {}).get("body")
                elif msg_type == "audio":
                    media_id = msg.get("audio", {}).get("id")
                    media_mime_type = msg.get("audio", {}).get("mime_type", "audio/ogg")
                elif msg_type == "image":
                    media_id = msg.get("image", {}).get("id")
                    raw_text = msg.get("image", {}).get("caption")
                    media_mime_type = msg.get("image", {}).get(
                        "mime_type", "image/jpeg"
                    )
                elif msg_type == "document":
                    media_id = msg.get("document", {}).get("id")
                    media_filename = msg.get("document", {}).get(
                        "filename", "statement.pdf"
                    )
                    media_mime_type = msg.get("document", {}).get(
                        "mime_type", "application/pdf"
                    )
                elif msg_type == "interactive":
                    interactive = msg.get("interactive", {})
                    btn = interactive.get("button_reply", {})
                    interactive_id = btn.get("id")
                    raw_text = btn.get("title")

                # 2. Dispatch to Orchestrator, which routes to AgentWhatsApp
                try:
                    route_inbound_whatsapp_event(
                        from_number=from_number,
                        raw_text=raw_text,
                        msg_type=msg_type,
                        wa_message_id=wa_msg_id,
                        media_id=media_id,
                        media_filename=media_filename,
                        media_mime_type=media_mime_type,
                        interactive_id=interactive_id,
                        is_simulation=False,
                    )
                except Exception as exc:
                    logger.error(
                        "Error executing AgentWhatsApp via Orchestrator for message %s: %s",
                        wa_msg_id,
                        exc,
                    )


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
async def handle_whatsapp_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
):
    """
    Receives incoming WhatsApp webhook events from Meta.
    Verifies payload integrity using X-Hub-Signature-256 HMAC header.
    Returns HTTP 200 immediately and schedules background processing.
    """
    body = await request.body()

    if settings.WHATSAPP_APP_SECRET:
        signature_header = request.headers.get("X-Hub-Signature-256")
        if not signature_header:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Missing X-Hub-Signature-256 signature header",
            )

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

    try:
        payload = json.loads(body.decode("utf-8")) if body else {}
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid JSON payload: {str(exc)}",
        )

    # Process in background task so HTTP 200 returns immediately
    background_tasks.add_task(process_whatsapp_webhook_payload, payload)

    return {"status": "ok", "message": "Event received successfully"}
