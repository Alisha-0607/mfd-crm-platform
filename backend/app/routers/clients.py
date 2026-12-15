"""Clients API router for investor profile lifecycle."""

from collections import deque
import hashlib
import logging
import secrets
import string
import threading
import time
from typing import Dict, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.db import supabase
from app import cache
from app.schemas import (
    ClientCreate,
    ClientListResponse,
    ClientResponse,
    ClientUpdate,
    PortalAccessRequest,
    PortalAccessResponse,
)
from app.security import AuthContext, require_staff

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/clients", tags=["Clients"])


def _hash_pan(pan: str) -> str:
    """Computes SHA-256 hex digest of standardized uppercase PAN."""
    return hashlib.sha256(pan.strip().upper().encode("utf-8")).hexdigest()


def _mask_pan(pan: str) -> str:
    """Returns masked PAN showing only the last 4 characters."""
    cleaned = pan.strip().upper()
    if len(cleaned) <= 4:
        return "*" * len(cleaned)
    return f"{'*' * (len(cleaned) - 4)}{cleaned[-4:]}"


def _sanitize_client_row(row: dict) -> dict:
    """Return a shallow copy of a client row with raw PAN and pan_hash stripped."""
    cleaned = dict(row)
    cleaned.pop("pan", None)
    cleaned.pop("pan_hash", None)
    return cleaned


def _is_range_not_satisfiable(exc: Exception) -> bool:
    """Return True when PostgREST rejects a range offset past the end of results."""
    code = getattr(exc, "code", None)
    if code == "PGRST103":
        return True
    msg = str(exc).lower()
    return "pgrst103" in msg or "range not satisfiable" in msg or "416" in msg


def _assert_client_accessible(client_id: str, ctx: AuthContext) -> None:
    """
    Confirms the client exists AND belongs to one of the caller's accessible advisors.
    Raises 404 (not 403) to avoid leaking existence information.
    """
    if not ctx.accessible_advisor_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )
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
        logger.exception("Failed to verify client profile client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )


_PORTAL_STATUS_TTL = 60
_PORTAL_ACCESS_LIMIT = 10
_PORTAL_ACCESS_WINDOW = 60.0
_TEMP_PASSWORD_ALPHABET = string.ascii_letters + string.digits + "!@#$%^&*"
_DELETE_CLIENT_ALLOWED_ROLES = {"solo", "rm", "branch_head", "firm_admin"}
_CLIENT_DEPENDENT_TABLES = (
    "chat_messages",
    "crm_interaction_vectors",
    "opportunities",
    "pending_actions",
    "orders",
    "review_queue",
    "commission_records",
    "transactions",
    "mutual_fund_holdings",
    "external_holdings",
    "service_requests",
    "documents",
)

_portal_access_lock = threading.Lock()
_portal_access_calls: Dict[str, deque] = {}


def clear_portal_access_rate_limit() -> None:
    """Clear per-caller rate limit history (useful for tests)."""
    with _portal_access_lock:
        _portal_access_calls.clear()


def _enforce_portal_access_rate_limit(caller_id: str) -> None:
    """Allow at most 10 portal-access calls per minute per caller."""
    now = time.monotonic()
    cutoff = now - _PORTAL_ACCESS_WINDOW
    with _portal_access_lock:
        timestamps = _portal_access_calls.setdefault(caller_id, deque())
        while timestamps and timestamps[0] <= cutoff:
            timestamps.popleft()
        if len(timestamps) >= _PORTAL_ACCESS_LIMIT:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Maximum 10 portal access requests per minute.",
            )
        timestamps.append(now)


def _generate_temp_password(length: int = 14) -> str:
    """Generate a cryptographically random temporary password."""
    return "".join(secrets.choice(_TEMP_PASSWORD_ALPHABET) for _ in range(length))


def _extract_auth_user_id(res: object) -> Optional[str]:
    """Extract auth user id from a Supabase Auth response object or dict."""
    user = getattr(res, "user", None)
    uid = getattr(user, "id", None) if user is not None else None
    if not uid and isinstance(res, dict):
        user_dict = res.get("user") or res
        if isinstance(user_dict, dict):
            uid = user_dict.get("id")
    return str(uid) if uid else None


def _is_staff_email(email: str) -> bool:
    """Return True if email belongs to an advisors row or an auth user in advisors."""
    target = email.strip().lower()
    if not target:
        return False
    try:
        adv_by_email = (
            supabase.table("advisors")
            .select("id")
            .eq("email", target)
            .limit(1)
            .execute()
        )
        if adv_by_email.data:
            return True
    except Exception:
        pass
    existing_uid = _find_auth_user_id_by_email(target)
    if existing_uid:
        try:
            adv_by_id = (
                supabase.table("advisors")
                .select("id")
                .eq("id", existing_uid)
                .limit(1)
                .execute()
            )
            if adv_by_id.data:
                return True
        except Exception:
            pass
    return False


