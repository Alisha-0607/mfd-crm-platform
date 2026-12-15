"""Tests for POST /v1/auth/register-firm."""

from __future__ import annotations

from unittest.mock import MagicMock
from uuid import uuid4


def _make_chain(data):
    builder = MagicMock()
    for method in ("select", "eq", "limit", "insert", "update"):
        getattr(builder, method).return_value = builder
    builder.execute.return_value = MagicMock(data=data)
    return builder


def test_register_firm_creates_firm_and_firm_admin_for_caller_only(client, mock_supabase):
    caller_id = str(uuid4())
    new_firm_id = str(uuid4())

    mock_supabase.auth.get_user.return_value = MagicMock(
        user=MagicMock(id=caller_id)
    )

    firms_table = _make_chain(
        [{"id": new_firm_id, "name": "Acme Wealth", "is_active": True}]
    )
    advisors_select_chain = _make_chain(
        [{"id": caller_id, "role": "solo", "firm_id": None}]
    )
    advisors_update_chain = _make_chain(
        [{"id": caller_id, "firm_id": new_firm_id, "role": "firm_admin"}]
    )

    advisors_table = MagicMock()
    advisors_table.select.return_value = advisors_select_chain
    advisors_table.update.return_value = advisors_update_chain

    def table_router(name: str):
        if name == "firms":
            return firms_table
        if name == "advisors":
            return advisors_table
        return _make_chain([])

    mock_supabase.table.side_effect = table_router

    response = client.post(
        "/v1/auth/register-firm",
        headers={"Authorization": "Bearer caller-jwt-token"},
        json={
            "firm_name": "Acme Wealth",
            "firm_id": str(uuid4()),  # ignored even if supplied
            "role": "platform_admin",  # ignored even if supplied
        },
    )

    assert response.status_code == 201
    assert response.json() == {
        "firm_id": new_firm_id,
        "firm_name": "Acme Wealth",
        "role": "firm_admin",
    }

    firms_table.insert.assert_called_once_with(
        {"name": "Acme Wealth", "is_active": True}
    )
    advisors_table.update.assert_called_once_with(
        {"firm_id": new_firm_id, "role": "firm_admin"}
    )
    advisors_update_chain.eq.assert_called_once_with("id", caller_id)


def test_register_firm_client_token_gets_403(client, mock_supabase):
    client_user_id = str(uuid4())
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    mock_supabase.auth.get_user.return_value = MagicMock(
        user=MagicMock(id=client_user_id)
    )

    firms_table = _make_chain([])
    advisors_table = _make_chain([])
    client_profiles_table = _make_chain(
        [{"client_id": client_id, "advisor_id": advisor_id}]
    )

    def table_router(name: str):
        if name == "firms":
            return firms_table
        if name == "advisors":
            return advisors_table
        if name == "client_profiles":
            return client_profiles_table
        return _make_chain([])

    mock_supabase.table.side_effect = table_router

    response = client.post(
        "/v1/auth/register-firm",
        headers={"Authorization": "Bearer client-jwt-token"},
        json={"firm_name": "Unauthorized Firm"},
    )

    assert response.status_code == 403
    firms_table.insert.assert_not_called()


def test_register_firm_rejects_user_already_in_a_firm(client, mock_supabase):
    caller_id = str(uuid4())
    existing_firm_id = str(uuid4())

    mock_supabase.auth.get_user.return_value = MagicMock(
        user=MagicMock(id=caller_id)
    )

    firms_table = _make_chain([])
    advisors_table = _make_chain(
        [{"id": caller_id, "role": "rm", "firm_id": existing_firm_id}]
    )

    def table_router(name: str):
        if name == "firms":
            return firms_table
        if name == "advisors":
            return advisors_table
        return _make_chain([])

    mock_supabase.table.side_effect = table_router

    response = client.post(
        "/v1/auth/register-firm",
        headers={"Authorization": "Bearer rm-jwt-token"},
        json={"firm_name": "Another Firm"},
    )

    assert response.status_code == 409
    firms_table.insert.assert_not_called()
