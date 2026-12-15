"""Tests for API key caching, dashboard/commissions TTL cache, Redis integration, and embeddings."""

import asyncio
import time
from unittest.mock import MagicMock, patch
from fastapi import BackgroundTasks
from starlette.requests import Request

from app import cache
from app.llm import (
    embed_text,
    get_ai_cache_key,
    get_cached_ai_answer,
    is_cachable_action,
    reset_embedding_health,
    set_cached_ai_answer,
)
from app.security import (
    AuthContext,
    clear_api_key_cache,
    hash_api_key,
    verify_api_key,
)


def _ctx(advisor_id, role="solo"):
    """Builds a login context for tests that override verify_api_key."""
    return AuthContext(
        user_id=str(advisor_id),
        role=role,
        firm_id=None,
        accessible_advisor_ids=[str(advisor_id)],
    )


def _mock_list_queries(mock_supabase, mock_resp):
    """Answers the list queries whether a route filters with .eq() or .in_()."""
    select_chain = mock_supabase.table.return_value.select.return_value
    for first in (select_chain.eq.return_value, select_chain.in_.return_value):
        first.execute.return_value = mock_resp
        first.eq.return_value.execute.return_value = mock_resp
        first.in_.return_value.execute.return_value = mock_resp
        first.order.return_value.limit.return_value.execute.return_value = mock_resp
        first.order.return_value.range.return_value.execute.return_value = mock_resp


class FakeRedis:
    """In-memory Redis mock for unit testing."""

    def __init__(self):
        self._store = {}
        self._ttls = {}

    def get(self, key: str):
        if key not in self._store:
            return None
        expiry = self._ttls.get(key)
        if expiry and time.time() > expiry:
            del self._store[key]
            del self._ttls[key]
            return None
        return self._store[key]

    def setex(self, key: str, ttl: int, value: str):
        self._store[key] = str(value)
        self._ttls[key] = time.time() + ttl

    def delete(self, *keys):
        for k in keys:
            self._store.pop(k, None)
            self._ttls.pop(k, None)

    def keys(self, pattern: str = "*"):
        import fnmatch

        return [k for k in self._store if fnmatch.fnmatch(k, pattern)]

    def flushdb(self):
        self._store.clear()
        self._ttls.clear()


async def test_api_key_cache_hit_and_throttled_last_used(client, mock_supabase):
    """API key lookups are cached for 5 min (300s) and last_used_at throttled to 10 min."""
    clear_api_key_cache()
    api_key = "test_perf_key_123"
    advisor_id = "00000000-0000-0000-0000-000000000001"
    key_record = {"id": "key-uuid-1", "advisor_id": advisor_id, "is_active": True}

    mock_resp = MagicMock()
    mock_resp.data = [key_record]
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value = (
        mock_resp
    )

    req = Request({"type": "http", "headers": []})

    # First call - cache miss, hits DB and schedules last_used_at update
    adv = await verify_api_key(req, api_key=api_key, background_tasks=BackgroundTasks())
    assert adv.user_id == advisor_id
    assert (
        mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.call_count
        == 1
    )

    # Second call within 5 min - cache hit, should NOT query api_keys table
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.reset_mock()
    mock_supabase.table.return_value.update.reset_mock()

    bg_tasks_2 = BackgroundTasks()
    adv2 = await verify_api_key(req, api_key=api_key, background_tasks=bg_tasks_2)
    assert adv2.user_id == advisor_id
    # No DB query for key lookup
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.assert_not_called()
    # No last_used_at update scheduled or run within 10 minutes
    assert len(bg_tasks_2.tasks) == 0
    mock_supabase.table.return_value.update.assert_not_called()


def test_dashboard_cache_isolation_and_invalidation(client, mock_supabase):
    """Dashboard cache is isolated per advisor and invalidated on write."""
    cache.clear_all()
    adv1 = "00000000-0000-0000-0000-000000000001"
    adv2 = "00000000-0000-0000-0000-000000000002"

    mock_resp = MagicMock()
    mock_resp.data = []
    mock_resp.count = 0
    _mock_list_queries(mock_supabase, mock_resp)

    from app.main import app
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: _ctx(adv1)
    try:
        r1 = client.get("/v1/dashboard/summary")
        assert r1.status_code == 200
        r1.json()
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
    _mock_list_queries(mock_supabase, mock_resp)

    from app.main import app
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: _ctx(adv1)
    try:
        r1 = client.get("/v1/commissions")
        assert r1.status_code == 200
    finally:
        app.dependency_overrides.pop(verify_api_key, None)

    # Totals should now be in cache
    cached_totals = cache.get("commissions_totals:all", adv1)
    assert cached_totals is not None
    assert cached_totals.get("net") == 0.0


