"""Unit and API tests for unified job tracking (import, audio_note, statement_upload) and GET /v1/jobs/{id}."""

from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from agents.orchestrator.chat_orchestrator import process_chat_statement_upload
from app.main import app
from app.security import AuthContext, require_staff, verify_api_key


ADVISOR_ID = "11111111-1111-1111-1111-111111111111"
OTHER_USER_ID = "22222222-2222-2222-2222-222222222222"
CLIENT_ID = "c1111111-1111-1111-1111-111111111111"


def _make_mock_supabase(jobs_store: list, clients_store: list | None = None):
    """Creates a mock Supabase client with an in-memory `jobs` table."""
    clients = clients_store or [
        {
            "client_id": CLIENT_ID,
            "advisor_id": ADVISOR_ID,
            "full_name": "Aarav Sharma",
            "risk_profile": "Moderate",
            "kyc_status": "Verified",
        }
    ]

    def _table(table_name: str):
        builder = MagicMock()
        state = {"op": None, "payload": None, "filters": []}

        def _select(*args, **kwargs):
            state["op"] = "select"
            return builder

        def _insert(payload):
            state["op"] = "insert"
            state["payload"] = payload
            return builder

        def _update(payload):
            state["op"] = "update"
            state["payload"] = payload
            return builder

        def _eq(col, val):
            state["filters"].append(("eq", col, str(val)))
            return builder

        def _in(col, vals):
            state["filters"].append(("in", col, [str(v) for v in vals]))
            return builder

        def _limit(n):
            return builder

        def _execute():
            if table_name == "jobs":
                if state["op"] == "insert":
                    row = dict(state["payload"])
                    jobs_store.append(row)
                    return MagicMock(data=[row])
                if state["op"] == "update":
                    updated = []
                    for row in jobs_store:
                        if all(
                            (kind == "eq" and str(row.get(col)) == val)
                            for kind, col, val in state["filters"]
                        ):
                            row.update(state["payload"])
                            updated.append(dict(row))
                    return MagicMock(data=updated)
                if state["op"] == "select":
                    matched = [
                        dict(row)
                        for row in jobs_store
                        if all(
                            (kind == "eq" and str(row.get(col)) == val)
                            for kind, col, val in state["filters"]
                        )
                    ]
                    return MagicMock(data=matched)
            elif table_name == "client_profiles":
                if state["op"] == "select":
                    matched = [
                        dict(c)
                        for c in clients
                        if all(
                            (kind == "eq" and str(c.get(col)) == val)
                            or (kind == "in" and str(c.get(col)) in val)
                            for kind, col, val in state["filters"]
                        )
                    ]
                    return MagicMock(data=matched)
            return MagicMock(data=[])

        builder.select.side_effect = _select
        builder.insert.side_effect = _insert
        builder.update.side_effect = _update
        builder.eq.side_effect = _eq
        builder.in_.side_effect = _in
        builder.limit.side_effect = _limit
        builder.execute.side_effect = _execute
        return builder

    mock_sb = MagicMock()
    mock_sb.table.side_effect = _table
    return mock_sb


@pytest.fixture
def staff_ctx():
    return AuthContext(
        user_id=ADVISOR_ID,
        role="solo",
        firm_id=None,
        accessible_advisor_ids=[ADVISOR_ID],
    )


