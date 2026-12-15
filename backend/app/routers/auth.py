"""Authentication and firm-registration router."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

from app.db import supabase
from app.security import (
    _PLATFORM_ROLES,
    AuthContext,
    clear_token_cache,
    require_jwt_auth,
)

router = APIRouter(prefix="/auth", tags=["Auth"])


class RegisterFirmRequest(BaseModel):
    firm_name: str = Field(..., min_length=1, max_length=255)
    full_name: Optional[str] = Field(None, max_length=255)

    @field_validator("firm_name")
    @classmethod
    def _strip_firm_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Firm name is required.")
        return cleaned


class RegisterFirmResponse(BaseModel):
    firm_id: str
    firm_name: str
    role: str = "firm_admin"


@router.post(
    "/register-firm",
    response_model=RegisterFirmResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_firm(
    payload: RegisterFirmRequest,
    ctx: AuthContext = Depends(require_jwt_auth),
) -> RegisterFirmResponse:
    """Create a new firm for the authenticated caller and promote them to firm_admin.

    Only ever creates a NEW firm for the caller; never joins an existing firm.
    Clients and platform admins are rejected with 403.
    """
    if ctx.role == "client" or ctx.role in _PLATFORM_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account cannot register a firm.",
        )

    if ctx.firm_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account already belongs to a firm.",
        )

    if ctx.role != "solo":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a new solo account can register a firm.",
        )

    try:
        firm_res = (
            supabase.table("firms")
            .insert({"name": payload.firm_name, "is_active": True})
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create firm.",
        ) from exc

    if not firm_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Firm creation returned no data.",
        )

    firm_row = firm_res.data[0]
    firm_id = str(firm_row["id"])
    firm_name = str(firm_row.get("name") or payload.firm_name)

    advisor_updates: Dict[str, Any] = {
        "firm_id": firm_id,
        "role": "firm_admin",
    }
    if payload.full_name and payload.full_name.strip():
        advisor_updates["full_name"] = payload.full_name.strip()

    try:
        adv_res = (
            supabase.table("advisors")
            .update(advisor_updates)
            .eq("id", ctx.user_id)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to assign firm admin role.",
        ) from exc

    if not adv_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Advisor profile not found.",
        )

    clear_token_cache()

    return RegisterFirmResponse(
        firm_id=firm_id,
        firm_name=firm_name,
        role="firm_admin",
    )
