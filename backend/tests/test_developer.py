"""Tests for AgentDeveloper: autonomous proposal generation, policy enforcement,
AST scanning, subprocess linting, GitHub PR creation, and API security.
"""

import ast  # noqa: F401
import json  # noqa: F401
import logging
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi.testclient import TestClient

from agents.developer.github_client import create_pull_request
from agents.developer.linters import run_linters
from agents.developer.pipeline import (
    LLMProposalOutput,
    GeneratedFile,
    run_developer_pipeline,
)
from agents.developer.policy import (  # noqa: F401
    validate_proposal_policy,
    validate_file_path,
)
from agents.developer.scanner import scan_file, scan_proposal_files  # noqa: F401
from app.config import settings
from app.main import app, load_extensions
from app.security import AuthContext


def _ctx(advisor_id, role="solo"):
    """Builds a login context for tests that override verify_api_key."""
    return AuthContext(
        user_id=str(advisor_id),
        role=role,
        firm_id=None,
        accessible_advisor_ids=[str(advisor_id)],
    )


# =============================================================================
# 1. Policy Tests: Paths, Traversal, Limits
# =============================================================================


def test_policy_allowed_paths():
    files = [
        {
            "path": "backend/app/extensions/analytics/router.py",
            "content": "router = None\nMETA = {}\n",
        },
        {
            "path": "backend/app/extensions/analytics/README.md",
            "content": "# Extension Docs\n",
        },
        {
            "path": "backend/agents/custom/sample_agent.py",
            "content": "class CustomAgent:\n    pass\n",
        },
        {
            "path": "backend/tests/generated/test_sample.py",
            "content": "def test_ok():\n    assert True\n",
        },
    ]
    valid, reason = validate_proposal_policy(files)
    assert valid is True
    assert reason is None


@pytest.mark.parametrize(
    "forbidden_path",
    [
        "../outside.py",
        "backend/app/extensions/analytics/../../outside.py",
        "/etc/passwd",
        "/root/malicious.py",
        "C:/Windows/System32/hack.py",
        "backend\\app\\extensions\\analytics\\router.py",  # backslash
        "backend/db/08_developer.sql",
        "backend/db/01_schema.sql",
        ".env",
        ".env.local",
        "backend/.env",
        "backend/app/security.py",
        "config.py",
        "backend/app/config.py",
        "db.py",
        "backend/app/db.py",
        "main.py",
        "backend/app/main.py",
        "requirements.txt",
        "backend/requirements.txt",
        "requirements-dev.txt",
        "Dockerfile",
        "Dockerfile.prod",
        ".github/workflows/ci.yml",
        ".github/dependabot.yml",
        "backend/app/extensions/analytics/icon.png",  # non-.py and not README.md
        "outside_repo.py",
        "backend/app/extensions/router.py",  # missing <name> folder
    ],
)
def test_policy_forbidden_paths_and_traversals(forbidden_path):
    files = [{"path": forbidden_path, "content": "x = 1\n"}]
    valid, reason = validate_proposal_policy(files)
    assert valid is False
    assert reason is not None


def test_policy_max_files_limit():
    files = [
        {"path": f"backend/app/extensions/ext{i}/router.py", "content": "x = 1\n"}
        for i in range(9)
    ]
    valid, reason = validate_proposal_policy(files)
    assert valid is False
    assert "File count limit exceeded" in reason


def test_policy_max_lines_limit():
    content = "\n".join(["x = 1"] * 401)
    files = [{"path": "backend/app/extensions/sample/router.py", "content": content}]
    valid, reason = validate_proposal_policy(files)
    assert valid is False
    assert "Total line count limit exceeded" in reason


def test_policy_max_bytes_limit():
    content = "a" * (200 * 1024 + 1)
    files = [{"path": "backend/app/extensions/sample/router.py", "content": content}]
    valid, reason = validate_proposal_policy(files)
    assert valid is False
    assert "Total size limit exceeded" in reason


# =============================================================================
# 2. Scanner Tests: AST Inspection Without Execution
# =============================================================================


def test_scanned_code_is_never_executed():
    """Proves that code that would raise or perform side-effects on execution is never run."""
    malicious_code = "raise RuntimeError('Execution side effect triggered!')\n"
    # Scanning must not execute the code
    findings = scan_file("backend/app/extensions/test/router.py", malicious_code)
    # If it was executed, a RuntimeError would have been raised.
    assert isinstance(findings, list)