def test_import_creates_and_completes_job(staff_ctx):
    """POST /v1/agents/auditor/run creates a job row (queued -> running -> done) and returns job_id."""
    jobs_store: list = []
    mock_sb = _make_mock_supabase(jobs_store)

    app.dependency_overrides[require_staff] = lambda: staff_ctx
    app.dependency_overrides[verify_api_key] = lambda: staff_ctx

    auditor_result = {
        "run_id": str(uuid4()),
        "status": "completed",
        "rows_read": 8,
        "auto_applied": 5,
        "queued": 1,
        "duplicates_skipped": 2,
        "duplicates_in_file": 1,
        "duplicates_existing": 1,
        "rows_failed": 0,
        "commission_totals": {"upfront": 100.0, "trail": 50.0, "clawback": 0.0, "net": 150.0},
    }

    with (
        patch("app.db.supabase", mock_sb),
        patch("app.routers.agents.supabase", mock_sb),
        patch("app.routers.agents.run_auditor", return_value=auditor_result),
    ):
        client = TestClient(app)
        resp = client.post(
            "/v1/agents/auditor/run",
            files={"file": ("feed.csv", b"folio,amount\n101,5000\n", "text/csv")},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["job_id"]
        assert len(jobs_store) == 1

        job_row = jobs_store[0]
        assert job_row["job_type"] == "import"
        assert job_row["status"] == "done"
        assert job_row["progress"] == 100
        assert job_row["rows_imported"] == 5
        assert job_row["rows_need_review"] == 1
        assert job_row["rows_duplicates"] == 2

        job_resp = client.get(f"/v1/jobs/{body['job_id']}")
        assert job_resp.status_code == 200
        job_data = job_resp.json()
        assert job_data["status"] == "done"
        assert job_data["progress"] == 100
        assert job_data["summary"] == "5 rows imported, 1 needs review, 2 duplicates."


def test_audio_note_creates_and_completes_job(staff_ctx):
    """POST /v1/agents/crm/run with an audio file creates an audio_note job row."""
    jobs_store: list = []
    mock_sb = _make_mock_supabase(jobs_store)

    app.dependency_overrides[require_staff] = lambda: staff_ctx

    crm_state = {
        "interaction_id": str(uuid4()),
        "transcript": "Client wants to increase SIP.",
        "labeled_transcript": "Advisor: Client wants to increase SIP.",
        "extraction": {"summary": "SIP increase discussion"},
        "embedding_vector": [0.1, 0.2],
        "opportunities": [],
    }

    with (
        patch("app.db.supabase", mock_sb),
        patch("app.routers.agents.supabase", mock_sb),
        patch("app.routers.agents.run_crm_agent", return_value=crm_state),
    ):
        client = TestClient(app)
        resp = client.post(
            "/v1/agents/crm/run",
            data={"client_id": CLIENT_ID, "channel": "VoiceCall"},
            files={"file": ("note.mp3", b"fake-mp3-bytes", "audio/mpeg")},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["job_id"]
        assert len(jobs_store) == 1

        job_row = jobs_store[0]
        assert job_row["job_type"] == "audio_note"
        assert job_row["status"] == "done"
        assert job_row["progress"] == 100
        assert job_row["rows_imported"] == 1


def test_statement_upload_creates_job_and_handles_failure(staff_ctx):
    """Statement upload creates a statement_upload job row on both success and failure."""
    jobs_store: list = []
    mock_sb = _make_mock_supabase(jobs_store)

    with (
        patch("app.db.supabase", mock_sb),
        patch("agents.orchestrator.chat_orchestrator.supabase", mock_sb),
        patch("agents.orchestrator.chat_orchestrator.parse_cas_pdf_bytes", return_value=[{"scheme": "HDFC"}]),
        patch("agents.orchestrator.chat_orchestrator.store_external_holdings", return_value=3),
    ):
        res_ok = process_chat_statement_upload(
            ctx=staff_ctx,
            file_name="cas_statement.pdf",
            file_bytes=b"%PDF-1.4 fake",
            target_client_id=CLIENT_ID,
        )
        assert res_ok["job"]["status"] == "done"
        assert res_ok["job"]["progress"] == 100
        assert jobs_store[0]["job_type"] == "statement_upload"
        assert jobs_store[0]["rows_imported"] == 3

    with (
        patch("app.db.supabase", mock_sb),
        patch("agents.orchestrator.chat_orchestrator.supabase", mock_sb),
        patch("agents.orchestrator.chat_orchestrator.parse_cas_pdf_bytes", side_effect=ValueError("corrupt pdf")),
    ):
        res_fail = process_chat_statement_upload(
            ctx=staff_ctx,
            file_name="broken.pdf",
            file_bytes=b"%PDF-1.4 corrupt",
            target_client_id=CLIENT_ID,
        )
        assert res_fail["job"]["status"] == "failed"
        assert res_fail["job"]["progress"] == 100
        assert jobs_store[1]["status"] == "failed"
        assert jobs_store[1]["progress"] == 100


def test_get_job_enforces_ownership_and_plain_language(staff_ctx):
    """GET /v1/jobs/{id} returns plain-language summary without IDs/JSON and blocks other users."""
    job_id = str(uuid4())
    jobs_store = [
        {
            "id": job_id,
            "user_id": ADVISOR_ID,
            "advisor_id": ADVISOR_ID,
            "job_type": "import",
            "status": "done",
            "progress": 100,
            "file_name": "cams.csv",
            "message": f"Processed {job_id} {{\"raw\": true}}",
            "rows_imported": 10,
            "rows_need_review": 2,
            "rows_duplicates": 1,
        }
    ]
    mock_sb = _make_mock_supabase(jobs_store)

    app.dependency_overrides[verify_api_key] = lambda: staff_ctx
    with patch("app.db.supabase", mock_sb):
        client = TestClient(app)
        resp = client.get(f"/v1/jobs/{job_id}")
        assert resp.status_code == 200
        data = resp.json()
        assert data["summary"] == "10 rows imported, 2 need review, 1 duplicate."
        assert job_id not in data["summary"]
        assert "{" not in data["summary"]
        assert job_id not in (data.get("message") or "")
        assert "{" not in (data.get("message") or "")

    other_ctx = AuthContext(
        user_id=OTHER_USER_ID,
        role="solo",
        firm_id=None,
        accessible_advisor_ids=[OTHER_USER_ID],
    )
    app.dependency_overrides[verify_api_key] = lambda: other_ctx
    with patch("app.db.supabase", mock_sb):
        client = TestClient(app)
        forbidden_resp = client.get(f"/v1/jobs/{job_id}")
        assert forbidden_resp.status_code == 403
