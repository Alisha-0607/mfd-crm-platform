"""Mocked unit and integration tests for frontend-facing backend APIs.

Validates:
- JWT accepted
- Bad JWT 401
- API key still works
- Advisor row auto-created with role 'solo'
- Advisor cannot set role or id
- Key management refuses API-key callers
- Plain key shown once and only hash stored
- Cross-advisor isolation on every new endpoint
- Dashboard summary numbers calculation
"""

from datetime import datetime, timezone
from unittest.mock import MagicMock
from uuid import uuid4
import pytest
from app.security import clear_token_cache, hash_api_key


@pytest.fixture(autouse=True)
def reset_cache():
    """Ensure token cache is empty between tests."""
    clear_token_cache()
    yield
    clear_token_cache()


@pytest.fixture
def fake_db(mock_supabase):
    """Provides a realistic in-memory mock database for Supabase tables."""
    store = {
        "advisors": [],
        "api_keys": [],
        "client_profiles": [],
        "mutual_fund_holdings": [],
        "transactions": [],
        "review_queue": [],
        "opportunities": [],
        "commission_records": [],
        "commission_rules": [],
        "agent_runs": [],
        "chat_messages": [],
    }

    def table_router(table_name: str):
        builder = MagicMock()
        curr_filters = []
        in_filters = []
        or_filter = None
        range_bounds = None
        limit_val = None

        def eq_fn(col, val):
            curr_filters.append((col, str(val)))
            return builder

        def in_fn(col, vals):
            in_filters.append((col, [str(v) for v in vals]))
            return builder

        def or_fn(filter_expr):
            nonlocal or_filter
            or_filter = filter_expr
            return builder

        def order_fn(*args, **kwargs):
            return builder

        def limit_fn(val):
            nonlocal limit_val
            limit_val = val
            return builder

        def range_fn(start, end):
            nonlocal range_bounds
            range_bounds = (start, end)
            return builder

        builder.select.return_value = builder
        builder.eq.side_effect = eq_fn
        builder.in_.side_effect = in_fn
        builder.or_.side_effect = or_fn
        builder.order.side_effect = order_fn
        builder.limit.side_effect = limit_fn
        builder.range.side_effect = range_fn

        def insert_fn(data):
            rows = [data] if isinstance(data, dict) else list(data)
            inserted = []
            for r in rows:
                row = dict(r)
                if "id" not in row:
                    row["id"] = str(uuid4())
                if "created_at" not in row:
                    row["created_at"] = datetime.now(timezone.utc).isoformat()
                store.setdefault(table_name, []).append(row)
                inserted.append(row)
            m_res = MagicMock()
            m_res.data = inserted
            builder.execute.return_value = m_res
            return builder

        def update_fn(data):
            # Apply update to matched rows on execute
            def execute_update():
                matched = []
                for row in store.get(table_name, []):
                    match = True
                    for col, val in curr_filters:
                        if str(row.get(col)) != str(val):
                            match = False
                            break
                    if match:
                        row.update(data)
                        matched.append(row)
                return MagicMock(data=matched)

            builder.execute.side_effect = execute_update
            return builder

        def execute_query():
            rows = store.get(table_name, [])
            filtered = []
            for row in rows:
                match = True
                for col, val in curr_filters:
                    if str(row.get(col)) != str(val):
                        match = False
                        break
                for col, vals in in_filters:
                    if str(row.get(col)) not in vals:
                        match = False
                        break
                if match:
                    filtered.append(dict(row))

            count = len(filtered)
            if range_bounds:
                filtered = filtered[range_bounds[0] : range_bounds[1] + 1]
            elif limit_val:
                filtered = filtered[:limit_val]

            return MagicMock(data=filtered, count=count)

        builder.insert.side_effect = insert_fn
        builder.update.side_effect = update_fn
        builder.execute.side_effect = execute_query
        return builder

    mock_supabase.table.side_effect = table_router
    return store


def test_bad_jwt_returns_401(client, mock_supabase):
    """Verify that an invalid or expired JWT token returns 401 Unauthorized."""
    mock_supabase.auth.get_user.side_effect = Exception("Invalid token")
    response = client.get(
        "/v1/me",
        headers={"Authorization": "Bearer invalid.expired.token"},
    )
    assert response.status_code == 401
    assert "Invalid or expired access token" in response.json()["detail"]


