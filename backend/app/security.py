"""API Key and Supabase JWT dual authentication and authorization security dependency."""

from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import threading
import time
from typing import Dict, List, Optional, Tuple

from fastapi import BackgroundTasks, HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool
from app import cache
from app.db import supabase

# Header schemes
api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
bearer_scheme = HTTPBearer(auto_error=False)

# ---------------------------------------------------------------------------
# AuthContext - the single resolved identity attached to every request
# ---------------------------------------------------------------------------


@dataclass
class AuthContext:
    """Resolved caller identity produced by verify_api_key / require_jwt_auth."""

    user_id: str  # auth.users UUID (Supabase)
    # 'solo' | 'rm' | 'branch_head' | 'firm_admin' | 'ops' | 'compliance'
    # | 'platform_admin' (or legacy 'admin') | 'client'
    role: str
    firm_id: Optional[str]
    # All advisor IDs whose data this caller may read/write.
    # Platform admins get an empty list: they never see client data.
    accessible_advisor_ids: List[str]
    client_id: Optional[str] = None  # set only when role == 'client'


# ---------------------------------------------------------------------------
# Role rules
# ---------------------------------------------------------------------------

_STAFF_ROLES = {"solo", "rm", "branch_head", "firm_admin", "ops", "compliance"}
# Roles that can see every advisor in their firm.
_FIRM_WIDE_ROLES = {"firm_admin", "ops", "compliance"}
# "admin" is the older name for the platform administrator role.
_PLATFORM_ROLES = {"platform_admin", "admin"}

# Areas a non-staff login may use. Everything else is refused for them.
_CLIENT_PATHS = ("/v1/portal", "/v1/chat", "/v1/me", "/me")
_PLATFORM_PATHS = ("/v1/platform", "/v1/me", "/me")

# ---------------------------------------------------------------------------
# In-memory caches
# ---------------------------------------------------------------------------

# SHA-256(token) -> (expiry_epoch, AuthContext)
_token_cache: Dict[str, Tuple[float, AuthContext]] = {}
_token_locks_guard = threading.Lock()
_token_locks: Dict[str, threading.Lock] = {}

# key_hash -> (expiry_epoch, AuthContext)
_api_key_cache: Dict[str, Tuple[float, AuthContext]] = {}

# Tracks last time last_used_at was written for each api key hash
_last_used_update: Dict[str, float] = {}

_API_KEY_CACHE_TTL = 300.0  # 5 minutes
_LAST_USED_THROTTLE = 600.0  # 10 minutes


