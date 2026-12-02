"""Opportunities router for advisor sales and advisory lead workflow management."""

from datetime import datetime, timezone
import logging
from typing import Dict, List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import supabase
from app.schemas import OpportunityResponse, OpportunityStatusUpdate
from app.security import AuthContext, require_staff

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/opportunities", tags=["Opportunities"])


@router.get("", response_model=List[OpportunityResponse])
async def list_opportunities(
    status: Optional[Literal["new", "dismissed", "done"]] = Query(
        None, description="Filter by status"
    ),
    client_id: Optional[UUID] = Query(
        None, description="Filter by client profile UUID"
    ),
    ctx: AuthContext = Depends(require_staff),
):
    """List opportunities surfaced for the authenticated advisor with optional filtering."""
    try:
        query = (
            supabase.table("opportunities")
            .select(
                "id, advisor_id, client_id, opportunity_type, reason, suggested_message, status, created_at, updated_at"
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
        )
        if status:
            query = query.eq("status", status)
        if client_id:
            # Confirm the requested client is within caller's scope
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
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Client not found for this advisor",
                )
            query = query.eq("client_id", str(client_id))

        query = query.order("created_at", desc=True)
        res = query.execute()
        rows = res.data or []
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Failed to list opportunities: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to query opportunities: {str(exc)}",
        ) from exc

    if not rows:
        return []

    # Enrich with client name
    client_ids = list({str(r["client_id"]) for r in rows if r.get("client_id")})
    client_names: Dict[str, str] = {}
    if client_ids:
        try:
            c_res = (
                supabase.table("client_profiles")
                .select("client_id, full_name")
                .in_("client_id", client_ids)
                .execute()
            )
            for c in c_res.data or []:
                client_names[str(c["client_id"])] = c.get("full_name", "")
        except Exception as exc:
            logger.warning("Could not enrich client names for opportunities: %s", exc)

    results: List[OpportunityResponse] = []
    for r in rows:
        c_id_str = str(r["client_id"])
        results.append(
            OpportunityResponse(
                id=UUID(r["id"]),
                advisor_id=UUID(r["advisor_id"]),
                client_id=UUID(r["client_id"]),
                client_name=client_names.get(c_id_str),
                opportunity_type=r["opportunity_type"],
                reason=r["reason"],
                suggested_message=r["suggested_message"],
                status=r["status"],
                created_at=r["created_at"],
                updated_at=r.get("updated_at"),
            )
        )

    return results


@router.patch("/{opportunity_id}", response_model=OpportunityResponse)
async def update_opportunity_status(
    opportunity_id: UUID,
    payload: OpportunityStatusUpdate,
    ctx: AuthContext = Depends(require_staff),
):
    """Update workflow status of an opportunity ('new', 'dismissed', 'done')."""
    opp_id_str = str(opportunity_id)

    # 1. Verify existence and ownership
    try:
        check = (
            supabase.table("opportunities")
            .select(
                "id, advisor_id, client_id, opportunity_type, reason, suggested_message, created_at"
            )
            .eq("id", opp_id_str)
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database error verifying opportunity",
        ) from exc

    if not check.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Opportunity not found for the authenticated advisor",
        )

    # 2. Update status and updated_at
    try:
        update_data = {
            "status": payload.status,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        res = (
            supabase.table("opportunities")
            .update(update_data)
            .eq("id", opp_id_str)
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update opportunity status: {str(exc)}",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to apply opportunity update",
        )

    updated_row = res.data[0]
    return OpportunityResponse(
        id=UUID(updated_row["id"]),
        advisor_id=UUID(updated_row["advisor_id"]),
        client_id=UUID(updated_row["client_id"]),
        opportunity_type=updated_row["opportunity_type"],
        reason=updated_row["reason"],
        suggested_message=updated_row["suggested_message"],
        status=updated_row["status"],
        created_at=updated_row["created_at"],
        updated_at=updated_row.get("updated_at"),
    )
