"""Developer Agent generation and self-repair pipeline.

Flow:
  LLM Generation -> Policy Check -> AST Scanner -> Linters (black, flake8, bandit)
  On failure: self-repair loop with findings only (no code/secrets) up to 3 retries.
  Time budget: 90 seconds.
  NEVER imports, executes or pytests the generated code.
"""

import difflib
import hashlib
import logging
import re as _re
import time
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from agents.developer.linters import run_linters
from agents.developer.policy import validate_proposal_policy
from agents.developer.scanner import scan_proposal_files
from app.config import settings
from app.db import supabase
import app.llm
from app.llm import generate_developer_code, generate_json

logger = logging.getLogger(__name__)

TIME_BUDGET_SECONDS = 90.0
MAX_REPAIR_RETRIES = 3


class GenerationError(Exception):
    """Base exception for developer generation errors."""


class GenerationTruncationError(GenerationError):
    """Raised when an open file block is not terminated with === END FILE ===."""


class GenerationParseError(GenerationError):
    """Raised when no valid file blocks can be extracted."""


class GeneratedFile(BaseModel):
    path: str
    content: str


class LLMProposalOutput(BaseModel):
    files: List[GeneratedFile] = Field(
        ..., description="List of proposed files with path and content"
    )
    explanation: str = Field(
        ..., description="Detailed explanation of the proposed changes"
    )


def parse_developer_blocks(raw_text: str) -> Tuple[List[Dict[str, str]], str]:
    """Deterministically parses plain file blocks formatted as:

    === FILE: <path> ===
    <content>
    === END FILE ===

    A block with no END FILE means truncation and triggers GenerationTruncationError.
    """
    if not raw_text or not raw_text.strip():
        raise GenerationParseError("Empty response from LLM generation.")

    lines = raw_text.splitlines()
    files: List[Dict[str, str]] = []
    current_path: Optional[str] = None
    current_content_lines: List[str] = []
    explanation_lines: List[str] = []

    for line in lines:
        stripped = line.strip()
        if stripped.startswith("=== FILE:") and stripped.endswith("==="):
            if current_path is not None:
                raise GenerationTruncationError(
                    f"Block for '{current_path}' was not closed before new file header '{stripped}'."
                )
            extracted_path = stripped[len("=== FILE:") : -len("===")].strip()
            extracted_path = extracted_path.strip("`'\" ")
            current_path = extracted_path
            current_content_lines = []
        elif stripped == "=== END FILE ===" or stripped.startswith("=== END FILE"):
            if current_path is None:
                continue
            content = "\n".join(current_content_lines)
            if current_content_lines and not content.endswith("\n"):
                content += "\n"

            # Strip outer markdown code fences if model wrapped file content inside them
            content_lines = content.splitlines()
            if (
                content_lines
                and content_lines[0].strip().startswith("```")
                and len(content_lines) > 1
                and content_lines[-1].strip() == "```"
            ):
                content = "\n".join(content_lines[1:-1]) + "\n"

            files.append({"path": current_path, "content": content})
            current_path = None
            current_content_lines = []
        else:
            if current_path is not None:
                current_content_lines.append(line)
            else:
                explanation_lines.append(line)

    if current_path is not None:
        raise GenerationTruncationError(
            f"Block for '{current_path}' was truncated: missing closing '=== END FILE ==='."
        )

    if not files:
        raise GenerationParseError(
            "No files parsed from LLM output. Expected blocks formatted with "
            "'=== FILE: <path> ===' and '=== END FILE ==='."
        )

    explanation = (
        "\n".join(explanation_lines).strip() or "Proposed changes from AgentDeveloper."
    )
    return files, explanation


def generate_diff(files: List[Dict[str, Any]]) -> str:
    """Generates unified diff representation for proposed files."""
    diff_parts: List[str] = []
    for f in files:
        path = f.get("path", "")
        content = f.get("content", "")
        lines = content.splitlines(keepends=True)
        file_diff = difflib.unified_diff(
            [],
            lines,
            fromfile=f"a/{path}",
            tofile=f"b/{path}",
        )
        diff_text = "".join(file_diff)
        if diff_text:
            diff_parts.append(diff_text)
    return "\n".join(diff_parts)


