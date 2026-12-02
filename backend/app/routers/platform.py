"""Platform administration router.

All routes require role == 'platform_admin' (the existing ``require_platform_admin``
dependency which checks role == 'admin').

Prefix : /v1/platform
Auth   : require_platform_admin (role == 'admin' in AuthContext)

PRIVACY RULE: No client PII is ever returned from any endpoint in this module.
              Specifically: full_name, pan_hash, mobile_number, and all rows
              from client_profiles are strictly forbidden in responses.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field

from app import cache
from app.db import supabase
from app.security import AuthContext, require_platform_admin

router = APIRouter(prefix="/platform", tags=["Platform Admin"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class FirmResponse(BaseModel):
    """Public firm record (no client PII)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    plan: Optional[str] = None
    is_active: bool = True
    created_at: Optional[datetime] = None


class FirmListResponse(BaseModel):
    items: List[FirmResponse]
    total: int


class FirmCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    plan: Optional[str] = Field(None, max_length=64)
    is_active: bool = True


class FirmUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    plan: Optional[str] = Field(None, max_length=64)
    is_active: Optional[bool] = None


class FirmUsage(BaseModel):
    """Aggregate usage counters for a single firm — counts only, no PII."""

    firm_id: UUID
    firm_name: str
    api_calls: int
    ai_calls: int
    imports: int
    active_users: int


class UsageResponse(BaseModel):
    items: List[FirmUsage]


class AgentLastRun(BaseModel):
    agent_name: str
    last_run_at: Optional[datetime]
    last_status: Optional[str]


class HealthResponse(BaseModel):
    database: str  # "ok" | "error"
    cache: str  # "ok" | "unavailable"
    agent_last_runs: List[AgentLastRun]
    errors_last_24h: int


# ---------------------------------------------------------------------------
# Helper: safe supabase query wrapper
# ---------------------------------------------------------------------------


def _db(table: str):
    """Thin helper so callers don't have to repeat supabase.table(...)."""
    return supabase.table(table)


# ---------------------------------------------------------------------------
# GET /firms
# ---------------------------------------------------------------------------


@router.get("/firms", response_model=FirmListResponse)
def list_firms(
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    _ctx: AuthContext = Depends(require_platform_admin),
) -> FirmListResponse:
    """Return a paginated list of registered firms.

    Returns only firm-level metadata (id, name, plan, is_active, created_at).
    Client rows are never touched.
    """
    offset = (page - 1) * limit
    try:
        res = (
            _db("firms")
            .select("id, name, plan, is_active, created_at", count="exact")
            .order("created_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve firms",
        ) from exc

    total = res.count if res.count is not None else len(res.data or [])
    items = [FirmResponse(**row) for row in (res.data or [])]
    return FirmListResponse(items=items, total=total)


# ---------------------------------------------------------------------------
# POST /firms
# ---------------------------------------------------------------------------


@router.post("/firms", response_model=FirmResponse, status_code=status.HTTP_201_CREATED)
def create_firm(
    payload: FirmCreate,
    _ctx: AuthContext = Depends(require_platform_admin),
) -> FirmResponse:
    """Create a new firm.  Returns the created firm record."""
    record: Dict[str, Any] = {
        "name": payload.name,
        "is_active": payload.is_active,
    }
    if payload.plan is not None:
        record["plan"] = payload.plan

    try:
        res = _db("firms").insert(record).execute()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create firm",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Firm creation returned no data",
        )
    return FirmResponse(**res.data[0])


# ---------------------------------------------------------------------------
# PATCH /firms/{id}
# ---------------------------------------------------------------------------


@router.patch("/firms/{firm_id}", response_model=FirmResponse)
def update_firm(
    firm_id: UUID,
    payload: FirmUpdate,
    _ctx: AuthContext = Depends(require_platform_admin),
) -> FirmResponse:
    """Update a firm's name, plan, and/or active status.

    Only the fields explicitly provided in the request body are updated.
    """
    updates: Dict[str, Any] = {}
    if payload.name is not None:
        updates["name"] = payload.name
    if payload.plan is not None:
        updates["plan"] = payload.plan
    if payload.is_active is not None:
        updates["is_active"] = payload.is_active

    if not updates:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No fields to update",
        )

    try:
        res = _db("firms").update(updates).eq("id", str(firm_id)).execute()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update firm",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Firm not found",
        )
    return FirmResponse(**res.data[0])


# ---------------------------------------------------------------------------
# GET /usage
# ---------------------------------------------------------------------------