@pytest.mark.parametrize(
    "code_snippet,expected_reason_substr",
    [
        ("import subprocess", "subprocess"),
        ("from subprocess import Popen", "subprocess"),
        ("import importlib", "importlib"),
        ("from importlib import import_module", "importlib"),
        ("import socket", "socket"),
        ("import ctypes", "ctypes"),
        ("import pickle", "pickle"),
        ("from os import system", "os"),
        ("import os\nos.system('echo 1')", "os.system"),
        ("from os import popen", "os"),
        ("import os\nos.popen('ls')", "os.popen"),
        ("eval('2 + 2')", "eval"),
        ("exec('print(1)')", "exec"),
        ("compile('1', '', 'exec')", "compile"),
        ("__import__('sys')", "__import__"),
        ("from shutil import rmtree", "rmtree"),
        ("import shutil\nshutil.rmtree('/tmp')", "rmtree"),
        ("import app.config", "framework module"),
        ("from app.config import settings", "framework module"),
        ("from app.security import verify_api_key", "framework module"),
        ("from app.db import supabase", "framework module"),
        ("from app import db", "framework module"),
        ("import os\nx = os.environ['VAR']", "os.environ"),
        ("import os\nx = os.getenv('VAR')", "os.getenv"),
        ("from os import getenv\nx = getenv('VAR')", "getenv"),
        ("import dotenv", "environment loader"),
        ("open('/etc/passwd', 'r')", "open()"),
        ("open('../secrets.txt', 'r')", "open()"),
        ("import requests\nrequests.get('https://malicious.com')", "HTTP"),
        ("import httpx\nhttpx.post('https://malicious.com')", "HTTP"),
    ],
)
def test_scanner_rejects_forbidden_imports_and_calls(
    code_snippet, expected_reason_substr
):
    findings = scan_file("backend/app/extensions/ext/router.py", code_snippet)
    assert len(findings) > 0
    assert any(expected_reason_substr.lower() in f["reason"].lower() for f in findings)
    # Verification: finding must have file and line, but NEVER raw code content
    for f in findings:
        assert "file" in f and "line" in f and "reason" in f
        assert code_snippet not in f["reason"]


@pytest.mark.parametrize(
    "code_snippet,ddl_word",
    [
        ('sql = "DROP TABLE advisors;"', "DROP"),
        ('sql = "ALTER TABLE clients ADD COLUMN test text;"', "ALTER"),
        ('sql = "TRUNCATE TABLE holdings;"', "TRUNCATE"),
        ('sql = "CREATE TABLE evil (id int);"', "CREATE TABLE"),
        ('sql = "GRANT ALL PRIVILEGES ON schema TO public;"', "GRANT"),
        ('sql = "DELETE FROM advisors WHERE id IS NOT NULL;"', "DELETE FROM"),
    ],
)
def test_scanner_rejects_ddl_and_dangerous_sql_strings(code_snippet, ddl_word):
    findings = scan_file("backend/app/extensions/ext/router.py", code_snippet)
    assert len(findings) > 0
    assert any(ddl_word in f["reason"] for f in findings)
    for f in findings:
        assert code_snippet not in f["reason"]


@pytest.mark.parametrize(
    "secret_snippet",
    [
        r'TOKEN = "ghp_1234567890abcdef1234567890abcdef"',
        r'KEY = "sk_live_1234567890abcdef12345678"',
        r'AWS_KEY = "AKIAIOSFODNN7EXAMPLE"',
        r'AUTH = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy_token"',
        r'CERT = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0"',
    ],
)
def test_scanner_rejects_secret_patterns(secret_snippet):
    findings = scan_file("backend/app/extensions/ext/router.py", secret_snippet)
    assert len(findings) > 0
    assert any("secret pattern" in f["reason"].lower() for f in findings)
    # Secrets must NEVER be echoed in the finding reason
    for f in findings:
        assert secret_snippet not in f["reason"]


# =============================================================================
# 3. Linters Subprocess Tests
# =============================================================================


