"""Pytest configuration, fixtures and database mocks."""

import sys
from pathlib import Path
from unittest.mock import MagicMock
import pytest
from fastapi.testclient import TestClient

# Ensure backend root is on sys.path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.config import settings  # noqa: E402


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
    monkeypatch.setattr("app.routers.clients.supabase", mock_client)
    monkeypatch.setattr("app.routers.holdings.supabase", mock_client)
    monkeypatch.setattr("app.routers.interactions.supabase", mock_client)
    monkeypatch.setattr("app.routers.review_queue.supabase", mock_client)
    monkeypatch.setattr("app.routers.agents.supabase", mock_client)
    monkeypatch.setattr("app.routers.search.supabase", mock_client)
    monkeypatch.setattr("app.routers.opportunities.supabase", mock_client)
    monkeypatch.setattr("agents.auditor.graph.supabase", mock_client)
    monkeypatch.setattr("agents.crm.graph.supabase", mock_client)
    monkeypatch.setattr("app.routers.webhooks.supabase", mock_client)
    monkeypatch.setattr("app.routers.whatsapp.supabase", mock_client)
    monkeypatch.setattr("agents.whatsapp.graph.supabase", mock_client)
    monkeypatch.setattr("agents.whatsapp.portfolio.supabase", mock_client)
    monkeypatch.setattr("agents.whatsapp.capital_gains.supabase", mock_client)
    monkeypatch.setattr("agents.whatsapp.statement_parser.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.graph.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.tools.supabase", mock_client)
    monkeypatch.setattr("agents.orchestrator.scheduled.supabase", mock_client)
    return mock_client