@router.get("/usage", response_model=UsageResponse)
def get_usage(
    _ctx: AuthContext = Depends(require_platform_admin),
) -> UsageResponse:
    """Return per-firm usage counters.

    Counts: API calls (api_usage), AI calls (ai_usage), CSV/folio imports
    (import_jobs), and distinct active advisors (active_users).

    PRIVACY: Only aggregate counts are returned.  No client names, PANs,
    mobiles, or any client_profiles rows are accessed or exposed.
    """
    try:
        firms_res = _db("firms").select("id, name").execute()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve firms for usage",
        ) from exc

    firms: List[Dict[str, Any]] = firms_res.data or []

    # Gather all firm IDs for batch queries
    # Batch-fetch counts per firm using advisor-scoped tables.
    # We deliberately query only count-producing tables and never touch
    # client_profiles, client data, PAN hashes, or mobile numbers.
    items: List[FirmUsage] = []

    for firm in firms:
        fid = str(firm["id"])
        fname = firm["name"]

        # Active advisors for this firm
        try:
            adv_res = (
                _db("advisors")
                .select("id", count="exact")
                .eq("firm_id", fid)
                .eq("is_active", True)
                .execute()
            )
            active_users = adv_res.count or 0
        except Exception:
            active_users = 0

        # API call count (api_usage table keyed by firm_id or via advisor join)
        try:
            api_res = (
                _db("api_usage")
                .select("id", count="exact")
                .eq("firm_id", fid)
                .execute()
            )
            api_calls = api_res.count or 0
        except Exception:
            api_calls = 0

        # AI call count
        try:
            ai_res = (
                _db("ai_usage").select("id", count="exact").eq("firm_id", fid).execute()
            )
            ai_calls = ai_res.count or 0
        except Exception:
            ai_calls = 0

        # Import job count
        try:
            imp_res = (
                _db("import_jobs")
                .select("id", count="exact")
                .eq("firm_id", fid)
                .execute()
            )
            imports = imp_res.count or 0
        except Exception:
            imports = 0

        items.append(
            FirmUsage(
                firm_id=UUID(fid),
                firm_name=fname,
                api_calls=api_calls,
                ai_calls=ai_calls,
                imports=imports,
                active_users=active_users,
            )
        )

    return UsageResponse(items=items)


# ---------------------------------------------------------------------------
# GET /health
# ---------------------------------------------------------------------------


@router.get("/health", response_model=HealthResponse)
def platform_health(
    _ctx: AuthContext = Depends(require_platform_admin),
) -> HealthResponse:
    """Return platform health indicators.

    - database  : result of a lightweight Supabase ping (select 1 from firms limit 1)
    - cache     : Redis availability (ping or unavailable)
    - agent_last_runs : last completed/failed run time per named agent
    - errors_last_24h : count of agent_runs rows with status == 'failed' in the last 24 h

    PRIVACY: No client PII is returned.
    """
    # --- Database ping ---
    db_status = "ok"
    try:
        _db("firms").select("id").limit(1).execute()
    except Exception:
        db_status = "error"

    # --- Cache ping ---
    cache_status = "ok"
    try:
        redis_client = cache.get_redis_client()
        if redis_client is None:
            cache_status = "unavailable"
        else:
            redis_client.ping()
    except Exception:
        cache_status = "error"

    # --- Last agent run per agent name ---
    agent_runs: List[AgentLastRun] = []
    try:
        # Pull the most recent run per agent_name (no client columns selected)
        runs_res = (
            _db("agent_runs")
            .select("agent_name, started_at, status")
            .order("started_at", desc=True)
            .limit(500)
            .execute()
        )
        seen: Dict[str, AgentLastRun] = {}
        for row in runs_res.data or []:
            name = row.get("agent_name", "unknown")
            if name not in seen:
                started_raw = row.get("started_at")
                last_run_at: Optional[datetime] = None
                if started_raw:
                    try:
                        last_run_at = datetime.fromisoformat(
                            started_raw.replace("Z", "+00:00")
                        )
                    except Exception:
                        pass
                seen[name] = AgentLastRun(
                    agent_name=name,
                    last_run_at=last_run_at,
                    last_status=row.get("status"),
                )
        agent_runs = list(seen.values())
    except Exception:
        pass  # degrade gracefully; health endpoint must not fail

    # --- Error count in last 24 h ---
    errors_last_24h = 0
    try:
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        err_res = (
            _db("agent_runs")
            .select("id", count="exact")
            .eq("status", "failed")
            .gte("started_at", cutoff)
            .execute()
        )
        errors_last_24h = err_res.count or 0
    except Exception:
        pass

    return HealthResponse(
        database=db_status,
        cache=cache_status,
        agent_last_runs=agent_runs,
        errors_last_24h=errors_last_24h,
    )
