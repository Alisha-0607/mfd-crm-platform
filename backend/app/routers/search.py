"""Semantic search API router (stubbed for Stage 5)."""

from fastapi import APIRouter, Depends, HTTPException, status
from app.schemas import SearchRequest
from app.security import verify_api_key

router = APIRouter(prefix="/search", tags=["Search"])


@router.post("", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def semantic_search(
    payload: SearchRequest,
    advisor_id: str = Depends(verify_api_key),
):
    """
    Search client interactions and CRM data using vector embeddings.
    Stub endpoint returning HTTP 501 until Stage 5.
    """
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Not implemented yet, added in Stage 5",
    )
