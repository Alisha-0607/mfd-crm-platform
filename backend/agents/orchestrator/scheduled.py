"""Scheduled maintenance jobs for the Orchestrator agent.

Each job is advisor-scoped, runs independently, and logs its result to agent_runs.
Called by POST /v1/agents/orchestrator/scheduled (API-key auth).
"""

from datetime import datetime, timedelta, timezone
import logging
import math
import time
from typing import Any, Dict, Tuple
from uuid import uuid4

import httpx

from app.db import supabase
from app.llm import embed_text, is_embedding_healthy

logger = logging.getLogger(__name__)

# Pending actions older than this are expired
PENDING_ACTION_TTL_HOURS = 24
# Review-queue items older than this are "stale"
STALE_REVIEW_QUEUE_DAYS = 7
# AMFI daily NAV text feed
AMFI_NAV_URL = "https://www.amfiindia.com/spages/NAVAll.txt"
AMFI_HTTP_TIMEOUT_SECONDS = 30.0


# ---------------------------------------------------------------------------
# Job 1: Embedding backfill
# ---------------------------------------------------------------------------
def _job_backfill_embeddings(advisor_id: str, batch_size: int = 10) -> Dict[str, Any]:
    """Backfill null embeddings for the advisor's client interactions."""
    if not is_embedding_healthy():
        return {
            "status": "skipped",
            "reason": "embedding_service_unhealthy",
            "backfilled": 0,
        }

    clients_res = (
        supabase.table("client_profiles")
        .select("client_id")
        .eq("advisor_id", advisor_id)
        .execute()
    )
    client_ids = [str(c["client_id"]) for c in (clients_res.data or [])]
    if not client_ids:
        return {"status": "completed", "backfilled": 0, "message": "no clients"}

    int_res = (
        supabase.table("crm_interaction_vectors")
        .select("interaction_id, raw_content_text, summary_json")
        .in_("client_id", client_ids)
        .is_("embedding_vector", "null")
        .limit(batch_size)
        .execute()
    )
    rows = int_res.data or []
    if not rows:
        return {
            "status": "completed",
            "backfilled": 0,
            "message": "nothing to backfill",
        }

    backfilled = 0
    for row in rows:
        summary = (
            (row.get("summary_json") or {}).get("summary", "")
            if isinstance(row.get("summary_json"), dict)
            else ""
        )
        raw = (row.get("raw_content_text") or "")[:800]
        text_input = (
            f"Summary: {summary}\nContent: {raw}".strip() or "Client interaction"
        )
        try:
            vec = embed_text(text_input)
            if len(vec) == 1536:
                supabase.table("crm_interaction_vectors").update(
                    {"embedding_vector": vec}
                ).eq("interaction_id", row["interaction_id"]).execute()
                backfilled += 1
        except Exception:
            logger.debug("Embedding backfill failed for %s", row["interaction_id"])

    return {"status": "completed", "backfilled": backfilled, "total_checked": len(rows)}


# ---------------------------------------------------------------------------
# Job 2: Opportunity scan
# ---------------------------------------------------------------------------
def _job_scan_opportunities(advisor_id: str) -> Dict[str, Any]:
    """Lightweight opportunity scan – delegates to the existing tool."""
    from agents.orchestrator.tools import tool_scan_opportunities

    result = tool_scan_opportunities(advisor_id=advisor_id)
    return {
        "status": result.get("status", "completed"),
        "clients_scanned": result.get("clients_scanned", 0),
        "opportunities_created": result.get("opportunities_created", 0),
    }


