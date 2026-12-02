"""Unit and integration tests for AgentCRM: extraction, transcription, vector search, and opportunities."""

from datetime import datetime, timezone
import io
import logging
import time
from unittest.mock import MagicMock, patch
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from agents.crm.schemas import (
    CRMExtractionResult,
    OpportunityCandidate,
    OpportunitiesResult,
    SpeakerDiarizationResult,
    SpeakerTurn,
)
from agents.crm.state import CRMState
from agents.crm.transcribe import (
    ALLOWED_AUDIO_EXTENSIONS,
    AudioValidationError,
    transcribe_audio,
    transcribe_audio_groq,
    transcribe_with_local_whisper,
    validate_audio_file,
)
from agents.crm.graph import (
    node_embed,
    node_extract,
    node_label_speakers,
    node_opportunities,
    node_store,
    node_transcribe,
    run_crm_agent,
)
from app.llm import (
    AIUnavailableError,
    embed_text,
    is_embedding_healthy,
    mark_embedding_unhealthy,
    reset_embedding_health,
)

# =============================================================================
# Helper Fixtures & Data
# =============================================================================


@pytest.fixture
def test_advisor_id():
    return "31a9167e-7cb1-4293-b7a8-8cc638b25c66"


@pytest.fixture
def other_advisor_id():
    return "99999999-9999-9999-9999-999999999999"


@pytest.fixture
def test_client_id():
    return "c1000000-0000-0000-0000-000000000001"


@pytest.fixture
def auth_headers():
    return {"X-API-Key": "test-agentcrm-secret-key"}


@pytest.fixture
def table_router_factory(mock_supabase, test_advisor_id):
    """Sets up a cleanly isolated table router for mock_supabase."""

    def _create_router(
        client_data=None,
        opportunities_data=None,
        interactions_data=None,
        holdings_data=None,
        advisor_override=None,
    ):
        adv_id = advisor_override or test_advisor_id

        def _router(table_name: str):
            mock_builder = MagicMock()
            mock_builder.select.return_value = mock_builder
            mock_builder.insert.return_value = mock_builder
            mock_builder.update.return_value = mock_builder
            mock_builder.delete.return_value = mock_builder
            mock_builder.eq.return_value = mock_builder
            mock_builder.in_.return_value = mock_builder
            mock_builder.is_.return_value = mock_builder
            mock_builder.order.return_value = mock_builder
            mock_builder.limit.return_value = mock_builder

            if table_name == "api_keys":
                mock_builder.execute.return_value = MagicMock(
                    data=[{"id": str(uuid4()), "advisor_id": adv_id, "is_active": True}]
                )
            elif table_name == "client_profiles":
                mock_builder.execute.return_value = MagicMock(
                    data=client_data if client_data is not None else []
                )
            elif table_name == "opportunities":
                mock_builder.execute.return_value = MagicMock(
                    data=opportunities_data if opportunities_data is not None else []
                )
            elif table_name == "crm_interaction_vectors":
                mock_builder.execute.return_value = MagicMock(
                    data=interactions_data if interactions_data is not None else []
                )
            elif table_name == "mutual_fund_holdings":
                mock_builder.execute.return_value = MagicMock(
                    data=holdings_data if holdings_data is not None else []
                )
            return mock_builder

        mock_supabase.table.side_effect = _router
        return _router

    return _create_router


# =============================================================================
# 1. Summary Schema Validation Tests
# =============================================================================


def test_summary_schema_valid():
    """Validates that CRMExtractionResult parses all expected fields cleanly."""
    valid_data = {
        "summary": "Client inquired about tax optimization under Section 80C and ELSS options.",
        "topics": ["tax saving", "ELSS", "PPF"],
        "sentiment": "positive",
        "concerns": ["lock-in period comparison", "market risk"],
        "action_items": ["Send ELSS scheme comparison sheet by Friday"],
        "life_events": ["Tax year closing"],
        "product_interests": ["Mirae Asset ELSS Tax Saver"],
        "follow_up_date": "2026-03-20",
    }
    extracted = CRMExtractionResult(**valid_data)
    assert extracted.summary == valid_data["summary"]
    assert extracted.sentiment == "positive"
    assert len(extracted.topics) == 3
    assert len(extracted.product_interests) == 1
    assert extracted.follow_up_date == "2026-03-20"


def test_summary_schema_invalid_sentiment():
    """Validates that sentiment outside 'positive'|'neutral'|'negative' is rejected."""
    invalid_data = {
        "summary": "Conversation summary",
        "topics": ["tax"],
        "sentiment": "excited",  # Invalid
        "concerns": [],
        "action_items": [],
        "life_events": [],
        "product_interests": [],
    }
    with pytest.raises(ValidationError):
        CRMExtractionResult(**invalid_data)


