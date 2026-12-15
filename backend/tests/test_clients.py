"""Tests for /v1/clients creation, validation, tenant isolation, and RBAC."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

from app.main import app
from app.security import AuthContext, hash_api_key, require_staff

_ADVISOR_A_ID = str(uuid4())
_ADVISOR_B_ID = str(uuid4())
_FIRM_A_ID = str(uuid4())
_FIRM_B_ID = str(uuid4())
_CLIENT_USER_ID = str(uuid4())
_CLIENT_PORTAL_ID = str(uuid4())

_ADVISOR_A_KEY = "advisor-a-test-key"
_ADVISOR_B_KEY = "advisor-b-test-key"
_CLIENT_JWT = "client-portal-jwt-token"


def _setup_clients_supabase(mock_supabase: MagicMock):
    """Configure mock_supabase with in-memory advisors, api_keys, and client_profiles."""
    stored_clients = []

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

    def _table(table_name: str):
        builder = MagicMock()
        state = {
            "op": "select",
            "eq": {},
            "in": {},
            "insert_payload": None,
        }

        def _select(*args, **kwargs):
            state["op"] = "select"
            return builder

        def _insert(payload):
            state["op"] = "insert"
            state["insert_payload"] = dict(payload)
            return builder

        def _delete():
            state["op"] = "delete"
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
                if state["op"] == "insert":
                    now = datetime.now(timezone.utc).isoformat()
                    row = {
                        "client_id": str(uuid4()),
                        "auth_user_id": None,
                        "created_at": now,
                        "updated_at": now,
                        **state["insert_payload"],
                    }
                    stored_clients.append(row)
                    return SimpleNamespace(data=[row], count=1)

                if state["eq"].get("auth_user_id") == _CLIENT_USER_ID:
                    return SimpleNamespace(
                        data=[{"client_id": _CLIENT_PORTAL_ID, "advisor_id": _ADVISOR_A_ID}],
                        count=1,
                    )

                if state["op"] == "delete":
                    rows_to_delete = list(stored_clients)
                    for col, val in state["eq"].items():
                        rows_to_delete = [r for r in rows_to_delete if r.get(col) == val]
                    for col, vals in state["in"].items():
                        rows_to_delete = [r for r in rows_to_delete if r.get(col) in vals]
                    for r in rows_to_delete:
                        stored_clients.remove(r)
                    return SimpleNamespace(data=rows_to_delete, count=len(rows_to_delete))

                rows = list(stored_clients)
                for col, val in state["eq"].items():
                    rows = [r for r in rows if r.get(col) == val]
                for col, vals in state["in"].items():
                    rows = [r for r in rows if r.get(col) in vals]
                return SimpleNamespace(data=rows, count=len(rows))

            return SimpleNamespace(data=[], count=0)

        builder.select.side_effect = _select
        builder.insert.side_effect = _insert
        builder.delete.side_effect = _delete
        builder.eq.side_effect = _eq
        builder.in_.side_effect = _in
        builder.order.side_effect = _noop
        builder.range.side_effect = _noop
        builder.limit.side_effect = _noop
        builder.execute.side_effect = _execute
        return builder

    mock_supabase.table.side_effect = _table
    return stored_clients


def test_create_client_valid_links_advisor_and_hashes_pan(client, mock_supabase):
    """Valid client is created, linked to caller's advisor_id and firm_id, with hashed + masked PAN."""
    stored_clients = _setup_clients_supabase(mock_supabase)
    raw_pan = "ABCDE1234F"

    resp = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Cathy Mathews",
            "pan": raw_pan,
            "mobile_number": "+91 90000 10001",
            "email": "cathy@example.com",
            "risk_profile": "Aggressive",
        },
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["full_name"] == "Cathy Mathews"
    assert body["advisor_id"] == _ADVISOR_A_ID
    assert body["firm_id"] == _FIRM_A_ID
    assert body["mobile_number"] == "+919000010001"
    assert body["risk_profile"] == "Aggressive"
    assert body["pan_masked"] == "******234F"
    assert "pan" not in body
    assert "pan_hash" not in body

    assert len(stored_clients) == 1
    expected_hash = hashlib.sha256(raw_pan.encode("utf-8")).hexdigest()
    assert stored_clients[0]["pan_hash"] == expected_hash
    assert stored_clients[0]["pan_masked"] == "******234F"
    assert "pan" not in stored_clients[0]


def test_create_client_invalid_pan_returns_422_readable_string(client, mock_supabase):
    """Invalid PAN returns 422 with a plain string detail and does not echo raw PAN."""
    _setup_clients_supabase(mock_supabase)

    resp = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Cathy Mathews",
            "pan": "ABC12345",
            "mobile_number": "+91 90000 10001",
            "email": "cathy@example.com",
            "risk_profile": "Aggressive",
        },
    )

    assert resp.status_code == 422
    body = resp.json()
    assert isinstance(body["detail"], str)
    assert "pan" in body["detail"].lower()
    assert "ABC12345" not in body["detail"]


