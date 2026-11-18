"""GitHub REST API Client for AgentDeveloper Pull Requests.

Creates branch agent/<proposal id> from main, commits proposal files, and opens a PR.
Safety guarantees:
  - NEVER merges
  - NEVER pushes to main
  - NEVER touches files outside proposal
  - NEVER logs the token
  - If GITHUB_TOKEN is missing, gracefully returns 'PR not opened: GitHub not configured'
"""

import base64
import json
import logging
from typing import Any, Dict, List, Optional, Tuple
import httpx
from app.config import settings

logger = logging.getLogger(__name__)


async def create_pull_request(
    proposal_id: str,
    files: List[Dict[str, Any]],
    explanation: str,
    check_results: Dict[str, Any],
) -> Tuple[bool, str, Optional[str]]:
    """
    Creates a pull request on GitHub for an approved code proposal.
    Returns (success, message, pr_url).
    """
    token = settings.GITHUB_TOKEN.strip() if settings.GITHUB_TOKEN else ""
    repo_slug = settings.GITHUB_REPO.strip() if settings.GITHUB_REPO else ""

    if not token or not repo_slug:
        return False, "PR not opened: GitHub not configured", None

    if "/" not in repo_slug:
        return False, "PR not opened: GitHub not configured", None

    owner, repo = repo_slug.split("/", 1)
    branch_name = f"agent/{proposal_id}"

    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        # 1. Fetch default branch (main) base SHA
        ref_url = f"https://api.github.com/repos/{owner}/{repo}/git/ref/heads/main"
        resp = await client.get(ref_url, headers=headers)
        if resp.status_code != 200:
            logger.error("Failed to fetch main branch ref: HTTP %d", resp.status_code)
            return (
                False,
                f"Failed to fetch base ref from main (status {resp.status_code})",
                None,
            )

        base_sha = resp.json().get("object", {}).get("sha")
        if not base_sha:
            return False, "Could not determine base SHA from main", None

        # 2. Create branch agent/<proposal_id>
        create_ref_url = f"https://api.github.com/repos/{owner}/{repo}/git/refs"
        ref_payload = {
            "ref": f"refs/heads/{branch_name}",
            "sha": base_sha,
        }
        create_ref_resp = await client.post(
            create_ref_url, headers=headers, json=ref_payload
        )
        if create_ref_resp.status_code not in (201, 422):
            logger.error(
                "Failed to create branch: HTTP %d", create_ref_resp.status_code
            )
            return (
                False,
                f"Failed to create branch {branch_name} (status {create_ref_resp.status_code})",
                None,
            )

        # 3. Commit files to the branch using GitHub Contents API
        for file_info in files:
            path = file_info.get("path", "")
            content = file_info.get("content", "")
            b64_content = base64.b64encode(content.encode("utf-8")).decode("utf-8")

            # Check if file exists on target branch to supply current SHA
            file_url = f"https://api.github.com/repos/{owner}/{repo}/contents/{path}"
            check_file_resp = await client.get(
                file_url,
                headers=headers,
                params={"ref": branch_name},
            )

            commit_payload: Dict[str, Any] = {
                "message": f"AgentDeveloper: proposal {proposal_id} - {path}",
                "content": b64_content,
                "branch": branch_name,
            }
            if check_file_resp.status_code == 200:
                existing_sha = check_file_resp.json().get("sha")
                if existing_sha:
                    commit_payload["sha"] = existing_sha

            put_resp = await client.put(file_url, headers=headers, json=commit_payload)
            if put_resp.status_code not in (200, 201):
                logger.error(
                    "Failed to commit file %s: HTTP %d", path, put_resp.status_code
                )
                return (
                    False,
                    f"Failed to commit file {path} (status {put_resp.status_code})",
                    None,
                )

        # 4. Open Pull Request (NEVER merges, NEVER pushes to main)
        pulls_url = f"https://api.github.com/repos/{owner}/{repo}/pulls"
        formatted_checks = json.dumps(check_results, indent=2)
        pr_body = (
            f"## AgentDeveloper Proposal\n\n"
            f"**Proposal ID:** `{proposal_id}`\n\n"
            f"### Explanation\n{explanation}\n\n"
            f"### Security & Quality Checks\n```json\n{formatted_checks}\n```\n\n"
            f"---\n*Safely proposed by AgentDeveloper. Requires human review and merge.*"
        )

        pr_payload = {
            "title": f"AgentDeveloper Proposal: {proposal_id[:8]}",
            "head": branch_name,
            "base": "main",
            "body": pr_body,
        }

        pr_resp = await client.post(pulls_url, headers=headers, json=pr_payload)
        if pr_resp.status_code not in (200, 201):
            logger.error("Failed to create pull request: HTTP %d", pr_resp.status_code)
            return (
                False,
                f"Failed to open pull request (status {pr_resp.status_code})",
                None,
            )

        pr_data = pr_resp.json()
        pr_url = pr_data.get("html_url")
        return True, "PR opened successfully", pr_url
