"""Tests for the scheduled orchestrator maintenance jobs."""

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from agents.orchestrator.scheduled import (
    PENDING_ACTION_TTL_HOURS,
    STALE_REVIEW_QUEUE_DAYS,
    run_scheduled_jobs,
)
from app.security import hash_api_key

# =============================================================================
# Fixtures
# =============================================================================


@pytest.fixture
def advisor_1():
    return "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def advisor_2():
    return "22222222-2222-2222-2222-222222222222"


@pytest.fixture
def client_1():
    return "c1111111-1111-1111-1111-111111111111"


@pytest.fixture
def auth_headers_adv1():
    return {"X-API-Key": "test-key-adv-1"}


@pytest.fixture
def auth_headers_adv2():
    return {"X-API-Key": "test-key-adv-2"}


@pytest.fixture
def scheduled_db(mock_supabase, advisor_1, advisor_2, client_1):
    """In-memory DB store tailored for scheduled-job tests."""
    now = datetime.now(timezone.utc)
    old_date = (now - timedelta(days=STALE_REVIEW_QUEUE_DAYS + 1)).isoformat()
    expired_time = (now - timedelta(hours=PENDING_ACTION_TTL_HOURS + 1)).isoformat()

    tables_data = {
        "api_keys": [
            {
                "id": str(uuid4()),
                "name": "Advisor 1 Key",
                "key_hash": hash_api_key("test-key-adv-1"),
                "advisor_id": advisor_1,
                "is_active": True,
            },
            {
                "id": str(uuid4()),
                "name": "Advisor 2 Key",
                "key_hash": hash_api_key("test-key-adv-2"),
                "advisor_id": advisor_2,
                "is_active": True,
            },
        ],
        "client_profiles": [
            {
                "client_id": client_1,
                "advisor_id": advisor_1,
                "full_name": "Ramesh Gupta",
                "email": "ramesh@example.com",
                "mobile_number": "9876543210",
                "risk_profile": "Moderate",
                "kyc_status": "Verified",
            },
            {
                "client_id": "c2222222-2222-2222-2222-222222222222",
                "advisor_id": advisor_2,
                "full_name": "Sita Verma",
                "email": "sita@example.com",
                "mobile_number": "9123456789",
                "risk_profile": "Conservative",
                "kyc_status": "Verified",
            },
        ],
        "mutual_fund_holdings": [
            {
                "holding_id": str(uuid4()),
                "client_id": client_1,
                "folio_number": "123456/78",
                "isin": "INF179K01BE2",
                "amc_code": "HDFC",
                "scheme_name": "HDFC Mid-Cap Opportunities Fund",
                "total_units": 100.0,
                "current_nav": 150.0,
            },
        ],
        "crm_interaction_vectors": [
            {
                "interaction_id": str(uuid4()),
                "client_id": client_1,
                "channel_source": "WhatsApp",
                "raw_content_text": "Client wants to increase SIP.",
                "summary_json": {"summary": "SIP increase request"},
                "embedding_vector": None,  # needs backfill
                "logged_timestamp": now.isoformat(),
            },
        ],
        "pending_actions": [
            {
                "id": "pa-expired-111",
                "advisor_id": advisor_1,
                "client_id": client_1,
                "actor": "advisor",
                "action_type": "resolve_review_item",
                "payload": {"item_id": "rq1", "action": "approve"},
                "status": "awaiting_confirmation",
                "expires_at": expired_time,
            },
            {
                "id": "pa-fresh-222",
                "advisor_id": advisor_1,
                "client_id": client_1,
                "actor": "advisor",
                "action_type": "resolve_review_item",
                "payload": {"item_id": "rq2", "action": "approve"},
                "status": "awaiting_confirmation",
                "expires_at": (now + timedelta(hours=12)).isoformat(),
            },
            {
                "id": "pa-adv2-333",
                "advisor_id": advisor_2,
                "client_id": "c2222222-2222-2222-2222-222222222222",
                "actor": "advisor",
                "action_type": "resolve_review_item",
                "payload": {"item_id": "rq3", "action": "reject"},
                "status": "awaiting_confirmation",
                "expires_at": expired_time,
            },
        ],
        "review_queue": [
            {
                "id": "rq-stale-1",
                "source_table": "transactions",
                "source_id": str(uuid4()),
                "reason": "Low confidence match",
                "confidence": 0.80,
                "status": "pending",
                "advisor_id": advisor_1,
                "created_at": old_date,
            },
            {
                "id": "rq-fresh-2",
                "source_table": "transactions",
                "source_id": str(uuid4()),
                "reason": "Name mismatch",
                "confidence": 0.88,
                "status": "pending",
                "advisor_id": advisor_1,
                "created_at": now.isoformat(),
            },
            {
                "id": "rq-adv2-3",
                "source_table": "transactions",
                "source_id": str(uuid4()),
                "reason": "Folio conflict",
                "confidence": 0.75,
                "status": "pending",
                "advisor_id": advisor_2,
                "created_at": old_date,
            },
        ],
        "opportunities": [],
        "agent_runs": [],
    }

    def table_router(table_name):
        filters = {}
        in_filters = {}
        is_filters = {}
        order_col = None
        order_desc = False
        limit_val = None

        mock_builder = MagicMock()

        def mock_select(*args, **kwargs):
            return mock_builder

        def mock_eq(col, val):
            filters[col] = str(val)
            return mock_builder

        def mock_in(col, vals):
            in_filters[col] = [str(v) for v in vals]
            return mock_builder

        def mock_is(col, val):
            is_filters[col] = val
            return mock_builder

        def mock_order(col, desc=False):
            nonlocal order_col, order_desc
            order_col = col
            order_desc = desc
            return mock_builder

        def mock_limit(val):
            nonlocal limit_val
            limit_val = val
            return mock_builder

        def mock_insert(data):
            rows = [data] if isinstance(data, dict) else list(data)
            inserted = []
            for r in rows:
                new_row = dict(r)
                if "id" not in new_row:
                    new_row["id"] = str(uuid4())
                tables_data.setdefault(table_name, []).append(new_row)
                inserted.append(new_row)
            res_obj = MagicMock()
            res_obj.data = inserted
            return res_obj

        def mock_update(data):
            update_filters = dict(filters)

            def mock_up_eq(col, val):
                update_filters[col] = str(val)
                return mock_up_builder

            def _update_execute():
                rows = tables_data.get(table_name, [])
                updated = []
                for r in rows:
                    if all(str(r.get(k)) == str(v) for k, v in update_filters.items()):
                        r.update(data)
                        updated.append(r)
                res_obj = MagicMock()
                res_obj.data = updated
                return res_obj

            mock_up_builder = MagicMock()
            mock_up_builder.eq = mock_up_eq
            mock_up_builder.execute = _update_execute
            return mock_up_builder

        def mock_execute():
            rows = list(tables_data.get(table_name, []))
            for k, v in filters.items():
                rows = [r for r in rows if str(r.get(k)) == str(v)]
            for k, vals in in_filters.items():
                rows = [r for r in rows if str(r.get(k)) in vals]
            for k, v in is_filters.items():
                if v == "null":
                    rows = [r for r in rows if r.get(k) is None]
            if order_col:
                rows.sort(key=lambda x: str(x.get(order_col, "")), reverse=order_desc)
            if limit_val is not None:
                rows = rows[:limit_val]

            res_obj = MagicMock()
            res_obj.data = rows
            res_obj.count = len(rows)
            return res_obj

        mock_builder.select = mock_select
        mock_builder.eq = mock_eq
        mock_builder.in_ = mock_in
        mock_builder.is_ = mock_is
        mock_builder.order = mock_order
        mock_builder.limit = mock_limit
        mock_builder.insert = mock_insert
        mock_builder.update = mock_update
        mock_builder.execute = mock_execute

        return mock_builder

    mock_supabase.table.side_effect = table_router
    return tables_data


