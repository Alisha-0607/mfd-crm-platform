"""Review queue management endpoints for human-in-the-loop transaction resolution."""

from datetime import datetime, timezone
from typing import Any, Dict, List
from uuid import UUID
import uuid

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import supabase
from app import cache
from app.schemas import ResolveReviewRequest, ReviewQueueItemResponse
from app.security import AuthContext, require_staff
from agents.auditor.commissions import calculate_commissions_for_txns

router = APIRouter(prefix="/review-queue", tags=["Review Queue"])


@router.get("", response_model=List[ReviewQueueItemResponse])
def list_pending_review_queue(
    ctx: AuthContext = Depends(require_staff),
):
    """List pending review queue items requiring human intervention for the caller's advisor scope."""
    try:
        response = (
            supabase.table("review_queue")
            .select(
                "id, source_table, source_id, reason, confidence, status, advisor_id, suggested_client_id, payload, created_at, updated_at"
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .eq("status", "pending")
            .order("created_at", desc=True)
            .execute()
        )
        return response.data or []
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch review queue: {str(exc)}",
        ) from exc


@router.post("/{item_id}/resolve")
def resolve_review_item(
    item_id: UUID,
    payload_req: ResolveReviewRequest,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Resolves a review queue item by approving (applying transaction) or rejecting it.
    Approving creates a transaction, updates mutual fund holdings, and records commissions.
    """
    # 1. Fetch item – scoped to caller's accessible advisors
    try:
        res = (
            supabase.table("review_queue")
            .select("id, status, advisor_id, suggested_client_id, payload")
            .eq("id", str(item_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(exc)}",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review queue item not found for this advisor",
        )

    item = res.data[0]
    item_advisor_id = str(item.get("advisor_id", ctx.user_id))

    # Handle Rejection
    if payload_req.action == "reject":
        supabase.table("review_queue").update({"status": "rejected"}).eq(
            "id", str(item_id)
        ).execute()
        cache.invalidate_all_for_advisor(ctx.user_id)
        return {"status": "rejected", "item_id": str(item_id)}

    # Handle Approval
    payload = item.get("payload") or {}
    target_client_id = (
        str(payload_req.client_id)
        if payload_req.client_id
        else (item.get("suggested_client_id") or payload.get("matched_client_id"))
    )

    if not target_client_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot approve transaction without specifying a target client_id",
        )

    # Verify target client belongs to caller's accessible advisors
    client_res = (
        supabase.table("client_profiles")
        .select("client_id")
        .eq("client_id", target_client_id)
        .in_("advisor_id", ctx.accessible_advisor_ids)
        .execute()
    )
    if not client_res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Target client does not belong to this advisor",
        )

    # 1. Insert transaction
    txn_record = {
        "client_id": target_client_id,
        "folio_number": payload.get("folio_number", ""),
        "isin": payload.get("isin", ""),
        "txn_type": payload.get("txn_type", "PURCHASE"),
        "units": payload.get("units", 0.0),
        "amount": payload.get("amount", 0.0),
        "nav": payload.get("nav", 0.0),
        "txn_date": payload.get("txn_date", datetime.now(timezone.utc).isoformat()),
        "source_file": "manual_review_resolution",
        "raw_record": payload.get("raw_record", {}),
        "match_confidence": 100.0,
    }

    try:
        txn_res = supabase.table("transactions").insert(txn_record).execute()
        txn_id = txn_res.data[0]["txn_id"] if txn_res.data else str(uuid.uuid4())
    except Exception:
        txn_id = str(uuid.uuid4())

    # 2. Update holdings
    folio = payload.get("folio_number", "")
    isin = payload.get("isin", "")
    txn_type = payload.get("txn_type", "PURCHASE")
    units = float(payload.get("units", 0.0))
    nav = float(payload.get("nav", 0.0))

    try:
        h_res = (
            supabase.table("mutual_fund_holdings")
            .select("holding_id, total_units, current_nav")
            .eq("client_id", target_client_id)
            .eq("folio_number", folio)
            .eq("isin", isin)
            .execute()
        )
        existing_holding = h_res.data[0] if h_res.data else None

        if existing_holding:
            curr_units = float(existing_holding.get("total_units", 0.0))
            if txn_type in ("PURCHASE", "SIP", "SWITCH_IN"):
                new_units = curr_units + units
            elif txn_type in ("REDEMPTION", "SWITCH_OUT"):
                new_units = max(0.0, curr_units - units)
            else:
                new_units = curr_units

            supabase.table("mutual_fund_holdings").update(
                {
                    "total_units": new_units,
                    "current_nav": (
                        nav if nav > 0 else existing_holding.get("current_nav", 0.0)
                    ),
                    "valuation_timestamp": datetime.now(timezone.utc).isoformat(),
                }
            ).eq("holding_id", existing_holding["holding_id"]).execute()
        else:
            if txn_type in ("PURCHASE", "SIP", "SWITCH_IN"):
                supabase.table("mutual_fund_holdings").insert(
                    {
                        "client_id": target_client_id,
                        "folio_number": folio,
                        "isin": isin,
                        "amc_code": payload.get("amc_code", "OTHER_MF"),
                        "scheme_name": payload.get("scheme_name", "Mutual Fund Scheme"),
                        "total_units": units,
                        "current_nav": nav,
                        "valuation_timestamp": datetime.now(timezone.utc).isoformat(),
                    }
                ).execute()
    except Exception:
        pass

    # 3. Calculate commissions
    rules_by_amc: Dict[str, Dict[str, Any]] = {}
    try:
        # Use the item's original advisor_id for commission rules lookup
        rules_res = (
            supabase.table("commission_rules")
            .select(
                "amc_code, upfront_pct, trail_pct_annual, clawback_window_days, advisor_id, is_active"
            )
            .eq("is_active", True)
            .or_(f"advisor_id.eq.{item_advisor_id},advisor_id.is.null")
            .execute()
        )
        for r in rules_res.data or []:
            if r["amc_code"] not in rules_by_amc or r.get("advisor_id"):
                rules_by_amc[r["amc_code"]] = r
    except Exception:
        pass

    applied_record = dict(payload)
    applied_record["txn_id"] = txn_id
    applied_record["client_id"] = target_client_id

    comm_records, _, _ = calculate_commissions_for_txns(
        advisor_id=item_advisor_id,
        applied_txns=[applied_record],
        rules_by_amc=rules_by_amc,
        holdings_snapshot={},
        past_purchases=[],
    )
    if comm_records:
        try:
            supabase.table("commission_records").insert(comm_records).execute()
        except Exception:
            pass

    # 4. Mark review item as approved
    supabase.table("review_queue").update({"status": "approved"}).eq(
        "id", str(item_id)
    ).execute()

    cache.invalidate_all_for_advisor(ctx.user_id)

    return {
        "status": "approved",
        "item_id": str(item_id),
        "client_id": target_client_id,
        "txn_id": str(txn_id),
    }