def _find_auth_user_id_by_email(email: str) -> Optional[str]:
    """Look up an existing Supabase auth user id by email via admin list_users."""
    target = email.strip().lower()
    if not target:
        return None
    try:
        users_res = supabase.auth.admin.list_users()
        users = getattr(users_res, "users", None)
        if users is None and isinstance(users_res, list):
            users = users_res
        if users is None and isinstance(users_res, dict):
            users = users_res.get("users", [])
        for user in users or []:
            u_email = (
                user.get("email")
                if isinstance(user, dict)
                else getattr(user, "email", None)
            )
            if isinstance(u_email, str) and u_email.strip().lower() == target:
                u_id = (
                    user.get("id")
                    if isinstance(user, dict)
                    else getattr(user, "id", None)
                )
                if u_id:
                    return str(u_id)
    except Exception:
        logger.warning("Failed to look up existing auth user by email")
    return None


def _resolve_portal_status(auth_user_id: Optional[str]) -> str:
    """Resolve client portal status ('not_invited', 'invited', or 'active').

    Cached for 60 seconds; any failure degrades to 'not_invited'.
    """
    if not auth_user_id:
        return "not_invited"

    uid = str(auth_user_id)
    cached = cache.get("portal_status", uid)
    if cached in ("not_invited", "invited", "active"):
        return cached

    try:
        user_res = supabase.auth.admin.get_user_by_id(uid)
        user = getattr(user_res, "user", None)
        if user is None and isinstance(user_res, dict):
            user = user_res.get("user")
        if user is not None:
            last_sign_in = (
                user.get("last_sign_in_at")
                if isinstance(user, dict)
                else getattr(user, "last_sign_in_at", None)
            )
            resolved = "active" if last_sign_in else "invited"
            if resolved == "active":
                cache.set("portal_status", uid, resolved, _PORTAL_STATUS_TTL)
            return resolved
    except Exception:
        logger.warning("Failed to resolve portal status for auth_user_id=%s", uid)
    return "not_invited"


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
    if not ctx.accessible_advisor_ids:
        return ClientListResponse(items=[], total=0, page=page, limit=limit)

    offset = (page - 1) * limit
    try:
        response = (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, auth_user_id, full_name, email, mobile_number, risk_profile, kyc_status, created_at, updated_at",
                count="exact",
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .order("created_at", desc=True)
            .range(offset, offset + limit - 1)
            .execute()
        )
    except Exception as exc:
        if _is_range_not_satisfiable(exc):
            return ClientListResponse(items=[], total=0, page=page, limit=limit)
        logger.exception("Failed to query client profiles")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to query client profiles",
        ) from exc

    raw_items = response.data or []
    items = []
    for row in raw_items:
        cleaned = _sanitize_client_row(row)
        cleaned["portal_status"] = _resolve_portal_status(cleaned.get("auth_user_id"))
        items.append(cleaned)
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
    if not ctx.accessible_advisor_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )
    try:
        response = (
            supabase.table("client_profiles")
            .select(
                "client_id, advisor_id, auth_user_id, full_name, email, mobile_number, risk_profile, kyc_status, created_at, updated_at"
            )
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.exception("Failed to retrieve client profile client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to retrieve client profile",
        ) from exc

    if not response.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    client_data = _sanitize_client_row(response.data[0])
    client_data["portal_status"] = _resolve_portal_status(
        client_data.get("auth_user_id")
    )
    return client_data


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
    pan_masked = _mask_pan(payload.pan)

    insert_data = {
        "advisor_id": ctx.user_id,
        "firm_id": ctx.firm_id,
        "pan_hash": pan_hash,
        "pan_masked": pan_masked,
        "full_name": payload.full_name,
        "email": payload.email,
        "mobile_number": payload.mobile_number,
        "risk_profile": payload.risk_profile,
        "kyc_status": payload.kyc_status,
    }

    try:
        response = supabase.table("client_profiles").insert(insert_data).execute()
    except Exception as exc:
        logger.exception("Failed to create client profile")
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
    return _sanitize_client_row(response.data[0])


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
        update_data["pan_masked"] = _mask_pan(payload.pan)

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
        logger.exception("Failed to update client profile client_id=%s", client_id)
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
    return _sanitize_client_row(response.data[0])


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
        logger.exception("Failed to fetch client transactions client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to fetch client transactions",
        ) from exc

    items = response.data or []
    total = response.count if response.count is not None else len(items)

    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    }


@router.post("/{client_id}/invite")
def invite_client(
    client_id: UUID,
    ctx: AuthContext = Depends(require_staff),
):
    """Send a Supabase Auth email invite to a client and link their auth_user_id."""
    if not ctx.accessible_advisor_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id, advisor_id, email, auth_user_id")
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.exception(
            "Failed to verify client profile for invite client_id=%s", client_id
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    client_row = res.data[0]
    email = (client_row.get("email") or "").strip()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Client email is required to send portal invite",
        )

    if _is_staff_email(email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email belongs to a staff account. Use a different email for the client.",
        )

    try:
        invite_res = supabase.auth.admin.invite_user_by_email(email)
        auth_user_id = _extract_auth_user_id(invite_res)
    except Exception as exc:
        logger.warning("Failed to invite client client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to send portal invite",
        ) from exc

    if not auth_user_id:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to resolve invited portal user",
        )

    try:
        update_res = (
            supabase.table("client_profiles")
            .update({"auth_user_id": auth_user_id})
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        logger.warning("Failed to link invited portal user client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to link portal user to client profile",
        ) from exc

    if not update_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update client profile with portal user",
        )

    cache.invalidate_all_for_advisor(ctx.user_id)
    cache.invalidate("portal_status", auth_user_id)
    return {"status": "invited"}