# =============================================================================
# 3 Mocked Tests
# =============================================================================


def test_jobs_run(client, auth_headers_adv1, advisor_1, scheduled_db):
    """Test 1: Scheduled jobs run via endpoint, return short summaries, and log one row in agent_runs."""
    with patch(
        "agents.orchestrator.scheduled.is_embedding_healthy", return_value=True
    ), patch(
        "agents.orchestrator.scheduled.embed_text", return_value=[0.1] * 1536
    ), patch(
        "agents.orchestrator.tools.generate_json"
    ) as mock_llm:
        from agents.crm.schemas import OpportunitiesResult

        mock_llm.return_value = OpportunitiesResult(opportunities=[])

        resp = client.post(
            "/v1/agents/orchestrator/scheduled",
            headers=auth_headers_adv1,
        )

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "completed"
    assert data["advisor_id"] == advisor_1
    assert "run_id" in data

    # Returns short summary of each job
    jobs = data["jobs"]
    for expected_job in (
        "embedding_backfill",
        "opportunity_scan",
        "expire_pending_actions",
        "stale_review_summary",
    ):
        assert expected_job in jobs
        assert "duration_ms" in jobs[expected_job]

    # Exactly one row logged in agent_runs
    runs = scheduled_db["agent_runs"]
    assert len(runs) == 1
    assert runs[0]["agent_name"] == "scheduled_jobs"
    assert runs[0]["advisor_id"] == advisor_1
    assert runs[0]["status"] == "completed"


