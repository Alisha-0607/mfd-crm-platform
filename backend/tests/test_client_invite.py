"""Tests for POST /v1/clients/{client_id}/invite, portal status, and client validation."""

from __future__ import annotations

from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from app.security import clear_api_key_cache, clear_token_cache, hash_api_key

_ADVISOR_A_ID = str(uuid4())
_ADVISOR_B_ID = str(uuid4())
_FIRM_ID = str(uuid4())
_CLIENT_A_ID = str(uuid4())
_CLIENT_B_ID = str(uuid4())
_CLIENT_AUTH_USER_ID = str(uuid4())
_INVITED_AUTH_USER_ID = str(uuid4())

_ADVISOR_A_KEY = "advisor-a-test-key"
_ADVISOR_B_KEY = "advisor-b-test-key"
_CLIENT_TOKEN = "client-jwt-token"


def _make_supabase_mock(
    *,
    client_a_email: str | None = "clienta@example.com",
    client_a_auth_user_id: str | None = None,
    auth_user_last_sign_in: str | None = None,
):
    mock = MagicMock()
    inserted_rows: list[dict] = []
    updated_rows: list[dict] = []

    key_a_hash = hash_api_key(_ADVISOR_A_KEY)
    key_b_hash = hash_api_key(_ADVISOR_B_KEY)

    client_a_row = {
        "client_id": _CLIENT_A_ID,
        "advisor_id": _ADVISOR_A_ID,
        "firm_id": _FIRM_ID,
        "auth_user_id": client_a_auth_user_id,
        "full_name": "Client A",
        "email": client_a_email,
        "mobile_number": "+919876543210",
        "risk_profile": "Moderate",
        "kyc_status": "Verified",
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    }
    client_b_row = {
        "client_id": _CLIENT_B_ID,
        "advisor_id": _ADVISOR_B_ID,
        "firm_id": _FIRM_ID,
        "auth_user_id": None,
        "full_name": "Client B",
        "email": "clientb@example.com",
        "mobile_number": "+919876543211",
        "risk_profile": "Aggressive",
        "kyc_status": "Pending",
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    }

    # Auth mocks
    def _get_user(token):
        if token == _CLIENT_TOKEN:
            return MagicMock(user=MagicMock(id=_CLIENT_AUTH_USER_ID))
        raise ValueError("Invalid token")

    mock.auth.get_user.side_effect = _get_user
    mock.auth.admin.invite_user_by_email.return_value = MagicMock(
        user=MagicMock(id=_INVITED_AUTH_USER_ID)
    )
    mock.auth.admin.get_user_by_id.return_value = MagicMock(
        user=MagicMock(
            id=client_a_auth_user_id or _INVITED_AUTH_USER_ID,
            last_sign_in_at=auth_user_last_sign_in,
            email_confirmed_at=auth_user_last_sign_in,
            confirmed_at=auth_user_last_sign_in,
        )
    )

    def table_router(table_name: str):
        builder = MagicMock()
        state: dict = {"filters": {}, "in_filters": {}, "op": None, "payload": None}

        for m in ("select", "order", "range", "limit"):
            getattr(builder, m).return_value = builder

        def _eq(col, val):
            state["filters"][col] = val
            return builder

        def _in(col, vals):
            state["in_filters"][col] = list(vals)
            return builder

        def _insert(data):
            state["op"] = "insert"
            state["payload"] = data
            return builder

        def _update(data):
            state["op"] = "update"
            state["payload"] = data
            return builder

        builder.eq.side_effect = _eq
        builder.in_.side_effect = _in
        builder.insert.side_effect = _insert
        builder.update.side_effect = _update

        def _execute():
            if table_name == "api_keys":
                kh = state["filters"].get("key_hash")
                if kh == key_a_hash:
                    return MagicMock(
                        data=[{"id": "k-a", "advisor_id": _ADVISOR_A_ID, "is_active": True}]
                    )
                if kh == key_b_hash:
                    return MagicMock(
                        data=[{"id": "k-b", "advisor_id": _ADVISOR_B_ID, "is_active": True}]
                    )
                return MagicMock(data=[])

            if table_name == "advisors":
                adv_id = state["filters"].get("id")
                if adv_id == _ADVISOR_A_ID:
                    return MagicMock(
                        data=[{"id": _ADVISOR_A_ID, "role": "solo", "firm_id": _FIRM_ID}]
                    )
                if adv_id == _ADVISOR_B_ID:
                    return MagicMock(
                        data=[{"id": _ADVISOR_B_ID, "role": "solo", "firm_id": _FIRM_ID}]
                    )
                return MagicMock(data=[])

            if table_name == "client_profiles":
                if state["op"] == "insert":
                    row = {
                        "client_id": str(uuid4()),
                        "created_at": "2026-01-01T00:00:00+00:00",
                        "updated_at": "2026-01-01T00:00:00+00:00",
                        **state["payload"],
                    }
                    inserted_rows.append(row)
                    return MagicMock(data=[row])

                if state["op"] == "update":
                    cid = state["filters"].get("client_id")
                    allowed = state["in_filters"].get("advisor_id", [])
                    if cid == _CLIENT_A_ID and _ADVISOR_A_ID in allowed:
                        updated = {**client_a_row, **state["payload"]}
                        updated_rows.append(updated)
                        return MagicMock(data=[updated])
                    return MagicMock(data=[])

                # SELECT
                if state["filters"].get("auth_user_id") == _CLIENT_AUTH_USER_ID:
                    return MagicMock(
                        data=[{"client_id": _CLIENT_A_ID, "advisor_id": _ADVISOR_A_ID}]
                    )

                cid = state["filters"].get("client_id")
                allowed = state["in_filters"].get("advisor_id", [])
                if cid == _CLIENT_A_ID and _ADVISOR_A_ID in allowed:
                    return MagicMock(data=[client_a_row])
                if cid == _CLIENT_B_ID and _ADVISOR_B_ID in allowed:
                    return MagicMock(data=[client_b_row])
                return MagicMock(data=[])

            return MagicMock(data=[])

        builder.execute.side_effect = _execute
        return builder

    mock.table.side_effect = table_router
    mock._inserted_rows = inserted_rows
    mock._updated_rows = updated_rows
    return mock


