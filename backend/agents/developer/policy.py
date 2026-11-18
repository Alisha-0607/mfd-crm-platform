"""Policy enforcement for AgentDeveloper proposals.

Allowed write paths:
  - backend/app/extensions/<name>/
  - backend/agents/custom/
  - backend/tests/generated/

Forbidden:
  - backend/db/**
  - .env*
  - backend/app/security.py
  - config.py
  - db.py
  - main.py
  - requirements*.txt
  - Dockerfile*
  - .github/**
  - anything outside the repo, absolute paths, backslashes, any ".." segment
  - non-.py files except README.md

Limits:
  - max 8 files
  - max 400 lines total
  - max 200 KB total size
"""

import re
from typing import Any, Dict, List, Optional, Tuple

MAX_FILES = 8
MAX_TOTAL_LINES = 400
MAX_TOTAL_BYTES = 200 * 1024  # 200 KB = 204,800 bytes

ALLOWED_PATH_PREFIXES = (
    "backend/app/extensions/",
    "backend/agents/custom/",
    "backend/tests/generated/",
)


class PolicyViolation(Exception):
    """Raised when a proposal violates code generation policy."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def validate_file_path(path: str) -> Tuple[bool, Optional[str]]:
    """Validates an individual file path against policy rules."""
    if not path or not isinstance(path, str):
        return False, "Empty or invalid file path."

    # Backslashes are strictly forbidden (must use forward slash)
    if "\\" in path:
        return False, f"Path contains forbidden backslash: '{path}'."

    # Absolute paths are forbidden (Unix root / or Windows drive C:)
    if path.startswith("/") or bool(re.match(r"^[a-zA-Z]:", path)):
        return False, f"Absolute paths are forbidden: '{path}'."

    # Path traversal segments
    parts = path.split("/")
    if ".." in parts or "." in parts:
        return False, f"Path traversal ('.' or '..') is forbidden: '{path}'."

    basename = parts[-1]

    # File extension check: only .py or README.md allowed
    if not (basename == "README.md" or basename.endswith(".py")):
        return (
            False,
            f"Forbidden file type: only .py files and README.md are permitted ('{path}').",
        )

    # Explicit forbidden files and directories
    if path.startswith(".github/") or ".github" in parts:
        return (
            False,
            f"Modifications to .github directory are strictly forbidden: '{path}'.",
        )

    if path.startswith("backend/db/") or "backend/db" in path:
        return (
            False,
            f"Modifications to database schema or migrations are forbidden: '{path}'.",
        )

    if any(p.startswith(".env") for p in parts) or basename.startswith(".env"):
        return (
            False,
            f"Modifications to environment configuration are forbidden: '{path}'.",
        )

    if basename in ("security.py", "config.py", "db.py", "main.py"):
        return False, f"Core framework file '{basename}' cannot be modified: '{path}'."

    if basename.startswith("requirements") and basename.endswith(".txt"):
        return False, f"Modifications to requirements files are forbidden: '{path}'."

    if basename.startswith("Dockerfile"):
        return False, f"Modifications to Dockerfiles are forbidden: '{path}'."

    # Verify against allowed prefixes
    matched_prefix = None
    for prefix in ALLOWED_PATH_PREFIXES:
        if path.startswith(prefix):
            matched_prefix = prefix
            break

    if not matched_prefix:
        return (
            False,
            f"Path '{path}' is not within allowed directories "
            f"(must be under backend/app/extensions/<name>/, backend/agents/custom/, or backend/tests/generated/).",
        )

    # For backend/app/extensions/<name>/, ensure <name> is present and not bare
    if matched_prefix == "backend/app/extensions/":
        rel_after = path[len(matched_prefix) :]
        subparts = rel_after.split("/")
        if len(subparts) < 2 or not subparts[0].strip() or not subparts[1].strip():
            return (
                False,
                f"Extensions must be placed in a named subfolder under backend/app/extensions/<name>/ ('{path}').",
            )

    return True, None


def validate_proposal_policy(files: List[Dict[str, Any]]) -> Tuple[bool, Optional[str]]:
    """
    Validates the entire proposal against file count, size, line count, and path constraints.
    Rejects the WHOLE proposal upon any violation with a readable reason.
    """
    if not files:
        return False, "Proposal must contain at least one file."

    # File count limit
    if len(files) > MAX_FILES:
        return (
            False,
            f"File count limit exceeded: proposal has {len(files)} files, max allowed is {MAX_FILES}.",
        )

    total_lines = 0
    total_bytes = 0

    for file_info in files:
        path = file_info.get("path", "")
        content = file_info.get("content", "")

        if not isinstance(content, str):
            return False, f"File content for '{path}' must be a string."

        # Validate path
        valid_path, reason = validate_file_path(path)
        if not valid_path:
            return False, reason

        line_count = len(content.splitlines())
        byte_count = len(content.encode("utf-8"))

        total_lines += line_count
        total_bytes += byte_count

    # Total line limit
    if total_lines > MAX_TOTAL_LINES:
        return (
            False,
            f"Total line count limit exceeded: proposal has {total_lines} lines, max allowed is {MAX_TOTAL_LINES}.",
        )

    # Total size limit
    if total_bytes > MAX_TOTAL_BYTES:
        return (
            False,
            f"Total size limit exceeded: proposal has {total_bytes} bytes, max allowed is 200 KB ({MAX_TOTAL_BYTES} bytes).",
        )

    return True, None
