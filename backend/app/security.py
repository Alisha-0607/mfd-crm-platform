"""API Key authentication and authorization security dependency."""

from datetime import datetime, timezone
import hashlib
from typing import Optional
from fastapi import HTTPException, Security, status
from fastapi.security import APIKeyHeader
from app.db import supabase

# Header scheme for Swagger UI and request parsing
api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)


def hash_api_key(raw_key: str) -> str:
    """Computes SHA-256 hex digest for an API key."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


async def verify_api_key(api_key: Optional[str] = Security(api_key_header)) -> str:
    """
    Verifies the incoming X-API-Key against active keys in the database.
    Updates last_used_at timestamp on successful verification.
    Returns the authenticated advisor_id.
    """
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-API-Key header",
        )

    key_hash = hash_api_key(api_key)

    try:
        response = (
            supabase.table("api_keys")
            .select("id, advisor_id, is_active")
            .eq("key_hash", key_hash)
            .eq("is_active", True)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Database error during key verification",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or inactive API key",
        )

    key_record = response.data[0]
    advisor_id = str(key_record["advisor_id"])

    # Update last_used_at timestamp asynchronously/safely without blocking failure
    try:
        supabase.table("api_keys").update(
            {"last_used_at": datetime.now(timezone.utc).isoformat()}
        ).eq("id", key_record["id"]).execute()
    except Exception:
        # Avoid failing the request if timestamp update fails
        pass

    return advisor_id