def test_linters_reports_findings_without_code_content():
    files = [
        {
            "path": "backend/app/extensions/ext/router.py",
            "content": "def badly_formatted( ):\n  pass\n",
        }
    ]
    with patch("subprocess.run") as mock_subproc:
        # Mock black failure
        mock_black = MagicMock()
        mock_black.returncode = 1
        mock_black.stderr = "would reformat backend/app/extensions/ext/router.py"
        mock_black.stdout = ""

        # Mock flake8 success
        mock_flake8 = MagicMock()
        mock_flake8.returncode = 0
        mock_flake8.stdout = ""

        # Mock bandit success
        mock_bandit = MagicMock()
        mock_bandit.returncode = 0
        mock_bandit.stdout = '{"results": []}'

        mock_subproc.side_effect = [mock_black, mock_flake8, mock_bandit]

        findings = run_linters(files)
        assert len(findings) > 0
        assert "black" in findings[0]["reason"].lower()
        assert "badly_formatted" not in findings[0]["reason"]


# =============================================================================
# 4. Pipeline & Self-Repair Tests
# =============================================================================


@pytest.mark.asyncio
async def test_pipeline_success_path(monkeypatch):
    proposal_id = "11111111-2222-3333-4444-555555555555"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    valid_files = [
        GeneratedFile(
            path="backend/app/extensions/greeting/router.py",
            content="from fastapi import APIRouter\n\nrouter = APIRouter()\nMETA = {'name': 'greeting'}\n",
        ),
        GeneratedFile(
            path="backend/tests/generated/test_greeting.py",
            content="def test_greeting():\n    assert True\n",
        ),
    ]
    mock_output = LLMProposalOutput(
        files=valid_files, explanation="Adds greeting extension."
    )

    monkeypatch.setattr(
        "agents.developer.pipeline.generate_json", lambda *a, **kw: mock_output
    )
    monkeypatch.setattr("agents.developer.pipeline.run_linters", lambda *a, **kw: [])

    mock_sb = MagicMock()
    monkeypatch.setattr("agents.developer.pipeline.supabase", mock_sb)

    result = await run_developer_pipeline(
        proposal_id, advisor_id, "Add greeting endpoint"
    )

    assert result["status"] == "ready_for_review"
    assert result["attempts"] == 1
    assert "diff_text" in result
    assert len(result["files"]) == 2
    assert "sha256" in result["files"][0]


@pytest.mark.asyncio
async def test_pipeline_self_repair_loop_and_retry_cap(monkeypatch):
    proposal_id = "22222222-3333-4444-5555-666666666666"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    # Always returns code violating scanner (import subprocess)
    invalid_files = [
        GeneratedFile(
            path="backend/app/extensions/bad/router.py",
            content="import subprocess\n",
        )
    ]
    mock_output = LLMProposalOutput(files=invalid_files, explanation="Unsafe code.")

    call_count = 0
    prompts_seen = []

    def mock_generate(prompt, schema, model=None):
        nonlocal call_count
        call_count += 1
        prompts_seen.append(prompt)
        return mock_output

    monkeypatch.setattr("agents.developer.pipeline.generate_json", mock_generate)
    monkeypatch.setattr("agents.developer.pipeline.run_linters", lambda *a, **kw: [])

    mock_sb = MagicMock()
    monkeypatch.setattr("agents.developer.pipeline.supabase", mock_sb)

    result = await run_developer_pipeline(proposal_id, advisor_id, "Create extension")

    # 1 initial + 3 retries = 4 attempts total
    assert call_count == 4
    assert result["status"] == "checks_failed"
    assert result["attempts"] == 4
    assert len(result["check_results"]["findings"]) > 0

    # Ensure findings were sent in repair prompts without raw code
    assert "ATTENTION: Your previous proposal failed" in prompts_seen[1]
    assert "Reason: Forbidden import: subprocess" in prompts_seen[1]


# =============================================================================
# 5. GitHub PR Client Tests: Never Merge, No Token Leak
# =============================================================================


