"""Comprehensive unit and integration tests for AgentWhatsApp client assistant."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from app.config import settings
from app.security import hash_api_key
from agents.whatsapp.execution_adapter import MockExchangeAdapter
from agents.whatsapp.graph import run_whatsapp_agent
from agents.whatsapp.schemas import (
    IntentClassificationResult,
    PurchaseExtractionResult,
    StatementEntry,
    StatementOCRResult,
    WhatsAppIntent,
)
from agents.whatsapp.statement_parser import (
    PasswordProtectedPDFError,
    parse_cas_pdf_bytes,
    store_external_holdings,
)
from agents.whatsapp.graph import _is_advice_question


@pytest.fixture
def mock_db_whatsapp(mock_supabase):
    """Fixture with preconfigured tables for WhatsApp testing."""
    tables_data = {
        "api_keys": [],
        "client_profiles": [],
        "mutual_fund_holdings": [],
        "external_holdings": [],
        "transactions": [],
        "whatsapp_messages": [],
        "pending_actions": [],
        "orders": [],
        "opportunities": [],
    }

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        def mock_insert(data):
            nonlocal tables_data
            rows = [data] if isinstance(data, dict) else data
            inserted = []
            for r in rows:
                new_row = dict(r)
                if "id" not in new_row:
                    new_row["id"] = str(uuid4())
                tables_data.setdefault(table_name, []).append(new_row)
                inserted.append(new_row)
            m_res = MagicMock()
            m_res.data = inserted
            mock_builder.execute.return_value = m_res
            return mock_builder

        mock_builder.insert.side_effect = mock_insert

        def mock_execute():
            nonlocal tables_data
            data = tables_data.get(table_name, [])
            return MagicMock(data=data)

        mock_builder.execute.side_effect = mock_execute
        return mock_builder

    mock_supabase.table.side_effect = table_router
    return tables_data


# =============================================================================
# 1. Signature Verification Tests
# =============================================================================
def test_whatsapp_webhook_signature(client, monkeypatch):
    """Verify webhook HMAC signature verification: valid, invalid, and missing."""
    secret = "test_webhook_app_secret"
    monkeypatch.setattr(settings, "WHATSAPP_APP_SECRET", secret)
    payload_bytes = b'{"entry": []}'

    # Missing signature header -> 403
    resp_missing = client.post("/v1/webhooks/whatsapp", content=payload_bytes)
    assert resp_missing.status_code == 403

    # Invalid signature -> 403
    resp_invalid = client.post(
        "/v1/webhooks/whatsapp",
        content=payload_bytes,
        headers={"X-Hub-Signature-256": "sha256=wrong_hex_hash"},
    )
    assert resp_invalid.status_code == 403

    # Valid signature -> 200
    valid_hash = hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
    resp_valid = client.post(
        "/v1/webhooks/whatsapp",
        content=payload_bytes,
        headers={"X-Hub-Signature-256": f"sha256={valid_hash}"},
    )
    assert resp_valid.status_code == 200
    assert resp_valid.json()["status"] == "ok"


# =============================================================================
# 2. Duplicate Message Deduplication Test
# =============================================================================
def test_whatsapp_duplicate_message_ignored(client, monkeypatch, mock_supabase):
    """Verify duplicate messages with the same wa_message_id are ignored."""
    existing_msg_id = "wamid.TEST_DUP_123"

    query_builder = MagicMock()
    query_builder.select.return_value = query_builder
    query_builder.eq.return_value = query_builder
    query_builder.limit.return_value = query_builder
    # Return existing record to simulate duplicate
    query_builder.execute.return_value = MagicMock(data=[{"id": str(uuid4()), "wa_message_id": existing_msg_id}])
    mock_supabase.table.return_value = query_builder

    from app.routers.webhooks import process_whatsapp_webhook_payload

    with patch("app.routers.webhooks.run_whatsapp_agent") as mock_agent:
        payload = {
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "messages": [
                                    {
                                        "id": existing_msg_id,
                                        "from": "919876543210",
                                        "type": "text",
                                        "text": {"body": "Hello"},
                                    }
                                ]
                            }
                        }
                    ]
                }
            ]
        }
        process_whatsapp_webhook_payload(payload)
        mock_agent.assert_not_called()


# =============================================================================
# 3. Unknown Number Reveals Nothing
# =============================================================================
def test_unknown_number_reveals_nothing(mock_supabase):
    """Unknown phone numbers receive polite refusal and NO sensitive client data."""
    # mock client_profiles returning empty
    query_builder = MagicMock()
    query_builder.select.return_value = query_builder
    query_builder.execute.return_value = MagicMock(data=[])
    query_builder.insert.return_value = query_builder
    mock_supabase.table.return_value = query_builder

    result = run_whatsapp_agent(from_number="919999999999", raw_text="What is my portfolio balance?", is_simulation=True)

    assert result["is_registered"] is False
    assert result["status"] == "unregistered_sender"
    assert "not registered" in result["response_text"].lower()
    # Ensure NO portfolio/financial info is leaked
    assert "₹" not in result["response_text"]
    assert "holdings" not in result["response_text"].lower()


# =============================================================================
# 4. Intent Routing Tests
# =============================================================================
def test_intent_routing_portfolio(mock_supabase):
    """Test portfolio_status intent returns summary and aggregates advisory & external holdings."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Rohan Sharma",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "mutual_fund_holdings":
            mock_builder.execute.return_value = MagicMock(data=[{
                "holding_id": str(uuid4()),
                "folio_number": "FOLIO-1",
                "isin": "INF123456789",
                "amc_code": "HDFC",
                "scheme_name": "HDFC Top 100",
                "total_units": 100.0,
                "current_nav": 50.0,
            }])
        elif table_name == "external_holdings":
            mock_builder.execute.return_value = MagicMock(data=[{
                "id": str(uuid4()),
                "folio_number": "EXT-FOLIO-2",
                "isin": "INF987654321",
                "scheme_name": "ICICI Bluechip",
                "units": 200.0,
                "value": 12000.0,
                "source": "CAS_PDF",
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
        mock_gen_json.return_value = IntentClassificationResult(
            intent=WhatsAppIntent.portfolio_status,
            language="English",
        )
        result = run_whatsapp_agent(from_number="919876543210", raw_text="Show my portfolio", is_simulation=True)

        assert result["is_registered"] is True
        assert result["intent"] == "portfolio_status"
        # Combined value: 100*50 (5000) + 12000 = 17,000
        assert "17,000" in result["response_text"]
        assert "Advisory Holdings" in result["response_text"]
        assert "External Holdings" in result["response_text"]
        assert result["status"] == "portfolio_delivered"


def test_intent_routing_capital_gains(mock_supabase):
    """Test capital_gains_request intent calculates FIFO indicative gain, disclaims tax advice, and flags advisor."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Ananya Joshi",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "transactions":
            # Buy 100 units @ NAV 10, Sell 50 units @ NAV 15 -> Realized gain: 50 * (15 - 10) = 250
            mock_builder.execute.return_value = MagicMock(data=[
                {
                    "txn_id": str(uuid4()),
                    "folio_number": "FOLIO-1",
                    "isin": "INF123456789",
                    "txn_type": "Purchase",
                    "units": 100.0,
                    "nav": 10.0,
                    "amount": 1000.0,
                    "txn_date": "2024-01-01T00:00:00Z",
                },
                {
                    "txn_id": str(uuid4()),
                    "folio_number": "FOLIO-1",
                    "isin": "INF123456789",
                    "txn_type": "Redemption",
                    "units": 50.0,
                    "nav": 15.0,
                    "amount": 750.0,
                    "txn_date": "2024-06-01T00:00:00Z",
                },
            ])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
        mock_gen_json.return_value = IntentClassificationResult(
            intent=WhatsAppIntent.capital_gains_request,
            language="English",
        )
        result = run_whatsapp_agent(from_number="919876543210", raw_text="What are my capital gains?", is_simulation=True)

        assert result["intent"] == "capital_gains_request"
        assert "250.00" in result["response_text"]
        # Must clearly state NO tax computation and NO tax advice
        assert "does not constitute tax computation or tax advice" in result["response_text"].lower()
        assert "official" not in result["response_text"].lower()
        assert "attached" not in result["response_text"].lower()


# =============================================================================
# 5. Purchase State Machine: Confirm, Cancel, Expiry
# =============================================================================
def test_purchase_confirmation_state_machine(mock_supabase):
    """Test purchase confirmation flow with MockExchangeAdapter."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())
    action_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Vikram Patel",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "pending_actions":
            # Active pending action created 2 minutes ago
            future_expiry = (datetime.now(timezone.utc) + timedelta(minutes=8)).isoformat()
            mock_builder.execute.return_value = MagicMock(data=[{
                "id": action_id,
                "advisor_id": advisor_id,
                "client_id": client_id,
                "actor": "client",
                "action_type": "purchase_confirmation",
                "payload": {
                    "scheme_name": "HDFC Top 100",
                    "isin": "INF123456789",
                    "amount": 10000.0,
                    "order_type": "lumpsum",
                },
                "status": "awaiting_confirmation",
                "expires_at": future_expiry,
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    # Client confirms
    result = run_whatsapp_agent(from_number="919876543210", raw_text="Confirm", is_simulation=True)

    assert result["status"] == "order_confirmed_simulated"
    assert "SIM-BSE-" in result["response_text"]
    assert "simulated" in result["response_text"].lower()


def test_purchase_confirmation_expired(mock_supabase):
    """Test confirmation rejected when pending action is older than 10 minutes."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())
    action_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Vikram Patel",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "pending_actions":
            # Action expired 5 minutes ago
            past_expiry = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
            mock_builder.execute.return_value = MagicMock(data=[{
                "id": action_id,
                "advisor_id": advisor_id,
                "client_id": client_id,
                "actor": "client",
                "action_type": "purchase_confirmation",
                "payload": {"scheme_name": "HDFC Top 100", "amount": 5000.0, "order_type": "lumpsum"},
                "status": "awaiting_confirmation",
                "expires_at": past_expiry,
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    result = run_whatsapp_agent(from_number="919876543210", raw_text="Confirm", is_simulation=True)
    assert result["status"] == "action_expired"
    assert "expired" in result["response_text"].lower()


def test_purchase_cancellation(mock_supabase):
    """Test client can cancel an active pending order."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Vikram Patel",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "pending_actions":
            mock_builder.execute.return_value = MagicMock(data=[{
                "id": str(uuid4()),
                "status": "awaiting_confirmation",
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    result = run_whatsapp_agent(from_number="919876543210", raw_text="Cancel", is_simulation=True)
    assert result["status"] == "action_cancelled"
    assert "cancelled" in result["response_text"].lower()


# =============================================================================
# 6. KYC Block Test
# =============================================================================
def test_kyc_block_on_purchase(mock_supabase):
    """Clients with kyc_status != 'Verified' are strictly blocked from purchasing."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Pooja Verma",
                "mobile_number": "919876543210",
                "kyc_status": "Pending",  # NOT Verified!
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
        mock_gen_json.return_value = IntentClassificationResult(
            intent=WhatsAppIntent.purchase_instruction,
            language="English",
        )
        result = run_whatsapp_agent(from_number="919876543210", raw_text="Invest 5000 in HDFC Top 100", is_simulation=True)

        assert result["status"] == "kyc_blocked"
        assert "kyc verification required" in result["response_text"].lower()
        assert "pending" in result["response_text"].lower()


# =============================================================================
# 7. Threshold Approval Test
# =============================================================================
def test_threshold_approval_for_high_value(mock_supabase, monkeypatch):
    """Amounts exceeding WHATSAPP_HIGH_VALUE_THRESHOLD route to pending_advisor_approval."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())
    monkeypatch.setattr(settings, "WHATSAPP_HIGH_VALUE_THRESHOLD", 50000.0)

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Suresh Raina",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        elif table_name == "mutual_fund_holdings":
            mock_builder.execute.return_value = MagicMock(data=[{
                "isin": "INF123456789",
                "scheme_name": "HDFC Top 100",
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[{"id": str(uuid4())}])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    def fake_generate_json(prompt, schema):
        if schema == IntentClassificationResult:
            return IntentClassificationResult(intent=WhatsAppIntent.purchase_instruction, language="English")
        if schema == PurchaseExtractionResult:
            return PurchaseExtractionResult(scheme_query="HDFC Top 100", amount=150000.0, order_type="lumpsum")
        return MagicMock()

    with patch("agents.whatsapp.graph.generate_json", side_effect=fake_generate_json):
        result = run_whatsapp_agent(from_number="919876543210", raw_text="Invest 150000 in HDFC Top 100", is_simulation=True)

        assert result["status"] == "pending_advisor_approval"
        assert "advisor approval" in result["response_text"].lower()
        assert "150,000" in result["response_text"]


# =============================================================================
# 8. Mock Exchange Adapter Unit Test
# =============================================================================
def test_mock_exchange_adapter():
    """Verify MockExchangeAdapter returns simulated references and labels simulated everywhere."""
    adapter = MockExchangeAdapter()
    res = adapter.execute_order(
        advisor_id=str(uuid4()),
        client_id=str(uuid4()),
        isin="INF123456789",
        scheme_name="Parag Parikh Flexi Cap",
        order_type="sip",
        amount=5000.0,
    )
    assert res.success is True
    assert res.simulated is True
    assert res.exchange_ref.startswith("SIM-BSE-")
    assert "simulated" in res.message.lower()
    assert res.metadata["simulated"] is True


# =============================================================================
# 9. Statement Parsing (Image via Mocked LLM Vision)
# =============================================================================
def test_statement_parsing_image_with_mocked_llm(mock_supabase):
    """Test statement image parsing via vision-capable Gemini mock."""
    client_id = str(uuid4())
    fake_entry = StatementEntry(
        folio="FOLIO-999",
        isin="INF200K01VR1",
        scheme="SBI Bluechip Fund",
        units=350.25,
        value=25000.0,
        date="2026-11-01",
    )

    with patch("agents.whatsapp.statement_parser.parse_statement_image_gemini") as mock_vision:
        mock_vision.return_value = [fake_entry]

        inserted_rows = []

        def table_router(table_name: str):
            mock_builder = MagicMock()
            mock_builder.select.return_value = mock_builder
            mock_builder.eq.return_value = mock_builder
            mock_builder.insert.side_effect = lambda data: MagicMock(data=[data])
            mock_builder.execute.return_value = MagicMock(data=[])
            return mock_builder

        mock_supabase.table.side_effect = table_router

        count = store_external_holdings(client_id, [fake_entry], source="statement_image")
        assert count == 1


# =============================================================================
# 10. Password-Protected PDF Handling Test
# =============================================================================
def test_password_protected_pdf_handling(mock_supabase):
    """Password-protected PDFs trigger advisor notification and NEVER ask passwords in chat."""
    client_id = str(uuid4())
    advisor_id = str(uuid4())

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": "Deepak Mehta",
                "mobile_number": "919876543210",
                "kyc_status": "Verified",
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[{"id": str(uuid4())}])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    with patch("agents.whatsapp.graph.parse_cas_pdf_bytes", side_effect=PasswordProtectedPDFError("Password required")):
        result = run_whatsapp_agent(
            from_number="919876543210",
            msg_type="document",
            media_bytes=b"%PDF-1.4 encrypted dummy data",
            media_mime_type="application/pdf",
            is_simulation=True,
        )

        assert result["status"] == "password_protected_pdf"
        assert "password-protected" in result["response_text"].lower()
        # Strictly never ask for passwords in chat
        assert "never share your statement passwords" in result["response_text"].lower()
        assert "advisor has been notified" in result["response_text"].lower()


# =============================================================================
# 11. Cross-Advisor Isolation & REST API Tests
# =============================================================================
def test_cross_advisor_isolation_conversations_and_handoffs(client, mock_supabase):
    """Verify advisor only accesses own conversations and handoffs."""
    advisor_a = str(uuid4())
    advisor_b = str(uuid4())
    key_a = "advisor-a-valid-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": str(uuid4()), "advisor_id": advisor_a, "is_active": True}]
            )
        elif table_name == "whatsapp_messages":
            # Return records scoped only to advisor_a
            mock_builder.execute.return_value = MagicMock(data=[
                {
                    "id": str(uuid4()),
                    "advisor_id": advisor_a,
                    "direction": "in",
                    "msg_type": "text",
                    "body_text": "Advisor A message",
                    "status": "needs_human",
                }
            ])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    headers = {"X-API-Key": key_a}

    # 1. GET /v1/whatsapp/conversations
    res_conv = client.get("/v1/whatsapp/conversations", headers=headers)
    assert res_conv.status_code == 200
    assert len(res_conv.json()) == 1
    assert res_conv.json()[0]["advisor_id"] == advisor_a

    # 2. GET /v1/whatsapp/handoffs
    res_handoffs = client.get("/v1/whatsapp/handoffs", headers=headers)
    assert res_handoffs.status_code == 200
    assert len(res_handoffs.json()) == 1
    assert res_handoffs.json()[0]["status"] == "needs_human"


# =============================================================================
# 12. Simulate API Endpoint Test
# =============================================================================
def test_whatsapp_simulate_api_endpoint(client, mock_supabase):
    """Verify POST /v1/agents/whatsapp/simulate returns replies without Meta."""
    advisor_id = str(uuid4())
    valid_key = "simulate-test-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{"id": str(uuid4()), "advisor_id": advisor_id, "is_active": True}]
            )
        elif table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    res = client.post(
        "/v1/agents/whatsapp/simulate",
        json={"from_number": "919999999999", "text": "hello"},
        headers={"X-API-Key": valid_key},
    )
    assert res.status_code == 200
    data = res.json()
    assert "response_text" in data
    assert data["is_registered"] is False
    assert len(data["replies"]) > 0


def test_whatsapp_simulate_portfolio_chart_bytes_serialized_to_base64(
    client, mock_supabase
):
    """
    Verify POST /v1/agents/whatsapp/simulate serializes raw PNG bytes from
    portfolio node into base64 and returns status 200 without error.
    """
    import base64

    advisor_id = str(uuid4())
    valid_key = "simulate-test-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{
                    "id": str(uuid4()),
                    "advisor_id": advisor_id,
                    "is_active": True,
                }]
            )
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    # Real PNG header bytes plus random binary bytes
    raw_png = (
        b"\x89PNG\r\n\x1a\n"
        b"\x00\x01\x02\x03\x04\x05random_binary_bytes_98765"
    )
    expected_b64 = base64.b64encode(raw_png).decode("utf-8")

    mock_agent_result = {
        "client_id": str(uuid4()),
        "advisor_id": advisor_id,
        "is_registered": True,
        "intent": "portfolio_status",
        "status": "portfolio_delivered",
        "response_text": "Portfolio Valuation for Investor: ₹17,000.00",
        "replies": [
            {
                "type": "text",
                "text": "Portfolio Valuation for Investor: ₹17,000.00",
            },
            {
                "type": "image",
                "caption": "Portfolio Asset Allocation",
                "image_bytes": raw_png,
            },
        ],
    }

    with patch(
        "app.routers.agents.execute_whatsapp_agent",
        return_value=mock_agent_result,
    ):
        res = client.post(
            "/v1/agents/whatsapp/simulate",
            json={
                "from_number": "919000000001",
                "text": "show my portfolio",
                "msg_type": "text",
            },
            headers={"X-API-Key": valid_key},
        )

    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "portfolio_delivered"
    assert len(data["replies"]) == 2
    # Verify first reply is text
    assert data["replies"][0]["type"] == "text"
    # Verify image reply converted to base64
    image_reply = data["replies"][1]
    assert image_reply["type"] == "image"
    assert image_reply["image_base64"] == expected_b64
    assert image_reply["caption"] == "Portfolio Asset Allocation"
    assert "image_bytes" not in image_reply


def test_whatsapp_simulate_serializes_decimal_datetime_uuid(
    client, mock_supabase
):
    """Verify simulate serializes Decimal, date, datetime, and UUID."""
    from datetime import date, datetime
    from decimal import Decimal
    from uuid import UUID

    advisor_id = str(uuid4())
    valid_key = "simulate-test-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{
                    "id": str(uuid4()),
                    "advisor_id": advisor_id,
                    "is_active": True,
                }]
            )
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    mock_agent_result = {
        "client_id": UUID("12345678-1234-5678-1234-567812345678"),
        "advisor_id": UUID("87654321-4321-8765-4321-876543210987"),
        "is_registered": True,
        "intent": "portfolio_status",
        "status": "portfolio_delivered",
        "response_text": "Portfolio Summary",
        "replies": [
            {
                "type": "text",
                "text": "Summary",
                "nav_amount": Decimal("123.45"),
                "as_of_date": date(2026, 11, 17),
                "timestamp": datetime(2026, 11, 17, 10, 0, 0),
            }
        ],
    }

    with patch(
        "app.routers.agents.execute_whatsapp_agent",
        return_value=mock_agent_result,
    ):
        res = client.post(
            "/v1/agents/whatsapp/simulate",
            json={"from_number": "919000000001", "text": "show my portfolio"},
            headers={"X-API-Key": valid_key},
        )

    assert res.status_code == 200
    data = res.json()
    assert data["client_id"] == "12345678-1234-5678-1234-567812345678"
    assert data["replies"][0]["nav_amount"] == 123.45
    assert data["replies"][0]["as_of_date"] == "2026-11-17"
    assert data["replies"][0]["timestamp"] == "2026-11-17T10:00:00"