def test_fake_redis_api_key_and_ai_cache(mock_supabase):
    """
    Tests FakeRedis caching:
    - verify_api_key caches in Redis for 5 minutes (300s).
    - Background task updates last_used_at throttled to 10 min (600s).
    - AI answers cached in Redis for 1 hour (3600s) keyed by sha256(task, prompt, client_id).
    - Confirmation-card and order actions are NEVER cached.
    - If Redis is unavailable, skip the cache and never raise.
    """
    fake_redis = FakeRedis()
    cache.set_redis_client(fake_redis)
    clear_api_key_cache()

    api_key = "redis_test_key_456"
    key_hash = hash_api_key(api_key)
    advisor_id = "00000000-0000-0000-0000-000000000099"
    key_record = {"id": "key-uuid-99", "advisor_id": advisor_id, "is_active": True}

    mock_resp = MagicMock()
    mock_resp.data = [key_record]
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value = (
        mock_resp
    )

    req = Request({"type": "http", "headers": []})
    bg_tasks = BackgroundTasks()

    # 1. First call with FakeRedis active -> DB miss, saved into Redis
    adv = asyncio.run(verify_api_key(req, api_key=api_key, background_tasks=bg_tasks))
    assert adv.user_id == advisor_id
    assert fake_redis.get(f"api_key:{key_hash}") == advisor_id
    assert len(bg_tasks.tasks) == 1

    # Execute the queued background task (starlette tasks are async)
    for t in bg_tasks.tasks:
        asyncio.run(t())
    mock_supabase.table.return_value.update.assert_called_once()

    # 2. Second call -> Redis hit, no DB lookup
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.reset_mock()
    mock_supabase.table.return_value.update.reset_mock()
    bg_tasks_2 = BackgroundTasks()

    adv2 = asyncio.run(verify_api_key(req, api_key=api_key, background_tasks=bg_tasks_2))
    assert adv2.user_id == advisor_id
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.assert_not_called()
    assert len(bg_tasks_2.tasks) == 0  # Throttled (10 min)

    # 3. AI Answer Caching (1 hour, keyed by sha256(task, prompt, client_id))
    task_name = "client_review_analysis"
    prompt = "Summarize client investment goals"
    client_id = "client-uuid-101"
    answer = '{"summary": "Client seeks tax-saving aggressive equity funds"}'

    cache_saved = set_cached_ai_answer(task_name, prompt, client_id, answer)
    assert cache_saved is True

    cache_hash = get_ai_cache_key(task_name, prompt, client_id)
    cached_val = fake_redis.get(f"ai_answer:{cache_hash}")
    assert cached_val == answer

    retrieved = get_cached_ai_answer(task_name, prompt, client_id)
    assert retrieved == answer

    # 4. Prohibited actions: confirmation-card and order actions must NEVER be cached
    assert is_cachable_action("confirmation-card") is False
    assert is_cachable_action("send_confirmation_card") is False
    assert is_cachable_action("order_execution") is False
    assert is_cachable_action("place_order") is False

    assert set_cached_ai_answer("confirmation-card", prompt, client_id, answer) is False
    assert get_cached_ai_answer("confirmation-card", prompt, client_id) is None
    assert set_cached_ai_answer("order", prompt, client_id, answer) is False
    assert get_cached_ai_answer("order", prompt, client_id) is None

    # 5. Redis unavailable: skip cache and NEVER raise
    broken_redis = MagicMock()
    broken_redis.get.side_effect = Exception("Connection refused to Redis")
    broken_redis.setex.side_effect = Exception("Connection refused to Redis")
    cache.set_redis_client(broken_redis)

    assert cache.redis_get("some_key") is None
    assert cache.redis_set("some_key", "val", 60) is False
    assert get_cached_ai_answer(task_name, prompt, client_id) is None
    assert set_cached_ai_answer(task_name, prompt, client_id, answer) is False

    # The failed Redis calls above switch Redis off for a short time; allow retries
    cache.set_redis_client(None)

    # verify_api_key succeeds without raising when Redis is unavailable
    mock_supabase.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.reset_mock()
    adv3 = asyncio.run(verify_api_key(req, api_key=api_key, background_tasks=BackgroundTasks()))
    assert adv3.user_id == advisor_id

    # Reset Redis client
    cache.set_redis_client(None)


def test_embed_text_returns_1536_and_ignores_is_query(monkeypatch):
    """embed_text uses Gemini (1536 dims) and accepts, but ignores, is_query."""
    reset_embedding_health()
    fake_vector = [0.02] * 1536
    mock_response = MagicMock()
    mock_response.embeddings = [MagicMock(values=fake_vector)]

    mock_client = MagicMock()
    mock_client.models.embed_content.return_value = mock_response

    monkeypatch.setattr("app.config.settings.GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(
        "app.config.settings.GEMINI_EMBEDDING_MODEL", "text-embedding-004"
    )

    with patch("google.genai.Client", return_value=mock_client):
        assert embed_text("Client interaction note") == fake_vector
        assert embed_text("high return equity funds", is_query=True) == fake_vector

    assert mock_client.models.embed_content.call_count == 2
    first_call = mock_client.models.embed_content.call_args_list[0]
    assert first_call.kwargs["contents"] == "Client interaction note"