def test_summary_schema_missing_required_fields():
    """Validates that omission of summary or sentiment raises ValidationError."""
    with pytest.raises(ValidationError):
        CRMExtractionResult(topics=["ELSS"])


# =============================================================================
# 2. Embedding Dimension Checks (1536)
# =============================================================================


def test_embed_text_dimension_check_success(monkeypatch):
    """Verifies that embed_text returns a 1536-dimensional vector when the model outputs 1536 dims."""
    fake_vector = [0.01] * 1536
    mock_response = MagicMock()
    mock_response.embeddings = [MagicMock(values=fake_vector)]

    mock_client = MagicMock()
    mock_client.models.embed_content.return_value = mock_response

    monkeypatch.setattr("app.config.settings.GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(
        "app.config.settings.GEMINI_EMBEDDING_MODEL", "text-embedding-004"
    )

    with patch("google.genai.Client", return_value=mock_client):
        result = embed_text("Test embedding text")
        assert len(result) == 1536
        assert result == fake_vector


def test_embed_text_dimension_check_invalid_dimension(monkeypatch):
    """Verifies that embed_text raises ValueError when model returns wrong dimension (e.g. 768)."""
    fake_vector = [0.01] * 768
    mock_response = MagicMock()
    mock_response.embeddings = [MagicMock(values=fake_vector)]

    mock_client = MagicMock()
    mock_client.models.embed_content.return_value = mock_response

    monkeypatch.setattr("app.config.settings.GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(
        "app.config.settings.GEMINI_EMBEDDING_MODEL", "text-embedding-004"
    )

    with patch("google.genai.Client", return_value=mock_client):
        with pytest.raises(ValueError, match="expected 1536"):
            embed_text("Test embedding text")


def test_node_embed_success(monkeypatch):
    """Verifies node_embed produces a 1536-dimensional vector in graph state."""
    fake_vector = [0.05] * 1536
    monkeypatch.setattr("agents.crm.graph.embed_text", lambda text: fake_vector)

    state: CRMState = {
        "extraction": {
            "summary": "Client discussing FD maturity",
            "topics": ["Fixed Deposit", "Debt Funds"],
            "product_interests": ["Arbitrage Fund"],
            "concerns": [],
        },
        "labeled_transcript": "[Client]: My FD is maturing.",
    }
    output = node_embed(state)
    assert output["embedding_vector"] is not None
    assert len(output["embedding_vector"]) == 1536


# =============================================================================
# 3. Null-Embedding Fallback Tests
# =============================================================================


def test_node_embed_rate_limit_fallback_to_null(monkeypatch):
    """Verifies node_embed safely falls back to None if embed_text raises rate limit or AI error."""

    def _mock_failing_embed(text):
        raise AIUnavailableError("Gemini rate limit 429 quota exhausted")

    monkeypatch.setattr("agents.crm.graph.embed_text", _mock_failing_embed)

    state: CRMState = {
        "extraction": {"summary": "Tax planning discussion"},
        "labeled_transcript": "Tax conversation",
    }
    output = node_embed(state)
    assert output["embedding_vector"] is None


def test_node_store_with_null_embedding(mock_supabase, table_router_factory):
    """Verifies node_store persists record with null embedding and continues without error."""
    table_router_factory(
        interactions_data=[{"interaction_id": "d1000000-0000-0000-0000-000000000001"}]
    )

    state: CRMState = {
        "client_id": "c1000000-0000-0000-0000-000000000001",
        "channel_source": "WhatsApp",
        "labeled_transcript": "[Client]: Hello Rajesh",
        "extraction": {"summary": "Greeting", "sentiment": "neutral"},
        "embedding_vector": None,  # Null embedding fallback
    }

    result = node_store(state)
    assert result["interaction_id"] == "d1000000-0000-0000-0000-000000000001"


# =============================================================================
# 4. Search Ordering and Synthesis Tests
# =============================================================================


