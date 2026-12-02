"""Clients API router for investor profile lifecycle."""

import hashlib
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.db import supabase
from app import cache
from app.schemas import ClientCreate, ClientListResponse, ClientResponse, ClientUpdate
from app.security import AuthContext, require_staff

router = APIRouter(prefix="/clients", tags=["Clients"])


def _hash_pan(pan: str) -> str:
    """Computes SHA-256 hex digest of standardized uppercase PAN."""
    return hashlib.sha256(pan.strip().upper().encode("utf-8")).hexdigest()


def _assert_client_accessible(client_id: str, ctx: AuthContext) -> None:
    """
    Confirms the client exists AND belongs to one of the caller's accessible advisors.
    Raises 404 (not 403) to avoid leaking existence information.
    """
    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id")
            .eq("client_id", client_id)
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )


@router.get("", response_model=ClientListResponse)
def list_clients(
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    ctx: AuthContext = Depends(require_staff),
):
    """
    List client profiles belonging to all advisors accessible to the authenticated caller.
    Supports pagination with page and limit query parameters.
    """
    offset = (page - 1) * limit
    try:
        response = (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, full_name, email, mobile_number, risk_profile, kyc_status, created_at, updated_at",
                count="exact",
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .order("created_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to query client profiles",
        ) from exc

    items = response.data or []
    total = response.count if response.count is not None else len(items)

    return ClientListResponse(items=items, total=total, page=page, limit=limit)


@router.get("/{client_id}", response_model=ClientResponse)
def get_client(
    client_id: UUID,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Retrieve single client profile by ID.
    Enforces tenant isolation: client must belong to one of the caller's accessible advisors.
    """
    try:
        response = (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, full_name, email, mobile_number, risk_profile, kyc_status, created_at, updated_at"
            )
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve client profile",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    return response.data[0]


@router.post("", response_model=ClientResponse, status_code=status.HTTP_201_CREATED)
def create_client(
    payload: ClientCreate,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Create a new client profile under the authenticated advisor.
    The raw PAN is hashed using SHA-256 and never stored in plain text.
    """
    pan_hash = _hash_pan(payload.pan)

    insert_data = {
        "advisor_id": ctx.user_id,
        "pan_hash": pan_hash,
        "full_name": payload.full_name,
        "email": payload.email,
        "mobile_number": payload.mobile_number,
        "risk_profile": payload.risk_profile,
        "kyc_status": payload.kyc_status,
    }

    try:
        response = supabase.table("client_profiles").insert(insert_data).execute()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create client. Ensure PAN is unique and details are valid.",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to create client profile",
        )

    cache.invalidate_all_for_advisor(ctx.user_id)
    return response.data[0]


@router.patch("/{client_id}", response_model=ClientResponse)
def update_client(
    client_id: UUID,
    payload: ClientUpdate,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Update client profile fields.
    If PAN is updated, it is re-hashed using SHA-256 before saving.
    """
    # Verify client is within caller's scope
    _assert_client_accessible(str(client_id), ctx)

    update_data = {}
    if payload.full_name is not None:
        update_data["full_name"] = payload.full_name
    if payload.email is not None:
        update_data["email"] = payload.email
    if payload.mobile_number is not None:
        update_data["mobile_number"] = payload.mobile_number
    if payload.risk_profile is not None:
        update_data["risk_profile"] = payload.risk_profile
    if payload.kyc_status is not None:
        update_data["kyc_status"] = payload.kyc_status
    if payload.pan is not None:
        update_data["pan_hash"] = _hash_pan(payload.pan)

    if not update_data:
        return get_client(client_id=client_id, ctx=ctx)

    try:
        response = (
            supabase.table("client_profiles")
            .update(update_data)
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to update client profile",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to update client profile",
        )

    cache.invalidate_all_for_advisor(ctx.user_id)
    return response.data[0]


@router.get("/{client_id}/transactions")
def get_client_transactions(
    client_id: UUID,
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    ctx: AuthContext = Depends(require_staff),
):
    """
    Retrieve paginated transactions for a client profile.
    Strictly enforces that the client belongs to one of the caller's accessible advisors.
    """
    _assert_client_accessible(str(client_id), ctx)

    offset = (page - 1) * limit
    try:
        response = (
            supabase.table("transactions")
            .select(
                "txn_id, client_id, folio_number, isin, txn_type, units, amount, nav, txn_date, source_file, match_confidence, created_at, updated_at",
                count="exact",
            )
            .eq("client_id", str(client_id))
            .order("txn_date", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch client transactions: {str(exc)}",
        ) from exc

    items = response.data or []
    total = response.count if response.count is not None else len(items)

    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    }