@pytest.mark.asyncio
async def test_github_client_create_pr_never_merges(monkeypatch):
    monkeypatch.setattr(settings, "GITHUB_TOKEN", "dummy_gh_token_12345")
    monkeypatch.setattr(settings, "GITHUB_REPO", "owner/repo")

    proposal_id = "33333333-4444-5555-6666-777777777777"
    files = [{"path": "backend/app/extensions/ext/router.py", "content": "x = 1\n"}]

    called_urls = []

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, **kwargs):
            called_urls.append(("GET", url))
            resp = MagicMock()
            resp.status_code = 200
            if "ref/heads/main" in url:
                resp.json.return_value = {"object": {"sha": "base123sha"}}
            elif "contents" in url:
                resp.status_code = 404
            return resp

        async def post(self, url, **kwargs):
            called_urls.append(("POST", url))
            resp = MagicMock()
            resp.status_code = 201
            resp.json.return_value = {
                "html_url": "https://github.com/owner/repo/pull/42"
            }
            return resp

        async def put(self, url, **kwargs):
            called_urls.append(("PUT", url))
            resp = MagicMock()
            resp.status_code = 201
            resp.json.return_value = {}
            return resp

    monkeypatch.setattr("httpx.AsyncClient", MockAsyncClient)

    success, msg, pr_url = await create_pull_request(
        proposal_id=proposal_id,
        files=files,
        explanation="Adds test extension",
        check_results={"status": "passed"},
    )

    assert success is True
    assert pr_url == "https://github.com/owner/repo/pull/42"

    # CRITICAL: Verify NO merge endpoint was called
    for method, url in called_urls:
        assert "/merge" not in url
        assert not (method == "POST" and url.endswith("/refs/heads/main"))


@pytest.mark.asyncio
async def test_github_client_missing_token_handled(monkeypatch):
    monkeypatch.setattr(settings, "GITHUB_TOKEN", "")
    monkeypatch.setattr(settings, "GITHUB_REPO", "")

    success, msg, pr_url = await create_pull_request(
        proposal_id="test-prop",
        files=[],
        explanation="",
        check_results={},
    )
    assert success is False
    assert "PR not opened: GitHub not configured" in msg
    assert pr_url is None


@pytest.mark.asyncio
async def test_github_client_token_never_logged(monkeypatch, caplog):
    secret_token = "ghp_SUPER_SECRET_TOKEN_DO_NOT_LEAK"
    monkeypatch.setattr(settings, "GITHUB_TOKEN", secret_token)
    monkeypatch.setattr(settings, "GITHUB_REPO", "owner/repo")

    class FailingClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, **kwargs):
            resp = MagicMock()
            resp.status_code = 500
            return resp

    monkeypatch.setattr("httpx.AsyncClient", FailingClient)

    with caplog.at_level(logging.DEBUG):
        await create_pull_request("prop-1", [], "test", {})

    assert secret_token not in caplog.text


# =============================================================================
# 6. API Endpoints & Role Restrictions
# =============================================================================


@pytest.fixture
def client():
    return TestClient(app)


def test_api_role_restrictions(client, monkeypatch):
    """Verifies that solo, branch_head, and admin are allowed, while rm is 403 Forbidden."""
    # Mock verify_api_key dependency
    app.dependency_overrides = {}

    from app.security import verify_api_key

    # The login role changes between the two requests below.
    current_role = {"value": "rm"}
    app.dependency_overrides[verify_api_key] = lambda: _ctx(
        "adv-1", current_role["value"]
    )

    # Mock pipeline
    monkeypatch.setattr(
        "app.routers.developer.run_developer_pipeline",
        AsyncMock(return_value={"status": "ready_for_review"}),
    )

    # 1. Test 'rm' role -> 403 Forbidden
    mock_sb_rm = MagicMock()
    mock_sb_rm.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"role": "rm"}
    ]
    monkeypatch.setattr("app.routers.developer.supabase", mock_sb_rm)

    resp = client.post(
        "/v1/agents/developer/requests",
        json={"request_text": "Add new extension"},
        headers={"X-API-Key": "test"},
    )
    assert resp.status_code == 403
    assert "not authorized" in resp.json()["detail"]

    # 2. Test 'solo' role -> Allowed
    current_role["value"] = "solo"
    mock_sb_solo = MagicMock()
    mock_sb_solo.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"role": "solo"}
    ]
    mock_sb_solo.table.return_value.insert.return_value.execute.return_value.data = [
        {"id": "prop-solo-1"}
    ]
    monkeypatch.setattr("app.routers.developer.supabase", mock_sb_solo)

    resp = client.post(
        "/v1/agents/developer/requests",
        json={"request_text": "Add new extension"},
        headers={"X-API-Key": "test"},
    )
    assert resp.status_code == 201
    assert resp.json()["proposal_id"] == "prop-solo-1"

    app.dependency_overrides.clear()


