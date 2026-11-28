"""AgentDeveloper REST API endpoints for code change requests, proposal reviews, approval and rejection."""

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from agents.developer.github_client import create_pull_request
from agents.developer.pipeline import run_developer_pipeline
from app.agent_run_helper import record_agent_run
from app.db import supabase
from app.security import verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/agents/developer", tags=["AgentDeveloper"])

ALLOWED_ROLES = {"solo", "branch_head", "admin"}


def verify_developer_role(advisor_id: str) -> None:
    """Verifies that the advisor has solo, branch_head, or admin role."""
    try:
        resp = (
            supabase.table("advisors")
            .select("role")
            .eq("id", advisor_id)
            .limit(1)
            .execute()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify advisor role",
        ) from exc

    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Advisor not found",
        )

    role = resp.data[0].get("role")
    if role not in ALLOWED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Advisor role '{role}' is not authorized to access AgentDeveloper.",
        )


class CodeChangeRequest(BaseModel):
    request_text: str = Field(
        ..., min_length=1, description="Plain-language description of requested changes"
    )


class ProposalSummaryResponse(BaseModel):
    id: str
    request_text: str
    status: str
    attempts: int
    created_at: Optional[str] = None
    branch_name: Optional[str] = None
    pr_url: Optional[str] = None


@router.post("/requests", status_code=status.HTTP_201_CREATED)
async def create_developer_request(
    payload: CodeChangeRequest,
    advisor_id: str = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Submits a plain-language code change request, running the verification pipeline."""
    verify_developer_role(advisor_id)

    # 1. Create initial proposal record with status 'generating'
    try:
        insert_resp = (
            supabase.table("code_proposals")
            .insert(
                {
                    "advisor_id": advisor_id,
                    "request_text": payload.request_text,
                    "status": "generating",
                    "attempts": 0,
                }
            )
            .execute()
        )
    except Exception as exc:
        logger.error("Failed to insert code_proposals record: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create proposal record",
        ) from exc

    if not insert_resp.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database failed to return inserted proposal",
        )

    proposal = insert_resp.data[0]
    proposal_id = str(proposal["id"])

    # 2. Run developer generation pipeline
    with record_agent_run(
        agent_name="AgentDeveloper",
        advisor_id=advisor_id,
        input_summary={
            "request_text": payload.request_text,
            "proposal_id": proposal_id,
        },
    ) as tracker:
        result = await run_developer_pipeline(
            proposal_id=proposal_id,
            advisor_id=advisor_id,
            request_text=payload.request_text,
        )
        tracker.complete(
            result_summary={
                "proposal_id": proposal_id,
                "status": result.get("status"),
            }
        )

    return {
        "proposal_id": proposal_id,
        "status": result["status"],
    }


@router.get("/proposals")
async def list_developer_proposals(
    advisor_id: str = Depends(verify_api_key),
) -> List[Dict[str, Any]]:
    """Lists code proposals belonging to the authenticated advisor."""
    verify_developer_role(advisor_id)

    resp = (
        supabase.table("code_proposals")
        .select(
            "id, request_text, status, attempts, created_at, updated_at, branch_name, pr_url"
        )
        .eq("advisor_id", advisor_id)
        .order("created_at", desc=True)
        .execute()
    )
    return resp.data or []


@router.get("/proposals/{proposal_id}")
async def get_developer_proposal(
    proposal_id: str,
    advisor_id: str = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Retrieves full proposal details including diff_text and check_results."""
    verify_developer_role(advisor_id)

    resp = (
        supabase.table("code_proposals")
        .select("*")
        .eq("id", proposal_id)
        .eq("advisor_id", advisor_id)
        .limit(1)
        .execute()
    )

    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Proposal not found or access denied.",
        )

    return resp.data[0]


@router.post("/proposals/{proposal_id}/approve")
async def approve_developer_proposal(
    proposal_id: str,
    advisor_id: str = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Approves a proposal and triggers pull request creation (never merges)."""
    verify_developer_role(advisor_id)

    resp = (
        supabase.table("code_proposals")
        .select("*")
        .eq("id", proposal_id)
        .eq("advisor_id", advisor_id)
        .limit(1)
        .execute()
    )

    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Proposal not found or access denied.",
        )

    proposal = resp.data[0]
    files = proposal.get("files") or []
    check_results = proposal.get("check_results") or {}
    explanation = check_results.get("report") or proposal.get("request_text") or ""

    # Open PR via GitHub REST API (never merges, never pushes to main)
    success, msg, pr_url = await create_pull_request(
        proposal_id=proposal_id,
        files=files,
        explanation=explanation,
        check_results=check_results,
    )

    new_status = "pr_opened" if (success and pr_url) else "approved"

    update_payload: Dict[str, Any] = {"status": new_status}
    if pr_url:
        update_payload["pr_url"] = pr_url

    supabase.table("code_proposals").update(update_payload).eq(
        "id", proposal_id
    ).execute()

    return {
        "status": new_status,
        "message": msg,
        "pr_url": pr_url,
    }


@router.post("/proposals/{proposal_id}/reject")
async def reject_developer_proposal(
    proposal_id: str,
    advisor_id: str = Depends(verify_api_key),
) -> Dict[str, Any]:
    """Rejects a code proposal."""
    verify_developer_role(advisor_id)

    resp = (
        supabase.table("code_proposals")
        .select("id")
        .eq("id", proposal_id)
        .eq("advisor_id", advisor_id)
        .limit(1)
        .execute()
    )

    if not resp.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Proposal not found or access denied.",
        )

    supabase.table("code_proposals").update({"status": "rejected"}).eq(
        "id", proposal_id
    ).execute()

    return {
        "status": "rejected",
        "proposal_id": proposal_id,
    }
