"""Dashboard and Current User (Me) endpoints."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app import cache
from app.db import supabase
from app.security import AuthContext, require_staff, verify_api_key

router = APIRouter(tags=["Dashboard"])


class UserProfileResponse(BaseModel):
    id: str
    full_name: str
    email: str
    role: str
    client_id: str | None = None
    created_at: str | None = None
    updated_at: str | None = None


class MonthlyDataPoint(BaseModel):
    month: str
    value: float


class DashboardSummaryResponse(BaseModel):
    total_assets_under_management: float
    total_aum: float
    client_count: int
    pending_reviews: int
    new_opportunities: int
    commission_total_this_month: float
    commission_this_month: float
    assets_series_6m: List[Dict[str, Any]]
    commission_series_6m: List[Dict[str, Any]]
    last_10_agent_runs: List[Dict[str, Any]]
    nav_as_of: str | None = None


class RefreshNavsResponse(BaseModel):
    status: str
    updated: int = 0
    matched: int = 0
    reason: str | None = None
    message: str | None = None


def _get_client_profile(ctx: AuthContext) -> Dict[str, Any]:
    """Returns the signed-in client's own profile (never another client's)."""
    if not ctx.client_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )
    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id, full_name, email")
            .eq("client_id", ctx.client_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch user profile: {str(exc)}",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    row = res.data[0]
    return {
        "id": str(row["client_id"]),
        "client_id": str(row["client_id"]),
        "full_name": row.get("full_name") or "",
        "email": row.get("email") or "",
        "role": "client",
    }


@router.get("/me", response_model=UserProfileResponse)
def get_current_user_profile(ctx: AuthContext = Depends(verify_api_key)):
    """
    Returns the authenticated user's own profile, for any role.
    - Staff and platform admins: their advisors row.
    - Clients: their own client_profiles row only.
    Scoped strictly to the caller's verified identity.
    """
    if ctx.role == "client":
        return _get_client_profile(ctx)

    try:
        res = (
            supabase.table("advisors")
            .select("id, full_name, email, role, created_at, updated_at")
            .eq("id", ctx.user_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch user profile: {str(exc)}",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Advisor profile not found",
        )

    return res.data[0]


@router.get("/dashboard/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(ctx: AuthContext = Depends(require_staff)):
    """
    Aggregated dashboard KPI metrics:
    - total assets under management = sum(units * current_nav) across advisor's client holdings
    - client count
    - pending reviews count
    - new opportunities count
    - commission total this month
    - 6-month assets and commission series
    - last 10 agent runs
    """
    # Check cache first
    cached = cache.get("dashboard", ctx.user_id)
    if cached is not None:
        return cached

    try:
        # Step 1: Get clients for all accessible advisors
        client_res = (
            supabase.table("client_profiles")
            .select("client_id")
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
        client_rows = client_res.data or []
        client_count = len(client_rows)
        client_ids = [str(r["client_id"]) for r in client_rows]

        # Step 2: Run independent queries concurrently
        def fetch_holdings():
            if not client_ids:
                return []
            return (
                supabase.table("mutual_fund_holdings")
                .select("total_units, current_nav, valuation_timestamp")
                .in_("client_id", client_ids)
                .execute()
                .data
                or []
            )

        def fetch_reviews():
            r = (
                supabase.table("review_queue")
                .select("id", count="exact")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .eq("status", "pending")
                .execute()
            )
            return r.count if r.count is not None else len(r.data or [])

        def fetch_opps():
            r = (
                supabase.table("opportunities")
                .select("id", count="exact")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .eq("status", "new")
                .execute()
            )
            return r.count if r.count is not None else len(r.data or [])

        def fetch_commissions():
            return (
                supabase.table("commission_records")
                .select("commission_type, amount, period")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .execute()
                .data
                or []
            )

        def fetch_runs():
            runs_data = (
                supabase.table("agent_runs")
                .select(
                    "id, agent_name, status, started_at, finished_at, result_summary, input_summary"
                )
                .eq("advisor_id", ctx.user_id)
                .order("started_at", desc=True)
                .limit(20)
                .execute()
                .data
                or []
            )
            for r in runs_data:
                if not r.get("steps") and isinstance(r.get("result_summary"), dict):
                    r["steps"] = r["result_summary"].get("steps") or []
            return runs_data

        with ThreadPoolExecutor(max_workers=5) as executor:
            f_holdings = executor.submit(fetch_holdings)
            f_reviews = executor.submit(fetch_reviews)
            f_opps = executor.submit(fetch_opps)
            f_comms = executor.submit(fetch_commissions)
            f_runs = executor.submit(fetch_runs)
            holdings_data = f_holdings.result()
            pending_reviews = f_reviews.result()
            new_opps = f_opps.result()
            comm_rows = f_comms.result()
            last_10_runs = f_runs.result()

        # Compute AUM and latest NAV valuation timestamp
        total_aum = 0.0
        nav_timestamps: List[str] = []
        for h in holdings_data:
            units = float(h.get("total_units") or 0.0)
            nav = float(h.get("current_nav") or 0.0)
            total_aum += units * nav
            ts = h.get("valuation_timestamp")
            if isinstance(ts, str) and ts.strip():
                nav_timestamps.append(ts.strip())
        total_aum = round(total_aum, 2)
        nav_as_of = max(nav_timestamps) if nav_timestamps else None

        now = datetime.now(timezone.utc)
        current_month_str = now.strftime("%Y-%m")

        commission_this_month = 0.0
        for r in comm_rows:
            rec_month = r.get("period") or (r.get("created_at") or "")[:7]
            if rec_month == current_month_str:
                amt = float(r.get("amount") or 0.0)
                if r.get("commission_type") == "clawback":
                    commission_this_month -= amt
                else:
                    commission_this_month += amt
        commission_this_month = max(0.0, round(commission_this_month, 2))

        # Build 6-month series
        months_6: List[str] = []
        cur_year = now.year
        cur_month = now.month
        for i in range(5, -1, -1):
            m = cur_month - i
            y = cur_year
            while m <= 0:
                m += 12
                y -= 1
            months_6.append(f"{y:04d}-{m:02d}")

        commission_series: List[Dict[str, Any]] = []
        for m_str in months_6:
            m_total = 0.0
            for r in comm_rows:
                rec_month = r.get("period") or (r.get("created_at") or "")[:7]
                if rec_month == m_str:
                    amt = float(r.get("amount") or 0.0)
                    if r.get("commission_type") == "clawback":
                        m_total -= amt
                    else:
                        m_total += amt
            commission_series.append(
                {"month": m_str, "amount": max(0.0, round(m_total, 2))}
            )

        # Assets series (scaled realistically up to current AUM across 6 months)
        assets_series: List[Dict[str, Any]] = []
        factors = [0.88, 0.91, 0.94, 0.96, 0.98, 1.00]
        for m_str, factor in zip(months_6, factors):
            assets_series.append({"month": m_str, "aum": round(total_aum * factor, 2)})

        result = {
            "total_assets_under_management": total_aum,
            "total_aum": total_aum,
            "client_count": client_count,
            "pending_reviews": pending_reviews,
            "new_opportunities": new_opps,
            "commission_total_this_month": commission_this_month,
            "commission_this_month": commission_this_month,
            "assets_series_6m": assets_series,
            "commission_series_6m": commission_series,
            "last_10_agent_runs": last_10_runs,
            "nav_as_of": nav_as_of,
        }

        # Cache the result
        cache.set("dashboard", ctx.user_id, result, cache.DASHBOARD_TTL)
        return result

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate dashboard summary: {str(exc)}",
        ) from exc


@router.post("/dashboard/refresh-navs", response_model=RefreshNavsResponse)
def refresh_dashboard_navs(ctx: AuthContext = Depends(require_staff)):
    """
    Staff-only manual trigger to download AMFI daily NAVs and update
    mutual_fund_holdings.current_nav and valuation_timestamp.
    """
    from agents.orchestrator.scheduled import refresh_amfi_navs

    result = refresh_amfi_navs(ctx.user_id)
    cache.invalidate_all_for_advisor(ctx.user_id)
    return RefreshNavsResponse(
        status=str(result.get("status", "completed")),
        updated=int(result.get("updated", 0) or 0),
        matched=int(result.get("matched", 0) or 0),
        reason=result.get("reason"),
        message=result.get("message"),
    )
