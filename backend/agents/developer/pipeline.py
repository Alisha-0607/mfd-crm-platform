"""Developer Agent generation and self-repair pipeline.

Flow:
  LLM Generation -> Policy Check -> AST Scanner -> Linters (black, flake8, bandit)
  On failure: self-repair loop with findings only (no code/secrets) up to 3 retries.
  Time budget: 90 seconds.
  NEVER imports, executes or pytests the generated code.
"""

import difflib
import hashlib
import json
import logging
import time
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from agents.developer.linters import run_linters
from agents.developer.policy import validate_proposal_policy
from agents.developer.scanner import scan_proposal_files
from app.config import settings
from app.db import supabase
from app.llm import generate_json

logger = logging.getLogger(__name__)

TIME_BUDGET_SECONDS = 90.0
MAX_REPAIR_RETRIES = 3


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


def build_system_prompt() -> str:
    return (
        "You are AgentDeveloper, an autonomous coding agent for the MFD CRM platform.\n"
        "Your task is to turn a plain-language change request into clean, reviewed code files.\n\n"
        "STRICT POLICY CONSTRAINTS:\n"
        "1. Write ONLY under these allowed paths:\n"
        "   - backend/app/extensions/<name>/\n"
        "   - backend/agents/custom/\n"
        "   - backend/tests/generated/\n"
        "2. For any extension under backend/app/extensions/<name>/:\n"
        "   - It must expose a FastAPI `router` (APIRouter instance).\n"
        "   - It must expose a `META` dictionary with name, version, and description.\n"
        "3. Always include pytest unit tests under backend/tests/generated/.\n"
        "4. NEVER touch database migrations, backend/db/**, .env files, or backend/app/security.py, config.py, db.py, main.py.\n"
        "5. NEVER use subprocess, os.system, eval, exec, socket, ctypes, pickle, or read environment variables.\n"
        "6. Do not hardcode any credentials, keys, or secrets.\n"
        "7. Total proposal limits: at most 8 files, at most 400 total lines, at most 200 KB total size.\n"
        "8. Output valid JSON matching the requested schema.\n"
    )


async def run_developer_pipeline(
    proposal_id: str,
    advisor_id: str,
    request_text: str,
) -> Dict[str, Any]:
    """
    Executes the generation and self-repair pipeline within the 90-second time budget.
    Updates the code_proposals table with the final result.
    """
    start_time = time.time()
    system_prompt = build_system_prompt()
    current_prompt = (
        f"{system_prompt}\n\n"
        f"User Change Request:\n{request_text}\n\n"
        f"Provide the complete proposal files and explanation."
    )

    last_files: List[Dict[str, Any]] = []
    last_explanation = ""
    last_findings: List[Dict[str, Any]] = []
    attempts = 0
    branch_name = f"agent/{proposal_id}"

    # Allow initial generation + up to MAX_REPAIR_RETRIES retries
    max_attempts = 1 + MAX_REPAIR_RETRIES

    for attempt_idx in range(1, max_attempts + 1):
        elapsed = time.time() - start_time
        if elapsed >= TIME_BUDGET_SECONDS - 5.0:
            logger.warning(
                "AgentDeveloper run reached time budget (%.1fs elapsed)", elapsed
            )
            last_findings.append(
                {
                    "file": "pipeline",
                    "line": 1,
                    "reason": "Execution time budget of 90 seconds exceeded.",
                }
            )
            break

        attempts = attempt_idx

        # 1. LLM Generation
        try:
            output = generate_json(
                current_prompt,
                LLMProposalOutput,
                model=settings.gemini_codegen_model,
            )
            last_explanation = output.explanation
            last_files = [{"path": f.path, "content": f.content} for f in output.files]
        except Exception as exc:
            logger.error("LLM generation failed on attempt %d: %s", attempt_idx, exc)
            last_findings = [
                {
                    "file": "generation",
                    "line": 1,
                    "reason": f"LLM generation failed: {str(exc)}",
                }
            ]
            break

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
        else:
            # 3. AST Security Scanner
            scanner_findings = scan_proposal_files(last_files)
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
        if attempt_idx < max_attempts:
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
        check_results = {
            "status": "failed",
            "attempts": attempts,
            "findings": last_findings,
            "report": "Automated checks failed after repair attempts.",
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