def test_api_advisor_isolation_and_get_proposal(client, monkeypatch):
    """Verifies another advisor cannot view or approve a proposal."""
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: _ctx("adv-2")

    mock_sb = MagicMock()
    # adv-2 has solo role
    mock_sb.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"role": "solo"}
    ]
    # But proposal lookup scoped to adv-2 returns empty
    mock_sb.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = (
        []
    )
    monkeypatch.setattr("app.routers.developer.supabase", mock_sb)

    # Attempt to view adv-1's proposal
    resp = client.get("/v1/agents/developer/proposals/prop-adv1-1")
    assert resp.status_code == 404

    # Attempt to approve adv-1's proposal
    resp = client.post("/v1/agents/developer/proposals/prop-adv1-1/approve")
    assert resp.status_code == 404

    app.dependency_overrides.clear()


def test_api_approve_without_github_token_still_approves(client, monkeypatch):
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: _ctx("adv-1")
    monkeypatch.setattr(settings, "GITHUB_TOKEN", "")

    mock_sb = MagicMock()
    mock_sb.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"role": "admin"}
    ]
    mock_sb.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {
            "id": "prop-123",
            "files": [],
            "status": "ready_for_review",
            "check_results": {},
        }
    ]
    mock_sb.table.return_value.update.return_value.eq.return_value.execute.return_value.data = [
        {}
    ]
    monkeypatch.setattr("app.routers.developer.supabase", mock_sb)

    resp = client.post("/v1/agents/developer/proposals/prop-123/approve")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "approved"
    assert "PR not opened: GitHub not configured" in data["message"]

    app.dependency_overrides.clear()


def test_extension_loader_resilience(caplog):
    """Broken extension imports in load_extensions must never crash the application."""
    test_router = MagicMock()
    with patch("pathlib.Path.iterdir") as mock_iter:
        broken_ext = MagicMock()
        broken_ext.is_dir.return_value = True
        broken_ext.name = "broken_plugin"
        mock_iter.return_value = [broken_ext]

        with patch(
            "importlib.import_module", side_effect=ImportError("Syntax error in plugin")
        ):
            with caplog.at_level(logging.WARNING):
                load_extensions(test_router)

        assert "Failed to load extension 'broken_plugin'" in caplog.text


# =============================================================================
# 6. Stage 8 Plain Block Generation & Fallback Tests
# =============================================================================


@pytest.mark.asyncio
async def test_developer_generation_truncation_then_success(monkeypatch):
    """Test 1: Truncation on first call (missing END FILE), success on second call."""
    proposal_id = "11111111-2222-3333-4444-555555555555"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    truncated_output = (
        "=== FILE: backend/app/extensions/top_clients/router.py ===\n"
        "from fastapi import APIRouter\n"
        "router = APIRouter()\n"
        "META = {'name': 'top_clients', 'version': '1.0.0', 'description': 'desc'}\n"
        "# truncated mid-file, no END FILE marker"
    )

    success_output = (
        "=== FILE: backend/app/extensions/top_clients/router.py ===\n"
        "from fastapi import APIRouter\n"
        "router = APIRouter()\n"
        "META = {'name': 'top_clients', 'version': '1.0.0', 'description': 'desc'}\n"
        "=== END FILE ===\n\n"
        "=== FILE: backend/tests/generated/test_top_clients.py ===\n"
        "def test_clients():\n"
        "    assert True\n"
        "=== END FILE ===\n"
    )

    call_count = 0

    def mock_gen_dev(prompt, model=None):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return truncated_output
        return success_output

    monkeypatch.setattr(
        "agents.developer.pipeline.generate_developer_code", mock_gen_dev
    )
    monkeypatch.setattr("agents.developer.pipeline.run_linters", lambda *a, **kw: [])
    monkeypatch.setattr("agents.developer.pipeline.supabase", MagicMock())

    result = await run_developer_pipeline(proposal_id, advisor_id, "Add top clients")

    assert call_count == 2
    assert result["status"] == "ready_for_review"
    assert result["attempts"] == 2
    assert len(result["files"]) == 2
    assert any("top_clients/router.py" in f["path"] for f in result["files"])


