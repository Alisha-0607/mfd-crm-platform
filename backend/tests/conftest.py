"""Pytest configuration, fixtures and database mocks."""

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

# Ensure backend root is on sys.path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app.security as security_module  # noqa: E402
from app.main import app  # noqa: E402
from app.config import settings  # noqa: E402,F401


@pytest.fixture(autouse=True)
def disable_redis(monkeypatch):
    """Switch Redis off for every test so no test waits on a missing server.

    An empty REDIS_URL makes app.cache skip Redis completely. Tests that need
    a fake Redis can still call app.cache.set_redis_client(fake) themselves.
    """
    from app import cache

    monkeypatch.setenv("REDIS_URL", "")
    cache.set_redis_client(None)
    cache.clear_all()
    yield
    cache.set_redis_client(None)
    cache.clear_all()


@pytest.fixture(autouse=True)
def reset_auth_state(request, monkeypatch):
    """Clear login caches, and give old-style mocks a usable default role.

    test_platform is excluded so the real role rules are tested there.
    """
    security_module.clear_api_key_cache()
    security_module.clear_token_cache()
    app.dependency_overrides.clear()

    use_default = not request.module.__name__.endswith("test_platform")
    real_resolve = security_module._resolve_auth_context

    def default_ctx(auth_user_id):
        return security_module.AuthContext(
            user_id=str(auth_user_id),
            role="solo",
            firm_id=None,
            accessible_advisor_ids=[str(auth_user_id)],
        )

    def resolve_with_default(auth_user_id):
        try:
            ctx = real_resolve(auth_user_id)
        except HTTPException as exc:
            if use_default and exc.status_code == 403:
                return default_ctx(auth_user_id)
            raise
        if use_default and not isinstance(ctx.role, str):
            # The mocked database returned a fake object, not a real advisor row.
            return default_ctx(auth_user_id)
        return ctx

    monkeypatch.setattr(security_module, "_resolve_auth_context", resolve_with_default)
    yield
    security_module.clear_api_key_cache()
    security_module.clear_token_cache()
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def block_real_llm_calls():
    """Block every real LLM network call in every test by default.

    Patches the two provider-level helpers (_call_gemini, _call_groq) so that
    any test that does *not* explicitly mock them will fail fast with a clear
    error rather than making a real network call.

    Tests that need LLM behaviour should mock either:
    - ``agents.auditor.client_matcher.generate_json`` / ``agents.auditor.column_mapper.generate_json``
      (most common - patching the imported name in the consuming module), OR
    - ``app.llm._call_gemini`` / ``app.llm._call_groq`` (for circuit-breaker tests).

    Both approaches are unaffected by this autouse fixture because those
    patches override the low-level call sites.
    """
    from app.llm import AIUnavailableError

    def _blocked_gemini(prompt, schema, model=None):
        raise AIUnavailableError(
            "Real Gemini call blocked in tests - mock _call_gemini explicitly."
        )

    def _blocked_groq(prompt, schema):
        raise AIUnavailableError(
            "Real Groq call blocked in tests - mock _call_groq explicitly."
        )

    with patch("app.llm._call_gemini", side_effect=_blocked_gemini), patch(
        "app.llm._call_groq", side_effect=_blocked_groq
    ):
        yield


@pytest.fixture
def client():
    """Provides a synchronous FastAPI TestClient."""
    return TestClient(app)


@pytest.fixture
def mock_supabase(monkeypatch):
    """Mocks the Supabase client in app.db, routers, and agents."""
    mock_client = MagicMock()
    monkeypatch.setattr("app.db.supabase", mock_client)
    monkeypatch.setattr("app.security.supabase", mock_client)
    monkeypatch.setattr("app.routers.api_keys.supabase", mock_client)
    monkeypatch.setattr("app.routers.auth.supabase", mock_client)
    monkeypatch.setattr("app.routers.clients.supabase", mock_client)
    monkeypatch.setattr("app.routers.commissions.supabase", mock_client)
    monkeypatch.setattr("app.routers.dashboard.supabase", mock_client)
    monkeypatch.setattr("app.routers.firm.supabase", mock_client)
    monkeypatch.setattr("app.routers.holdings.supabase", mock_client)
    monkeypatch.setattr("app.routers.interactions.supabase", mock_client)
    monkeypatch.setattr("app.routers.review_queue.supabase", mock_client)
    monkeypatch.setattr("app.routers.agents.supabase", mock_client)
    monkeypatch.setattr("app.routers.search.supabase", mock_client)
    monkeypatch.setattr("app.routers.opportunities.supabase", mock_client)
    monkeypatch.setattr("agents.auditor.graph.supabase", mock_client)
    monkeypatch.setattr("agents.crm.graph.supabase", mock_client)
    monkeypatch.setattr("app.routers.platform.supabase", mock_client)
    monkeypatch.setattr("app.routers.chat.supabase", mock_client)
    monkeypatch.setattr("app.routers.portal.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.chat_orchestrator.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.portfolio.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.capital_gains.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.statement_parser.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.graph.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.tools.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.scheduled.supabase", mock_client)
    return mock_client