def test_another_advisor_cannot_see_client(client, mock_supabase):
    """A client created by Advisor A is not visible to Advisor B."""
    _setup_clients_supabase(mock_supabase)

    create_resp = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Cathy Mathews",
            "pan": "ABCDE1234F",
            "mobile_number": "+91 90000 10001",
            "email": "cathy@example.com",
            "risk_profile": "Aggressive",
        },
    )
    assert create_resp.status_code == 201
    client_id = create_resp.json()["client_id"]

    list_resp_b = client.get("/v1/clients", headers={"X-API-Key": _ADVISOR_B_KEY})
    assert list_resp_b.status_code == 200
    assert list_resp_b.json()["items"] == []

    get_resp_b = client.get(f"/v1/clients/{client_id}", headers={"X-API-Key": _ADVISOR_B_KEY})
    assert get_resp_b.status_code == 404


def test_client_token_gets_403(client, mock_supabase):
    """A client portal Bearer token receives 403 on staff /v1/clients endpoints."""
    _setup_clients_supabase(mock_supabase)

    post_resp = client.post(
        "/v1/clients",
        headers={"Authorization": f"Bearer {_CLIENT_JWT}"},
        json={
            "full_name": "Cathy Mathews",
            "pan": "ABCDE1234F",
            "mobile_number": "+91 90000 10001",
            "email": "cathy@example.com",
            "risk_profile": "Aggressive",
        },
    )
    assert post_resp.status_code == 403

    get_resp = client.get(
        "/v1/clients",
        headers={"Authorization": f"Bearer {_CLIENT_JWT}"},
    )
    assert get_resp.status_code == 403


def test_empty_client_list_returns_200_with_no_items(client, mock_supabase):
    """GET /v1/clients returns 200 with empty items and total 0 when no clients exist."""
    _setup_clients_supabase(mock_supabase)

    resp = client.get("/v1/clients", headers={"X-API-Key": _ADVISOR_A_KEY})

    assert resp.status_code == 200
    assert resp.json() == {"items": [], "total": 0, "page": 1, "limit": 20}


def test_empty_accessible_advisor_ids_returns_empty_page(client, mock_supabase):
    """When ctx.accessible_advisor_ids is empty, list_clients returns an empty page immediately."""
    _setup_clients_supabase(mock_supabase)
    app.dependency_overrides[require_staff] = lambda: AuthContext(
        user_id=_ADVISOR_A_ID,
        role="rm",
        firm_id=_FIRM_A_ID,
        accessible_advisor_ids=[],
    )

    resp = client.get("/v1/clients?page=2&limit=10", headers={"X-API-Key": _ADVISOR_A_KEY})

    assert resp.status_code == 200
    assert resp.json() == {"items": [], "total": 0, "page": 2, "limit": 10}


def test_list_clients_excludes_other_advisors_clients(client, mock_supabase):
    """A client belonging to another advisor is never included in GET /v1/clients."""
    _setup_clients_supabase(mock_supabase)

    resp_a = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_A_KEY},
        json={
            "full_name": "Advisor A Client",
            "pan": "ABCDE1234F",
            "mobile_number": "+91 90000 10001",
            "email": "a-client@example.com",
            "risk_profile": "Moderate",
        },
    )
    assert resp_a.status_code == 201

    resp_b = client.post(
        "/v1/clients",
        headers={"X-API-Key": _ADVISOR_B_KEY},
        json={
            "full_name": "Advisor B Client",
            "pan": "FGHIJ5678K",
            "mobile_number": "+91 90000 20002",
            "email": "b-client@example.com",
            "risk_profile": "Aggressive",
        },
    )
    assert resp_b.status_code == 201

    list_a = client.get("/v1/clients", headers={"X-API-Key": _ADVISOR_A_KEY})
    assert list_a.status_code == 200
    body_a = list_a.json()
    assert body_a["total"] == 1
    assert len(body_a["items"]) == 1
    assert body_a["items"][0]["full_name"] == "Advisor A Client"
    assert "pan" not in body_a["items"][0]
    assert "pan_hash" not in body_a["items"][0]


def test_delete_client_allowed_wrong_advisor_404_and_client_403(client, mock_supabase):
    """DELETE /v1/clients/{id}: allowed for accessible advisor, 404 for wrong advisor, 403 for client."""
    stored_clients = _setup_clients_supabase(mock_supabase)
    client_auth_id = str(uuid4())
    row_a = {
        "client_id": str(uuid4()),
        "advisor_id": _ADVISOR_A_ID,
        "firm_id": _FIRM_A_ID,
        "auth_user_id": client_auth_id,
        "full_name": "Delete Target",
        "email": "delete-target@example.com",
        "mobile_number": "+91 90000 30003",
        "risk_profile": "Moderate",
        "kyc_status": "Verified",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    stored_clients.append(row_a)

    # Client token -> 403
    resp_client = client.delete(
        f"/v1/clients/{row_a['client_id']}",
        headers={"Authorization": f"Bearer {_CLIENT_JWT}"},
    )
    assert resp_client.status_code == 403

    # Wrong advisor -> 404
    resp_other = client.delete(
        f"/v1/clients/{row_a['client_id']}",
        headers={"X-API-Key": _ADVISOR_B_KEY},
    )
    assert resp_other.status_code == 404
    assert len(stored_clients) == 1

    # Allowed advisor -> 200 and deletes dependent rows, client_profiles, and non-advisor auth user
    resp_ok = client.delete(
        f"/v1/clients/{row_a['client_id']}",
        headers={"X-API-Key": _ADVISOR_A_KEY},
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["status"] == "deleted"
    assert len(stored_clients) == 0
    mock_supabase.auth.admin.delete_user.assert_called_once_with(client_auth_id)