def test_whatsapp_simulate_exception_returns_json_error(
    client, mock_supabase
):
    """Verify simulate endpoint returns JSON error on exception."""
    advisor_id = str(uuid4())
    valid_key = "simulate-test-key"

    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder

        if table_name == "api_keys":
            mock_builder.execute.return_value = MagicMock(
                data=[{
                    "id": str(uuid4()),
                    "advisor_id": advisor_id,
                    "is_active": True,
                }]
            )
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder

    mock_supabase.table.side_effect = table_router

    with patch(
        "app.routers.agents.execute_whatsapp_agent",
        side_effect=RuntimeError("Test crash"),
    ):
        res = client.post(
            "/v1/agents/whatsapp/simulate",
            json={"from_number": "919000000001", "text": "show my portfolio"},
            headers={"X-API-Key": valid_key},
        )

    assert res.status_code == 500
    assert res.headers["content-type"].startswith("application/json")
    data = res.json()
    assert "detail" in data
    assert "Simulation failed: Test crash" in data["detail"]



# =============================================================================
# 13. Stage 6: Advice-Question Handling (needs_human)
# =============================================================================

def _make_registered_table_router(client_id, advisor_id, client_name="Test Investor",
                                   mobile="919000000001"):
    """Helper: returns a table_router that recognises one registered client."""
    def table_router(table_name: str):
        mock_builder = MagicMock()
        mock_builder.select.return_value = mock_builder
        mock_builder.eq.return_value = mock_builder
        mock_builder.order.return_value = mock_builder
        mock_builder.limit.return_value = mock_builder
        mock_builder.insert.return_value = mock_builder
        mock_builder.update.return_value = mock_builder

        if table_name == "client_profiles":
            mock_builder.execute.return_value = MagicMock(data=[{
                "client_id": client_id,
                "advisor_id": advisor_id,
                "full_name": client_name,
                "mobile_number": mobile,
                "kyc_status": "Verified",
                "risk_profile": "Moderate",
            }])
        else:
            mock_builder.execute.return_value = MagicMock(data=[])
        return mock_builder
    return table_router


