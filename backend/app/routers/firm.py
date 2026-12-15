"""Firm-wide overview router for firm_admin, ops, and compliance roles."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.db import supabase
from app.security import AuthContext, require_firm_wide

router = APIRouter(prefix="/firm", tags=["Firm"])


class FirmAdvisorOverview(BaseModel):
    id: str
    name: str
    role: str
    client_count: int
    total_aum: float
    commission_this_month: float


class FirmTotals(BaseModel):
    advisor_count: int
    client_count: int
    total_aum: float
    commission_this_month: float


class FirmOverviewResponse(BaseModel):
    firm_id: Optional[str] = None
    firm_name: str
    advisors: List[FirmAdvisorOverview]
    totals: FirmTotals


@router.get("/overview", response_model=FirmOverviewResponse)
def get_firm_overview(
    ctx: AuthContext = Depends(require_firm_wide),
) -> FirmOverviewResponse:
    """
    Returns firm-wide overview for firm_admin, ops, and compliance roles:
    - firm_name
    - advisors: list of accessible advisors with name, role, client_count, total_aum, commission_this_month
    - totals: aggregated firm totals across accessible advisors
    """
    try:
        firm_name = ""
        if ctx.firm_id:
            firm_res = (
                supabase.table("firms")
                .select("id, name")
                .eq("id", ctx.firm_id)
                .limit(1)
                .execute()
            )
            if firm_res.data:
                firm_name = str(firm_res.data[0].get("name") or "")

        advisor_ids = [str(aid) for aid in (ctx.accessible_advisor_ids or []) if aid]
        if not advisor_ids:
            return FirmOverviewResponse(
                firm_id=ctx.firm_id,
                firm_name=firm_name,
                advisors=[],
                totals=FirmTotals(
                    advisor_count=0,
                    client_count=0,
                    total_aum=0.0,
                    commission_this_month=0.0,
                ),
            )

        adv_res = (
            supabase.table("advisors")
            .select("id, full_name, role")
            .in_("id", advisor_ids)
            .execute()
        )
        advisor_rows = adv_res.data or []

        client_res = (
            supabase.table("client_profiles")
            .select("client_id, advisor_id")
            .in_("advisor_id", advisor_ids)
            .execute()
        )
        client_rows = client_res.data or []

        client_count_by_advisor: Dict[str, int] = {}
        client_to_advisor: Dict[str, str] = {}
        all_client_ids: List[str] = []
        for row in client_rows:
            cid = row.get("client_id")
            aid = row.get("advisor_id")
            if cid and aid:
                cid_str = str(cid)
                aid_str = str(aid)
                client_to_advisor[cid_str] = aid_str
                client_count_by_advisor[aid_str] = (
                    client_count_by_advisor.get(aid_str, 0) + 1
                )
                all_client_ids.append(cid_str)

        aum_by_advisor: Dict[str, float] = {}
        if all_client_ids:
            holdings_res = (
                supabase.table("mutual_fund_holdings")
                .select("client_id, total_units, current_nav")
                .in_("client_id", all_client_ids)
                .execute()
            )
            for h in holdings_res.data or []:
                cid = str(h.get("client_id") or "")
                aid = client_to_advisor.get(cid)
                if aid:
                    units = float(h.get("total_units") or 0.0)
                    nav = float(h.get("current_nav") or 0.0)
                    aum_by_advisor[aid] = aum_by_advisor.get(aid, 0.0) + (units * nav)

        current_month_str = datetime.now(timezone.utc).strftime("%Y-%m")
        comm_res = (
            supabase.table("commission_records")
            .select("advisor_id, commission_type, amount, period")
            .in_("advisor_id", advisor_ids)
            .execute()
        )
        comm_by_advisor: Dict[str, float] = {}
        for r in comm_res.data or []:
            aid = str(r.get("advisor_id") or "")
            if not aid:
                continue
            rec_month = r.get("period") or (r.get("created_at") or "")[:7]
            if rec_month == current_month_str:
                amt = float(r.get("amount") or 0.0)
                if r.get("commission_type") == "clawback":
                    comm_by_advisor[aid] = comm_by_advisor.get(aid, 0.0) - amt
                else:
                    comm_by_advisor[aid] = comm_by_advisor.get(aid, 0.0) + amt

        advisors: List[FirmAdvisorOverview] = []
        for adv in advisor_rows:
            aid = str(adv.get("id") or "")
            if not aid:
                continue
            advisors.append(
                FirmAdvisorOverview(
                    id=aid,
                    name=str(adv.get("full_name") or ""),
                    role=str(adv.get("role") or "solo"),
                    client_count=client_count_by_advisor.get(aid, 0),
                    total_aum=round(aum_by_advisor.get(aid, 0.0), 2),
                    commission_this_month=max(
                        0.0, round(comm_by_advisor.get(aid, 0.0), 2)
                    ),
                )
            )

        advisors.sort(key=lambda a: (-a.total_aum, a.name.lower()))

        totals = FirmTotals(
            advisor_count=len(advisors),
            client_count=sum(a.client_count for a in advisors),
            total_aum=round(sum(a.total_aum for a in advisors), 2),
            commission_this_month=round(
                sum(a.commission_this_month for a in advisors), 2
            ),
        )

        return FirmOverviewResponse(
            firm_id=ctx.firm_id,
            firm_name=firm_name,
            advisors=advisors,
            totals=totals,
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to load firm overview: {str(exc)}",
        ) from exc
