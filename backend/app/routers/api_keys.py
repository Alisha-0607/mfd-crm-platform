"""API Key management router (JWT authenticated only)."""

import secrets
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.db import supabase
from app.security import AuthContext, hash_api_key, require_jwt_auth

router = APIRouter(prefix="/api-keys", tags=["API Keys"])


class ApiKeyCreate(BaseModel):
    name: str = Field(
        ..., min_length=1, max_length=100, description="Friendly label for the API key"
    )


class ApiKeyResponse(BaseModel):
    id: str
    name: str
    is_active: bool
    created_at: str
    last_used_at: str | None = None


class ApiKeyCreatedResponse(ApiKeyResponse):
    key: str  # Plaintext key shown strictly ONCE


@router.get("", response_model=List[ApiKeyResponse])
async def list_api_keys(ctx: AuthContext = Depends(require_jwt_auth)):
    """
    List all active and inactive API keys for the caller.
    Never returns any secret hash.
    Refuses API key callers (JWT only).
    """
    try:
        response = (
            supabase.table("api_keys")
            .select("id, name, is_active, created_at, last_used_at")
            .eq("advisor_id", ctx.user_id)
            .order("created_at", desc=True)
            .execute()
        )
        return response.data or []
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch API keys: {str(exc)}",
        ) from exc


@router.post(
    "", response_model=ApiKeyCreatedResponse, status_code=status.HTTP_201_CREATED
)
async def create_api_key(
    payload: ApiKeyCreate,
    ctx: AuthContext = Depends(require_jwt_auth),
):
    """
    Creates a new API key for the authenticated advisor.
    Generates a secure random plain key, computes its SHA-256 digest,
    stores ONLY the SHA-256 in the database, and returns the plain key ONCE.
    """
    plain_key = f"mfd_{secrets.token_urlsafe(32)}"
    key_hash = hash_api_key(plain_key)

    try:
        response = (
            supabase.table("api_keys")
            .insert(
                {
                    "name": payload.name.strip(),
                    "key_hash": key_hash,
                    "advisor_id": ctx.user_id,
                    "is_active": True,
                }
            )
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create API key: {str(exc)}",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to record new API key",
        )

    record = response.data[0]
    return {
        "id": str(record["id"]),
        "name": record["name"],
        "key": plain_key,
        "is_active": record["is_active"],
        "created_at": record["created_at"],
        "last_used_at": record.get("last_used_at"),
    }


@router.delete("/{key_id}")
async def deactivate_api_key(
    key_id: UUID,
    ctx: AuthContext = Depends(require_jwt_auth),
):
    """
    Deactivates an API key belonging to the authenticated advisor.
    """
    try:
        response = (
            supabase.table("api_keys")
            .update({"is_active": False})
            .eq("id", str(key_id))
            .eq("advisor_id", ctx.user_id)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to deactivate API key: {str(exc)}",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found or already deactivated",
        )

    return {"success": True, "message": "API key deactivated successfully"}