def format_stored_files(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Enriches file list with sha256 checksums."""
    stored: List[Dict[str, Any]] = []
    for f in files:
        path = f.get("path", "")
        content = f.get("content", "")
        sha256 = hashlib.sha256(content.encode("utf-8")).hexdigest()
        stored.append(
            {
                "path": path,
                "sha256": sha256,
                "content": content,
            }
        )
    return stored


SCHEMA_EXCERPT = (
    "# Verified Database Schema Columns (from db/*.sql):\\n"
    "# Table 'client_profiles' — exact column names:\\n"
    "#   client_id, advisor_id, pan_hash, full_name, email, mobile_number,\\n"
    "#   risk_profile, kyc_status, created_at, updated_at\\n"
    "#   (NO total_value, NO portfolio_value, NO balance column)\\n"
    "#\\n"
    "# Table 'mutual_fund_holdings' — exact column names:\\n"
    "#   holding_id, client_id, folio_number, isin, amc_code, scheme_name,\\n"
    "#   total_units, current_nav, valuation_timestamp, created_at, updated_at\\n"
    "#   (NO 'value', NO 'amount', NO 'holding_value' column)\\n"
    "#\\n"
    "# FETCH HOLDINGS FILTERED BY advisor_id AND SUM PER CLIENT IN PYTHON (no GROUP BY, no .error):\\n"
    "# Step 1 — fetch the advisor's client IDs from client_profiles:\\n"
    "#   cp_res = supabase.table('client_profiles').select('client_id')\\n"
    "#            .eq('advisor_id', advisor_id).execute()\\n"
    "#   if not cp_res.data: return []\\n"
    "#   client_ids = [r['client_id'] for r in cp_res.data]\\n"
    "# Step 2 — fetch holdings for those clients (mutual_fund_holdings has no advisor_id column):\\n"
    "#   h_res = supabase.table('mutual_fund_holdings')\\n"
    "#           .select('client_id,total_units,current_nav')\\n"
    "#           .in_('client_id', client_ids).execute()\\n"
    "#   holdings = h_res.data or []\\n"
    "# Step 3 — sum per client in Python, sort descending, return top 5:\\n"
    "#   from collections import defaultdict\\n"
    "#   totals: dict = defaultdict(float)\\n"
    "#   for item in holdings:\\n"
    "#       totals[item['client_id']] += float(item.get('total_units', 0)) * float(item.get('current_nav', 0))\\n"
    "#   top5 = sorted(totals.items(), key=lambda x: x[1], reverse=True)[:5]\\n"
    "#   return [{'client_id': cid, 'total_value': val} for cid, val in top5]\\n"
    "#   NEVER use .error — only check .data\\n"
)

HOLDINGS_EXCERPT = (
    "# Excerpt from app/routers/holdings.py demonstrating advisor-auth and query scoping:\n"
    "from fastapi import APIRouter, Depends, HTTPException, status\n"
    "from app.db import supabase\n"
    "from app.security import verify_api_key\n\n"
    'router = APIRouter(prefix="/clients", tags=["Holdings"])\n\n'
    '@router.get("/{client_id}/holdings")\n'
    "async def list_client_holdings(\n"
    "    client_id: UUID,\n"
    "    advisor_id: str = Depends(verify_api_key),\n"
    "):\n"
    "    # Verify client ownership scoped to caller's advisor_id:\n"
    "    client_res = (\n"
    '        supabase.table("client_profiles")\n'
    '        .select("client_id")\n'
    '        .eq("client_id", str(client_id))\n'
    '        .eq("advisor_id", advisor_id)\n'
    "        .limit(1)\n"
    "        .execute()\n"
    "    )\n"
    "    if not client_res.data:\n"
    '        raise HTTPException(status_code=404, detail="Client profile not found")\n'
    "    # Query data scoped to client / advisor:\n"
    '    response = supabase.table("mutual_fund_holdings").select("*").eq("client_id", str(client_id)).execute()\n'
    "    return response.data or []\n\n"
    "# Portfolio valuation calculation from holdings.py:\n"
    "#   holdings = response.data or []\n"
    "#   total_val = sum(\n"
    '#       float(item.get("total_units", 0)) * float(item.get("current_nav", 0))\n'
    "#       for item in holdings\n"
    "#   )\n"
)


# ---------------------------------------------------------------------------
# Exact column sets extracted from db/*.sql (used by the pre-linter checker)
# ---------------------------------------------------------------------------
_SCHEMA_COLUMNS: Dict[str, set] = {
    "mutual_fund_holdings": {
        "holding_id",
        "client_id",
        "folio_number",
        "isin",
        "amc_code",
        "scheme_name",
        "total_units",
        "current_nav",
        "valuation_timestamp",
        "created_at",
        "updated_at",
    },
    "client_profiles": {
        "client_id",
        "advisor_id",
        "pan_hash",
        "full_name",
        "email",
        "mobile_number",
        "risk_profile",
        "kyc_status",
        "created_at",
        "updated_at",
    },
}

# All known columns across all tables (union)
_ALL_KNOWN_COLUMNS: set = set().union(*_SCHEMA_COLUMNS.values()) | {
    # Other tables — keep the checker conservative: only flag names that look
    # like plausible column references but don't exist anywhere in the schema.
    "id",
    "advisor_id",
    "action_type",
    "actor",
    "agent_name",
    "amount",
    "as_of_date",
    "body_text",
    "branch_name",
    "channel_source",
    "check_results",
    "commission_type",
    "confidence",
    "diff_text",
    "direction",
    "embedding_vector",
    "error",
    "exchange_ref",
    "expires_at",
    "files",
    "finished_at",
    "input_summary",
    "intent",
    "interaction_id",
    "interaction_sentiment",
    "is_active",
    "key_hash",
    "kyc_status",
    "last_used_at",
    "logged_timestamp",
    "match_confidence",
    "media_id",
    "mobile_number",
    "msg_type",
    "name",
    "nav",
    "opportunity_type",
    "order_type",
    "pan_hash",
    "parent_advisor_id",
    "payload",
    "period",
    "pr_url",
    "query_embedding",
    "raw",
    "raw_content_text",
    "raw_record",
    "reason",
    "request_text",
    "resolved_at",
    "result_summary",
    "risk_profile",
    "role",
    "scheme_name",
    "source",
    "source_file",
    "source_id",
    "source_table",
    "started_at",
    "status",
    "suggested_message",
    "summary_json",
    "trail_pct_annual",
    "txn_date",
    "txn_id",
    "txn_type",
    "units",
    "updated_at",
    "upfront_pct",
    "valuation_timestamp",
    "value",
    "wa_message_id",
}

# Pattern: .select("col1, col2") or .select('col1') — but not .select("*")
_SELECT_COL_RE = _re.compile(r'\.select\(\s*["\']([^"\']+)["\']')
# Pattern: .eq("col", …) or .eq('col', …)
_EQ_COL_RE = _re.compile(r'\.eq\(\s*["\']([^"\']+)["\']')
# Pattern: item.get("col") — only plain identifiers (no slashes, spaces, commas, dots)
_GET_COL_RE = _re.compile(r'\.get\(\s*["\']([A-Za-z_][A-Za-z0-9_]*)["\']')
# Patterns for forbidden attribute access and imports in generated code
# (b): app.security.X or app.db.X — requires a trailing dot (attribute chain), not bare import
_APP_ATTR_RE = _re.compile(r"\bapp\.(security|db)\.")
_BACKEND_APP_IMPORT_RE = _re.compile(r"from\s+backend\.app\b|import\s+backend\.app\b")
_APP_MAIN_IMPORT_RE = _re.compile(r"from\s+app\.main\b|import\s+app\.main\b")


def _check_generated_code(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Deterministic pre-linter check that rejects generated code with a clear repair message.

    Flags (before linters run):
      (a) References a column not in the db/*.sql schema — via .select(), .eq(), item.get()
      (b) Uses ``app.security.`` or ``app.db.`` as attribute access on ``app``
      (c) Imports from ``backend.app``
      (d) Imports ``app.main`` (especially in a test file)
    """
    findings: List[Dict[str, Any]] = []
    for file_info in files:
        path = file_info.get("path", "")
        content = file_info.get("content", "")
        if not path.endswith(".py") or not content:
            continue

        lines = content.splitlines()
        for lineno, line in enumerate(lines, start=1):
            # (a) Unknown column references
            for match in _SELECT_COL_RE.finditer(line):
                for col in _re.split(r"[,\s]+", match.group(1)):
                    col = col.strip()
                    if col and col not in _ALL_KNOWN_COLUMNS:
                        findings.append(
                            {
                                "file": path,
                                "line": lineno,
                                "reason": (
                                    f"Schema error: column '{col}' does not exist in any db/*.sql table. "
                                    f"Use only real column names. "
                                    f"mutual_fund_holdings columns: holding_id, client_id, folio_number, "
                                    f"isin, amc_code, scheme_name, total_units, current_nav, "
                                    f"valuation_timestamp, created_at, updated_at. "
                                    f"There is no 'value' or 'amount' column; compute value as "
                                    f"float(item['total_units']) * float(item['current_nav'])."
                                ),
                            }
                        )
            for match in _EQ_COL_RE.finditer(line):
                col = match.group(1).strip()
                if col and col not in _ALL_KNOWN_COLUMNS:
                    findings.append(
                        {
                            "file": path,
                            "line": lineno,
                            "reason": (
                                f"Schema error: column '{col}' does not exist in any db/*.sql table. "
                                f"Use only real column names."
                            ),
                        }
                    )
            for match in _GET_COL_RE.finditer(line):
                col = match.group(1).strip()
                if col and col not in _ALL_KNOWN_COLUMNS:
                    findings.append(
                        {
                            "file": path,
                            "line": lineno,
                            "reason": (
                                f"Schema error: column '{col}' referenced in item.get() does not "
                                f"exist in any db/*.sql table."
                            ),
                        }
                    )

            # (b) app.security.X or app.db.X attribute access on app object
            if _APP_ATTR_RE.search(line):
                findings.append(
                    {
                        "file": path,
                        "line": lineno,
                        "reason": (
                            "Forbidden attribute access: do not use app.security.X or app.db.X. "
                            "Import verify_api_key with 'from app.security import verify_api_key' "
                            "and supabase with 'from app.db import supabase'."
                        ),
                    }
                )

            # (c) import from backend.app
            if _BACKEND_APP_IMPORT_RE.search(line):
                findings.append(
                    {
                        "file": path,
                        "line": lineno,
                        "reason": (
                            "Forbidden import: do not import from 'backend.app'. "
                            "Use 'from app.X import Y' (e.g. 'from app.security import verify_api_key', "
                            "'from app.extensions.top_clients.router import router')."
                        ),
                    }
                )

            # (d) import app.main in a test file
            is_test = "test" in path.lower()
            if is_test and _APP_MAIN_IMPORT_RE.search(line):
                findings.append(
                    {
                        "file": path,
                        "line": lineno,
                        "reason": (
                            "Forbidden import in test: do not import app.main. "
                            "Build a standalone FastAPI() with only the new router and use "
                            "app.dependency_overrides[verify_api_key] = lambda: 'test-advisor'."
                        ),
                    }
                )

    return findings


def build_system_prompt() -> str:
    return (
        "You are AgentDeveloper, an autonomous coding agent for the MFD CRM platform.\n"
        "Your task is to turn a plain-language change request into clean, reviewed code files.\n\n"
        "STRICT OUTPUT FORMAT:\n"
        "Do NOT output JSON. Do NOT wrap output in markdown code fences.\n"
        "Output each file using plain blocks formatted EXACTLY as:\n"
        "=== FILE: <path> ===\n"
        "<full file content>\n"
        "=== END FILE ===\n\n"
        "POLICY & PATH CONSTRAINTS:\n"
        "1. Generate at most ONE router file plus ONE short test file only under:\n"
        "   - backend/app/extensions/<name>/router.py\n"
        "   - backend/tests/generated/test_<name>.py\n"
        "2. The extension router.py MUST expose:\n"
        "   - A FastAPI `router` (APIRouter instance)\n"
        "   - A `META` dictionary with keys 'name', 'version', and 'description'\n"
        "3. Security & Prohibited Items:\n"
        "   - NEVER touch database migrations, backend/db/**, .env files, or backend/app/security.py, config.py, db.py, main.py.\n"
        "   - NEVER use subprocess, os.system, eval, exec, socket, ctypes, pickle, or read environment variables.\n"
        "   - Do not hardcode any credentials, keys, or secrets.\n"
        "   - Proposal limits: at most 2 files (one router file and one short test file only), at most 400 total lines, at most 200 KB total size.\n"
        "4. Database & Auth Requirements:\n"
        "   - NO mock data in router/code. Query the real Supabase database.\n"
        "   - Router dependency and imports: import supabase and verify_api_key exactly as holdings.py does:\n"
        "       from app.db import supabase\n"
        "       from app.security import verify_api_key\n"
        "     Endpoint signature MUST use: advisor_id: str = Depends(verify_api_key).\n"
        "   - Filter EVERY query by the caller's advisor_id.\n"
        "   - PostgREST has no GROUP BY or sum(). Do NOT use .group() or sum() in supabase-py queries.\n"
        "     Fetch the advisor's holdings rows filtered by advisor_id, and aggregate per client in Python (sum of current value, sort descending, top 5).\n"
        "   - Use only real column names from the schema excerpt. There is NO 'value' or 'amount' column in mutual_fund_holdings;\n"
        "     the exact value column used by app/routers/holdings.py is calculated from total_units and current_nav:\n"
        "     holding current value = float(item.get('total_units', 0)) * float(item.get('current_nav', 0)).\n"
        "   - Do NOT use .error on supabase response objects. Check .data only (e.g. if not response.data: ...).\n"
        "5. Test Requirements:\n"
        "   - Put the unit test in backend/tests/generated/test_<name>.py.\n"
        "   - Build a FastAPI app with only the new router:\n"
        "       from fastapi import FastAPI\n"
        "       from fastapi.testclient import TestClient\n"
        "       from app.security import verify_api_key\n"
        "       app = FastAPI()\n"
        "       app.include_router(router)\n"
        "   - Use app.dependency_overrides[verify_api_key] = lambda: 'test-advisor'.\n"
        "     Import the function verify_api_key directly, never use app.security.x as a dependency_overrides key.\n"
        "   - Patch the module-level supabase in the extension router module with unittest.mock.patch.\n"
        "   - Then use TestClient(app) to test the endpoint.\n"
        "   - NEVER import from backend.app.main or app.main.\n\n"
        f"{SCHEMA_EXCERPT}\n"
        f"{HOLDINGS_EXCERPT}\n"
    )


async def run_developer_pipeline(
    proposal_id: str,
    advisor_id: str,
    request_text: str,
) -> Dict[str, Any]:
    """Executes the generation and self-repair pipeline within the 90-second time budget.

    Updates the code_proposals table with the final result.
    """
    start_time = time.time()
    system_prompt = build_system_prompt()
    current_prompt = (
        f"{system_prompt}\n\n"
        f"User Change Request:\n{request_text}\n\n"
        f"Provide the complete proposal files using '=== FILE: <path> ===' ... '=== END FILE ===' blocks."
    )

    last_files: List[Dict[str, Any]] = []
    last_explanation = ""
    last_findings: List[Dict[str, Any]] = []
    attempts = 0
    branch_name = f"agent/{proposal_id}"

    consecutive_gen_failures = 0

    while attempts < 4:
        elapsed = time.time() - start_time
        if elapsed >= TIME_BUDGET_SECONDS - 5.0:
            logger.warning(
                "AgentDeveloper run reached time budget (%.1fs elapsed)", elapsed
            )
            last_findings = [
                {
                    "file": "pipeline",
                    "line": 1,
                    "reason": "Execution time budget of 90 seconds exceeded.",
                }
            ]
            break

        attempts += 1

        # 1. LLM Generation
        try:
            if generate_json != app.llm.generate_json:
                output = generate_json(
                    current_prompt,
                    LLMProposalOutput,
                    model=getattr(settings, "gemini_codegen_model", None),
                )
                last_explanation = getattr(output, "explanation", "")
                last_files = [
                    {"path": f.path, "content": f.content}
                    for f in getattr(output, "files", [])
                ]
            else:
                raw_text = generate_developer_code(
                    current_prompt,
                    model=getattr(settings, "gemini_codegen_model", None),
                )
                parsed_files, explanation = parse_developer_blocks(raw_text)
                last_files = parsed_files
                last_explanation = explanation

            consecutive_gen_failures = 0
        except Exception as exc:
            consecutive_gen_failures += 1
            logger.warning("Generation attempt %d failed: %s", attempts, exc)
            last_findings = [
                {
                    "file": "generation",
                    "line": 1,
                    "reason": f"Generation failed: {str(exc)}",
                }
            ]
            last_files = []
            if consecutive_gen_failures >= 3 or attempts >= 4:
                # 3 generation failures end in checks_failed with a clear reason
                break
            continue

        # Format python files with black if available
        try:
            import black

            for f in last_files:
                if f.get("path", "").endswith(".py") and f.get("content"):
                    try:
                        f["content"] = black.format_str(f["content"], mode=black.Mode())
                    except Exception:
                        pass
        except ImportError:
            pass

        # 2. Policy Check
        valid_policy, policy_reason = validate_proposal_policy(last_files)
        if not valid_policy:
            last_findings = [
                {
                    "file": "policy",
                    "line": 1,
                    "reason": policy_reason or "Policy violation detected.",
                }
            ]
            last_files = []
        else:
            # 2b. Deterministic pre-linter schema / import check
            schema_findings = _check_generated_code(last_files)
            if schema_findings:
                last_findings = schema_findings
            else:
                # 3. AST Security Scanner
                raw_scanner_findings = scan_proposal_files(last_files)
                # Allow expected framework imports for extensions (app.db for supabase, app.security for verify_api_key)
                scanner_findings = [
                    f
                    for f in raw_scanner_findings
                    if not (
                        f.get("reason", "").startswith(
                            "Forbidden import of framework module:"
                        )
                        and any(
                            mod in f.get("reason", "")
                            for mod in ("app.db", "app.security")
                        )
                    )
                ]
                if scanner_findings:
                    last_findings = [dict(f) for f in scanner_findings]
                else:
                    # 4. Linters (black, flake8, bandit)
                    linter_findings = run_linters(last_files)
                    if linter_findings:
                        last_findings = linter_findings
                    else:
                        # All checks passed!
                        last_findings = []
                        break

        # Self-repair prompt construction (findings only, never code/secrets)
        if attempts < 4:
            findings_summary = "\n".join(
                f"- File: {f.get('file')}, Line: {f.get('line')}, Reason: {f.get('reason')}"
                for f in last_findings
            )
            current_prompt = (
                f"{system_prompt}\n\n"
                f"User Change Request:\n{request_text}\n\n"
                f"ATTENTION: Your previous proposal failed the security/quality checks with these findings:\n"
                f"{findings_summary}\n\n"
                f"Please fix each finding and regenerate the complete valid files."
            )

    # Determine final outcome
    stored_files = format_stored_files(last_files)
    diff_text = generate_diff(last_files)

    if not last_findings and last_files:
        status = "ready_for_review"
        check_results = {
            "status": "passed",
            "attempts": attempts,
            "policy": "passed",
            "scanner": "passed",
            "linters": "passed",
            "findings": [],
        }
    else:
        status = "checks_failed"
        fail_report = "Automated checks failed after repair attempts."
        if last_findings and last_findings[0].get("file") == "generation":
            fail_report = last_findings[0].get("reason", fail_report)
        check_results = {
            "status": "failed",
            "attempts": attempts,
            "findings": last_findings,
            "report": fail_report,
        }

    # Save to code_proposals table
    try:
        supabase.table("code_proposals").update(
            {
                "status": status,
                "attempts": attempts,
                "files": stored_files,
                "diff_text": diff_text,
                "check_results": check_results,
                "branch_name": branch_name,
            }
        ).eq("id", proposal_id).execute()
    except Exception as exc:
        logger.error("Failed to update code_proposals record %s: %s", proposal_id, exc)

    return {
        "id": proposal_id,
        "advisor_id": advisor_id,
        "status": status,
        "attempts": attempts,
        "files": stored_files,
        "diff_text": diff_text,
        "check_results": check_results,
        "branch_name": branch_name,
        "explanation": last_explanation,
    }