# ---------------------------------------------------------------------------
# Job 3: Expire stale pending_actions
# ---------------------------------------------------------------------------
def _job_expire_pending_actions(advisor_id: str) -> Dict[str, Any]:
    """Close pending_actions past their expires_at or older than TTL."""
    cutoff = (
        datetime.now(timezone.utc) - timedelta(hours=PENDING_ACTION_TTL_HOURS)
    ).isoformat()

    res = (
        supabase.table("pending_actions")
        .select("id, expires_at")
        .eq("advisor_id", advisor_id)
        .eq("status", "awaiting_confirmation")
        .execute()
    )
    rows = res.data or []

    expired_count = 0
    now_iso = datetime.now(timezone.utc).isoformat()
    for row in rows:
        expires_at = row.get("expires_at") or cutoff
        if expires_at <= now_iso:
            supabase.table("pending_actions").update(
                {"status": "expired", "resolved_at": now_iso}
            ).eq("id", row["id"]).execute()
            expired_count += 1

    return {"status": "completed", "expired": expired_count, "checked": len(rows)}


# ---------------------------------------------------------------------------
# Job 4: Stale review-queue summary
# ---------------------------------------------------------------------------
def _job_stale_review_summary(advisor_id: str) -> Dict[str, Any]:
    """Return a short count+digest of review-queue items pending > N days."""
    cutoff = (
        datetime.now(timezone.utc) - timedelta(days=STALE_REVIEW_QUEUE_DAYS)
    ).isoformat()

    res = (
        supabase.table("review_queue")
        .select("id, reason, confidence, created_at")
        .eq("advisor_id", advisor_id)
        .eq("status", "pending")
        .execute()
    )
    all_pending = res.data or []
    stale = [r for r in all_pending if (r.get("created_at") or "") <= cutoff]

    items_summary = [
        {
            "id": r["id"],
            "reason": r.get("reason", ""),
            "confidence": r.get("confidence"),
        }
        for r in stale[:10]  # cap the summary
    ]

    return {
        "status": "completed",
        "total_pending": len(all_pending),
        "stale_count": len(stale),
        "stale_items": items_summary,
    }