def hash_api_key(raw_key: str) -> str:
    """Computes SHA-256 hex digest for an API key or token."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def _get_token_lock(token_hash: str) -> threading.Lock:
    with _token_locks_guard:
        lock = _token_locks.get(token_hash)
        if lock is None:
            lock = threading.Lock()
            _token_locks[token_hash] = lock
        return lock


def clear_token_cache() -> None:
    """Clears the JWT verification token cache (useful for tests)."""
    _token_cache.clear()
    with _token_locks_guard:
        _token_locks.clear()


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


# ---------------------------------------------------------------------------
# Internal: resolve AuthContext from a Supabase auth user_id
# ---------------------------------------------------------------------------


def _accessible_advisor_ids(
    advisor_id: str, role: str, firm_id: Optional[str]
) -> List[str]:
    """Works out which advisor ids this staff member may see."""
    if role in _PLATFORM_ROLES:
        return []

    accessible: List[str] = [advisor_id]
    if not firm_id or role == "solo":
        return accessible

    try:
        res = (
            supabase.table("advisors")
            .select("id, parent_advisor_id")
            .eq("firm_id", firm_id)
            .execute()
        )
        rows = res.data
    except Exception:
        return accessible  # degrade gracefully: at least own id

    if not isinstance(rows, list):
        return accessible

    rows = [r for r in rows if isinstance(r, dict) and r.get("id")]

    if role in _FIRM_WIDE_ROLES:
        for row in rows:
            peer_id = str(row["id"])
            if peer_id not in accessible:
                accessible.append(peer_id)
        return accessible

    # branch_head / rm: self plus everyone below them in the hierarchy.
    children: Dict[str, List[str]] = {}
    for row in rows:
        parent = row.get("parent_advisor_id")
        if parent:
            children.setdefault(str(parent), []).append(str(row["id"]))

    queue = [advisor_id]
    while queue:
        current = queue.pop()
        for child in children.get(current, []):
            if child not in accessible:
                accessible.append(child)
                queue.append(child)
    return accessible


def _resolve_auth_context(auth_user_id: str) -> AuthContext:
    """
    Builds AuthContext for a verified Supabase auth.users UUID.

    Resolution order:
    1. Look up advisors by id.  If found, resolve the full advisor scope.
    2. Otherwise look up client_profiles by auth_user_id.  If found, role='client'.
    3. Neither -> raise 403.
    """
    # --- Advisor lookup ---
    try:
        adv_res = (
            supabase.table("advisors")
            .select("id, role, firm_id")
            .eq("id", auth_user_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database error resolving advisor identity",
        ) from exc

    if adv_res.data:
        advisor = adv_res.data[0]
        advisor_id = str(advisor["id"])
        role = advisor.get("role") or "solo"
        firm_id = advisor.get("firm_id")

        return AuthContext(
            user_id=advisor_id,
            role=role,
            firm_id=firm_id,
            accessible_advisor_ids=_accessible_advisor_ids(advisor_id, role, firm_id),
        )

    # --- Client lookup ---
    try:
        cli_res = (
            supabase.table("client_profiles")
            .select("client_id, advisor_id")
            .eq("auth_user_id", auth_user_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database error resolving client identity",
        ) from exc

    if cli_res.data:
        client_row = cli_res.data[0]
        return AuthContext(
            user_id=auth_user_id,
            role="client",
            firm_id=None,
            accessible_advisor_ids=[str(client_row["advisor_id"])],
            client_id=str(client_row["client_id"]),
        )

    # Unknown user
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="User identity not found. Please contact your administrator.",
    )


def _enforce_role_scope(request: Request, ctx: AuthContext) -> None:
    """Keeps client and platform-admin logins inside their own areas.

    Staff routes only check that the caller is authenticated, so without this
    a client login could call staff endpoints such as /v1/clients.
    """
    if ctx.role == "client":
        allowed = _CLIENT_PATHS
    elif ctx.role in _PLATFORM_ROLES:
        allowed = _PLATFORM_PATHS
    else:
        return

    path = request.url.path
    if not any(path == p or path.startswith(p + "/") for p in allowed):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account cannot access this area.",
        )


# ---------------------------------------------------------------------------
# JWT verification
# ---------------------------------------------------------------------------


def verify_jwt_token(token: str) -> AuthContext:
    """
    Verifies a Supabase JWT access token and resolves the full AuthContext.
    Cached by SHA-256(token) for 60 seconds with per-token singleflight locking.
    Tokens are NEVER logged.
    """
    token_hash = hash_api_key(token)
    now = time.time()

    # Fast-path cache hit
    cached = _token_cache.get(token_hash)
    if cached and now < cached[0]:
        return cached[1]

    # Singleflight per token hash so concurrent requests don't stampede Supabase Auth
    lock = _get_token_lock(token_hash)
    with lock:
        now = time.time()
        cached = _token_cache.get(token_hash)
        if cached and now < cached[0]:
            return cached[1]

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

        auth_user_id = str(user.id)
        ctx = _resolve_auth_context(auth_user_id)

        # Cache for 60 seconds
        _token_cache[token_hash] = (time.time() + 60.0, ctx)
        return ctx


# ---------------------------------------------------------------------------
# API key verification
# ---------------------------------------------------------------------------


def _verify_credentials(
    request: Request,
    background_tasks: BackgroundTasks,
    api_key: Optional[str],
    bearer_creds: Optional[HTTPAuthorizationCredentials],
) -> AuthContext:
    """Checks X-API-Key or Bearer token and returns the resolved AuthContext."""
    # 1. Check API Key
    if api_key:
        key_hash = hash_api_key(api_key)
        now = time.time()

        # Check Redis cache
        cached_advisor_id = cache.redis_get(f"api_key:{key_hash}")

        # Fallback to in-memory cache
        if not cached_advisor_id and key_hash in _api_key_cache:
            expiry, mem_ctx = _api_key_cache[key_hash]
            if now < expiry:
                last_update = _last_used_update.get(key_hash, 0.0)
                if now - last_update > _LAST_USED_THROTTLE:
                    _schedule_last_used_update(
                        key_hash, is_id=False, background_tasks=background_tasks
                    )
                    _last_used_update[key_hash] = now
                request.state.auth_type = "api_key"
                return mem_ctx

        if cached_advisor_id:
            last_update = _last_used_update.get(key_hash, 0.0)
            if now - last_update > _LAST_USED_THROTTLE:
                _schedule_last_used_update(
                    key_hash, is_id=False, background_tasks=background_tasks
                )
                _last_used_update[key_hash] = now
            ctx = _resolve_auth_context(cached_advisor_id)
            _api_key_cache[key_hash] = (now + _API_KEY_CACHE_TTL, ctx)
            request.state.auth_type = "api_key"
            return ctx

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
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database error during key verification",
            ) from exc

        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or inactive API key",
            )

        key_record = response.data[0]
        advisor_id = str(key_record["advisor_id"])
        ctx = _resolve_auth_context(advisor_id)

        # Cache for 5 minutes
        cache.redis_set(f"api_key:{key_hash}", advisor_id, ttl=int(_API_KEY_CACHE_TTL))
        _api_key_cache[key_hash] = (now + _API_KEY_CACHE_TTL, ctx)

        last_update = _last_used_update.get(key_hash, 0.0)
        if now - last_update > _LAST_USED_THROTTLE:
            _schedule_last_used_update(
                str(key_record["id"]), is_id=True, background_tasks=background_tasks
            )
            _last_used_update[key_hash] = now

        request.state.auth_type = "api_key"
        return ctx

    # 2. Check Bearer Token
    token = None
    if bearer_creds and bearer_creds.credentials:
        token = bearer_creds.credentials
    else:
        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.strip().lower().startswith("bearer "):
            token = auth_header.strip().split(" ", 1)[1].strip()

    if token:
        ctx = verify_jwt_token(token)
        request.state.auth_type = "jwt"
        return ctx

    # Neither provided
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing X-API-Key header or Bearer token",
    )


async def verify_api_key(
    request: Request,
    background_tasks: BackgroundTasks,
    api_key: Optional[str] = Security(api_key_header),
    bearer_creds: Optional[HTTPAuthorizationCredentials] = Security(bearer_scheme),
) -> AuthContext:
    """
    Dual auth dependency.
    Accepts EITHER X-API-Key header OR Authorization: Bearer <Supabase access token>.
    Returns a resolved AuthContext, after keeping client and platform-admin
    logins inside their own areas.
    """
    ctx = await run_in_threadpool(
        _verify_credentials, request, background_tasks, api_key, bearer_creds
    )
    _enforce_role_scope(request, ctx)
    return ctx


# ---------------------------------------------------------------------------
# JWT-only dependency (for API key management)
# ---------------------------------------------------------------------------


async def require_jwt_auth(
    request: Request,
    bearer_creds: Optional[HTTPAuthorizationCredentials] = Security(bearer_scheme),
) -> AuthContext:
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

    ctx = await run_in_threadpool(verify_jwt_token, token)
    _enforce_role_scope(request, ctx)
    request.state.auth_type = "jwt"
    return ctx


# ---------------------------------------------------------------------------
# Role-scoped dependency shorthands
# ---------------------------------------------------------------------------


def require_staff(ctx: AuthContext = Security(verify_api_key)) -> AuthContext:
    """Dependency: caller must be firm staff. Clients and platform admins get 403."""
    if ctx.role not in _STAFF_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to advisor staff.",
        )
    return ctx


def require_client(ctx: AuthContext = Security(verify_api_key)) -> AuthContext:
    """Dependency: caller must be a registered client (role == 'client')."""
    if ctx.role != "client":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to client portal users.",
        )
    return ctx


def require_platform_admin(ctx: AuthContext = Security(verify_api_key)) -> AuthContext:
    """Dependency: caller must be a platform admin (platform_admin or legacy admin)."""
    if ctx.role not in _PLATFORM_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to platform administrators.",
        )
    return ctx


def require_firm_wide(ctx: AuthContext = Security(verify_api_key)) -> AuthContext:
    """Dependency: caller must have a firm-wide role (firm_admin, ops, compliance)."""
    if ctx.role not in _FIRM_WIDE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access restricted to firm_admin, ops, and compliance roles.",
        )
    return ctx