def test_expired_pending_action_closed(client, auth_headers_adv1, scheduled_db):
    """Test 2: An expired pending action is closed, while fresh action remains awaiting confirmation."""
    with patch(
        "agents.orchestrator.scheduled.is_embedding_healthy", return_value=True
    ), patch(
        "agents.orchestrator.scheduled.embed_text", return_value=[0.1] * 1536
    ), patch(
        "agents.orchestrator.tools.generate_json"
    ) as mock_llm:
        from agents.crm.schemas import OpportunitiesResult

        mock_llm.return_value = OpportunitiesResult(opportunities=[])

        resp = client.post(
            "/v1/agents/orchestrator/scheduled",
            headers=auth_headers_adv1,
        )

    assert resp.status_code == 200
    expire_result = resp.json()["jobs"]["expire_pending_actions"]
    assert expire_result["expired"] == 1

    # Expired action was updated to 'expired'
    expired_row = next(
        r for r in scheduled_db["pending_actions"] if r["id"] == "pa-expired-111"
    )
    assert expired_row["status"] == "expired"
    assert expired_row.get("resolved_at") is not None

    # Fresh action is untouched
    fresh_row = next(
        r for r in scheduled_db["pending_actions"] if r["id"] == "pa-fresh-222"
    )
    assert fresh_row["status"] == "awaiting_confirmation"


def test_another_advisors_data_untouched(
    client, auth_headers_adv1, advisor_1, advisor_2, scheduled_db
):
    """Test 3: Calling scheduled endpoint for advisor 1 leaves advisor 2's data untouched."""
    with patch(
        "agents.orchestrator.scheduled.is_embedding_healthy", return_value=True
    ), patch(
        "agents.orchestrator.scheduled.embed_text", return_value=[0.1] * 1536
    ), patch(
        "agents.orchestrator.tools.generate_json"
    ) as mock_llm:
        from agents.crm.schemas import OpportunitiesResult

        mock_llm.return_value = OpportunitiesResult(opportunities=[])

        resp = client.post(
            "/v1/agents/orchestrator/scheduled",
            headers=auth_headers_adv1,
        )

    assert resp.status_code == 200

    # Advisor 2's expired action remains awaiting_confirmation
    adv2_action = next(
        r for r in scheduled_db["pending_actions"] if r["id"] == "pa-adv2-333"
    )
    assert adv2_action["status"] == "awaiting_confirmation"

    # Stale review queue summary only counted Advisor 1's items
    stale_summary = resp.json()["jobs"]["stale_review_summary"]
    assert stale_summary["total_pending"] == 2
    assert stale_summary["stale_count"] == 1
    assert stale_summary["stale_items"][0]["id"] == "rq-stale-1"