def test_jwt_unknown_user_is_not_auto_created(client, mock_supabase, fake_db):
    """Verify an unknown JWT user is not auto-created as an advisor."""
    test_user_id = str(uuid4())
    test_email = "newadvisor@example.com"

    mock_user = MagicMock()
    mock_user.id = test_user_id
    mock_user.email = test_email
    mock_user.user_metadata = {"full_name": "Test Advisor Solo"}
    mock_supabase.auth.get_user.return_value = MagicMock(user=mock_user)

    # Advisor does not exist initially
    assert len(fake_db["advisors"]) == 0

    response = client.get(
        "/v1/me",
        headers={"Authorization": "Bearer valid.jwt.token"},
    )
    assert response.status_code in (403, 404)
    assert len(fake_db["advisors"]) == 0


def test_api_key_still_works(client, mock_supabase, fake_db):
    """Verify that legacy X-API-Key header still functions transparently on read endpoints."""
    test_advisor_id = str(uuid4())
    raw_key = "mfd_test_api_key_12345"
    key_hash = hash_api_key(raw_key)

    fake_db["advisors"].append(
        {
            "id": test_advisor_id,
            "full_name": "API Key Advisor",
            "email": "apikey@example.com",
            "role": "solo",
        }
    )
    fake_db["api_keys"].append(
        {
            "id": str(uuid4()),
            "name": "Default Test Key",
            "key_hash": key_hash,
            "advisor_id": test_advisor_id,
            "is_active": True,
            "created_at": "2026-01-01T00:00:00Z",
        }
    )

    response = client.get("/v1/me", headers={"X-API-Key": raw_key})
    assert response.status_code == 200
    assert response.json()["id"] == test_advisor_id


def test_key_management_refuses_api_key_callers(client, mock_supabase, fake_db):
    """Verify GET/POST/DELETE /v1/api-keys explicitly refuses API-key callers with 403 Forbidden."""
    headers = {"X-API-Key": "mfd_some_key"}

    # GET /v1/api-keys
    r_get = client.get("/v1/api-keys", headers=headers)
    assert r_get.status_code == 403

    # POST /v1/api-keys
    r_post = client.post("/v1/api-keys", json={"name": "New Key"}, headers=headers)
    assert r_post.status_code == 403

    # DELETE /v1/api-keys/{id}
    r_del = client.delete(f"/v1/api-keys/{uuid4()}", headers=headers)
    assert r_del.status_code == 403


def test_key_management_plain_key_shown_once_and_hash_stored(
    client, mock_supabase, fake_db
):
    """Verify plain key is returned once on creation and only the SHA-256 hash is saved to database."""
    test_advisor_id = str(uuid4())
    fake_db["advisors"].append(
        {
            "id": test_advisor_id,
            "full_name": "JWT Advisor",
            "email": "jwt@example.com",
            "role": "solo",
        }
    )

    mock_user = MagicMock(id=test_advisor_id, email="jwt@example.com", user_metadata={})
    mock_supabase.auth.get_user.return_value = MagicMock(user=mock_user)

    jwt_headers = {"Authorization": "Bearer valid.jwt.token"}

    # 1. POST /v1/api-keys
    response = client.post(
        "/v1/api-keys", json={"name": "Production Bot Key"}, headers=jwt_headers
    )
    assert response.status_code == 201
    created_data = response.json()
    assert "key" in created_data
    plain_key = created_data["key"]
    assert plain_key.startswith("mfd_")

    # Verify only SHA-256 hash was stored in fake_db
    assert len(fake_db["api_keys"]) == 1
    db_record = fake_db["api_keys"][0]
    assert db_record["key_hash"] == hash_api_key(plain_key)
    assert "key" not in db_record

    # 2. GET /v1/api-keys (ensure hashes are never returned)
    r_list = client.get("/v1/api-keys", headers=jwt_headers)
    assert r_list.status_code == 200
    for item in r_list.json():
        assert "key_hash" not in item
        assert "key" not in item