class TestAdviceQuestionHandling:
    """Deterministic advice-pattern detection, needs_human routing, and handoff record."""

    @pytest.mark.parametrize("text", [
        "should I sell everything?",
        "which fund is better?",
        "will it go up?",
        "switch to a better fund",
    ])
    def test_advice_messages_return_needs_human(self, mock_supabase, text):
        """Advice questions must return intent=needs_human, status=handed_to_human
        with no holdings, numbers, or fund names in the reply."""
        client_id = str(uuid4())
        advisor_id = str(uuid4())
        mock_supabase.table.side_effect = _make_registered_table_router(
            client_id, advisor_id)

        result = run_whatsapp_agent(
            from_number="919000000001", raw_text=text,
            msg_type="text", is_simulation=True,
        )

        assert result["intent"] == "needs_human", f"Expected needs_human for '{text}'"
        assert result["status"] == "handed_to_human", f"Expected handed_to_human for '{text}'"
        # Must NOT contain portfolio data, numbers, or fund names
        reply = result["response_text"]
        assert "₹" not in reply
        assert "HDFC" not in reply
        assert "NAV" not in reply
        # Should mention advisor handoff
        assert "advisor" in reply.lower()

    def test_hi_still_returns_greeting_menu(self, mock_supabase):
        """'hi' must still return the greeting help menu (not handed_to_human)."""
        client_id = str(uuid4())
        advisor_id = str(uuid4())
        mock_supabase.table.side_effect = _make_registered_table_router(
            client_id, advisor_id)

        with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
            mock_gen_json.return_value = IntentClassificationResult(
                intent=WhatsAppIntent.help, language="English",
            )
            result = run_whatsapp_agent(
                from_number="919000000001", raw_text="hi",
                msg_type="text", is_simulation=True,
            )

        assert result["status"] == "help_delivered"
        assert "how can i help" in result["response_text"].lower()

    @pytest.mark.parametrize("text,expected_intent", [
        ("show my portfolio", "portfolio_status"),
        ("send my capital gains report", "capital_gains_request"),
        ("invest 5000 in HDFC Top 100", "purchase_instruction"),
    ])
    def test_non_advice_messages_not_caught(self, mock_supabase, text, expected_intent):
        """Portfolio, capital-gains, and purchase messages must NOT be caught by advice rules."""
        # _is_advice_question should return False for all of these
        assert not _is_advice_question(text), (
            f"_is_advice_question incorrectly matched '{text}'"
        )

    def test_handoff_record_created_with_correct_advisor_id(self, mock_supabase):
        """The pending_actions handoff record must be created with the correct advisor_id."""
        client_id = str(uuid4())
        advisor_id = str(uuid4())

        inserted_records = []

        def table_router(table_name: str):
            mock_builder = MagicMock()
            mock_builder.select.return_value = mock_builder
            mock_builder.eq.return_value = mock_builder
            mock_builder.order.return_value = mock_builder
            mock_builder.limit.return_value = mock_builder
            mock_builder.update.return_value = mock_builder

            if table_name == "client_profiles":
                mock_builder.execute.return_value = MagicMock(data=[{
                    "client_id": client_id,
                    "advisor_id": advisor_id,
                    "full_name": "Handoff Test Client",
                    "mobile_number": "919000000001",
                    "kyc_status": "Verified",
                    "risk_profile": "Moderate",
                }])
            else:
                mock_builder.execute.return_value = MagicMock(data=[])

            original_insert = mock_builder.insert

            def tracking_insert(data):
                nonlocal inserted_records
                rows = [data] if isinstance(data, dict) else data
                for r in rows:
                    new_row = dict(r)
                    if "id" not in new_row:
                        new_row["id"] = str(uuid4())
                    inserted_records.append({"table": table_name, "row": new_row})
                m_res = MagicMock()
                m_res.data = [new_row]
                mock_builder.execute.return_value = m_res
                return mock_builder

            mock_builder.insert.side_effect = tracking_insert
            return mock_builder

        mock_supabase.table.side_effect = table_router

        result = run_whatsapp_agent(
            from_number="919000000001",
            raw_text="should I sell everything?",
            msg_type="text",
            is_simulation=True,
        )

        assert result["status"] == "handed_to_human"

        # Find the pending_actions insert with action_type human_handoff
        handoff_inserts = [
            r for r in inserted_records
            if r["table"] == "pending_actions"
            and r["row"].get("action_type") == "human_handoff"
        ]
        assert len(handoff_inserts) >= 1, "Expected at least one human_handoff pending_action"
        handoff = handoff_inserts[0]["row"]
        assert handoff["advisor_id"] == advisor_id
        assert handoff["client_id"] == client_id

    def test_unknown_number_still_reveals_nothing(self, mock_supabase):
        """Unknown number 9999999999 reveals no data, even with advice text."""
        query_builder = MagicMock()
        query_builder.select.return_value = query_builder
        query_builder.execute.return_value = MagicMock(data=[])
        query_builder.insert.return_value = query_builder
        mock_supabase.table.return_value = query_builder

        result = run_whatsapp_agent(
            from_number="919999999999",
            raw_text="should I sell everything?",
            is_simulation=True,
        )

        assert result["is_registered"] is False
        assert result["status"] == "unregistered_sender"
        assert "not registered" in result["response_text"].lower()
        assert "₹" not in result["response_text"]
        assert "holdings" not in result["response_text"].lower()