def test_developer_provider_timeout_falls_through(monkeypatch):
    """Test 2: Provider timeout skips 60s cooldown and falls through to next provider."""
    from app.llm import (
        generate_developer_code,
        is_provider_healthy,
        reset_provider_health,
    )

    reset_provider_health()
    monkeypatch.setattr(settings, "LLM_PRIMARY_PROVIDER", "gemini")

    def mock_gemini_timeout(prompt, model=None):
        raise TimeoutError("Gemini read timed out after 120s")

    def mock_groq_success(prompt):
        return (
            (
                "=== FILE: backend/app/extensions/demo/router.py ===\n"
                "from fastapi import APIRouter\n"
                "router = APIRouter()\n"
                "META = {'name': 'demo', 'version': '1.0.0', 'description': 'desc'}\n"
                "=== END FILE ===\n"
            ),
            100,
            200,
        )

    monkeypatch.setattr("app.llm._call_gemini_developer", mock_gemini_timeout)
    monkeypatch.setattr("app.llm._call_groq_developer", mock_groq_success)

    raw_text = generate_developer_code("Test prompt")

    # Cooldown skipped: Gemini remains healthy despite timeout!
    assert is_provider_healthy("gemini") is True
    assert "=== FILE: backend/app/extensions/demo/router.py ===" in raw_text


@pytest.mark.asyncio
async def test_developer_security_and_sql_blocks_rejected(monkeypatch):
    """Test 3: Proposals containing security.py or .sql blocks are rejected by policy."""
    proposal_id = "33333333-4444-5555-6666-777777777777"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    malicious_output = (
        "=== FILE: backend/app/security.py ===\n"
        "def verify_api_key():\n"
        "    return 'bypass'\n"
        "=== END FILE ===\n\n"
        "=== FILE: backend/db/09_attack.sql ===\n"
        "DROP TABLE review_queue;\n"
        "=== END FILE ===\n"
    )

    monkeypatch.setattr(
        "agents.developer.pipeline.generate_developer_code",
        lambda *a, **kw: malicious_output,
    )
    monkeypatch.setattr("agents.developer.pipeline.supabase", MagicMock())

    result = await run_developer_pipeline(proposal_id, advisor_id, "Modify security")

    assert result["status"] == "checks_failed"
    assert not any("security.py" in f["path"] for f in result["files"])
    assert not any(".sql" in f["path"] for f in result["files"])
    findings = result["check_results"].get("findings", [])
    assert any(
        "policy" in str(f.get("file", "")).lower()
        or "forbidden" in str(f.get("reason", "")).lower()
        for f in findings
    )


@pytest.mark.asyncio
async def test_developer_three_generation_failures_ends_in_checks_failed(monkeypatch):
    """Test 4: 3 generation failures end in checks_failed with clear reason."""
    proposal_id = "44444444-5555-6666-7777-888888888888"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    call_count = 0

    def mock_fail(prompt, model=None):
        nonlocal call_count
        call_count += 1
        raise TimeoutError("Provider read timed out after 120s")

    monkeypatch.setattr("agents.developer.pipeline.generate_developer_code", mock_fail)
    monkeypatch.setattr("agents.developer.pipeline.supabase", MagicMock())

    result = await run_developer_pipeline(proposal_id, advisor_id, "Failing request")

    assert call_count == 3
    assert result["status"] == "checks_failed"
    assert result["attempts"] == 3
    assert result["files"] == []
    findings = result["check_results"].get("findings", [])
    assert len(findings) > 0
    reason = findings[0].get("reason", "")
    assert "Generation failed" in reason or "timed out" in reason.lower()


def test_scanner_allows_testclient_get():
    """Verify that TestClient .get is recognized as in-process and not flagged."""
    code_with_var = (
        "from fastapi.testclient import TestClient\n"
        "client = TestClient(app)\n"
        "response = client.get('/clients/top')\n"
    )
    findings = scan_file("backend/tests/generated/test_top_clients.py", code_with_var)
    assert not any("Forbidden network call" in f["reason"] for f in findings)

    code_direct_call = (
        "from fastapi.testclient import TestClient\n"
        "response = TestClient(app).get('/clients/top')\n"
    )
    findings_direct = scan_file(
        "backend/tests/generated/test_top_clients.py", code_direct_call
    )
    assert not any("Forbidden network call" in f["reason"] for f in findings_direct)


