"""Tests for /v1/clients/{client_id}/portal-access, portal_status, and rate limiting."""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from app import cache
from app.routers.clients import clear_portal_access_rate_limit
from app.security import hash_api_key

_ADVISOR_A_ID = str(uuid4())
_ADVISOR_B_ID = str(uuid4())
_FIRM_A_ID = str(uuid4())
_FIRM_B_ID = str(uuid4())
_CLIENT_USER_ID = str(uuid4())
_CLIENT_PORTAL_ID = str(uuid4())

_ADVISOR_A_KEY = "portal-access-advisor-a-key"
_ADVISOR_B_KEY = "portal-access-advisor-b-key"
_CLIENT_JWT = "portal-access-client-jwt"


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    clear_portal_access_rate_limit()
    yield
    clear_portal_access_rate_limit()


def _setup_supabase(mock_supabase: MagicMock, initial_clients=None):
    stored_clients = list(initial_clients or [])
    auth_users = {}

    advisors = {
        _ADVISOR_A_ID: {"id": _ADVISOR_A_ID, "role": "rm", "firm_id": _FIRM_A_ID},
        _ADVISOR_B_ID: {"id": _ADVISOR_B_ID, "role": "solo", "firm_id": _FIRM_B_ID},
    }
    key_map = {
        hash_api_key(_ADVISOR_A_KEY): _ADVISOR_A_ID,
        hash_api_key(_ADVISOR_B_KEY): _ADVISOR_B_ID,
    }

    def _auth_get_user(token: str):
        if token == _CLIENT_JWT:
            return SimpleNamespace(user=SimpleNamespace(id=_CLIENT_USER_ID))
        return SimpleNamespace(user=None)

    mock_supabase.auth.get_user.side_effect = _auth_get_user

    def _create_user(attrs: dict):
        uid = str(uuid4())
        user = SimpleNamespace(
            id=uid,
            email=attrs.get("email"),
            last_sign_in_at=None,
            user_metadata=attrs.get("user_metadata", {}),
        )
        auth_users[uid] = user
        return SimpleNamespace(user=user)

    def _update_user(uid: str, attrs: dict):
        existing = auth_users.get(uid) or SimpleNamespace(id=uid, last_sign_in_at=None)
        existing.user_metadata = attrs.get("user_metadata", {})
        auth_users[uid] = existing
        return SimpleNamespace(user=existing)

    def _get_user_by_id(uid: str):
        user = auth_users.get(uid)
        return SimpleNamespace(user=user)

    def _list_users():
        return list(auth_users.values())

    mock_supabase.auth.admin.create_user.side_effect = _create_user
    mock_supabase.auth.admin.update_user_by_id.side_effect = _update_user
    mock_supabase.auth.admin.get_user_by_id.side_effect = _get_user_by_id
    mock_supabase.auth.admin.list_users.side_effect = _list_users

    def _table(table_name: str):
        builder = MagicMock()
        state = {
            "op": "select",
            "eq": {},
            "in": {},
            "update_payload": None,
        }

        def _select(*args, **kwargs):
            state["op"] = "select"
            return builder

        def _update(payload):
            state["op"] = "update"
            state["update_payload"] = dict(payload)
            return builder

        def _eq(col, val):
            state["eq"][col] = val
            return builder

        def _in(col, vals):
            state["in"][col] = list(vals)
            return builder

        def _noop(*args, **kwargs):
            return builder

        def _execute():
            if table_name == "api_keys":
                k_hash = state["eq"].get("key_hash")
                adv_id = key_map.get(k_hash)
                if adv_id:
                    return SimpleNamespace(
                        data=[{"id": str(uuid4()), "advisor_id": adv_id, "is_active": True}],
                        count=1,
                    )
                return SimpleNamespace(data=[], count=0)

            if table_name == "advisors":
                adv_id = state["eq"].get("id")
                if adv_id and adv_id in advisors:
                    return SimpleNamespace(data=[advisors[adv_id]], count=1)
                firm_id = state["eq"].get("firm_id")
                if firm_id:
                    rows = [a for a in advisors.values() if a.get("firm_id") == firm_id]
                    return SimpleNamespace(data=rows, count=len(rows))
                return SimpleNamespace(data=[], count=0)

            if table_name == "client_profiles":
                if state["eq"].get("auth_user_id") == _CLIENT_USER_ID:
                    return SimpleNamespace(
                        data=[{"client_id": _CLIENT_PORTAL_ID, "advisor_id": _ADVISOR_A_ID}],
                        count=1,
                    )

                rows = list(stored_clients)
                for col, val in state["eq"].items():
                    rows = [r for r in rows if r.get(col) == val]
                for col, vals in state["in"].items():
                    rows = [r for r in rows if r.get(col) in vals]

                if state["op"] == "update":
                    for r in rows:
                        r.update(state["update_payload"])
                    return SimpleNamespace(data=rows, count=len(rows))

                return SimpleNamespace(data=rows, count=len(rows))

            return SimpleNamespace(data=[], count=0)

        builder.select.side_effect = _select
        builder.update.side_effect = _update
        builder.eq.side_effect = _eq
        builder.in_.side_effect = _in
        builder.order.side_effect = _noop
        builder.range.side_effect = _noop
        builder.limit.side_effect = _noop
        builder.execute.side_effect = _execute
        return builder

    mock_supabase.table.side_effect = _table
    return stored_clients, auth_users


