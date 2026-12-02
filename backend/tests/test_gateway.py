"""Unit and integration tests for FastAPI gateway endpoints."""

from unittest.mock import MagicMock
from uuid import uuid4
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


def test_portfolio_summary_calculation(client, mock_supabase):
    """
    Verify portfolio valuation calculation: total value = sum(total_units * current_nav).
    Database interactions are fully mocked.
    """
    advisor_id = str(uuid4())
    client_id = str(uuid4())
    valid_key = "test-secret-api-key"
    hash_api_key(valid_key)

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.in_.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": str(uuid4()), "advisor_id": advisor_id, "is_active": True}]
            )
        elif table_name == "advisors":
            # Login lookup: a solo advisor with no firm sees only their own data
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": advisor_id, "role": "solo", "firm_id": None}]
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
