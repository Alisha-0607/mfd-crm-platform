"""Tests for API key caching, dashboard/commissions TTL cache, and isolation."""

import time
from unittest.mock import MagicMock, patch
from app import cache
from app.security import clear_api_key_cache, hash_api_key


def test_api_key_cache_hit_and_throttled_last_used(client, mock_supabase):
    """API key lookups are cached in memory for 60s and last_used_at is throttled."""
    from starlette.requests import Request
    from app.security import verify_api_key

    clear_api_key_cache()
    api_key = "test_perf_key_123"
    advisor_id = "00000000-0000-0000-0000-000000000001"
    key_record = {"id": "key-uuid-1", "advisor_id": advisor_id, "is_active": True}

    mock_resp = MagicMock()
    mock_resp.data = [key_record]
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value = mock_resp

    req = Request({"type": "http", "headers": []})

    # First call - cache miss, hits DB and updates last_used_at
    adv = verify_api_key(req, api_key=api_key)
    assert adv == advisor_id
    assert mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.call_count == 1

    # Second call within 60s - cache hit, should NOT query api_keys table
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.reset_mock()
    mock_supabase.table.return_value.update.reset_mock()

    adv2 = verify_api_key(req, api_key=api_key)
    assert adv2 == advisor_id
    # No DB query for key lookup
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.assert_not_called()
    # No last_used_at update within 5 minutes
    mock_supabase.table.return_value.update.assert_not_called()


def test_dashboard_cache_isolation_and_invalidation(client, mock_supabase):
    """Dashboard cache is isolated per advisor and invalidated on write."""
    cache.clear_all()
    adv1 = "00000000-0000-0000-0000-000000000001"
    adv2 = "00000000-0000-0000-0000-000000000002"

    # Set up mock responses for dashboard
    mock_resp = MagicMock()
    mock_resp.data = []
    mock_resp.count = 0
    mock_supabase.table.return_value.select.return_value.eq.return_value.execute.return_value = mock_resp
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.execute.return_value = mock_resp
    mock_supabase.table.return_value.select.return_value.eq.return_value.order.return_value.limit.return_value.execute.return_value = mock_resp

    from app.main import app
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: adv1
    try:
        r1 = client.get("/v1/dashboard/summary")
        assert r1.status_code == 200
        data1 = r1.json()
    finally:
        app.dependency_overrides.pop(verify_api_key, None)

    # Cached in memory
    assert cache.get("dashboard", adv1) is not None
    # Advisor 2 should NOT have cached data (strict isolation)
    assert cache.get("dashboard", adv2) is None

    # Invalidate cache for adv1
    cache.invalidate_all_for_advisor(adv1)
    assert cache.get("dashboard", adv1) is None


def test_commissions_totals_cached(client, mock_supabase):
    """Commissions totals are cached per advisor."""
    cache.clear_all()
    adv1 = "00000000-0000-0000-0000-000000000001"

    mock_resp = MagicMock()
    mock_resp.data = []
    mock_resp.count = 0
    mock_supabase.table.return_value.select.return_value.eq.return_value.execute.return_value = mock_resp
    mock_supabase.table.return_value.select.return_value.eq.return_value.order.return_value.range.return_value.execute.return_value = mock_resp

    from app.main import app
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: adv1
    try:
        r1 = client.get("/v1/commissions")
        assert r1.status_code == 200
    finally:
        app.dependency_overrides.pop(verify_api_key, None)

    # Totals should now be in cache
    cached_totals = cache.get("commissions_totals:all", adv1)
    assert cached_totals is not None
    assert cached_totals.get("net") == 0.0