def test_semantic_search_ordering(
    client, auth_headers, mock_supabase, table_router_factory, monkeypatch
):
    """Verifies that search returns matches ordered by similarity and enriches client name."""
    fake_query_vector = [0.01] * 1536
    monkeypatch.setattr("app.routers.search.embed_text", lambda text: fake_query_vector)

    table_router_factory(
        client_data=[
            {
                "client_id": "c1000000-0000-0000-0000-000000000001",
                "full_name": "Aarav Demo Sharma",
            },
            {
                "client_id": "c2000000-0000-0000-0000-000000000002",
                "full_name": "Priya Demo Patel",
            },
        ]
    )

    mock_rpc_data = [
        {
            "interaction_id": "d1000000-0000-0000-0000-000000000001",
            "client_id": "c1000000-0000-0000-0000-000000000001",
            "channel_source": "WhatsApp",
            "raw_content_text": "Section 80C tax planning ELSS inquiry",
            "summary_json": {
                "summary": "Tax planning ELSS inquiry",
                "topics": ["80C", "ELSS"],
            },
            "interaction_sentiment": "positive",
            "logged_timestamp": "2026-03-10T10:00:00Z",
            "similarity": 0.94,
        },
        {
            "interaction_id": "d2000000-0000-0000-0000-000000000002",
            "client_id": "c2000000-0000-0000-0000-000000000002",
            "channel_source": "VoiceCall",
            "raw_content_text": "Bank FD maturity and reinvestment",
            "summary_json": {
                "summary": "FD maturing reinvestment into debt",
                "topics": ["FD", "Debt"],
            },
            "interaction_sentiment": "neutral",
            "logged_timestamp": "2026-03-08T11:00:00Z",
            "similarity": 0.78,
        },
    ]
    mock_supabase.rpc().execute.return_value = MagicMock(data=mock_rpc_data)

    from agents.crm.schemas import SearchAnswerResult

    monkeypatch.setattr(
        "app.routers.search.generate_json",
        lambda prompt, schema: SearchAnswerResult(
            short_answer="Aarav inquired about Section 80C ELSS mutual funds before the financial year closing."
        ),
    )

    response = client.post(
        "/v1/search",
        json={"query": "tax saving investments", "limit": 5},
        headers=auth_headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 2
    assert data["matches"][0]["similarity"] == 0.94
    assert data["matches"][0]["client_name"] == "Aarav Demo Sharma"
    assert data["matches"][1]["similarity"] == 0.78
    assert "Section 80C" in data["short_answer"]


def test_semantic_search_empty_matches_returns_not_found_message(
    client, auth_headers, mock_supabase, table_router_factory, monkeypatch
):
    """Verifies that search with 0 matches returns 'No relevant interactions found.' without hallucinating."""
    monkeypatch.setattr("app.routers.search.embed_text", lambda text: [0.0] * 1536)
    table_router_factory()
    mock_supabase.rpc().execute.return_value = MagicMock(data=[])

    response = client.post(
        "/v1/search", json={"query": "cryptocurrency derivatives"}, headers=auth_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 0
    assert data["matches"] == []
    assert data["short_answer"] == "No relevant interactions found."


# =============================================================================
# 5. Audio Validation & Rejection Tests
# =============================================================================


def test_validate_audio_file_unsupported_format():
    """Verifies audio validation rejects unsupported formats (.txt, .exe, .flac)."""
    with pytest.raises(AudioValidationError, match="Unsupported audio format"):
        validate_audio_file("meeting.flac", b"fake audio bytes")

    with pytest.raises(AudioValidationError, match="Unsupported audio format"):
        validate_audio_file("malicious.exe", b"binary content")


def test_validate_audio_file_oversized():
    """Verifies audio validation rejects files exceeding 20 MB."""
    oversized_bytes = b"0" * (20 * 1024 * 1024 + 10)  # 20MB + 10 bytes
    with pytest.raises(
        AudioValidationError, match="exceeds maximum permissible limit of 20 MB"
    ):
        validate_audio_file("recording.mp3", oversized_bytes)


def test_validate_audio_file_supported_formats():
    """Verifies supported formats (mp3, wav, m4a, ogg) under 20MB pass validation."""
    for ext in ALLOWED_AUDIO_EXTENSIONS:
        validate_audio_file(f"recording{ext}", b"small-audio-payload")


def test_crm_run_endpoint_rejects_oversized_audio(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies POST /v1/agents/crm/run returns 413 for audio > 20 MB."""
    table_router_factory(client_data=[{"client_id": test_client_id}])

    oversized_content = b"0" * (20 * 1024 * 1024 + 1024)
    files = {"file": ("recording.mp3", io.BytesIO(oversized_content), "audio/mpeg")}
    data = {"client_id": test_client_id, "channel": "VoiceCall"}

    response = client.post(
        "/v1/agents/crm/run", data=data, files=files, headers=auth_headers
    )
    assert response.status_code == 413
    assert "exceeds maximum 20 MB limit" in response.json()["detail"]


def test_crm_run_endpoint_rejects_invalid_audio_type(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies POST /v1/agents/crm/run returns 415 for invalid audio extension."""
    table_router_factory(client_data=[{"client_id": test_client_id}])

    files = {"file": ("notes.txt", io.BytesIO(b"transcript text"), "text/plain")}
    data = {"client_id": test_client_id, "channel": "WhatsApp"}

    response = client.post(
        "/v1/agents/crm/run", data=data, files=files, headers=auth_headers
    )
    assert response.status_code == 415
    assert "Unsupported audio format" in response.json()["detail"]


def test_crm_run_endpoint_rejects_neither_text_nor_file(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies POST /v1/agents/crm/run returns 422 when neither text nor file is provided."""
    table_router_factory(client_data=[{"client_id": test_client_id}])

    data = {"client_id": test_client_id, "channel": "WhatsApp"}
    response = client.post("/v1/agents/crm/run", data=data, headers=auth_headers)
    assert response.status_code == 422
    assert "Either 'text' or audio 'file' must be provided" in response.json()["detail"]


def test_crm_run_endpoint_rejects_whitespace_text_without_file(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies POST /v1/agents/crm/run returns 422 when text is whitespace only and no file is provided."""
    table_router_factory(client_data=[{"client_id": test_client_id}])

    data = {"client_id": test_client_id, "channel": "WhatsApp", "text": "   "}
    response = client.post("/v1/agents/crm/run", data=data, headers=auth_headers)
    assert response.status_code == 422
    assert "Either 'text' or audio 'file' must be provided" in response.json()["detail"]


def test_crm_run_endpoint_rejects_both_text_and_file(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies POST /v1/agents/crm/run returns 422 when both text and file are provided."""
    table_router_factory(client_data=[{"client_id": test_client_id}])

    files = {"file": ("recording.mp3", io.BytesIO(b"audio-payload"), "audio/mpeg")}
    data = {
        "client_id": test_client_id,
        "channel": "VoiceCall",
        "text": "Call transcript",
    }

    response = client.post(
        "/v1/agents/crm/run", data=data, files=files, headers=auth_headers
    )
    assert response.status_code == 422
    assert "not both" in response.json()["detail"].lower()


# =============================================================================
# 6. Advisor Isolation Tests
# =============================================================================


def test_crm_run_advisor_isolation_other_advisor_client(
    client, auth_headers, table_router_factory, test_client_id
):
    """Verifies that an advisor cannot run AgentCRM on a client belonging to another advisor."""
    # Client profiles returns empty because client does not belong to caller
    table_router_factory(client_data=[])

    data = {"client_id": test_client_id, "channel": "Email", "text": "Client email"}
    response = client.post("/v1/agents/crm/run", data=data, headers=auth_headers)
    assert response.status_code == 404
    assert "not found for the authenticated advisor" in response.json()["detail"]
    assert "list clients with GET /v1/clients first" in response.json()["detail"]


def test_opportunities_list_advisor_isolation(
    client, auth_headers, mock_supabase, table_router_factory, test_advisor_id
):
    """Verifies GET /v1/opportunities queries only the caller's advisor_id."""
    table_router_factory(
        opportunities_data=[
            {
                "id": str(uuid4()),
                "advisor_id": test_advisor_id,
                "client_id": str(uuid4()),
                "opportunity_type": "tax_saving",
                "reason": "FY end 80C gap",
                "suggested_message": "Hi, let us review your 80C options.",
                "status": "new",
                "created_at": "2026-03-10T10:00:00Z",
                "updated_at": "2026-03-10T10:00:00Z",
            }
        ]
    )

    response = client.get("/v1/opportunities", headers=auth_headers)
    assert response.status_code == 200
    assert len(response.json()) == 1


def test_opportunities_patch_status_advisor_isolation(
    client, auth_headers, table_router_factory, other_advisor_id
):
    """Verifies PATCH /v1/opportunities/{id} cannot update an opportunity belonging to another advisor."""
    opp_id = str(uuid4())
    # Opportunities returns empty because opportunity does not belong to caller
    table_router_factory(opportunities_data=[])

    response = client.patch(
        f"/v1/opportunities/{opp_id}",
        json={"status": "done"},
        headers=auth_headers,
    )
    assert response.status_code == 404
    assert "Opportunity not found" in response.json()["detail"]


# =============================================================================
# 7. Transcription & Dev-Only Fallback Tests
# =============================================================================


def test_transcribe_audio_groq_model_call(monkeypatch):
    """Verifies Groq hosted Whisper transcription calls the Groq client with settings.GROQ_WHISPER_MODEL."""
    monkeypatch.setattr("app.config.settings.GROQ_API_KEY", "fake-groq-key")
    monkeypatch.setattr(
        "app.config.settings.GROQ_WHISPER_MODEL", "whisper-large-v3-turbo"
    )

    mock_transcription = MagicMock(
        text="Good morning Rajesh, my FD is maturing next week."
    )
    mock_groq_client = MagicMock()
    mock_groq_client.audio.transcriptions.create.return_value = mock_transcription

    with patch("groq.Groq", return_value=mock_groq_client):
        result = transcribe_audio_groq(b"dummy audio data", "call.mp3")
        assert result == "Good morning Rajesh, my FD is maturing next week."
        mock_groq_client.audio.transcriptions.create.assert_called_once()
        call_kwargs = mock_groq_client.audio.transcriptions.create.call_args[1]
        assert call_kwargs["model"] == "whisper-large-v3-turbo"


def test_transcribe_with_local_whisper_dev_only_missing_package():
    """Verifies local faster-whisper raises a helpful error when the dev package is not installed."""
    with patch.dict("sys.modules", {"faster_whisper": None}):
        with pytest.raises(
            RuntimeError,
            match=r"\[DEV-ONLY\] 'faster-whisper' package is not installed",
        ):
            transcribe_with_local_whisper(b"audio-bytes")


# =============================================================================
# 8. Full AgentCRM Workflow End-to-End
# =============================================================================


def test_run_crm_agent_full_pipeline(
    mock_supabase, table_router_factory, test_advisor_id, test_client_id, monkeypatch
):
    """Verifies the complete AgentCRM LangGraph pipeline from text input to storage and opportunities."""
    table_router_factory(
        client_data=[
            {
                "client_id": test_client_id,
                "full_name": "Priya Demo Patel",
                "risk_profile": "Moderate",
            }
        ],
        interactions_data=[{"interaction_id": "d1000000-0000-0000-0000-000000000001"}],
        holdings_data=[
            {
                "scheme_name": "SBI Large & Midcap Fund",
                "amc_code": "SBI_MF",
                "total_units": 100,
                "current_nav": 50,
            }
        ],
        opportunities_data=[{"id": str(uuid4()), "status": "new"}],
    )

    def _mock_generate_json(prompt, schema):
        if schema == SpeakerDiarizationResult:
            return SpeakerDiarizationResult(
                turns=[
                    SpeakerTurn(speaker="Client", text="My FD is maturing soon."),
                    SpeakerTurn(speaker="RM", text="Let us explore debt mutual funds."),
                ],
                formatted_transcript="[Client]: My FD is maturing soon.\n[RM]: Let us explore debt mutual funds.",
            )
        elif schema == CRMExtractionResult:
            return CRMExtractionResult(
                summary="Client discussed upcoming FD maturity and debt fund alternatives.",
                topics=["Fixed Deposit", "Debt Funds"],
                sentiment="positive",
                concerns=["Volatility"],
                action_items=["Prepare debt fund allocation proposal"],
                life_events=["FD maturity"],
                product_interests=["Arbitrage Fund", "Short Duration Fund"],
                follow_up_date="2026-04-18",
            )
        elif schema == OpportunitiesResult:
            return OpportunitiesResult(
                opportunities=[
                    OpportunityCandidate(
                        opportunity_type="fd_reinvestment",
                        reason="Client maturing FD proceeds seeking low volatility alternative",
                        suggested_message="Hi Priya, following our call, here is a draft allocation for your maturing deposit.",
                    )
                ]
            )
        raise ValueError(f"Unexpected schema: {schema}")

    monkeypatch.setattr("agents.crm.graph.generate_json", _mock_generate_json)
    monkeypatch.setattr("agents.crm.graph.embed_text", lambda text: [0.02] * 1536)

    final_state = run_crm_agent(
        advisor_id=test_advisor_id,
        client_id=test_client_id,
        channel_source="VoiceCall",
        raw_text="Good morning Rajesh, my FD is maturing soon.",
    )

    assert final_state["interaction_id"] == "d1000000-0000-0000-0000-000000000001"
    assert len(final_state["embedding_vector"]) == 1536
    assert final_state["extraction"]["sentiment"] == "positive"
    assert len(final_state["opportunities"]) == 1
    assert final_state["opportunities"][0]["status"] == "new"


# =============================================================================
# 9. Backfill and Opportunities Scan Endpoints
# =============================================================================


def test_backfill_embeddings_endpoint(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Verifies POST /v1/agents/crm/backfill-embeddings updates null embedding vectors."""
    monkeypatch.setattr("app.routers.agents.embed_text", lambda text: [0.03] * 1536)

    table_router_factory(
        client_data=[{"client_id": test_client_id}],
        interactions_data=[
            {
                "interaction_id": "d1000000-0000-0000-0000-000000000001",
                "client_id": test_client_id,
                "raw_content_text": "Meeting notes",
                "summary_json": {"summary": "Tax review"},
            }
        ],
    )

    response = client.post(
        "/v1/agents/crm/backfill-embeddings?delay_seconds=0", headers=auth_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["backfilled"] == 1
    assert data["total_processed"] == 1


def test_opportunities_scan_endpoint(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Verifies POST /v1/agents/crm/opportunities/scan scans clients and inserts opportunities."""
    table_router_factory(
        client_data=[
            {
                "client_id": test_client_id,
                "full_name": "Aarav Demo Sharma",
                "risk_profile": "Aggressive",
            }
        ],
        holdings_data=[
            {
                "scheme_name": "HDFC Top 100",
                "amc_code": "HDFC_MF",
                "total_units": 50,
                "current_nav": 100,
            }
        ],
        interactions_data=[
            {
                "channel_source": "WhatsApp",
                "logged_timestamp": "2026-03-01",
                "summary_json": {"summary": "Tax planning"},
            }
        ],
        opportunities_data=[{"id": str(uuid4()), "status": "new"}],
    )

    monkeypatch.setattr(
        "app.routers.agents.generate_json",
        lambda prompt, schema: OpportunitiesResult(
            opportunities=[
                OpportunityCandidate(
                    opportunity_type="tax_saving",
                    reason="Client has pending 80C tax planning gap",
                    suggested_message="Draft message for advisor review",
                )
            ]
        ),
    )

    response = client.post("/v1/agents/crm/opportunities/scan", headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["clients_scanned"] == 1
    assert data["opportunities_created"] == 1


# =============================================================================
# 11. Embedding Timeout, Circuit Breaker, Fallback & Backfill Tests
# =============================================================================


def test_embed_text_retries_and_ipv4_binding(monkeypatch, caplog):
    """Item 1: embed_text connects with 20s/30s timeouts, retries with 1s and 3s backoff on TLS/timeout/429/503, binds IPv4, logs provider/attempt/duration only."""
    reset_embedding_health()
    fake_vector = [0.01] * 1536
    mock_response = MagicMock()
    mock_response.embeddings = [MagicMock(values=fake_vector)]

    attempts_count = 0
    client_instances = []

    def mock_embed_content(*args, **kwargs):
        nonlocal attempts_count
        attempts_count += 1
        if attempts_count == 1:
            raise Exception("_ssl.c:993: The handshake operation timed out")
        elif attempts_count == 2:
            raise Exception("The read operation timed out")
        return mock_response

    class MockGenaiClient:
        def __init__(self, api_key=None, http_options=None):
            self.api_key = api_key
            self.http_options = http_options
            self.models = MagicMock()
            self.models.embed_content.side_effect = mock_embed_content
            client_instances.append(self)

    sleep_calls = []
    monkeypatch.setattr("time.sleep", lambda s: sleep_calls.append(s))
    monkeypatch.setattr("app.config.settings.GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(
        "app.config.settings.GEMINI_EMBEDDING_MODEL", "text-embedding-004"
    )
    monkeypatch.setattr("app.config.settings.EMBED_FORCE_IPV4", True)

    with patch("google.genai.Client", side_effect=MockGenaiClient):
        with caplog.at_level(logging.INFO):
            result = embed_text("Test embedding text")

    assert result == fake_vector
    assert attempts_count == 3
    assert sleep_calls == [1.0, 3.0]

    # Verify IPv4 binding and timeouts on http_options
    last_client = client_instances[-1]
    client_args = last_client.http_options.client_args
    assert client_args["timeout"].connect == 20.0
    assert client_args["timeout"].read == 30.0
    assert "transport" in client_args

    # Verify logging: provider, attempt number and duration only
    embed_logs = [r.message for r in caplog.records if "provider=" in r.message]
    assert len(embed_logs) >= 3
    for log_msg in embed_logs:
        assert "provider=gemini" in log_msg
        assert "attempt=" in log_msg
        assert "duration=" in log_msg
        assert "Test embedding text" not in log_msg


def test_embedding_circuit_breaker(monkeypatch):
    """Item 2: After 3 consecutive failures, mark embeddings unhealthy for 60s and fail fast during window."""
    reset_embedding_health()
    monkeypatch.setattr("time.sleep", lambda s: None)
    monkeypatch.setattr("app.config.settings.GEMINI_API_KEY", "fake-key")
    monkeypatch.setattr(
        "app.config.settings.GEMINI_EMBEDDING_MODEL", "text-embedding-004"
    )

    mock_client = MagicMock()
    mock_client.models.embed_content.side_effect = Exception("503 Service Unavailable")

    with patch("google.genai.Client", return_value=mock_client):
        # 1st call fails
        with pytest.raises(Exception):
            embed_text("call 1")
        assert is_embedding_healthy() is True

        # 2nd call fails
        with pytest.raises(Exception):
            embed_text("call 2")
        assert is_embedding_healthy() is True

        # 3rd call fails -> marks unhealthy
        with pytest.raises(Exception):
            embed_text("call 3")
        assert is_embedding_healthy() is False

        # 4th call: fails fast immediately with AIUnavailableError without calling embed_content again
        mock_client.models.embed_content.reset_mock()
        with pytest.raises(AIUnavailableError, match="unhealthy"):
            embed_text("call 4")
        mock_client.models.embed_content.assert_not_called()

    # Verify recovery after 60s window
    start_time = time.time()
    monkeypatch.setattr("time.time", lambda: start_time + 61.0)
    assert is_embedding_healthy() is True


def test_search_keyword_fallback_on_embedding_failure(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Item 3: POST /v1/search falls back to keyword search when embedding fails, returning HTTP 200 with search_mode 'keyword_fallback' and a note."""
    reset_embedding_health()
    table_router_factory(
        client_data=[{"client_id": test_client_id, "full_name": "Aarav Demo Sharma"}],
        interactions_data=[
            {
                "interaction_id": "d1000000-0000-0000-0000-000000000001",
                "client_id": test_client_id,
                "channel_source": "WhatsApp",
                "raw_content_text": "Discussion on Section 80C tax saving and mutual funds",
                "summary_json": {
                    "summary": "Tax planning ELSS inquiry",
                    "topics": ["80C"],
                },
                "interaction_sentiment": "positive",
                "logged_timestamp": "2026-03-10T10:00:00Z",
            }
        ],
    )

    def _failing_embed(text):
        raise Exception("_ssl.c:993: The handshake operation timed out")

    monkeypatch.setattr("app.routers.search.embed_text", _failing_embed)
    from agents.crm.schemas import SearchAnswerResult

    monkeypatch.setattr(
        "app.routers.search.generate_json",
        lambda prompt, schema: SearchAnswerResult(
            short_answer="Aarav discussed Section 80C tax saving."
        ),
    )

    response = client.post(
        "/v1/search", json={"query": "tax saving", "limit": 5}, headers=auth_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["search_mode"] == "keyword_fallback"
    assert data["note"] is not None
    assert data["count"] == 1
    assert (
        data["matches"][0]["interaction_id"] == "d1000000-0000-0000-0000-000000000001"
    )


def test_crm_run_embedding_failure_stores_interaction_with_warning(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Item 4: POST /v1/agents/crm/run stores interaction with null embedding on embedding failure, returns embedding_stored=False plus warning."""
    reset_embedding_health()
    table_router_factory(
        client_data=[
            {
                "client_id": test_client_id,
                "full_name": "Aarav Demo Sharma",
                "risk_profile": "Moderate",
            }
        ],
        interactions_data=[{"interaction_id": "d1000000-0000-0000-0000-000000000001"}],
        opportunities_data=[],
    )

    def _failing_embed(text):
        raise Exception("Embedding timeout")

    monkeypatch.setattr("agents.crm.graph.embed_text", _failing_embed)
    from agents.crm.schemas import CRMExtractionResult, OpportunitiesResult

    monkeypatch.setattr(
        "agents.crm.graph.generate_json",
        lambda prompt, schema: (
            CRMExtractionResult(
                summary="Tax planning review",
                topics=["tax"],
                sentiment="positive",
                concerns=[],
                action_items=[],
                life_events=[],
                product_interests=["ELSS"],
            )
            if schema == CRMExtractionResult
            else OpportunitiesResult(opportunities=[])
        ),
    )

    response = client.post(
        "/v1/agents/crm/run",
        data={
            "client_id": test_client_id,
            "channel": "WhatsApp",
            "text": "Looking for ELSS mutual funds",
        },
        headers=auth_headers,
    )
    assert response.status_code == 200
    data = response.json()
    assert data["embedding_stored"] is False
    assert data["warning"] is not None
    assert (
        "null embedding" in data["warning"].lower()
        or "failed" in data["warning"].lower()
    )
    assert data["interaction_id"] is not None


def test_backfill_embeddings_statuses_and_503(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Item 5: POST /v1/agents/crm/backfill-embeddings returns completed/partial/failed with per-item reasons, stops early if unhealthy, and returns HTTP 503 when embedding service unreachable."""
    reset_embedding_health()

    # 1. When embeddings are unhealthy upfront -> HTTP 503
    mark_embedding_unhealthy("API outage")
    response_503 = client.post(
        "/v1/agents/crm/backfill-embeddings?delay_seconds=0", headers=auth_headers
    )
    assert response_503.status_code == 503
    assert (
        "unreachable" in response_503.json()["detail"].lower()
        or "unhealthy" in response_503.json()["detail"].lower()
    )

    reset_embedding_health()

    # 2. When every item fails due to unreachable embedding service -> HTTP 503
    table_router_factory(
        client_data=[{"client_id": test_client_id}],
        interactions_data=[
            {
                "interaction_id": "d1000000-0000-0000-0000-000000000001",
                "client_id": test_client_id,
                "raw_content_text": "Meeting notes",
                "summary_json": {"summary": "Tax review"},
            }
        ],
    )

    def _unreachable_embed(text):
        raise Exception("_ssl.c:993: The handshake operation timed out")

    monkeypatch.setattr("app.routers.agents.embed_text", _unreachable_embed)
    response_all_fail = client.post(
        "/v1/agents/crm/backfill-embeddings?delay_seconds=0", headers=auth_headers
    )
    assert response_all_fail.status_code == 503

    reset_embedding_health()

    # 3. Partial / Completed batch
    item_counter = 0

    def _partial_embed(text):
        nonlocal item_counter
        item_counter += 1
        if item_counter == 1:
            return [0.01] * 1536
        return [0.01] * 768  # Invalid dimension -> item failure

    monkeypatch.setattr("app.routers.agents.embed_text", _partial_embed)
    table_router_factory(
        client_data=[{"client_id": test_client_id}],
        interactions_data=[
            {
                "interaction_id": "d1000000-0000-0000-0000-000000000001",
                "client_id": test_client_id,
                "raw_content_text": "Notes 1",
                "summary_json": {"summary": "Tax 1"},
            },
            {
                "interaction_id": "d2000000-0000-0000-0000-000000000002",
                "client_id": test_client_id,
                "raw_content_text": "Notes 2",
                "summary_json": {"summary": "Tax 2"},
            },
        ],
    )
    response_partial = client.post(
        "/v1/agents/crm/backfill-embeddings?delay_seconds=0", headers=auth_headers
    )
    assert response_partial.status_code == 200
    pdata = response_partial.json()
    assert pdata["status"] == "partial"
    assert pdata["backfilled"] == 1
    assert pdata["failed"] == 1
    assert len(pdata["reasons"]) == 1
    assert (
        pdata["reasons"][0]["interaction_id"] == "d2000000-0000-0000-0000-000000000002"
    )


def test_search_never_leaks_another_advisors_rows_in_fallback(
    client, auth_headers, table_router_factory, monkeypatch, test_client_id
):
    """Extra test 1: In fallback mode, search strictly scopes to caller's advisor_id and never leaks another advisor's client rows."""
    reset_embedding_health()
    other_client_id = "c9999999-9999-9999-9999-999999999999"

    # Only test_client_id belongs to the authenticated advisor
    table_router_factory(
        client_data=[{"client_id": test_client_id, "full_name": "Authorized Client"}],
        interactions_data=[
            {
                "interaction_id": "d1000000-0000-0000-0000-000000000001",
                "client_id": test_client_id,
                "channel_source": "WhatsApp",
                "raw_content_text": "Confidential tax portfolio review",
                "summary_json": {"summary": "Tax review"},
                "logged_timestamp": "2026-03-10T10:00:00Z",
            },
            {
                "interaction_id": "d2000000-0000-0000-0000-000000000002",
                "client_id": other_client_id,  # Other advisor's client!
                "channel_source": "WhatsApp",
                "raw_content_text": "Confidential tax portfolio review of other advisor",
                "summary_json": {"summary": "Tax review"},
                "logged_timestamp": "2026-03-10T11:00:00Z",
            },
        ],
    )

    def _failing_embed(text):
        raise Exception("Embedding timeout")

    monkeypatch.setattr("app.routers.search.embed_text", _failing_embed)
    from agents.crm.schemas import SearchAnswerResult

    monkeypatch.setattr(
        "app.routers.search.generate_json",
        lambda prompt, schema: SearchAnswerResult(short_answer="Tax review found."),
    )

    response = client.post(
        "/v1/search", json={"query": "tax portfolio", "limit": 10}, headers=auth_headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["search_mode"] == "keyword_fallback"
    assert data["count"] == 1
    # Ensure other advisor's client row is NEVER present
    matched_ids = [m["interaction_id"] for m in data["matches"]]
    assert "d1000000-0000-0000-0000-000000000001" in matched_ids
    assert "d2000000-0000-0000-0000-000000000002" not in matched_ids


def test_failed_embedding_still_stores_interaction_record(mock_supabase, monkeypatch):
    """Extra test 2: node_embed failure ensures node_store still stores the interaction record with null embedding."""
    from agents.crm.graph import node_embed, node_store

    reset_embedding_health()

    def _failing_embed(text):
        raise Exception("Connection timeout")

    monkeypatch.setattr("agents.crm.graph.embed_text", _failing_embed)

    state = {
        "advisor_id": "31a9167e-7cb1-4293-b7a8-8cc638b25c66",
        "client_id": "c1000000-0000-0000-0000-000000000001",
        "channel_source": "Email",
        "transcript": "Client asked about debt funds",
        "labeled_transcript": "[Client]: Client asked about debt funds",
        "extraction": {"summary": "Debt fund inquiry", "sentiment": "neutral"},
    }

    embed_out = node_embed(state)
    assert embed_out["embedding_vector"] is None

    state["embedding_vector"] = embed_out["embedding_vector"]

    mock_builder = MagicMock()
    mock_builder.insert.return_value = mock_builder
    mock_builder.execute.return_value = MagicMock(
        data=[{"interaction_id": "d1000000-0000-0000-0000-000000000001"}]
    )
    mock_supabase.table.return_value = mock_builder

    store_out = node_store(state)
    assert store_out["interaction_id"] == "d1000000-0000-0000-0000-000000000001"

    # Verify insert payload had embedding_vector = None
    insert_call_args = mock_builder.insert.call_args[0][0]
    assert insert_call_args["embedding_vector"] is None
    assert insert_call_args["client_id"] == "c1000000-0000-0000-0000-000000000001"