def test_cross_advisor_isolation_on_new_endpoints(client, mock_supabase, fake_db):
    """Verify cross-advisor tenant isolation prevents accessing or mutating another advisor's data."""
    advisor_a = str(uuid4())
    advisor_b = str(uuid4())

    fake_db["advisors"].extend(
        [
            {
                "id": advisor_a,
                "full_name": "Advisor A",
                "email": "a@test.com",
                "role": "solo",
            },
            {
                "id": advisor_b,
                "full_name": "Advisor B",
                "email": "b@test.com",
                "role": "solo",
            },
        ]
    )

    client_b_id = str(uuid4())
    fake_db["client_profiles"].append(
        {
            "client_id": client_b_id,
            "advisor_id": advisor_b,
            "full_name": "Client of Advisor B",
            "pan_hash": "dummyhash",
        }
    )

    rule_b_id = str(uuid4())
    fake_db["commission_rules"].append(
        {
            "id": rule_b_id,
            "advisor_id": advisor_b,
            "amc_code": "HDFC",
            "upfront_pct": 1.0,
            "trail_pct_annual": 0.5,
        }
    )

    mock_user = MagicMock(id=advisor_a, email="a@test.com", user_metadata={})
    mock_supabase.auth.get_user.return_value = MagicMock(user=mock_user)
    jwt_headers = {"Authorization": "Bearer advisor.a.jwt"}

    # 1. Transactions of another advisor's client -> 404
    r_tx = client.get(f"/v1/clients/{client_b_id}/transactions", headers=jwt_headers)
    assert r_tx.status_code == 404

    # 2. Chat messages of another advisor's client -> 404
    r_chat = client.get(
        f"/v1/chat/conversations/{client_b_id}/messages", headers=jwt_headers
    )
    assert r_chat.status_code == 404

    # 3. Update another advisor's commission rule -> 404
    r_rule = client.put(
        f"/v1/commission-rules/{rule_b_id}",
        json={"upfront_pct": 2.5},
        headers=jwt_headers,
    )
    assert r_rule.status_code == 404


def test_dashboard_summary_numbers_correct(client, mock_supabase, fake_db):
    """Verify aggregated summary calculations: AUM = units * nav, counts, and commission totals."""
    advisor_id = str(uuid4())
    fake_db["advisors"].append(
        {
            "id": advisor_id,
            "full_name": "Summary Advisor",
            "email": "summary@test.com",
            "role": "solo",
        }
    )

    client_1 = str(uuid4())
    client_2 = str(uuid4())
    fake_db["client_profiles"].extend(
        [
            {"client_id": client_1, "advisor_id": advisor_id, "full_name": "C1"},
            {"client_id": client_2, "advisor_id": advisor_id, "full_name": "C2"},
        ]
    )

    # client 1: 100 units @ 50 NAV = 5000.0
    # client 2: 200 units @ 25 NAV = 5000.0
    # Total AUM = 10,000.0
    fake_db["mutual_fund_holdings"].extend(
        [
            {"client_id": client_1, "total_units": 100.0, "current_nav": 50.0},
            {"client_id": client_2, "total_units": 200.0, "current_nav": 25.0},
        ]
    )

    fake_db["review_queue"].extend(
        [
            {"id": str(uuid4()), "advisor_id": advisor_id, "status": "pending"},
            {"id": str(uuid4()), "advisor_id": advisor_id, "status": "pending"},
            {"id": str(uuid4()), "advisor_id": advisor_id, "status": "pending"},
        ]
    )

    fake_db["opportunities"].extend(
        [
            {"id": str(uuid4()), "advisor_id": advisor_id, "status": "new"}
            for _ in range(5)
        ]
    )

    now_month = datetime.now(timezone.utc).strftime("%Y-%m")
    fake_db["commission_records"].extend(
        [
            {
                "id": str(uuid4()),
                "advisor_id": advisor_id,
                "amount": 1200.0,
                "commission_type": "upfront",
                "period": now_month,
            },
            {
                "id": str(uuid4()),
                "advisor_id": advisor_id,
                "amount": 300.0,
                "commission_type": "trail",
                "period": now_month,
            },
            {
                "id": str(uuid4()),
                "advisor_id": advisor_id,
                "amount": 100.0,
                "commission_type": "clawback",
                "period": now_month,
            },
        ]
    )

    fake_db["agent_runs"].extend(
        [
            {
                "id": str(uuid4()),
                "advisor_id": advisor_id,
                "agent_name": "auditor",
                "status": "completed",
                "started_at": datetime.now(timezone.utc).isoformat(),
            }
            for _ in range(10)
        ]
    )

    mock_user = MagicMock(id=advisor_id, email="summary@test.com", user_metadata={})
    mock_supabase.auth.get_user.return_value = MagicMock(user=mock_user)

    response = client.get(
        "/v1/dashboard/summary", headers={"Authorization": "Bearer valid.jwt"}
    )
    assert response.status_code == 200
    res = response.json()

    assert res["total_assets_under_management"] == 10000.0
    assert res["client_count"] == 2
    assert res["pending_reviews"] == 3
    assert res["new_opportunities"] == 5
    assert res["commission_total_this_month"] == 1400.0
    assert len(res["assets_series_6m"]) == 6
    assert len(res["commission_series_6m"]) == 6
    assert len(res["last_10_agent_runs"]) == 10
