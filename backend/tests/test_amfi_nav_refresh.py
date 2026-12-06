"""Tests for the AMFI daily NAV refresh scheduled job and dashboard endpoint."""

import logging
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

import httpx
import pytest

from agents.orchestrator.scheduled import refresh_amfi_navs
from app.main import app
from app.security import AuthContext, hash_api_key, verify_api_key

FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "amfi_nav_sample.txt"


@pytest.fixture
def amfi_fixture_text() -> str:
    return FIXTURE_PATH.read_text(encoding="utf-8")


@pytest.fixture
def advisor_ids():
    return {
        "adv1": "11111111-1111-1111-1111-111111111111",
        "adv2": "22222222-2222-2222-2222-222222222222",
        "client1": "c1111111-1111-1111-1111-111111111111",
        "client2": "c2222222-2222-2222-2222-222222222222",
    }


@pytest.fixture
def mock_nav_db(mock_supabase, advisor_ids):
    """In-memory Supabase mock with holdings for two advisors."""
    old_ts = "2026-11-01T00:00:00+00:00"
    tables_data = {
        "api_keys": [
            {
                "id": str(uuid4()),
                "name": "Adv1 Key",
                "key_hash": hash_api_key("test-nav-key-adv1"),
                "advisor_id": advisor_ids["adv1"],
                "is_active": True,
            }
        ],
        "client_profiles": [
            {
                "client_id": advisor_ids["client1"],
                "advisor_id": advisor_ids["adv1"],
                "full_name": "Ramesh Gupta",
            },
            {
                "client_id": advisor_ids["client2"],
                "advisor_id": advisor_ids["adv2"],
                "full_name": "Sita Verma",
            },
        ],
        "mutual_fund_holdings": [
            {
                "holding_id": "h1111111-1111-1111-1111-111111111111",
                "client_id": advisor_ids["client1"],
                "folio_number": "123456/78",
                "isin": "INF179K01BE2",
                "amc_code": "HDFC",
                "scheme_name": "HDFC Mid-Cap Opportunities Fund",
                "total_units": 100.0,
                "current_nav": 150.0,
                "valuation_timestamp": old_ts,
            },
            {
                "holding_id": "h2222222-2222-2222-2222-222222222222",
                "client_id": advisor_ids["client1"],
                "folio_number": "999999/00",
                "isin": "INF000000000",
                "amc_code": "OTHER",
                "scheme_name": "Unmatched Scheme",
                "total_units": 50.0,
                "current_nav": 42.5,
                "valuation_timestamp": old_ts,
            },
            {
                "holding_id": "h3333333-3333-3333-3333-333333333333",
                "client_id": advisor_ids["client2"],
                "folio_number": "555555/11",
                "isin": "INF846K01EW2",
                "amc_code": "AXIS",
                "scheme_name": "Axis Midcap Fund",
                "total_units": 75.0,
                "current_nav": 99.0,
                "valuation_timestamp": old_ts,
            },
        ],
    }

    def table_router(table_name: str):
        filters = {}
        in_filters = {}
        update_payload = None

        builder = MagicMock()

        def mock_select(*args, **kwargs):
            return builder

        def mock_eq(col, val):
            filters[col] = str(val)
            return builder

        def mock_in(col, vals):
            in_filters[col] = [str(v) for v in vals]
            return builder

        def mock_limit(val):
            return builder

        def mock_update(data):
            nonlocal update_payload
            update_payload = dict(data)
            return builder

        def mock_execute():
            rows = tables_data.get(table_name, [])
            matched = []
            for row in rows:
                ok = True
                for k, v in filters.items():
                    if str(row.get(k)) != v:
                        ok = False
                        break
                if not ok:
                    continue
                for k, vals in in_filters.items():
                    if str(row.get(k)) not in vals:
                        ok = False
                        break
                if ok:
                    matched.append(row)

            res = MagicMock()
            if update_payload is not None:
                for row in matched:
                    row.update(update_payload)
                res.data = [dict(r) for r in matched]
            else:
                res.data = [dict(r) for r in matched]
            return res

        builder.select.side_effect = mock_select
        builder.eq.side_effect = mock_eq
        builder.in_.side_effect = mock_in
        builder.limit.side_effect = mock_limit
        builder.update.side_effect = mock_update
        builder.execute.side_effect = mock_execute
        return builder

    mock_supabase.table.side_effect = table_router
    return tables_data