# ---------------------------------------------------------------------------
# Job 5: AMFI daily NAV refresh
# ---------------------------------------------------------------------------
def _parse_amfi_date(raw_date: str) -> str:
    """Parse an AMFI NAV date string (e.g. '04-Dec-2026') into UTC ISO-8601."""
    cleaned = raw_date.strip()
    for fmt in ("%d-%b-%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            dt = datetime.strptime(cleaned, fmt)
            return dt.replace(tzinfo=timezone.utc).isoformat()
        except ValueError:
            continue
    return datetime.now(timezone.utc).isoformat()


def parse_amfi_nav_text(content: str) -> Dict[str, Tuple[float, str]]:
    """
    Parse AMFI NAVAll.txt content into a mapping of ISIN -> (nav, valuation_timestamp).
    Skips header, category, and N.A./invalid NAV lines.
    """
    if not content or not content.strip():
        return {}

    nav_map: Dict[str, Tuple[float, str]] = {}
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or ";" not in line:
            continue

        parts = line.split(";")
        if len(parts) < 5:
            continue

        # Skip header row
        if parts[0].strip().lower() == "scheme code":
            continue

        nav_str = parts[4].strip()
        if not nav_str or nav_str.lower() in {"-", "n.a.", "na"}:
            continue

        try:
            nav_val = float(nav_str)
        except ValueError:
            continue

        if not math.isfinite(nav_val) or nav_val <= 0:
            continue

        date_str = parts[5].strip() if len(parts) > 5 else ""
        valuation_ts = _parse_amfi_date(date_str)

        for raw_isin in (parts[1], parts[2]):
            isin = raw_isin.strip().upper()
            if len(isin) == 12 and isin.isalnum():
                nav_map[isin] = (nav_val, valuation_ts)

    return nav_map


def _download_amfi_nav_text(url: str = AMFI_NAV_URL) -> str:
    """Download the AMFI daily NAV text file."""
    response = httpx.get(url, timeout=AMFI_HTTP_TIMEOUT_SECONDS, follow_redirects=True)
    response.raise_for_status()
    return response.text


def _job_refresh_amfi_navs(advisor_id: str) -> Dict[str, Any]:
    """
    Download AMFI daily NAVs and update mutual_fund_holdings.current_nav
    and valuation_timestamp for matching ISINs of the advisor's clients.
    Fail safe: on download or parse failure, keep old values and log a plain message.
    """
    try:
        raw_text = _download_amfi_nav_text()
    except Exception:
        logger.warning("AMFI NAV refresh skipped: could not download daily NAV file.")
        return {
            "status": "skipped",
            "reason": "download_failed",
            "updated": 0,
            "message": "Could not download AMFI NAV file; existing values kept.",
        }

    nav_map = parse_amfi_nav_text(raw_text)
    if not nav_map:
        logger.warning(
            "AMFI NAV refresh skipped: could not parse any valid NAV entries."
        )
        return {
            "status": "skipped",
            "reason": "parse_failed",
            "updated": 0,
            "message": "Could not parse AMFI NAV file; existing values kept.",
        }

    clients_res = (
        supabase.table("client_profiles")
        .select("client_id")
        .eq("advisor_id", advisor_id)
        .execute()
    )
    client_ids = [str(c["client_id"]) for c in (clients_res.data or [])]
    if not client_ids:
        return {
            "status": "completed",
            "updated": 0,
            "matched": 0,
            "parsed_isins": len(nav_map),
            "message": "no clients",
        }

    holdings_res = (
        supabase.table("mutual_fund_holdings")
        .select("holding_id, isin, current_nav, valuation_timestamp")
        .in_("client_id", client_ids)
        .execute()
    )
    holdings = holdings_res.data or []

    updated = 0
    matched = 0
    for holding in holdings:
        isin = (holding.get("isin") or "").strip().upper()
        if isin not in nav_map:
            continue
        matched += 1
        new_nav, new_ts = nav_map[isin]
        supabase.table("mutual_fund_holdings").update(
            {
                "current_nav": new_nav,
                "valuation_timestamp": new_ts,
            }
        ).eq("holding_id", holding["holding_id"]).execute()
        updated += 1

    if updated > 0:
        from app import cache

        cache.invalidate_all_for_advisor(advisor_id)

    return {
        "status": "completed",
        "updated": updated,
        "matched": matched,
        "parsed_isins": len(nav_map),
    }


refresh_amfi_navs = _job_refresh_amfi_navs


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------
def run_scheduled_jobs(advisor_id: str) -> Dict[str, Any]:
    """Execute all scheduled jobs for a single advisor and log to agent_runs."""
    run_id = str(uuid4())
    started_at = datetime.now(timezone.utc).isoformat()

    jobs = {
        "embedding_backfill": _job_backfill_embeddings,
        "opportunity_scan": _job_scan_opportunities,
        "expire_pending_actions": _job_expire_pending_actions,
        "stale_review_summary": _job_stale_review_summary,
        "amfi_nav_refresh": _job_refresh_amfi_navs,
    }

    results: Dict[str, Any] = {}
    for name, fn in jobs.items():
        t0 = time.perf_counter()
        try:
            results[name] = fn(advisor_id)
        except Exception as exc:
            logger.error("Scheduled job '%s' failed: %s", name, exc)
            results[name] = {"status": "error", "error": str(exc)}
        results[name]["duration_ms"] = round((time.perf_counter() - t0) * 1000, 2)

    finished_at = datetime.now(timezone.utc).isoformat()

    # Persist to agent_runs
    try:
        supabase.table("agent_runs").insert(
            {
                "id": run_id,
                "advisor_id": advisor_id,
                "agent_name": "scheduled_jobs",
                "status": "completed",
                "input_summary": {"trigger": "scheduled", "jobs": list(jobs.keys())},
                "result_summary": results,
                "started_at": started_at,
                "finished_at": finished_at,
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to log scheduled run to agent_runs: %s", exc)

    return {
        "run_id": run_id,
        "advisor_id": advisor_id,
        "status": "completed",
        "started_at": started_at,
        "finished_at": finished_at,
        "jobs": results,
    }