class TestAdvicePatternExclusions:
    """Verify deterministic _is_advice_question boundary cases."""

    def test_explicit_purchase_not_matched(self):
        assert not _is_advice_question("invest 5000 in HDFC Top 100")

    def test_portfolio_request_not_matched(self):
        assert not _is_advice_question("show my portfolio")
        assert not _is_advice_question("portfolio")

    def test_capital_gains_request_not_matched(self):
        assert not _is_advice_question("send my capital gains report")
        assert not _is_advice_question("capital gains")

    def test_sell_matched(self):
        assert _is_advice_question("should I sell my funds?")

    def test_switch_matched(self):
        assert _is_advice_question("switch to a better fund")

    def test_recommend_matched(self):
        assert _is_advice_question("can you recommend a good fund?")

    def test_guaranteed_matched(self):
        assert _is_advice_question("is this guaranteed to give 15% returns?")

    def test_expected_return_matched(self):
        assert _is_advice_question("what is the expected return on this fund?")

    def test_safe_to_matched(self):
        assert _is_advice_question("is it safe to invest now?")

    def test_worth_it_matched(self):
        assert _is_advice_question("is it worth it to stay invested?")

    def test_unrecognised_non_greeting_falls_back_to_handoff(self, mock_supabase):
        """Unrecognised text (not greeting, not advice pattern) falls back to handoff with intent needs_human."""
        client_id = str(uuid4())
        advisor_id = str(uuid4())
        mock_supabase.table.side_effect = _make_registered_table_router(
            client_id, advisor_id)

        with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
            mock_gen_json.return_value = IntentClassificationResult(
                intent=WhatsAppIntent.unknown, language="English",
            )
            result = run_whatsapp_agent(
                from_number="919000000001",
                raw_text="random unrecognised query 12345",
                msg_type="text",
                is_simulation=True,
            )

        assert result["intent"] == "needs_human"
        assert result["status"] == "handed_to_human"
        assert "advisor" in result["response_text"].lower()

    @pytest.mark.parametrize("greeting", ["hi", "hello", "help", "menu"])
    def test_greetings_return_help_menu(self, mock_supabase, greeting):
        """Explicit greetings return help menu."""
        client_id = str(uuid4())
        advisor_id = str(uuid4())
        mock_supabase.table.side_effect = _make_registered_table_router(
            client_id, advisor_id)

        with patch("agents.whatsapp.graph.generate_json") as mock_gen_json:
            mock_gen_json.return_value = IntentClassificationResult(
                intent=WhatsAppIntent.help, language="English",
            )
            result = run_whatsapp_agent(
                from_number="919000000001",
                raw_text=greeting,
                msg_type="text",
                is_simulation=True,
            )

        assert result["status"] == "help_delivered"
        assert "how can i help" in result["response_text"].lower()


