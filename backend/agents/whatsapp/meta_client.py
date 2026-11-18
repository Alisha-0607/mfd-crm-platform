"""Meta WhatsApp Cloud API HTTP client using httpx."""

import logging
from typing import Any, Dict, List, Optional, Tuple
import httpx

from app.config import settings

logger = logging.getLogger(__name__)


class MetaWhatsAppClient:
    """Client for WhatsApp Business Cloud API interactions via httpx."""

    def __init__(
        self,
        access_token: Optional[str] = None,
        phone_number_id: Optional[str] = None,
        graph_version: Optional[str] = None,
        base_url: str = "https://graph.facebook.com",
    ):
        self.token = access_token or settings.WHATSAPP_CLOUD_API_TOKEN
        self.phone_number_id = phone_number_id or settings.WHATSAPP_PHONE_NUMBER_ID
        self.graph_version = graph_version or settings.WHATSAPP_GRAPH_VERSION or "v21.0"
        self.base_url = f"{base_url.rstrip('/')}/{self.graph_version}"

    @property
    def is_configured(self) -> bool:
        """Checks whether credentials and phone number ID are present."""
        return bool(self.token and self.phone_number_id)

    def _headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        }

    async def send_text_message(self, to: str, text: str) -> Dict[str, Any]:
        """Sends a plain text message to a recipient."""
        if not self.is_configured:
            logger.warning(
                "MetaWhatsAppClient is not configured; skipping send_text_message"
            )
            return {"mock": True, "recipient": to, "text": text}

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "text",
            "text": {"preview_url": False, "body": text},
        }

        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            resp.raise_for_status()
            return resp.json()

    async def send_interactive_buttons(
        self,
        to: str,
        body_text: str,
        buttons: List[Dict[str, str]],
    ) -> Dict[str, Any]:
        """
        Sends an interactive reply buttons message.
        buttons list format: [{"id": "btn_confirm", "title": "Confirm"}, ...]
        Max 3 buttons permitted by WhatsApp Business API.
        """
        if not self.is_configured:
            logger.warning(
                "MetaWhatsAppClient is not configured; skipping send_interactive_buttons"
            )
            return {
                "mock": True,
                "recipient": to,
                "body_text": body_text,
                "buttons": buttons,
            }

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        button_elements = [
            {"type": "reply", "reply": {"id": b["id"], "title": b["title"][:20]}}
            for b in buttons[:3]
        ]

        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "interactive",
            "interactive": {
                "type": "button",
                "body": {"text": body_text},
                "action": {"buttons": button_elements},
            },
        }

        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            resp.raise_for_status()
            return resp.json()

    async def send_image_message(
        self,
        to: str,
        image_url: Optional[str] = None,
        image_id: Optional[str] = None,
        caption: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Sends an image message by hosted URL or uploaded media ID."""
        if not self.is_configured:
            logger.warning(
                "MetaWhatsAppClient is not configured; skipping send_image_message"
            )
            return {"mock": True, "recipient": to, "caption": caption}

        url = f"{self.base_url}/{self.phone_number_id}/messages"
        img_payload: Dict[str, Any] = {}
        if image_id:
            img_payload["id"] = image_id
        elif image_url:
            img_payload["link"] = image_url
        else:
            raise ValueError("Must provide either image_id or image_url")

        if caption:
            img_payload["caption"] = caption

        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "image",
            "image": img_payload,
        }

        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            resp.raise_for_status()
            return resp.json()

    async def get_media_metadata(self, media_id: str) -> Dict[str, Any]:
        """Retrieves media download URL and MIME type from Graph API."""
        url = f"{self.base_url}/{media_id}"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(
                url, headers={"Authorization": f"Bearer {self.token}"}
            )
            resp.raise_for_status()
            return resp.json()

    async def download_media(self, media_id: str) -> Tuple[bytes, str]:
        """
        Two-step authenticated media download from Meta:
        1. Fetch media download URL using media_id.
        2. Authenticated streaming download using Bearer token.
        Returns (bytes, mime_type).
        """
        meta = await self.get_media_metadata(media_id)
        download_url = meta.get("url")
        mime_type = meta.get("mime_type", "application/octet-stream")

        if not download_url:
            raise ValueError(f"No download URL returned for media ID {media_id}")

        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.get(
                download_url, headers={"Authorization": f"Bearer {self.token}"}
            )
            resp.raise_for_status()
            return resp.content, mime_type


default_meta_client = MetaWhatsAppClient()
