"""Subprocess linter execution on temporary copies of generated files.

Runs:
  - black --check
  - flake8
  - bandit -r

NEVER imports, executes or pytests the code.
Extracts findings with file and line only, never code content.
"""

import json
import logging
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from typing import Any, Dict, List

logger = logging.getLogger(__name__)


def run_linters(files: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Executes black, flake8, and bandit on temporary copies of generated files.
    Returns findings with file, line, and reason only.
    """
    py_files = [f for f in files if f.get("path", "").endswith(".py")]
    if not py_files:
        return []

    findings: List[Dict[str, Any]] = []

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_path = Path(tmp_dir)

        # Write files into temporary directory matching structure
        path_mapping: Dict[str, str] = (
            {}
        )  # absolute temp path -> original relative path
        for file_info in py_files:
            orig_path = file_info.get("path", "")
            content = file_info.get("content", "")

            # Maintain clean relative paths
            target_file = tmp_path / orig_path
            target_file.parent.mkdir(parents=True, exist_ok=True)
            target_file.write_text(content, encoding="utf-8")
            path_mapping[str(target_file.resolve()).lower()] = orig_path

        def _map_file(file_str: str) -> str:
            resolved = str(Path(file_str).resolve()).lower()
            for tmp_f, orig in path_mapping.items():
                if resolved == tmp_f or resolved.endswith(Path(orig).name.lower()):
                    return orig
            return Path(file_str).name

        python_exe = sys.executable

        # 1. black --check
        try:
            black_res = subprocess.run(
                [python_exe, "-m", "black", "--check", str(tmp_path)],
                capture_output=True,
                text=True,
                timeout=20,
            )
            if black_res.returncode != 0:
                # Black found formatting issues
                for line in black_res.stderr.splitlines():
                    if "would be reformatted" in line:
                        parts = line.split()
                        affected = parts[0] if parts else ""
                        orig_f = _map_file(affected)
                        findings.append(
                            {
                                "file": orig_f,
                                "line": 1,
                                "reason": "Code formatting violation (black --check failed)",
                            }
                        )
                if not findings:
                    findings.append(
                        {
                            "file": py_files[0].get("path", ""),
                            "line": 1,
                            "reason": "Code formatting violation: black --check failed",
                        }
                    )
        except Exception as exc:
            logger.warning("Error running black subprocess: %s", exc)

        # 2. flake8
        try:
            flake8_res = subprocess.run(
                [python_exe, "-m", "flake8", "--max-line-length=120", str(tmp_path)],
                capture_output=True,
                text=True,
                timeout=20,
            )
            if flake8_res.returncode != 0:
                for line in flake8_res.stdout.splitlines():
                    parts = line.split(":", 3)
                    if len(parts) >= 4:
                        f_path, line_no, _, issue_desc = (
                            parts[0],
                            parts[1],
                            parts[2],
                            parts[3],
                        )
                        try:
                            l_num = int(line_no.strip())
                        except ValueError:
                            l_num = 1
                        orig_f = _map_file(f_path)
                        findings.append(
                            {
                                "file": orig_f,
                                "line": l_num,
                                "reason": f"Flake8 violation: {issue_desc.strip()}",
                            }
                        )
        except Exception as exc:
            logger.warning("Error running flake8 subprocess: %s", exc)

        # 3. bandit -r (JSON output)
        try:
            bandit_res = subprocess.run(
                [python_exe, "-m", "bandit", "-r", str(tmp_path), "-f", "json"],
                capture_output=True,
                text=True,
                timeout=20,
            )
            if bandit_res.stdout:
                try:
                    data = json.loads(bandit_res.stdout)
                    for issue in data.get("results", []):
                        f_path = issue.get("filename", "")
                        orig_f = _map_file(f_path)
                        findings.append(
                            {
                                "file": orig_f,
                                "line": issue.get("line_number", 1),
                                "reason": f"Bandit security issue: {issue.get('issue_text')}",
                            }
                        )
                except json.JSONDecodeError:
                    if bandit_res.returncode != 0:
                        findings.append(
                            {
                                "file": py_files[0].get("path", ""),
                                "line": 1,
                                "reason": "Bandit security check reported warnings",
                            }
                        )
        except Exception as exc:
            logger.warning("Error running bandit subprocess: %s", exc)

    return findings