@pytest.fixture(autouse=True)
def _clear_caches():
    clear_api_key_cache()
    clear_token_cache()
    yield
    clear_api_key_cache()
    clear_token_cache()


def _patch_sb(monkeypatch, sb):
    monkeypatch.setattr("app.db.supabase", sb)
    monkeypatch.setattr("app.security.supabase", sb)
    monkeypatch.setattr("app.routers.clients.supabase", sb)


def test_invite_client_success(client, monkeypatch):
    sb = _make_supabase_mock()
    _patch_sb(monkeypatch, sb)

    resp = client.post(
        f"/v1/clients/{_CLIENT_A_ID}/invite",
        headers={"X-API-Key": _ADVISOR_A_KEY},
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body == {"status": "invited"}
    assert "password" not in resp.text.lower()
    assert "token" not in resp.text.lower()
    sb.auth.admin.invite_user_by_email.assert_called_once_with("clienta@example.com")
    assert sb._updated_rows[-1]["auth_user_id"] == _INVITED_AUTH_USER_ID


def test_invite_another_advisors_client_returns_404(client, monkeypatch):
    sb = _make_supabase_mock()
    _patch_sb(monkeypatch, sb)

    # Advisor A tries to invite Advisor B's client
    resp = client.post(
        f"/v1/clients/{_CLIENT_B_ID}/invite",
        headers={"X-API-Key": _ADVISOR_A_KEY},
    )

    assert resp.status_code == 404
    sb.auth.admin.invite_user_by_email.assert_not_called()


def test_invite_with_client_token_returns_403(client, monkeypatch):
    sb = _make_supabase_mock()
    _patch_sb(monkeypatch, sb)

    resp = client.post(
        f"/v1/clients/{_CLIENT_A_ID}/invite",
        headers={"Authorization": f"Bearer {_CLIENT_TOKEN}"},
    )

    assert resp.status_code == 403
    sb.auth.admin.invite_user_by_email.assert_not_called()


def test_invite_client_without_email_returns_400(client, monkeypatch):
    sb = _make_supabase_mock(client_a_email=None)
    _patch_sb(monkeypatch, sb)

    resp = client.post(
        f"/v1/clients/{_CLIENT_A_ID}/invite",
        headers={"X-API-Key": _ADVISOR_A_KEY},
    )

    assert resp.status_code == 400
    sb.auth.admin.invite_user_by_email.assert_not_called()


def test_create_client_sets_advisor_and_firm_and_validates(client, monkeypatch):
    sb = _make_supabase_mock()
    _patch_sb(monkeypatch, sb)

    # Valid creation sets advisor_id and firm_id
    resp = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Vikram Malhotra",
            "pan": "ABCDE1234F",
            "email": "vikram@example.com",
            "mobile_number": "+91 98765 43210",
            "risk_profile": "Moderate",
        },
    )
    assert resp.status_code == 201
    assert sb._inserted_rows[-1]["advisor_id"] == _ADVISOR_A_ID
    assert sb._inserted_rows[-1]["firm_id"] == _FIRM_ID

    # Invalid email -> 422
    bad_email = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Vikram Malhotra",
            "pan": "ABCDE1234F",
            "email": "not-an-email",
            "mobile_number": "9876543210",
        },
    )
    assert bad_email.status_code == 422

    # Invalid mobile -> 422
    bad_mobile = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Vikram Malhotra",
            "pan": "ABCDE1234F",
            "email": "vikram@example.com",
            "mobile_number": "12345",
        },
    )
    assert bad_mobile.status_code == 422


def test_get_client_portal_status(client, monkeypatch):
    # Not invited
    sb1 = _make_supabase_mock(client_a_auth_user_id=None)
    _patch_sb(monkeypatch, sb1)
    r1 = client.get(f"/v1/clients/{_CLIENT_A_ID}", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert r1.status_code == 200
    assert r1.json()["portal_status"] == "not_invited"

    # Invited (auth_user_id set, no sign-in yet)
    sb2 = _make_supabase_mock(
        client_a_auth_user_id=_INVITED_AUTH_USER_ID, auth_user_last_sign_in=None
    )
    _patch_sb(monkeypatch, sb2)
    r2 = client.get(f"/v1/clients/{_CLIENT_A_ID}", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert r2.status_code == 200
    assert r2.json()["portal_status"] == "invited"

    # Active (signed in)
    sb3 = _make_supabase_mock(
        client_a_auth_user_id=_INVITED_AUTH_USER_ID,
        auth_user_last_sign_in="2026-01-02T00:00:00+00:00",
    )
    _patch_sb(monkeypatch, sb3)
    r3 = client.get(f"/v1/clients/{_CLIENT_A_ID}", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert r3.status_code == 200
    assert r3.json()["portal_status"] == "active"
