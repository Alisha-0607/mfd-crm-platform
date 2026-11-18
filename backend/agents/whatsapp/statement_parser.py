"""Statement parser for PDF (casparser) and images (Gemini Vision OCR)."""

from datetime import datetime, timezone
import io
import json
import logging
from typing import Any, Dict, List, Optional, Tuple

from app.config import settings
from app.db import supabase
from agents.whatsapp.schemas import StatementEntry, StatementOCRResult

logger = logging.getLogger(__name__)


class PasswordProtectedPDFError(Exception):
    """Raised when an uploaded CAS PDF requires a password to decrypt."""

    pass


def parse_cas_pdf_bytes(pdf_bytes: bytes) -> List[StatementEntry]:
    """
    Attempts to parse a Consolidated Account Statement (CAS) PDF using casparser.
    Raises PasswordProtectedPDFError if password-protected.
    """
    try:
        import casparser
        from casparser.exceptions import IncorrectPasswordError, ParserException
    except ImportError:
        logger.warning("casparser library is not installed")
        raise RuntimeError("casparser library is unavailable")

    try:
        # Pass empty password; if password protected it raises IncorrectPasswordError or ParserException
        cas_data = casparser.read_cas_pdf(io.BytesIO(pdf_bytes), password="")
    except IncorrectPasswordError as pwd_err:
        raise PasswordProtectedPDFError("CAS PDF is password protected") from pwd_err
    except ParserException as pe:
        msg = str(pe).lower()
        if "password" in msg or "encrypted" in msg:
            raise PasswordProtectedPDFError("CAS PDF is password protected") from pe
        raise

    holdings: List[StatementEntry] = []
    # Extract folios and schemes from cas_data
    folios = getattr(cas_data, "folios", []) or []
    if isinstance(cas_data, dict):
        folios = cas_data.get("folios", [])

    for folio in folios:
        folio_num = (
            folio.get("folio")
            if isinstance(folio, dict)
            else getattr(folio, "folio", "")
        )
        schemes = (
            folio.get("schemes", [])
            if isinstance(folio, dict)
            else getattr(folio, "schemes", [])
        )
        for s in schemes:
            scheme_name = (
                s.get("scheme", "") if isinstance(s, dict) else getattr(s, "scheme", "")
            )
            isin = (
                s.get("isin", None) if isinstance(s, dict) else getattr(s, "isin", None)
            )
            units = float(
                s.get("close", 0.0)
                if isinstance(s, dict)
                else getattr(s, "close", 0.0) or 0.0
            )
            val = float(
                s.get("valuation", {}).get("value", 0.0)
                if isinstance(s, dict)
                else getattr(getattr(s, "valuation", None), "value", 0.0) or 0.0
            )
            date_val = None
            if isinstance(s, dict) and "valuation" in s:
                date_val = s["valuation"].get("date")
            elif hasattr(s, "valuation") and hasattr(s.valuation, "date"):
                date_val = str(s.valuation.date)

            if scheme_name and (units > 0 or val > 0):
                holdings.append(
                    StatementEntry(
                        folio=folio_num or None,
                        isin=isin or None,
                        scheme=scheme_name,
                        units=units,
                        value=val,
                        date=str(date_val) if date_val else None,
                    )
                )

    return holdings


def parse_statement_image_gemini(
    image_bytes: bytes, mime_type: str = "image/jpeg"
) -> List[StatementEntry]:
    """
    Parses mutual fund holdings from statement images using vision-capable Gemini.
    Returns structured StatementEntry items.
    """
    if not settings.GEMINI_API_KEY:
        logger.warning("GEMINI_API_KEY is not set; returning empty statement holdings")
        return []

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(timeout=30.0),
    )

    image_part = types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
    prompt = (
        "You are an expert mutual fund operations document processor.\n"
        "Examine this mutual fund statement image and extract every fund holding position.\n"
        "For each position, extract:\n"
        "- folio: Folio number (or null if not found)\n"
        "- isin: 12-character ISIN code if visible (or null)\n"
        "- scheme: Full mutual fund scheme name\n"
        "- units: Numeric units balance\n"
        "- value: Current valuation / value in INR\n"
        "- date: Valuation date in YYYY-MM-DD if available (or null)\n"
        "Adhere strictly to the StatementOCRResult schema."
    )

    response = client.models.generate_content(
        model=settings.GEMINI_MODEL or "gemini-2.5-flash",
        contents=[prompt, image_part],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=StatementOCRResult,
        ),
    )

    raw_text = response.text or "{}"
    validated = StatementOCRResult.model_validate_json(raw_text)
    return validated.holdings


def store_external_holdings(
    client_id: str,
    holdings: List[StatementEntry],
    source: str,
) -> int:
    """Persists extracted holdings into the external_holdings database table."""
    stored_count = 0
    today_str = datetime.now(timezone.utc).date().isoformat()

    for h in holdings:
        insert_payload = {
            "client_id": str(client_id),
            "source": source,
            "folio_number": h.folio,
            "isin": h.isin,
            "scheme_name": h.scheme,
            "units": h.units,
            "value": h.value,
            "as_of_date": h.date or today_str,
            "raw": h.model_dump(),
        }
        try:
            res = supabase.table("external_holdings").insert(insert_payload).execute()
            if res.data:
                stored_count += 1
        except Exception as exc:
            logger.warning(
                "Failed to insert external holding for client %s: %s", client_id, exc
            )

    return stored_count
