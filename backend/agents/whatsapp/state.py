"""TypedDict state definitions for AgentWhatsApp LangGraph workflow."""

from typing import Any, Dict, List, Optional
from typing_extensions import TypedDict


class WhatsAppState(TypedDict, total=False):
    """Execution state for WhatsApp agent graph."""

    # Inbound message metadata
    from_number: str
    wa_message_id: str
    msg_type: str  # text, audio, image, document, interactive
    raw_text: Optional[str]
    media_id: Optional[str]
    media_bytes: Optional[bytes]
    media_filename: Optional[str]
    media_mime_type: Optional[str]
    interactive_id: Optional[str]
    interactive_title: Optional[str]
    is_simulation: bool

    # Sender / client context
    is_registered: bool
    client_id: Optional[str]
    advisor_id: Optional[str]
    client_name: Optional[str]
    client_mobile: Optional[str]
    kyc_status: Optional[str]
    risk_profile: Optional[str]

    # NLP / Intent
    transcribed_text: Optional[str]
    intent: Optional[str]
    detected_language: str
    needs_human: bool

    # Response generation
    response_text: str
    response_image_bytes: Optional[bytes]
    interactive_options: Optional[List[Dict[str, str]]]
    status: str
    error: Optional[str]
    replies: List[Dict[str, Any]]
