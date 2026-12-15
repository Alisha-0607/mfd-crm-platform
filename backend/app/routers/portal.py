"""Client-facing portal API router.

All routes are gated by require_client. The client_id is taken
exclusively from the authenticated context (ctx.client_id), never
from the request body or URL path parameters.

Registered under /v1/portal in main.py.
"""

import logging
from datetime import date, datetime
from typing import Any, Dict, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from agents.orchestrator import run_chat_turn
from app.db import supabase
from app.security import AuthContext, require_client

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/portal", tags=["Portal"])


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _client_id(ctx: AuthContext) -> str:
    """Return the client_id from the authenticated context (never the request)."""
    if not ctx.client_id:
        # Should never reach here because require_client enforces role == 'client',
        # but guard anyway.
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No client profile linked to this account.",
        )
    return ctx.client_id


def _db_error(operation: str, exc: Exception) -> HTTPException:
    logger.error("Portal DB error [%s]: %s", operation, exc)
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail=f"Failed to retrieve {operation}.",
    )


# ---------------------------------------------------------------------------
# GET /me – authenticated client's own profile
# ---------------------------------------------------------------------------


@router.get("/me")
async def portal_me(ctx: AuthContext = Depends(require_client)) -> Dict[str, Any]:
    """Return the authenticated client's own profile."""
    cid = _client_id(ctx)

    def _query():
        return (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, full_name, email, mobile_number, "
                "risk_profile, kyc_status, created_at, updated_at"
            )
            .eq("client_id", cid)
            .limit(1)
            .execute()
        )

    try:
        res = await run_in_threadpool(_query)
    except Exception as exc:
        raise _db_error("client profile", exc) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found.",
        )
    return res.data[0]


# ---------------------------------------------------------------------------
# GET /summary – net worth, allocation, next SIP date, next premium date
# ---------------------------------------------------------------------------


@router.get("/summary")
async def portal_summary(ctx: AuthContext = Depends(require_client)) -> Dict[str, Any]:
    """
    Return a combined financial summary:
    - net_worth: sum of (total_units * current_nav) across all holdings
    - allocation: per-scheme weight as a percentage of net worth
    - next_sip_date: earliest upcoming SIP execution date from sip_registrations
    - next_premium_date: earliest upcoming insurance premium date from insurance_policies
      (table may not exist yet; gracefully returns null)
    """
    return await run_in_threadpool(_portal_summary_sync, ctx)


def _portal_summary_sync(ctx: AuthContext) -> Dict[str, Any]:
    cid = _client_id(ctx)

    # --- Holdings (net worth + allocation) ---
    try:
        h_res = (
            supabase.table("mutual_fund_holdings")
            .select(
                "scheme_name, amc_code, total_units, current_nav, valuation_timestamp"
            )
            .eq("client_id", cid)
            .execute()
        )
    except Exception as exc:
        raise _db_error("holdings for summary", exc) from exc

    holdings = h_res.data or []
    net_worth: float = 0.0
    scheme_values: Dict[str, float] = {}
    nav_timestamps = []
    for h in holdings:
        val = float(h.get("total_units", 0)) * float(h.get("current_nav", 0))
        net_worth += val
        name = h.get("scheme_name", "Unknown")
        scheme_values[name] = scheme_values.get(name, 0.0) + val
        ts = h.get("valuation_timestamp")
        if isinstance(ts, str) and ts.strip():
            nav_timestamps.append(ts.strip())
    nav_as_of = max(nav_timestamps) if nav_timestamps else None

    allocation = []
    if net_worth > 0:
        for scheme, val in scheme_values.items():
            allocation.append(
                {
                    "scheme_name": scheme,
                    "value": round(val, 2),
                    "weight_pct": round(val / net_worth * 100, 2),
                }
            )
    allocation.sort(key=lambda x: x["weight_pct"], reverse=True)

    # --- Next SIP date ---
    next_sip_date: Optional[str] = None
    try:
        today = date.today().isoformat()
        sip_res = (
            supabase.table("sip_registrations")
            .select("next_execution_date")
            .eq("client_id", cid)
            .eq("status", "active")
            .gte("next_execution_date", today)
            .order("next_execution_date", desc=False)
            .limit(1)
            .execute()
        )
        if sip_res.data:
            next_sip_date = sip_res.data[0].get("next_execution_date")
    except Exception:
        # sip_registrations may not exist; return null silently
        pass

    # --- Next insurance premium date ---
    next_premium_date: Optional[str] = None
    try:
        prem_res = (
            supabase.table("insurance_policies")
            .select("next_premium_date")
            .eq("client_id", cid)
            .eq("status", "active")
            .gte("next_premium_date", today)
            .order("next_premium_date", desc=False)
            .limit(1)
            .execute()
        )
        if prem_res.data:
            next_premium_date = prem_res.data[0].get("next_premium_date")
    except Exception:
        # table may not exist; return null silently
        pass

    return {
        "net_worth": round(net_worth, 2),
        "allocation": allocation,
        "next_sip_date": next_sip_date,
        "next_premium_date": next_premium_date,
        "nav_as_of": nav_as_of,
    }


