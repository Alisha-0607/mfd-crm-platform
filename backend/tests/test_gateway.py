"""Unit and integration tests for FastAPI gateway endpoints."""

import hashlib
import hmac
from unittest.mock import MagicMock
from uuid import uuid4
import pytest
from app.config import settings
from app.security import hash_api_key


def test_health_endpoint(client):
    """Verify /health returns HTTP 200 and status ok."""
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_auth_missing_api_key(client):
    """Verify protected routes return 401 Unauthorized when X-API-Key is omitted."""
    response = client.get("/v1/clients")
    assert response.status_code == 401
    assert "Missing X-API-Key" in response.json()["detail"]


def test_auth_wrong_api_key(client, mock_supabase):
    """Verify protected routes return 401 when an invalid/inactive API key is provided."""
    # Mock supabase api_keys query returning empty data
    query_chain = MagicMock()
    query_chain.select.return_value = query_chain
    query_chain.eq.return_value = query_chain
    query_chain.limit.return_value = query_chain
    query_chain.execute.return_value = MagicMock(data=[])
    mock_supabase.table.return_value = query_chain

    response = client.get("/v1/clients", headers={"X-API-Key": "invalid-wrong-key"})
    assert response.status_code == 401
    assert "Invalid or inactive API key" in response.json()["detail"]


def test_webhook_verification_success(client, monkeypatch):
    """Verify Meta webhook challenge verification returns challenge on token match."""
    test_verify_token = "valid_verify_token_123"
    monkeypatch.setattr(settings, "WHATSAPP_VERIFY_TOKEN", test_verify_token)

    response = client.get(
        "/v1/webhooks/whatsapp",
        params={
            "hub.mode": "subscribe",
            "hub.verify_token": test_verify_token,
            "hub.challenge": "challenge_string_abc",
        },
    )
    assert response.status_code == 200
    assert response.text == "challenge_string_abc"


def test_webhook_verification_failure(client, monkeypatch):
    """Verify Meta webhook challenge fails with 403 on token mismatch."""
    monkeypatch.setattr(settings, "WHATSAPP_VERIFY_TOKEN", "valid_verify_token_123")

    response = client.get(
        "/v1/webhooks/whatsapp",
        params={
            "hub.mode": "subscribe",
            "hub.verify_token": "wrong_token",
            "hub.challenge": "challenge_string_abc",
        },
    )
    assert response.status_code == 403


def test_webhook_post_hmac_verification(client, monkeypatch):
    """Verify incoming webhook POST payload signature verification."""
    secret = "test_app_secret"
    monkeypatch.setattr(settings, "WHATSAPP_APP_SECRET", secret)
    payload_body = b'{"object": "whatsapp_business_account"}'

    # 1. Without header -> 403
    resp_no_header = client.post("/v1/webhooks/whatsapp", content=payload_body)
    assert resp_no_header.status_code == 403

    # 2. With wrong signature -> 403
    resp_wrong_sig = client.post(
        "/v1/webhooks/whatsapp",
        content=payload_body,
        headers={"X-Hub-Signature-256": "sha256=invalidhexcode"},
    )
    assert resp_wrong_sig.status_code == 403

    # 3. With valid signature -> 200
    valid_sig = "sha256=" + hmac.new(secret.encode("utf-8"), payload_body, hashlib.sha256).hexdigest()
    resp_valid = client.post(
        "/v1/webhooks/whatsapp",
        content=payload_body,
        headers={"X-Hub-Signature-256": valid_sig},
    )
    assert resp_valid.status_code == 200
    assert resp_valid.json()["status"] == "ok"


def test_portfolio_summary_calculation(client, mock_supabase):
    """
    Verify portfolio valuation calculation: total value = sum(total_units * current_nav).
    Database interactions are fully mocked.
    """
    advisor_id = str(uuid4())
    client_id = str(uuid4())
    valid_key = "test-secret-api-key"
    key_hash = hash_api_key(valid_key)

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": str(uuid4()), "advisor_id": advisor_id, "is_active": True}]
            )
        elif table_name == "client_profiles":
            # Verification of client ownership
            mock_builder.execute.return_value = MagicMock(
                data=[{"client_id": client_id, "advisor_id": advisor_id}]
            )
        elif table_name == "mutual_fund_holdings":
            # Mock holdings list
            mock_builder.execute.return_value = MagicMock(
                data=[
                    {
                        "holding_id": str(uuid4()),
                        "client_id": client_id,
                        "folio_number": "FOLIO-001",
                        "isin": "INF123456789",
                        "amc_code": "HDFC",
                        "scheme_name": "HDFC Top 100 Fund",
                        "total_units": 150.50,
                        "current_nav": 40.00,
                        "valuation_timestamp": "2026-11-13T20:00:00Z",
                        "created_at": "2026-11-13T20:00:00Z",
                        "updated_at": "2026-11-13T20:00:00Z",
                    },
                    {
                        "holding_id": str(uuid4()),
                        "client_id": client_id,
                        "folio_number": "FOLIO-002",
                        "isin": "INF987654321",
                        "amc_code": "ICICI",
                        "scheme_name": "ICICI Prudential Bluechip",
                        "total_units": 50.00,
                        "current_nav": 100.25,
                        "valuation_timestamp": "2026-11-13T20:00:00Z",
                        "created_at": "2026-11-13T20:00:00Z",
                        "updated_at": "2026-11-13T20:00:00Z",
                    },
                ]
            )
        return mock_builder

    mock_supabase.table.side_effect = table_router

    # Expected calculation: (150.50 * 40.00) + (50.00 * 100.25) = 6020.0 + 5012.5 = 11032.50
    response = client.get(
        f"/v1/clients/{client_id}/portfolio-summary",
        headers={"X-API-Key": valid_key},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["client_id"] == client_id
    assert data["total_portfolio_value"] == 11032.5
    assert data["holdings_count"] == 2
    assert len(data["holdings"]) == 2


def test_stubs_search_and_agents(client, mock_supabase):
    """Verify WhatsApp agent endpoint runs successfully replacing the 501 stub."""
    advisor_id = str(uuid4())
    valid_key = "stub-test-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.update.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder
        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": str(uuid4()), "advisor_id": advisor_id, "is_active": True}]
            )
        elif table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[])
        elif table_name == "whatsapp_messages":
            mock_builder.execute.return_value = MagicMock(data=[{"id": str(uuid4())}])
        return mock_builder

    mock_supabase.table.side_effect = table_router
    headers = {"X-API-Key": valid_key}

    res_whatsapp = client.post(
        "/v1/agents/whatsapp/run",
        json={"from_number": "919999999999", "text": "hello"},
        headers=headers,
    )
    assert res_whatsapp.status_code == 200
    assert "response_text" in res_whatsapp.json()