@router.post("/{client_id}/portal-access", response_model=PortalAccessResponse)
def provision_portal_access(
    client_id: UUID,
    payload: PortalAccessRequest,
    ctx: AuthContext = Depends(require_staff),
):
    """Provision or reset a one-time temporary password for client portal access."""
    _enforce_portal_access_rate_limit(ctx.user_id)

    if not ctx.accessible_advisor_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id, advisor_id, email, auth_user_id")
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.exception(
            "Failed to verify client profile for portal access client_id=%s", client_id
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    client_row = res.data[0]
    email = (client_row.get("email") or "").strip()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Client email is required for portal access",
        )

    if _is_staff_email(email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email belongs to a staff account. Use a different email for the client.",
        )

    existing_auth_user_id = client_row.get("auth_user_id")
    auth_user_id: Optional[str] = (
        str(existing_auth_user_id) if existing_auth_user_id else None
    )

    temp_password = _generate_temp_password(14)
    try:
        if auth_user_id:
            update_auth_res = supabase.auth.admin.update_user_by_id(
                auth_user_id,
                {
                    "password": temp_password,
                    "email_confirm": True,
                    "user_metadata": {"must_change_password": True},
                },
            )
            auth_user_id = _extract_auth_user_id(update_auth_res) or auth_user_id
        else:
            try:
                create_res = supabase.auth.admin.create_user(
                    {
                        "email": email,
                        "password": temp_password,
                        "email_confirm": True,
                        "user_metadata": {"must_change_password": True},
                    }
                )
                auth_user_id = _extract_auth_user_id(create_res)
            except Exception:
                existing_id = _find_auth_user_id_by_email(email)
                if not existing_id:
                    raise
                update_auth_res = supabase.auth.admin.update_user_by_id(
                    existing_id,
                    {
                        "password": temp_password,
                        "email_confirm": True,
                        "user_metadata": {"must_change_password": True},
                    },
                )
                auth_user_id = _extract_auth_user_id(update_auth_res) or existing_id
    except Exception as exc:
        logger.warning(
            "Failed to provision temporary portal password client_id=%s", client_id
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create temporary portal password",
        ) from exc

    if not auth_user_id:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to resolve portal user",
        )

    try:
        update_res = (
            supabase.table("client_profiles")
            .update({"auth_user_id": auth_user_id})
            .eq("client_id", str(client_id))
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        logger.warning("Failed to link portal user client_id=%s", client_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to link portal user to client profile",
        ) from exc

    if not update_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update client profile with portal user",
        )

    cache.invalidate_all_for_advisor(ctx.user_id)
    cache.invalidate("portal_status", auth_user_id)
    return PortalAccessResponse(status="temp_password", temp_password=temp_password)


@router.delete("/{client_id}")
def delete_client(
    client_id: UUID,
    ctx: AuthContext = Depends(require_staff),
):
    """Delete a client profile and its dependent rows within the caller's accessible advisors."""
    if ctx.role not in _DELETE_CLIENT_ALLOWED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only solo, rm, branch_head, and firm_admin roles can delete clients.",
        )

    if not ctx.accessible_advisor_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    cid = str(client_id)
    try:
        res = (
            supabase.table("client_profiles")
            .select("client_id, auth_user_id")
            .eq("client_id", cid)
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        logger.exception("Failed to verify client profile for delete client_id=%s", cid)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify client profile",
        ) from exc

    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client profile not found",
        )

    auth_user_id = res.data[0].get("auth_user_id")

    for table_name in _CLIENT_DEPENDENT_TABLES:
        try:
            supabase.table(table_name).delete().eq("client_id", cid).execute()
        except Exception as exc:
            msg = str(exc).lower()
            if "does not exist" in msg or "pgrst205" in msg or "42p01" in msg:
                logger.debug(
                    "Skipping missing table %s during client delete", table_name
                )
            else:
                logger.exception(
                    "Failed deleting dependent rows from %s for client_id=%s",
                    table_name,
                    cid,
                )
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to delete client dependent records ({table_name})",
                ) from exc

    try:
        (
            supabase.table("client_profiles")
            .delete()
            .eq("client_id", cid)
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
    except Exception as exc:
        logger.exception("Failed to delete client profile client_id=%s", cid)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to delete client profile",
        ) from exc

    if auth_user_id:
        uid = str(auth_user_id)
        try:
            adv_res = (
                supabase.table("advisors").select("id").eq("id", uid).limit(1).execute()
            )
            if not adv_res.data:
                supabase.auth.admin.delete_user(uid)
        except Exception:
            logger.warning("Failed to delete auth user for client_id=%s", cid)
        cache.invalidate("portal_status", uid)

    cache.invalidate_all_for_advisor(ctx.user_id)
    return {"status": "deleted", "client_id": cid}
