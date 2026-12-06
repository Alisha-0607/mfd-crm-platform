"""Jobs router: GET /v1/jobs/{id} for tracking import, audio note, and statement upload jobs."""

import logging
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

import app.db as db
from app.jobs import format_job_summary, sanitize_plain_text
from app.schemas import JobResponse
from app.security import AuthContext, verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/jobs", tags=["Jobs"])


@router.get("/{job_id}", response_model=JobResponse)
async def get_job(
    job_id: UUID,
    ctx: AuthContext = Depends(verify_api_key),
):
    """Retrieve job status, progress (0-100), and plain-language result for the caller's job."""
    try:
        res = (
            db.supabase.table("jobs")
            .select("*")
            .eq("id", str(job_id))
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.error("Error reading job %s: %s", job_id, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not read job status.",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job not found.",
        )

    row = res.data[0]
    row_user_id = str(row.get("user_id") or "")
    row_advisor_id = str(row.get("advisor_id") or "")
    is_owner = row_user_id == str(ctx.user_id)
    is_accessible_staff = (
        ctx.role != "client"
        and bool(row_advisor_id)
        and row_advisor_id in ctx.accessible_advisor_ids
    )
    if not is_owner and not is_accessible_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied.",
        )

    job_status = row.get("status", "queued")
    if job_status not in ("queued", "running", "done", "failed"):
        job_status = "done" if job_status == "completed" else "running"

    progress = max(0, min(100, int(row.get("progress") or 0)))
    rows_imported = int(row.get("rows_imported") or 0)
    rows_need_review = int(row.get("rows_need_review") or 0)
    rows_duplicates = int(row.get("rows_duplicates") or 0)
    error_message = sanitize_plain_text(row.get("error_message")) or None

    summary = None
    if job_status in ("done", "failed"):
        summary = format_job_summary(
            rows_imported=rows_imported,
            rows_need_review=rows_need_review,
            rows_duplicates=rows_duplicates,
            status=job_status,
            error_message=error_message,
        )

    return JobResponse(
        id=str(row.get("id") or job_id),
        job_type=str(row.get("job_type") or "import"),
        status=job_status,
        progress=progress,
        file_name=row.get("file_name"),
        message=sanitize_plain_text(row.get("message")) or None,
        summary=summary,
        rows_imported=rows_imported,
        rows_need_review=rows_need_review,
        rows_duplicates=rows_duplicates,
        error_message=error_message,
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
    )
