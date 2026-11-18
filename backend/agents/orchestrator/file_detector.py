"""Automatic file type and content detector for Orchestrator Agent routing."""

from enum import Enum
import io
import logging
from pathlib import Path
from typing import Optional

logger = logging.getLogger(__name__)


class FileType(str, Enum):
    RTA_FEED = "rta_feed"
    STATEMENT = "consolidated_statement"
    AUDIO = "audio"
    UNKNOWN = "unknown"


AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".ogg", ".aac", ".flac", ".webm"}
STATEMENT_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg"}
RTA_EXTENSIONS = {".csv", ".txt", ".xlsx", ".dbf", ".dat"}

RTA_HEADER_KEYWORDS = {
    "folio",
    "isin",
    "scheme",
    "scheme_name",
    "amount",
    "units",
    "nav",
    "txn_type",
    "trxn_type",
    "transaction_type",
    "cams",
    "karvy",
    "kfintech",
    "franklin",
    "pan",
    "investor_name",
    "amc_code",
    "prodcode",
}

STATEMENT_KEYWORDS = {
    "consolidated account statement",
    "cas statement",
    "casparser",
    "cdsl",
    "nsdl",
    "cams+kfintech",
    "portfolio valuation",
}


def detect_file_type(
    file_name: str,
    file_bytes: bytes,
    mime_type: Optional[str] = None,
) -> FileType:
    """
    Detects the file type and content category automatically:
    - RTA feed (CSV, XLSX, TXT, DBF with transaction feed contents)
    - Consolidated statement (CAS PDF or portfolio statement image)
    - Audio (mp3, wav, m4a, ogg, etc.)
    No manual choice required.
    """
    ext = Path(file_name).suffix.lower() if file_name else ""
    mime = (mime_type or "").lower()

    # 1. Check Audio
    if ext in AUDIO_EXTENSIONS or mime.startswith("audio/"):
        return FileType.AUDIO

    # Check Audio Magic Bytes
    if len(file_bytes) >= 4:
        if file_bytes.startswith(b"ID3") or file_bytes[:2] in (
            b"\xff\xfb",
            b"\xff\xf3",
            b"\xff\xf2",
        ):
            return FileType.AUDIO
        if file_bytes.startswith(b"RIFF") and b"WAVE" in file_bytes[:12]:
            return FileType.AUDIO
        if file_bytes.startswith(b"OggS"):
            return FileType.AUDIO
        if len(file_bytes) >= 12 and b"ftyp" in file_bytes[4:12]:
            return FileType.AUDIO

    # 2. Check Statement (PDF / Image)
    if ext == ".pdf" or file_bytes.startswith(b"%PDF-") or mime == "application/pdf":
        return FileType.STATEMENT

    if ext in {".png", ".jpg", ".jpeg"} or mime.startswith("image/"):
        if file_bytes.startswith(b"\x89PNG") or file_bytes.startswith(b"\xff\xd8\xff"):
            return FileType.STATEMENT

    # 3. Check RTA Feed
    if ext == ".xlsx" or (
        file_bytes.startswith(b"PK\x03\x04") and ext in {".xlsx", ".xls"}
    ):
        return FileType.RTA_FEED

    if ext == ".dbf" or (
        len(file_bytes) > 0
        and file_bytes[0] in (0x03, 0x30, 0xF5)
        and ext in {".dbf", ".dat"}
    ):
        return FileType.RTA_FEED

    # 4. Text / CSV Inspection
    if ext in {".csv", ".txt", ".tsv", ".dat"} or mime in {
        "text/csv",
        "text/plain",
        "application/csv",
    }:
        try:
            sample_text = file_bytes[:4096].decode("utf-8", errors="ignore").lower()
            lines = [line.strip() for line in sample_text.splitlines() if line.strip()]

            # Check for statement markers first
            if any(kw in sample_text for kw in STATEMENT_KEYWORDS):
                return FileType.STATEMENT

            # Check for RTA keywords in header or top lines
            found_rta_keywords = sum(
                1 for kw in RTA_HEADER_KEYWORDS if kw in sample_text
            )
            if found_rta_keywords >= 2:
                return FileType.RTA_FEED

            # If it has delimiter structure like commas or tabs
            if lines and ("," in lines[0] or "\t" in lines[0] or "|" in lines[0]):
                return FileType.RTA_FEED
        except Exception as exc:
            logger.debug("Failed text inspection for %s: %s", file_name, exc)

    return FileType.UNKNOWN