def test_amfi_nav_refresh_updates_matching_isins(
    mock_nav_db, advisor_ids, amfi_fixture_text
):
    fake_response = MagicMock()
    fake_response.text = amfi_fixture_text
    fake_response.raise_for_status.return_value = None

    with patch("agents.orchestrator.scheduled.httpx.get", return_value=fake_response):
        result = refresh_amfi_navs(advisor_ids["adv1"])

    assert result["status"] == "completed"
    assert result["matched"] == 1
    assert result["updated"] == 1

    holdings = mock_nav_db["mutual_fund_holdings"]
    # Advisor 1's matching ISIN updated
    assert holdings[0]["current_nav"] == pytest.approx(185.4230)
    assert holdings[0]["valuation_timestamp"] == "2026-12-04T00:00:00+00:00"
    # Advisor 1's non-matching ISIN unchanged
    assert holdings[1]["current_nav"] == pytest.approx(42.5)
    assert holdings[1]["valuation_timestamp"] == "2026-11-01T00:00:00+00:00"
    # Advisor 2's holding untouched
    assert holdings[2]["current_nav"] == pytest.approx(99.0)
    assert holdings[2]["valuation_timestamp"] == "2026-11-01T00:00:00+00:00"


def test_amfi_nav_refresh_download_failure_keeps_old_values(
    mock_nav_db, advisor_ids, caplog
):
    with caplog.at_level(logging.WARNING, logger="agents.orchestrator.scheduled"):
        with patch(
            "agents.orchestrator.scheduled.httpx.get",
            side_effect=httpx.ConnectError("Network unreachable"),
        ):
            result = refresh_amfi_navs(advisor_ids["adv1"])

    assert result["status"] == "skipped"
    assert result["reason"] == "download_failed"
    assert result["updated"] == 0
    assert any("could not download" in rec.message.lower() for rec in caplog.records)

    holdings = mock_nav_db["mutual_fund_holdings"]
    assert holdings[0]["current_nav"] == pytest.approx(150.0)
    assert holdings[0]["valuation_timestamp"] == "2026-11-01T00:00:00+00:00"


def test_amfi_nav_refresh_parse_failure_keeps_old_values(
    mock_nav_db, advisor_ids, caplog
):
    fake_response = MagicMock()
    fake_response.text = "<html><body>Service Unavailable</body></html>"
    fake_response.raise_for_status.return_value = None

    with caplog.at_level(logging.WARNING, logger="agents.orchestrator.scheduled"):
        with patch("agents.orchestrator.scheduled.httpx.get", return_value=fake_response):
            result = refresh_amfi_navs(advisor_ids["adv1"])

    assert result["status"] == "skipped"
    assert result["reason"] == "parse_failed"
    assert result["updated"] == 0
    assert any("could not parse" in rec.message.lower() for rec in caplog.records)

    holdings = mock_nav_db["mutual_fund_holdings"]
    assert holdings[0]["current_nav"] == pytest.approx(150.0)
    assert holdings[0]["valuation_timestamp"] == "2026-11-01T00:00:00+00:00"


def test_dashboard_refresh_navs_endpoint_staff_only(
    client, mock_nav_db, advisor_ids, amfi_fixture_text
):
    fake_response = MagicMock()
    fake_response.text = amfi_fixture_text
    fake_response.raise_for_status.return_value = None

    # Staff user succeeds
    with patch("agents.orchestrator.scheduled.httpx.get", return_value=fake_response):
        resp = client.post(
            "/v1/dashboard/refresh-navs",
            headers={"X-API-Key": "test-nav-key-adv1"},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "completed"
    assert body["updated"] == 1
    assert mock_nav_db["mutual_fund_holdings"][0]["current_nav"] == pytest.approx(185.4230)

    # Client role is forbidden
    app.dependency_overrides[verify_api_key] = lambda: AuthContext(
        user_id=advisor_ids["client1"],
        role="client",
        firm_id=None,
        accessible_advisor_ids=[],
        client_id=advisor_ids["client1"],
    )
    resp_client = client.post("/v1/dashboard/refresh-navs")
    assert resp_client.status_code == 403
