"""Commissions and Commission Rules API router."""

from typing import Any, Dict, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from app import cache
from app.db import supabase
from app.security import AuthContext, require_staff

router = APIRouter(tags=["Commissions"])


class CommissionRuleUpdate(BaseModel):
    upfront_pct: Optional[float] = Field(None, ge=0.0, le=100.0)
    trail_pct_annual: Optional[float] = Field(None, ge=0.0, le=100.0)
    clawback_window_days: Optional[int] = Field(None, ge=0, le=3650)
    is_active: Optional[bool] = None


@router.get("/commissions")
def list_commissions(
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    commission_type: Optional[str] = Query(
        None, description="Filter by type (upfront, trail, clawback)"
    ),
    month: Optional[str] = Query(None, description="Filter by month period YYYY-MM"),
    client_id: Optional[UUID] = Query(
        None, description="Filter by client profile UUID"
    ),
    ctx: AuthContext = Depends(require_staff),
):
    """
    Retrieve paginated commission records scoped to the authenticated advisor's accessible scope.
    Supports filtering by commission_type, month, and client_id.
    Includes aggregate totals by type (upfront, trail, clawback, net).
    """
    try:
        # Calculate totals by type across all advisor's records (or matching month filter)
        totals_cache_key = f"commissions_totals:{month or 'all'}"
        cached_totals = cache.get(totals_cache_key, ctx.user_id)
        if cached_totals is not None:
            totals = cached_totals
        else:
            totals_query = (
                supabase.table("commission_records")
                .select("commission_type, amount, period")
                .in_("advisor_id", ctx.accessible_advisor_ids)
            )
            if month:
                totals_query = totals_query.eq("period", month)
            totals_res = totals_query.execute()
            all_recs = totals_res.data or []

            upfront_total = sum(
                float(r.get("amount") or 0.0)
                for r in all_recs
                if r.get("commission_type") == "upfront"
            )
            trail_total = sum(
                float(r.get("amount") or 0.0)
                for r in all_recs
                if r.get("commission_type") == "trail"
            )
            clawback_total = sum(
                float(r.get("amount") or 0.0)
                for r in all_recs
                if r.get("commission_type") == "clawback"
            )
            net_total = round(upfront_total + trail_total - clawback_total, 2)

            totals = {
                "upfront": round(upfront_total, 2),
                "trail": round(trail_total, 2),
                "clawback": round(clawback_total, 2),
                "net": net_total,
            }
            cache.set(totals_cache_key, ctx.user_id, totals, cache.COMMISSIONS_TTL)

        # Build paginated query
        query = (
            supabase.table("commission_records")
            .select(
                "id, advisor_id, txn_id, commission_type, amount, period, created_at, updated_at",
                count="exact",
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
        )

        if commission_type:
            query = query.eq("commission_type", commission_type)
        if month:
            query = query.eq("period", month)

        if client_id:
            # Verify the client belongs to this caller's scope first
            try:
                cli_check = (
                    supabase.table("client_profiles")
                    .select("client_id")
                    .eq("client_id", str(client_id))
                    .in_("advisor_id", ctx.accessible_advisor_ids)
                    .limit(1)
                    .execute()
                )
            except Exception:
                cli_check = None
            if not cli_check or not cli_check.data:
                return {
                    "items": [],
                    "totals": totals,
                    "total": 0,
                    "page": page,
                    "limit": limit,
                }

            # Get transactions for this client to filter commissions
            tx_res = (
                supabase.table("transactions")
                .select("txn_id")
                .eq("client_id", str(client_id))
                .execute()
            )
            txn_ids = [r["txn_id"] for r in (tx_res.data or [])]
            if not txn_ids:
                return {
                    "items": [],
                    "totals": totals,
                    "total": 0,
                    "page": page,
                    "limit": limit,
                }
            query = query.in_("txn_id", txn_ids)

        offset = (page - 1) * limit
        res = (
            query.order("created_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )

        items = res.data or []
        total_count = res.count if res.count is not None else len(items)

        return {
            "items": items,
            "totals": totals,
            "total": total_count,
            "page": page,
            "limit": limit,
        }

    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch commissions: {str(exc)}",
        ) from exc


@router.get("/commission-rules")
def list_commission_rules(ctx: AuthContext = Depends(require_staff)):
    """
    List commission rules for the caller: advisor-specific overrides plus brokerage-wide defaults.
    """
    try:
        # Build an OR clause for all accessible advisor IDs plus null (defaults)
        advisor_filter = ",".join(
            f"advisor_id.eq.{aid}" for aid in ctx.accessible_advisor_ids
        )
        or_clause = f"{advisor_filter},advisor_id.is.null"
        res = (
            supabase.table("commission_rules")
            .select(
                "id, advisor_id, amc_code, upfront_pct, trail_pct_annual, clawback_window_days, is_active, created_at, updated_at"
            )
            .or_(or_clause)
            .order("amc_code")
            .execute()
        )
        return res.data or []
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch commission rules: {str(exc)}",
        ) from exc


@router.put("/commission-rules/{rule_id}")
def update_commission_rule(
    rule_id: UUID,
    payload: CommissionRuleUpdate,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Update a commission rule. Scoped to the caller's accessible advisor IDs.
    """
    # Verify rule exists
    try:
        existing = (
            supabase.table("commission_rules")
            .select("*")
            .eq("id", str(rule_id))
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database lookup error: {str(exc)}",
        ) from exc

    if not existing.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Commission rule not found",
        )

    rule = existing.data[0]
    # Check ownership: rule must belong to one of the accessible advisors or be a default rule
    if (
        rule.get("advisor_id")
        and str(rule["advisor_id"]) not in ctx.accessible_advisor_ids
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Commission rule not found for this advisor",
        )

    update_fields: Dict[str, Any] = {}
    if payload.upfront_pct is not None:
        update_fields["upfront_pct"] = payload.upfront_pct
    if payload.trail_pct_annual is not None:
        update_fields["trail_pct_annual"] = payload.trail_pct_annual
    if payload.clawback_window_days is not None:
        update_fields["clawback_window_days"] = payload.clawback_window_days
    if payload.is_active is not None:
        update_fields["is_active"] = payload.is_active

    if not update_fields:
        return rule

    try:
        # If updating a default rule (advisor_id is null), clone or update with caller's advisor_id
        if not rule.get("advisor_id"):
            update_fields["advisor_id"] = ctx.user_id
            update_fields["amc_code"] = rule["amc_code"]
            # Check if advisor already has an override rule for this AMC
            override = (
                supabase.table("commission_rules")
                .select("id")
                .eq("advisor_id", ctx.user_id)
                .eq("amc_code", rule["amc_code"])
                .limit(1)
                .execute()
            )
            if override.data:
                res = (
                    supabase.table("commission_rules")
                    .update(update_fields)
                    .eq("id", override.data[0]["id"])
                    .execute()
                )
            else:
                res = supabase.table("commission_rules").insert(update_fields).execute()
        else:
            res = (
                supabase.table("commission_rules")
                .update(update_fields)
                .eq("id", str(rule_id))
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .execute()
            )

        if not res.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to update commission rule",
            )
        cache.invalidate_all_for_advisor(ctx.user_id)
        return res.data[0]
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update commission rule: {str(exc)}",
        ) from exc