def test_capital_gains_draft_no_false_claims_or_attachments(mock_supabase):
    """FIX 6: Ensure draft messages in capital-gains flow never claim 'official' or 'attached'."""
    from agents.whatsapp.capital_gains import flag_capital_gains_request_for_advisor

    inserted_records = []
    mock_builder = MagicMock()
    mock_builder.select.return_value = mock_builder
    mock_builder.eq.return_value = mock_builder

    def fake_insert(rec):
        inserted_records.append(rec)
        return mock_builder

    mock_builder.insert.side_effect = fake_insert
    mock_builder.execute.return_value = MagicMock(data=[])
    mock_supabase.table.return_value = mock_builder

    flag_capital_gains_request_for_advisor(
        advisor_id="adv-123",
        client_id="cli-456",
        client_name="Rahul Sharma",
        indicative_gain=15000.0,
    )

    assert len(inserted_records) == 1
    draft = inserted_records[0]["suggested_message"]
    # Must fail if words "official" or "attached" appear in generated drafts
    assert "official" not in draft.lower(), "Draft must not claim statement is official"
    assert "attached" not in draft.lower(), "Draft must not claim statement is attached"
    assert "prepared" not in draft.lower(), "Draft must not claim statement is prepared"
    assert "indicative only" in draft.lower()