def _make_client_row(advisor_id: str, email: str | None = "client@example.com", auth_user_id: str | None = None):
    now = datetime.now(timezone.utc).isoformat()
    return {
        "client_id": str(uuid4()),
        "advisor_id": advisor_id,
        "firm_id": _FIRM_A_ID if advisor_id == _ADVISOR_A_ID else _FIRM_B_ID,
        "auth_user_id": auth_user_id,
        "full_name": "Test Investor",
        "email": email,
        "mobile_number": "+919000010001",
        "risk_profile": "Moderate",
        "kyc_status": "Verified",
        "created_at": now,
        "updated_at": now,
    }


def test_portal_access_other_advisors_client_returns_404(client, mock_supabase):
    row_a = _make_client_row(_ADVISOR_A_ID)
    _setup_supabase(mock_supabase, [row_a])

    resp = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_B_KEY},
        json={"mode": "temp_password"},
    )
    assert resp.status_code == 404


def test_portal_access_client_login_gets_403(client, mock_supabase):
    row_a = _make_client_row(_ADVISOR_A_ID)
    _setup_supabase(mock_supabase, [row_a])

    resp = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"Authorization": f"Bearer {_CLIENT_JWT}"},
        json={"mode": "temp_password"},
    )
    assert resp.status_code == 403


def test_portal_access_missing_email_returns_422(client, mock_supabase):
    row_a = _make_client_row(_ADVISOR_A_ID, email=None)
    _setup_supabase(mock_supabase, [row_a])

    resp = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={"mode": "temp_password"},
    )
    assert resp.status_code == 422


def test_portal_access_temp_password_returned_once_and_never_logged(
    client, mock_supabase, caplog
):
    row_a = _make_client_row(_ADVISOR_A_ID, email="investor@example.com")
    stored_clients, _ = _setup_supabase(mock_supabase, [row_a])

    with caplog.at_level(logging.DEBUG):
        resp = client.post(
            f"/v1/clients/{row_a['client_id']}/portal-access",
            headers={"X-API-Key": _ADVISOR_A_KEY},
            json={"mode": "temp_password"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "temp_password"
    temp_pw = body["temp_password"]
    assert isinstance(temp_pw, str)
    assert len(temp_pw) == 14

    # Password must never appear in logs
    assert temp_pw not in caplog.text

    # Auth user created with email_confirm=True and must_change_password=True
    mock_supabase.auth.admin.create_user.assert_called_once()
    create_args = mock_supabase.auth.admin.create_user.call_args[0][0]
    assert create_args["email_confirm"] is True
    assert create_args["user_metadata"]["must_change_password"] is True
    assert stored_clients[0]["auth_user_id"] is not None


def test_portal_access_resets_temp_password_for_existing_client(
    client, mock_supabase
):
    existing_uid = str(uuid4())
    row_a = _make_client_row(
        _ADVISOR_A_ID, email="existing@example.com", auth_user_id=existing_uid
    )
    stored_clients, auth_users = _setup_supabase(mock_supabase, [row_a])
    auth_users[existing_uid] = SimpleNamespace(
        id=existing_uid, email="existing@example.com", last_sign_in_at=None
    )

    resp1 = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={"mode": "temp_password"},
    )
    assert resp1.status_code == 200
    pw1 = resp1.json()["temp_password"]

    resp2 = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={"mode": "temp_password"},
    )
    assert resp2.status_code == 200
    pw2 = resp2.json()["temp_password"]
    assert pw1 != pw2
    assert mock_supabase.auth.admin.update_user_by_id.call_count == 2
    assert stored_clients[0]["auth_user_id"] == existing_uid