# ---------------------------------------------------------------------------
# GET /holdings
# ---------------------------------------------------------------------------


@router.get("/holdings")
async def portal_holdings(ctx: AuthContext = Depends(require_client)) -> Dict[str, Any]:
    """Return all mutual fund holdings for the authenticated client."""
    cid = _client_id(ctx)

    def _query():
        return (
            supabase.table("mutual_fund_holdings")
            .select(
                "holding_id, folio_number, isin, amc_code, scheme_name, "
                "total_units, current_nav, valuation_timestamp, created_at, updated_at"
            )
            .eq("client_id", cid)
            .order("scheme_name", desc=False)
            .execute()
        )

    try:
        res = await run_in_threadpool(_query)
    except Exception as exc:
        raise _db_error("holdings", exc) from exc

    items = res.data or []
    return {"items": items, "total": len(items)}


# ---------------------------------------------------------------------------
# GET /transactions
# ---------------------------------------------------------------------------


@router.get("/transactions")
def portal_transactions(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    ctx: AuthContext = Depends(require_client),
) -> Dict[str, Any]:
    """Return paginated transaction history for the authenticated client."""
    cid = _client_id(ctx)
    offset = (page - 1) * limit
    try:
        res = (
            supabase.table("transactions")
            .select(
                "txn_id, folio_number, isin, txn_type, units, amount, nav, "
                "txn_date, source_file, match_confidence, created_at",
                count="exact",
            )
            .eq("client_id", cid)
            .order("txn_date", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        raise _db_error("transactions", exc) from exc

    items = res.data or []
    total = res.count if res.count is not None else len(items)
    return {"items": items, "total": total, "page": page, "limit": limit}


# ---------------------------------------------------------------------------
# GET /sips
# ---------------------------------------------------------------------------


@router.get("/sips")
def portal_sips(ctx: AuthContext = Depends(require_client)) -> Dict[str, Any]:
    """Return all SIP registrations for the authenticated client."""
    cid = _client_id(ctx)
    try:
        res = (
            supabase.table("sip_registrations")
            .select("*")
            .eq("client_id", cid)
            .order("created_at", desc=True)
            .execute()
        )
    except Exception as exc:
        raise _db_error("SIP registrations", exc) from exc

    items = res.data or []
    return {"items": items, "total": len(items)}


# ---------------------------------------------------------------------------
# GET /documents
# ---------------------------------------------------------------------------


@router.get("/documents")
def portal_documents(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    ctx: AuthContext = Depends(require_client),
) -> Dict[str, Any]:
    """Return paginated documents visible to the authenticated client."""
    cid = _client_id(ctx)
    offset = (page - 1) * limit
    try:
        res = (
            supabase.table("documents")
            .select(
                "id, document_type, file_name, storage_url, uploaded_at, created_at",
                count="exact",
            )
            .eq("client_id", cid)
            .order("uploaded_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        raise _db_error("documents", exc) from exc

    items = res.data or []
    total = res.count if res.count is not None else len(items)
    return {"items": items, "total": total, "page": page, "limit": limit}


# ---------------------------------------------------------------------------
# Service Requests
# ---------------------------------------------------------------------------


class ServiceRequestCreate(BaseModel):
    """Payload to raise a new service request."""

    request_type: str = Field(
        ...,
        min_length=1,
        max_length=100,
        description="Category of service request (e.g. 'statement', 'kyc_update', 'redemption_query')",
    )
    description: str = Field(
        ..., min_length=1, max_length=2000, description="Request details"
    )
    priority: Literal["low", "medium", "high"] = "medium"


class ServiceRequestResponse(BaseModel):
    id: UUID
    client_id: UUID
    advisor_id: Optional[UUID] = None
    request_type: str
    description: str
    priority: str
    status: str
    created_at: datetime
    updated_at: Optional[datetime] = None


@router.post("/requests", status_code=status.HTTP_201_CREATED)
def portal_create_request(
    payload: ServiceRequestCreate,
    ctx: AuthContext = Depends(require_client),
) -> Dict[str, Any]:
    """
    Raise a new service request on behalf of the authenticated client.
    advisor_id is resolved from the client profile; never taken from the request.
    """
    cid = _client_id(ctx)

    # Resolve advisor_id from the client profile (ctx.accessible_advisor_ids[0])
    advisor_id: Optional[str] = None
    if ctx.accessible_advisor_ids:
        advisor_id = ctx.accessible_advisor_ids[0]

    record = {
        "client_id": cid,
        "advisor_id": advisor_id,
        "request_type": payload.request_type,
        "description": payload.description,
        "priority": payload.priority,
        "status": "open",
    }

    try:
        res = supabase.table("service_requests").insert(record).execute()
    except Exception as exc:
        raise _db_error("service request creation", exc) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create service request.",
        )
    return res.data[0]


@router.get("/requests")
async def portal_list_requests(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    ctx: AuthContext = Depends(require_client),
) -> Dict[str, Any]:
    """Return paginated service requests raised by the authenticated client."""
    cid = _client_id(ctx)
    offset = (page - 1) * limit

    def _query():
        return (
            supabase.table("service_requests")
            .select("*", count="exact")
            .eq("client_id", cid)
            .order("created_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )

    try:
        res = await run_in_threadpool(_query)
    except Exception as exc:
        raise _db_error("service requests", exc) from exc

    items = res.data or []
    total = res.count if res.count is not None else len(items)
    return {"items": items, "total": total, "page": page, "limit": limit}


# ---------------------------------------------------------------------------
# POST /chat – runs the in-app orchestrator chat pipeline
# ---------------------------------------------------------------------------


class PortalChatRequest(BaseModel):
    """Chat message from the portal client."""

    message: str = Field(
        ..., min_length=1, max_length=4000, description="Client message text"
    )


class PortalChatResponse(BaseModel):
    reply: str
    intent: Optional[str] = None
    status: str = "processed"


@router.post("/chat", response_model=PortalChatResponse)
async def portal_chat(
    payload: PortalChatRequest,
    ctx: AuthContext = Depends(require_client),
) -> PortalChatResponse:
    """
    Send a message from the client portal and get a reply from the Qwen-backed
    AgentAssistant orchestrator pipeline.
    client_id is taken from the login context, never from the request.
    """
    _client_id(ctx)

    try:
        result = await run_in_threadpool(
            run_chat_turn,
            ctx=ctx,
            message=payload.message,
        )
    except Exception as exc:
        logger.error("Portal chat agent error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Chat agent encountered an error. Please try again.",
        ) from exc

    return PortalChatResponse(
        reply=result.get("reply") or "",
        intent=None,
        status=str(result.get("status", "success")),
    )
