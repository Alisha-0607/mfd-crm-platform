"""Holdings API router for mutual fund positions and portfolio summaries."""

from datetime import datetime, timezone
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from starlette.concurrency import run_in_threadpool
from app.db import supabase
from app.schemas import HoldingCreate, HoldingResponse, PortfolioSummaryResponse
from app.security import AuthContext, require_staff

router = APIRouter(prefix="/clients", tags=["Holdings"])


async def _verify_client_accessible(client_id: UUID, ctx: AuthContext) -> None:
    """Confirms client exists and is managed by one of the caller's accessible advisors."""
    try:
        client_res = await run_in_threadpool(
            lambda: (
                supabase.table("client_profiles")
                .select("client_id")
                .eq("client_id", str(client_id))
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .limit(1)
                .execute()
            )
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client ownership",
        ) from exc

    if not client_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )


@router.get("/{client_id}/holdings", response_model=List[HoldingResponse])
async def list_client_holdings(
    client_id: UUID,
    ctx: AuthContext = Depends(require_staff),
):
    """List all mutual fund holdings for a specified client."""
    await _verify_client_accessible(client_id, ctx)

    try:
        response = await run_in_threadpool(
            lambda: (
                supabase.table("mutual_fund_holdings")
                .select(
                    "holding_id, client_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav, valuation_timestamp, created_at, updated_at"
                )
                .eq("client_id", str(client_id))
                .order("scheme_name", desc=False)
                .execute()
            )
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to query holdings",
        ) from exc

    return response.data or []


@router.post(
    "/{client_id}/holdings",
    response_model=HoldingResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_client_holding(
    client_id: UUID,
    payload: HoldingCreate,
    ctx: AuthContext = Depends(require_staff),
):
    """Add or record a mutual fund holding under the client."""
    await _verify_client_accessible(client_id, ctx)

    insert_data = {
        "client_id": str(client_id),
        "folio_number": payload.folio_number,
        "isin": payload.isin,
        "amc_code": payload.amc_code,
        "scheme_name": payload.scheme_name,
        "total_units": payload.total_units,
        "current_nav": payload.current_nav,
        "valuation_timestamp": (
            payload.valuation_timestamp.isoformat()
            if payload.valuation_timestamp
            else datetime.now(timezone.utc).isoformat()
        ),
    }

    try:
        response = await run_in_threadpool(
            lambda: supabase.table("mutual_fund_holdings").insert(insert_data).execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create holding record",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to store holding record",
        )

    return response.data[0]


@router.get("/{client_id}/portfolio-summary", response_model=PortfolioSummaryResponse)
async def get_client_portfolio_summary(
    client_id: UUID,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Computes total client portfolio valuation: sum of (total_units * current_nav)
    across all holdings associated with the client profile.
    """
    await _verify_client_accessible(client_id, ctx)

    try:
        response = await run_in_threadpool(
            lambda: (
                supabase.table("mutual_fund_holdings")
                .select(
                    "holding_id, client_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav, valuation_timestamp, created_at, updated_at"
                )
                .eq("client_id", str(client_id))
                .execute()
            )
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to calculate portfolio valuation",
        ) from exc

    holdings = response.data or []
    total_val = sum(
        float(item.get("total_units", 0)) * float(item.get("current_nav", 0))
        for item in holdings
    )

    return PortfolioSummaryResponse(
        client_id=client_id,
        total_portfolio_value=round(total_val, 2),
        holdings_count=len(holdings),
        holdings=holdings,
    )
