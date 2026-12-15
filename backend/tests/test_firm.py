"""Tests for GET /v1/firm/overview RBAC, aggregation, and empty firm handling."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from app.main import app
from app.security import (
    AuthContext,
    clear_api_key_cache,
    clear_token_cache,
    hash_api_key,
    verify_api_key,
)

_FIRM_ID = str(uuid4())
_ADMIN_ADVISOR_ID = str(uuid4())
_OPS_ADVISOR_ID = str(uuid4())
_COMPLIANCE_ADVISOR_ID = str(uuid4())
_SOLO_ADVISOR_ID = str(uuid4())
_RM_ADVISOR_ID = str(uuid4())
_BRANCH_HEAD_ID = str(uuid4())
_PLATFORM_ADMIN_ID = str(uuid4())
_LEGACY_ADMIN_ID = str(uuid4())
_CLIENT_USER_ID = str(uuid4())
_CLIENT_1_ID = str(uuid4())
_CLIENT_2_ID = str(uuid4())

_KEYS = {
    "firm_admin": ("key-firm-admin", _ADMIN_ADVISOR_ID),
    "ops": ("key-ops", _OPS_ADVISOR_ID),
    "compliance": ("key-compliance", _COMPLIANCE_ADVISOR_ID),
    "solo": ("key-solo", _SOLO_ADVISOR_ID),
    "rm": ("key-rm", _RM_ADVISOR_ID),
    "branch_head": ("key-branch-head", _BRANCH_HEAD_ID),
    "platform_admin": ("key-platform-admin", _PLATFORM_ADMIN_ID),
    "admin": ("key-legacy-admin", _LEGACY_ADMIN_ID),
}
_CLIENT_KEY = "key-client"


def _make_firm_supabase_mock(*, empty_firm: bool = False):
    """Build a Supabase mock for firm overview and RBAC tests."""
    mock = MagicMock()
    current_month = datetime.now(timezone.utc).strftime("%Y-%m")

    key_hash_to_advisor = {
        hash_api_key(raw_key): adv_id for raw_key, adv_id in _KEYS.values()
    }
    advisor_rows_by_id = {
        _ADMIN_ADVISOR_ID: {
            "id": _ADMIN_ADVISOR_ID,
            "full_name": "Asha Mehta",
            "role": "firm_admin",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": None,
        },
        _OPS_ADVISOR_ID: {
            "id": _OPS_ADVISOR_ID,
            "full_name": "Rohan Kapoor",
            "role": "ops",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": None,
        },
        _COMPLIANCE_ADVISOR_ID: {
            "id": _COMPLIANCE_ADVISOR_ID,
            "full_name": "Neha Iyer",
            "role": "compliance",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": None,
        },
        _SOLO_ADVISOR_ID: {
            "id": _SOLO_ADVISOR_ID,
            "full_name": "Vikram Rao",
            "role": "solo",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": None,
        },
        _RM_ADVISOR_ID: {
            "id": _RM_ADVISOR_ID,
            "full_name": "Karan Shah",
            "role": "rm",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": _BRANCH_HEAD_ID,
        },
        _BRANCH_HEAD_ID: {
            "id": _BRANCH_HEAD_ID,
            "full_name": "Priya Nair",
            "role": "branch_head",
            "firm_id": _FIRM_ID,
            "parent_advisor_id": None,
        },
        _PLATFORM_ADMIN_ID: {
            "id": _PLATFORM_ADMIN_ID,
            "full_name": "Platform Admin",
            "role": "platform_admin",
            "firm_id": None,
            "parent_advisor_id": None,
        },
        _LEGACY_ADMIN_ID: {
            "id": _LEGACY_ADMIN_ID,
            "full_name": "Legacy Admin",
            "role": "admin",
            "firm_id": None,
            "parent_advisor_id": None,
        },
    }

    firm_advisors = (
        []
        if empty_firm
        else [
            advisor_rows_by_id[_ADMIN_ADVISOR_ID],
            advisor_rows_by_id[_OPS_ADVISOR_ID],
            advisor_rows_by_id[_RM_ADVISOR_ID],
        ]
    )

    client_rows = (
        []
        if empty_firm
        else [
            {"client_id": _CLIENT_1_ID, "advisor_id": _ADMIN_ADVISOR_ID},
            {"client_id": _CLIENT_2_ID, "advisor_id": _RM_ADVISOR_ID},
        ]
    )

    holding_rows = (
        []
        if empty_firm
        else [
            {"client_id": _CLIENT_1_ID, "total_units": 100.0, "current_nav": 50.0},
            {"client_id": _CLIENT_2_ID, "total_units": 200.0, "current_nav": 25.0},
        ]
    )

    commission_rows = (
        []
        if empty_firm
        else [
            {
                "advisor_id": _ADMIN_ADVISOR_ID,
                "commission_type": "trail",
                "amount": 1500.0,
                "period": current_month,
            },
            {
                "advisor_id": _RM_ADVISOR_ID,
                "commission_type": "upfront",
                "amount": 2500.0,
                "period": current_month,
            },
            {
                "advisor_id": _RM_ADVISOR_ID,
                "commission_type": "clawback",
                "amount": 500.0,
                "period": current_month,
            },
            {
                "advisor_id": _RM_ADVISOR_ID,
                "commission_type": "trail",
                "amount": 9999.0,
                "period": "2020-01",
            },
        ]
    )

    def _base_builder():
        builder = MagicMock()
        for method in (
            "select",
            "eq",
            "neq",
            "in_",
            "gte",
            "lte",
            "order",
            "range",
            "limit",
            "insert",
            "update",
            "upsert",
        ):
            getattr(builder, method).return_value = builder
        builder.execute.return_value = MagicMock(data=[], count=0)
        return builder

    def table_router(table_name: str):
        builder = _base_builder()

        if table_name == "api_keys":
            def _eq(col, val):
                if col == "key_hash":
                    adv_id = key_hash_to_advisor.get(val)
                    if adv_id:
                        builder.execute.return_value = MagicMock(
                            data=[{"id": f"k-{adv_id}", "advisor_id": adv_id, "is_active": True}]
                        )
                    else:
                        builder.execute.return_value = MagicMock(data=[])
                return builder

            builder.eq.side_effect = _eq
            return builder

        if table_name == "advisors":
            def _eq(col, val):
                if col == "id":
                    row = advisor_rows_by_id.get(val)
                    builder.execute.return_value = MagicMock(data=[row] if row else [])
                elif col == "firm_id":
                    builder.execute.return_value = MagicMock(data=firm_advisors)
                return builder

            def _in(col, vals):
                if col == "id":
                    matched = [
                        r for r in firm_advisors if r["id"] in set(vals)
                    ]
                    builder.execute.return_value = MagicMock(data=matched)
                return builder

            builder.eq.side_effect = _eq
            builder.in_.side_effect = _in
            return builder

        if table_name == "firms":
            builder.execute.return_value = MagicMock(
                data=[{"id": _FIRM_ID, "name": "Apex Wealth Partners"}]
            )
            return builder

        if table_name == "client_profiles":
            def _eq(col, val):
                if col == "auth_user_id" and val == _CLIENT_USER_ID:
                    builder.execute.return_value = MagicMock(
                        data=[{"client_id": _CLIENT_1_ID, "advisor_id": _ADMIN_ADVISOR_ID}]
                    )
                else:
                    builder.execute.return_value = MagicMock(data=[])
                return builder

            def _in(col, vals):
                if col == "advisor_id":
                    allowed = set(vals)
                    builder.execute.return_value = MagicMock(
                        data=[r for r in client_rows if r["advisor_id"] in allowed]
                    )
                return builder

            builder.eq.side_effect = _eq
            builder.in_.side_effect = _in
            return builder

        if table_name == "mutual_fund_holdings":
            def _in(col, vals):
                if col == "client_id":
                    allowed = set(vals)
                    builder.execute.return_value = MagicMock(
                        data=[r for r in holding_rows if r["client_id"] in allowed]
                    )
                return builder

            builder.in_.side_effect = _in
            return builder

        if table_name == "commission_records":
            def _in(col, vals):
                if col == "advisor_id":
                    allowed = set(vals)
                    builder.execute.return_value = MagicMock(
                        data=[r for r in commission_rows if r["advisor_id"] in allowed]
                    )
                return builder

            builder.in_.side_effect = _in
            return builder

        return builder

    mock.table.side_effect = table_router
    return mock


@pytest.fixture(autouse=True)
def _clear_caches():
    clear_api_key_cache()
    clear_token_cache()
    yield
    clear_api_key_cache()
    clear_token_cache()


def _patch_supabase(monkeypatch, sb):
    monkeypatch.setattr("app.db.supabase", sb)
    monkeypatch.setattr("app.security.supabase", sb)
    monkeypatch.setattr("app.routers.firm.supabase", sb)


@pytest.mark.parametrize("role", ["firm_admin", "ops", "compliance"])
def test_firm_overview_allowed_roles(client, monkeypatch, role):
    """firm_admin, ops, and compliance receive 200 with firm name, advisors, and totals."""
    sb = _make_firm_supabase_mock(empty_firm=False)
    _patch_supabase(monkeypatch, sb)

    raw_key, _ = _KEYS[role]
    resp = client.get("/v1/firm/overview", headers={"X-API-Key": raw_key})
    assert resp.status_code == 200, resp.text

    body = resp.json()
    assert body["firm_name"] == "Apex Wealth Partners"
    assert body["firm_id"] == _FIRM_ID

    assert len(body["advisors"]) == 3
    by_name = {a["name"]: a for a in body["advisors"]}

    assert by_name["Asha Mehta"]["role"] == "firm_admin"
    assert by_name["Asha Mehta"]["client_count"] == 1
    assert by_name["Asha Mehta"]["total_aum"] == 5000.0
    assert by_name["Asha Mehta"]["commission_this_month"] == 1500.0

    assert by_name["Karan Shah"]["role"] == "rm"
    assert by_name["Karan Shah"]["client_count"] == 1
    assert by_name["Karan Shah"]["total_aum"] == 5000.0
    assert by_name["Karan Shah"]["commission_this_month"] == 2000.0

    assert by_name["Rohan Kapoor"]["role"] == "ops"
    assert by_name["Rohan Kapoor"]["client_count"] == 0
    assert by_name["Rohan Kapoor"]["total_aum"] == 0.0
    assert by_name["Rohan Kapoor"]["commission_this_month"] == 0.0

    assert body["totals"] == {
        "advisor_count": 3,
        "client_count": 2,
        "total_aum": 10000.0,
        "commission_this_month": 3500.0,
    }


@pytest.mark.parametrize(
    "role", ["solo", "rm", "branch_head", "platform_admin", "admin"]
)
def test_firm_overview_forbidden_roles(client, monkeypatch, role):
    """Non-firm-wide staff and platform admins receive 403."""
    sb = _make_firm_supabase_mock(empty_firm=False)
    _patch_supabase(monkeypatch, sb)

    raw_key, _ = _KEYS[role]
    resp = client.get("/v1/firm/overview", headers={"X-API-Key": raw_key})
    assert resp.status_code == 403, resp.text


def test_firm_overview_forbidden_for_client_role(client, monkeypatch):
    """Client role receives 403 on GET /v1/firm/overview."""
    sb = _make_firm_supabase_mock(empty_firm=False)
    _patch_supabase(monkeypatch, sb)

    app.dependency_overrides[verify_api_key] = lambda: AuthContext(
        user_id=_CLIENT_USER_ID,
        role="client",
        firm_id=None,
        accessible_advisor_ids=[_ADMIN_ADVISOR_ID],
        client_id=_CLIENT_1_ID,
    )
    resp = client.get("/v1/firm/overview")
    assert resp.status_code == 403, resp.text


def test_firm_overview_missing_auth_returns_401(client):
    """Unauthenticated request returns 401."""
    resp = client.get("/v1/firm/overview")
    assert resp.status_code == 401, resp.text


def test_firm_overview_empty_firm(client, monkeypatch):
    """Empty firm (no accessible advisors) returns 200 with empty list and zero totals."""
    sb = _make_firm_supabase_mock(empty_firm=True)
    _patch_supabase(monkeypatch, sb)

    app.dependency_overrides[verify_api_key] = lambda: AuthContext(
        user_id=_ADMIN_ADVISOR_ID,
        role="firm_admin",
        firm_id=_FIRM_ID,
        accessible_advisor_ids=[],
    )
    resp = client.get("/v1/firm/overview")
    assert resp.status_code == 200, resp.text

    body = resp.json()
    assert body["firm_name"] == "Apex Wealth Partners"
    assert body["advisors"] == []
    assert body["totals"] == {
        "advisor_count": 0,
        "client_count": 0,
        "total_aum": 0.0,
        "commission_this_month": 0.0,
    }