def test_portal_access_rate_limit_10_per_minute(client, mock_supabase):
    row_a = _make_client_row(_ADVISOR_A_ID, email="rate@example.com")
    _setup_supabase(mock_supabase, [row_a])

    for _ in range(10):
        resp = client.post(
            f"/v1/clients/{row_a['client_id']}/portal-access",
            headers={"X-API-Key": _ADVISOR_A_KEY},
            json={"mode": "temp_password"},
        )
        assert resp.status_code == 200

    resp_11 = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={"mode": "temp_password"},
    )
    assert resp_11.status_code == 429


def test_portal_status_on_list_and_detail_cached_and_safe_on_failure(
    client, mock_supabase
):
    uid_invited = str(uuid4())
    uid_active = str(uuid4())
    row_none = _make_client_row(_ADVISOR_A_ID, auth_user_id=None)
    row_invited = _make_client_row(_ADVISOR_A_ID, auth_user_id=uid_invited)
    row_active = _make_client_row(_ADVISOR_A_ID, auth_user_id=uid_active)

    _, auth_users = _setup_supabase(mock_supabase, [row_none, row_invited, row_active])
    auth_users[uid_invited] = SimpleNamespace(id=uid_invited, last_sign_in_at=None)
    auth_users[uid_active] = SimpleNamespace(
        id=uid_active, last_sign_in_at="2026-01-01T00:00:00Z"
    )

    list_resp = client.get("/v1/clients", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert list_resp.status_code == 200
    statuses = {item["client_id"]: item["portal_status"] for item in list_resp.json()["items"]}
    assert statuses[row_none["client_id"]] == "not_invited"
    assert statuses[row_invited["client_id"]] == "invited"
    assert statuses[row_active["client_id"]] == "active"

    # Second call should use the 60s cache and not call get_user_by_id again
    calls_after_list = mock_supabase.auth.admin.get_user_by_id.call_count
    detail_resp = client.get(
        f"/v1/clients/{row_active['client_id']}",
        headers={"X-API-Key": _ADVISOR_A_KEY},
    )
    assert detail_resp.status_code == 200
    assert detail_resp.json()["portal_status"] == "active"
    assert mock_supabase.auth.admin.get_user_by_id.call_count == calls_after_list

    # Failure in get_user_by_id must not break the list; defaults to not_invited
    cache.clear_all()
    mock_supabase.auth.admin.get_user_by_id.side_effect = RuntimeError("Supabase down")
    fallback_resp = client.get("/v1/clients", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert fallback_resp.status_code == 200
    for item in fallback_resp.json()["items"]:
        assert item["portal_status"] == "not_invited"


def test_portal_access_rejects_staff_email_with_409(client, mock_supabase):
    row_a = _make_client_row(_ADVISOR_A_ID, email="staff@example.com")
    stored_clients, auth_users = _setup_supabase(mock_supabase, [row_a])
    auth_users[_ADVISOR_A_ID] = SimpleNamespace(
        id=_ADVISOR_A_ID, email="staff@example.com", last_sign_in_at=None
    )

    resp = client.post(
        f"/v1/clients/{row_a['client_id']}/portal-access",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={"mode": "temp_password"},
    )
    assert resp.status_code == 409
    assert (
        resp.json()["detail"]
        == "This email belongs to a staff account. Use a different email for the client."
    )
    assert stored_clients[0]["auth_user_id"] is None
