"""API Key and Supabase JWT dual authentication and authorization security dependency."""

from datetime import datetime, timezone
import hashlib
import time
from typing import Dict, Optional, Tuple
from fastapi import BackgroundTasks, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from app import cache
from app.db import supabase

# Header schemes
api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
bearer_scheme = HTTPBearer(auto_error=False)

# In-memory cache for verified JWT tokens: sha256(token) -> (expiry_epoch_seconds, advisor_id)
_token_cache: Dict[str, Tuple[float, str]] = {}

# In-memory cache for API keys: key_hash -> (expiry_epoch_seconds, advisor_id)
_api_key_cache: Dict[str, Tuple[float, str]] = {}

# Tracks last time last_used_at was written for each api key hash
_last_used_update: Dict[str, float] = {}

_API_KEY_CACHE_TTL = 300.0  # 5 minutes
_LAST_USED_THROTTLE = 600.0  # 10 minutes


def hash_api_key(raw_key: str) -> str:
    """Computes SHA-256 hex digest for an API key or token."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def clear_token_cache() -> None:
    """Clears the JWT verification token cache (useful for tests)."""
    _token_cache.clear()


def clear_api_key_cache() -> None:
    """Clears the API key in-memory cache and Redis cache (useful for tests)."""
    _api_key_cache.clear()
    _last_used_update.clear()
    try:
        client = cache.get_redis_client()
        if client and hasattr(client, "keys"):
            keys = client.keys("api_key:*")
            if keys:
                client.delete(*keys)
    except Exception:
        pass


def _bg_update_last_used(key_id_or_hash: str, is_id: bool = False) -> None:
    """Updates last_used_at in the database safely."""
    try:
        query = supabase.table("api_keys").update(
            {"last_used_at": datetime.now(timezone.utc).isoformat()}
        )
        if is_id:
            query.eq("id", key_id_or_hash).execute()
        else:
            query.eq("key_hash", key_id_or_hash).execute()
    except Exception:
        pass


def _schedule_last_used_update(
    key_id_or_hash: str,
    is_id: bool = False,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    """Dispatches last_used_at update in a background task."""
    if background_tasks is not None:
        background_tasks.add_task(_bg_update_last_used, key_id_or_hash, is_id)
    else:
        _bg_update_last_used(key_id_or_hash, is_id)


def verify_jwt_token(token: str) -> str:
    """
    Verifies a Supabase JWT access token using supabase.auth.get_user(token).
    Cached for 60 seconds by SHA-256 of the token.
    Tokens are NEVER logged.
    Auto-creates a missing advisors row with role 'solo' using the service client.
    An advisor can NEVER choose their own advisor_id or role from a request.
    Returns the authenticated advisor_id.
    """
    token_hash = hash_api_key(token)
    now = time.time()

    # Check cache
    if token_hash in _token_cache:
        expiry, cached_advisor_id = _token_cache[token_hash]
        if now < expiry:
            return cached_advisor_id

    # Verify with Supabase Auth
    try:
        user_response = supabase.auth.get_user(token)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
        ) from exc

    user = getattr(user_response, "user", None)
    if not user or not getattr(user, "id", None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
        )

    advisor_id = str(user.id)
    email = getattr(user, "email", None) or f"{advisor_id}@auth.local"
    user_metadata = getattr(user, "user_metadata", None) or {}
    full_name = (
        user_metadata.get("full_name")
        or user_metadata.get("name")
        or (email.split("@")[0] if "@" in email else "Advisor")
    )

    # Check and auto-create missing advisor row (strictly role 'solo')
    try:
        adv_res = (
            supabase.table("advisors")
            .select("id, role")
            .eq("id", advisor_id)
            .limit(1)
            .execute()
        )
        if not adv_res.data:
            supabase.table("advisors").insert(
                {
                    "id": advisor_id,
                    "full_name": full_name,
                    "email": email,
                    "role": "solo",
                }
            ).execute()
    except Exception:
        # Avoid failing if duplicate insert occurs concurrently
        pass

    # Cache for 60 seconds
    _token_cache[token_hash] = (now + 60.0, advisor_id)
    return advisor_id


def verify_api_key(
    request: Request,
    background_tasks: BackgroundTasks,
    api_key: Optional[str] = Security(api_key_header),
    bearer_creds: Optional[HTTPAuthorizationCredentials] = Security(bearer_scheme),
) -> str:
    """
    Dual auth dependency:
    Accepts EITHER X-API-Key header OR Authorization: Bearer <Supabase access token>.
    Returns verified advisor_id.
    Caches key_hash lookup for 5 minutes (in Redis if available, with in-memory fallback).
    Updates last_used_at at most once per 10 minutes per key in a background task.
    If Redis is unavailable, skips the cache and never raises.
    """
    # 1. Check API Key
    if api_key:
        key_hash = hash_api_key(api_key)
        now = time.time()

        # Check Redis cache first (TTL 5 minutes = 300s)
        cached_advisor_id = cache.redis_get(f"api_key:{key_hash}")

        # Fallback to in-memory cache if Redis missed or unavailable
        if not cached_advisor_id and key_hash in _api_key_cache:
            expiry, mem_advisor_id = _api_key_cache[key_hash]
            if now < expiry:
                cached_advisor_id = mem_advisor_id

        if cached_advisor_id:
            # Update last_used_at at most once per 10 minutes in a background task
            last_update = _last_used_update.get(key_hash, 0.0)
            if now - last_update > _LAST_USED_THROTTLE:
                _schedule_last_used_update(
                    key_hash, is_id=False, background_tasks=background_tasks
                )
                _last_used_update[key_hash] = now
            request.state.auth_type = "api_key"
            return cached_advisor_id

        # Cache miss - hit DB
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

        # Cache result for 5 minutes (300s)
        cache.redis_set(f"api_key:{key_hash}", advisor_id, ttl=int(_API_KEY_CACHE_TTL))
        _api_key_cache[key_hash] = (now + _API_KEY_CACHE_TTL, advisor_id)

        # Update last_used_at timestamp in background task (throttled to once per 10 min)
        last_update = _last_used_update.get(key_hash, 0.0)
        if now - last_update > _LAST_USED_THROTTLE:
            _schedule_last_used_update(
                str(key_record["id"]), is_id=True, background_tasks=background_tasks
            )
            _last_used_update[key_hash] = now

        request.state.auth_type = "api_key"
        return advisor_id

    # 2. Check Bearer Token
    token = None
    if bearer_creds and bearer_creds.credentials:
        token = bearer_creds.credentials
    else:
        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.strip().lower().startswith("bearer "):
            token = auth_header.strip().split(" ", 1)[1].strip()

    if token:
        advisor_id = verify_jwt_token(token)
        request.state.auth_type = "jwt"
        return advisor_id

    # Neither provided
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing X-API-Key header",
    )


def require_jwt_auth(
    request: Request,
    bearer_creds: Optional[HTTPAuthorizationCredentials] = Security(bearer_scheme),
) -> str:
    """
    Strict JWT authentication dependency for API key management.
    Explicitly refuses API-key callers with HTTP 403 Forbidden.
    """
    if request.headers.get("x-api-key"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="API key callers are not authorized to manage API keys; use JWT authentication.",
        )

    token = None
    if bearer_creds and bearer_creds.credentials:
        token = bearer_creds.credentials
    else:
        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.strip().lower().startswith("bearer "):
            token = auth_header.strip().split(" ", 1)[1].strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="JWT Bearer token required",
        )

    advisor_id = verify_jwt_token(token)
    request.state.auth_type = "jwt"
    return advisor_id