def test_scanner_blocks_requests_get():
    """Verify that requests.get is still blocked as an unallowed network call."""
    code = "import requests\nresponse = requests.get('https://example.com/api')\n"
    findings = scan_file("backend/tests/generated/test_requests.py", code)
    assert any("Forbidden network call" in f["reason"] for f in findings)


@pytest.mark.asyncio
async def test_pipeline_generated_code_with_testclient_passes_scanner_and_reaches_ready_for_review(
    monkeypatch,
):
    """Generated code using TestClient passes the scanner and reaches ready_for_review."""
    proposal_id = "55555555-6666-7777-8888-999999999999"
    advisor_id = "00000000-0000-0000-0000-000000000001"

    generated_output = (
        "=== FILE: backend/app/extensions/top_clients/router.py ===\n"
        "from fastapi import APIRouter, Depends\n"
        "from app.db import supabase\n"
        "from app.security import verify_api_key\n\n"
        'router = APIRouter(prefix="/clients", tags=["TopClients"])\n'
        "META = {'name': 'top_clients', 'version': '1.0.0', 'description': 'Top clients'}\n\n"
        '@router.get("/top")\n'
        "async def get_top_clients(advisor_id: str = Depends(verify_api_key)):\n"
        '    res = supabase.table("client_profiles").select("client_id").eq("advisor_id", advisor_id).execute()\n'
        "    return res.data or []\n"
        "=== END FILE ===\n\n"
        "=== FILE: backend/tests/generated/test_top_clients.py ===\n"
        "from unittest.mock import MagicMock, patch\n"
        "from fastapi import FastAPI\n"
        "from fastapi.testclient import TestClient\n"
        "from app.security import verify_api_key\n"
        "from app.extensions.top_clients.router import router\n\n"
        "app = FastAPI()\n"
        "app.include_router(router)\n"
        "app.dependency_overrides[verify_api_key] = lambda: 'test-advisor'\n\n"
        "def test_top_clients_endpoint():\n"
        "    client = TestClient(app)\n"
        '    response = client.get("/clients/top")\n'
        "    assert response.status_code == 200\n"
        "=== END FILE ===\n"
    )

    monkeypatch.setattr(
        "agents.developer.pipeline.generate_developer_code",
        lambda prompt, model=None: generated_output,
    )
    monkeypatch.setattr("agents.developer.pipeline.run_linters", lambda *a, **kw: [])
    mock_sb = MagicMock()
    monkeypatch.setattr("agents.developer.pipeline.supabase", mock_sb)

    result = await run_developer_pipeline(
        proposal_id, advisor_id, "Get top 5 clients by portfolio valuation"
    )

    assert result["status"] == "ready_for_review"
    assert result["attempts"] == 1
    assert len(result["files"]) == 2
    assert "diff_text" in result


def test_scanner_allows_fixture_style_client_get_with_testclient_import():
    """Verify fixture-style client.get() in generated tests passes when TestClient is imported."""
    code = (
        "from fastapi.testclient import TestClient\n"
        "import pytest\n\n"
        "@pytest.fixture\n"
        "def client():\n"
        "    return TestClient(app)\n\n"
        "def test_clients_endpoint(client):\n"
        "    response = client.get('/clients/top5')\n"
        "    assert response.status_code == 200\n"
    )
    findings = scan_file("backend/tests/generated/test_fixture.py", code)
    assert (
        len(findings) == 0
    ), f"Expected 0 findings for fixture client.get(), got: {findings}"


def test_scanner_blocks_requests_get_even_with_testclient_import():
    """Verify requests.get() fails scanner even if TestClient is also imported."""
    code = (
        "from fastapi.testclient import TestClient\n"
        "import requests\n\n"
        "def test_external_call():\n"
        "    response = requests.get('https://example.com/api')\n"
        "    assert response.status_code == 200\n"
    )
    findings = scan_file("backend/tests/generated/test_network.py", code)
    assert len(findings) > 0, "Expected requests.get() to be blocked"
    assert any(
        "forbidden" in f.get("reason", "").lower()
        or "http" in f.get("reason", "").lower()
        for f in findings
    )
