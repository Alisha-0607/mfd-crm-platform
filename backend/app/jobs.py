"""Unified job tracking helpers backed by the `jobs` table."""

from datetime import datetime, timezone
import logging
import re
from typing import Any, Dict, Literal, Optional
from uuid import uuid4

import app.db as db

logger = logging.getLogger(__name__)

JobStatus = Literal["queued", "running", "done", "failed"]
JobType = Literal["import", "audio_note", "statement_upload"]

_UUID_RE = re.compile(
    r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"
)


def _clamp_progress(progress: int) -> int:
    return max(0, min(100, int(progress)))


def sanitize_plain_text(text: Optional[str]) -> str:
    """Strips UUIDs and raw JSON blobs from user-facing job messages."""
    if not text:
        return ""
    cleaned = _UUID_RE.sub("", str(text))
    cleaned = re.sub(r"\{[^{}]*\}", "", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned


def format_job_summary(
    rows_imported: int = 0,
    rows_need_review: int = 0,
    rows_duplicates: int = 0,
    status: str = "done",
    error_message: Optional[str] = None,
) -> str:
    """Formats a plain-language job result with no IDs or JSON."""
    if status == "failed":
        err = sanitize_plain_text(error_message)
        return err or "Processing failed. Please check the file and try again."

    imp = int(rows_imported or 0)
    rev = int(rows_need_review or 0)
    dup = int(rows_duplicates or 0)

    imp_label = "row imported" if imp == 1 else "rows imported"
    rev_label = "needs review" if rev == 1 else "need review"
    dup_label = "duplicate" if dup == 1 else "duplicates"

    return f"{imp} {imp_label}, {rev} {rev_label}, {dup} {dup_label}."


def create_job(
    user_id: str,
    job_type: JobType,
    advisor_id: Optional[str] = None,
    client_id: Optional[str] = None,
    file_name: Optional[str] = None,
    message: Optional[str] = None,
    job_id: Optional[str] = None,
) -> str:
    """Inserts a new queued job row (progress=0) and returns its job_id."""
    jid = str(job_id or uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    record: Dict[str, Any] = {
        "id": jid,
        "user_id": str(user_id),
        "advisor_id": str(advisor_id) if advisor_id else None,
        "client_id": str(client_id) if client_id else None,
        "job_type": job_type,
        "status": "queued",
        "progress": 0,
        "file_name": file_name,
        "message": sanitize_plain_text(message) or "Queued for processing...",
        "rows_imported": 0,
        "rows_need_review": 0,
        "rows_duplicates": 0,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    try:
        db.supabase.table("jobs").insert(record).execute()
    except Exception as exc:
        logger.warning("Failed to insert job row %s: %s", jid, exc)
    return jid


def update_job(
    job_id: str,
    status: Optional[JobStatus] = None,
    progress: Optional[int] = None,
    message: Optional[str] = None,
    rows_imported: Optional[int] = None,
    rows_need_review: Optional[int] = None,
    rows_duplicates: Optional[int] = None,
    result_summary: Optional[Dict[str, Any]] = None,
    error_message: Optional[str] = None,
) -> None:
    """Updates an existing job row in the `jobs` table."""
    updates: Dict[str, Any] = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    if status is not None:
        updates["status"] = status
    if progress is not None:
        updates["progress"] = _clamp_progress(progress)
    if message is not None:
        updates["message"] = sanitize_plain_text(message)
    if rows_imported is not None:
        updates["rows_imported"] = int(rows_imported)
    if rows_need_review is not None:
        updates["rows_need_review"] = int(rows_need_review)
    if rows_duplicates is not None:
        updates["rows_duplicates"] = int(rows_duplicates)
    if result_summary is not None:
        updates["result_summary"] = result_summary
    if error_message is not None:
        updates["error_message"] = sanitize_plain_text(error_message)

    try:
        db.supabase.table("jobs").update(updates).eq("id", str(job_id)).execute()
    except Exception as exc:
        logger.warning("Failed to update job row %s: %s", job_id, exc)
