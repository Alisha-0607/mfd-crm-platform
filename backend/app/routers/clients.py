"""Clients API router for investor profile lifecycle."""

import hashlib
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.db import supabase
from app import cache
from app.schemas import ClientCreate, ClientListResponse, ClientResponse, ClientUpdate
from app.security import verify_api_key

router = APIRouter(prefix="/clients", tags=["Clients"])


def _hash_pan(pan: str) -> str:
    """Computes SHA-256 hex digest of standardized uppercase PAN."""
    return hashlib.sha256(pan.strip().upper().encode("utf-8")).hexdigest()


@router.get("", response_model=ClientListResponse)
def list_clients(
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    advisor_id: str = Depends(verify_api_key),
):
    """
    List client profiles belonging exclusively to the authenticated advisor.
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
            .eq("advisor_id", advisor_id)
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
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieve single client profile by ID.
    Enforces tenant isolation by matching advisor_id.
    """
    try:
        response = (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, full_name, email, mobile_number, risk_profile, kyc_status, created_at, updated_at"
            )
            .eq("client_id", str(client_id))
            .eq("advisor_id", advisor_id)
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
    advisor_id: str = Depends(verify_api_key),
):
    """
    Create a new client profile under the authenticated advisor.
    The raw PAN is hashed using SHA-256 and never stored in plain text.
    """
    pan_hash = _hash_pan(payload.pan)

    insert_data = {
        "advisor_id": advisor_id,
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

    cache.invalidate_all_for_advisor(advisor_id)
    return response.data[0]


@router.patch("/{client_id}", response_model=ClientResponse)
def update_client(
    client_id: UUID,
    payload: ClientUpdate,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Update client profile fields.
    If PAN is updated, it is re-hashed using SHA-256 before saving.
    """
    # Verify client ownership
    try:
        existing = (
            supabase.table("client_profiles")
            .select("client_id")
            .eq("client_id", str(client_id))
            .eq("advisor_id", advisor_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to look up client profile",
        ) from exc

    if not existing.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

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
        # No fields provided for update, return existing
        return get_client(client_id=client_id, advisor_id=advisor_id)

    try:
        response = (
            supabase.table("client_profiles")
            .update(update_data)
            .eq("client_id", str(client_id))
            .eq("advisor_id", advisor_id)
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

    cache.invalidate_all_for_advisor(advisor_id)
    return response.data[0]


@router.get("/{client_id}/transactions")
def get_client_transactions(
    client_id: UUID,
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    advisor_id: str = Depends(verify_api_key),
):
    """
    Retrieve paginated transactions for a client profile.
    Strictly enforces advisor ownership (returns 404 if client does not belong to advisor).
    """
    # Verify client ownership
    get_client(client_id=client_id, advisor_id=advisor_id)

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
