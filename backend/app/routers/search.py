"""Semantic search API router grounded in vector embeddings and LLM answer synthesis."""

import json
import logging
from typing import Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from agents.crm.schemas import SearchAnswerResult
from app.db import supabase
from app.llm import embed_text, generate_json, is_embedding_healthy
from app.schemas import SearchMatch, SearchRequest, SearchResponse
from app.security import AuthContext, require_staff

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/search", tags=["Search"])


def _synthesize_answer(query: str, matches: List[SearchMatch]) -> str:
    """Synthesizes a grounded short answer strictly from retrieved matches."""
    if not matches:
        return "No relevant interactions found."

    context_blocks = []
    for idx, match in enumerate(matches, 1):
        summary_val = (
            match.summary_json if match.summary_json else match.raw_content_text[:300]
        )
        context_blocks.append(
            f"Record {idx} (Client: {match.client_name or match.client_id}, Channel: {match.channel_source}, Similarity: {match.similarity:.2f}):\n{summary_val}"
        )
    context_text = "\n\n".join(context_blocks)

    prompt = (
        "You are an advisory assistant answering an advisor's question using their client interaction memory.\n"
        "STRICT GROUNDING RULE:\n"
        "Answer the user query using ONLY the factual contents of the relevant records below.\n"
        "If the records do not contain the answer or are not relevant to the query, answer with: 'No relevant interactions found.'\n"
        "Do NOT speculate, assume, or fabricate any facts not explicitly present.\n\n"
        f"Query: {query}\n\n"
        f"--- RELEVANT RECORDS ---\n{context_text}\n------------------------"
    )

    try:
        answer_result = generate_json(prompt, SearchAnswerResult)
        return answer_result.short_answer
    except Exception as exc:
        logger.warning("Search answer synthesis failed: %s", exc)
        return "No relevant interactions found."


def _keyword_search_fallback(
    query: str, limit: int, ctx: AuthContext
) -> SearchResponse:
    """
    Fallback keyword search over raw_content_text and summary_json.
    Scoped strictly to the caller's accessible advisor IDs, ordered by recency.
    """
    try:
        clients_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name")
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .execute()
        )
        clients = clients_res.data or []
    except Exception as exc:
        logger.error(
            "Failed to fetch client profiles in keyword fallback search: %s", exc
        )
        clients = []

    client_id_set = {str(c["client_id"]) for c in clients if c.get("client_id")}
    client_names = {
        str(c["client_id"]): c.get("full_name", "")
        for c in clients
        if c.get("client_id")
    }

    if not client_id_set:
        return SearchResponse(
            query=query,
            matches=[],
            short_answer="No relevant interactions found.",
            count=0,
            search_mode="keyword_fallback",
            note="Embedding service unavailable or unhealthy; fell back to keyword search.",
        )

    try:
        int_res = (
            supabase.table("crm_interaction_vectors")
            .select(
                "interaction_id, client_id, channel_source, raw_content_text, summary_json, interaction_sentiment, logged_timestamp"
            )
            .in_("client_id", list(client_id_set))
            .order("logged_timestamp", desc=True)
            .execute()
        )
        raw_interactions = int_res.data or []
    except Exception as exc:
        logger.error("Failed to fetch interactions in keyword fallback search: %s", exc)
        raw_interactions = []

    query_lower = query.lower()
    matching_rows = []
    for row in raw_interactions:
        # Strictly verify client belongs to this advisor's scope
        row_client_id = str(row.get("client_id", ""))
        if row_client_id not in client_id_set:
            continue

        raw_content = str(row.get("raw_content_text") or "").lower()
        summary_obj = row.get("summary_json")
        if isinstance(summary_obj, (dict, list)):
            summary_str = json.dumps(summary_obj).lower()
        else:
            summary_str = str(summary_obj or "").lower()

        if (query_lower in raw_content) or (query_lower in summary_str):
            matching_rows.append(row)

    matching_rows.sort(
        key=lambda r: str(r.get("logged_timestamp") or ""),
        reverse=True,
    )
    limited_matches = matching_rows[:limit]

    enriched_matches: List[SearchMatch] = []
    for item in limited_matches:
        c_id_str = str(item["client_id"])
        enriched_matches.append(
            SearchMatch(
                interaction_id=UUID(str(item["interaction_id"])),
                client_id=UUID(c_id_str),
                client_name=client_names.get(c_id_str),
                channel_source=item.get("channel_source", "WhatsApp"),
                raw_content_text=item.get("raw_content_text", ""),
                summary_json=item.get("summary_json"),
                interaction_sentiment=item.get("interaction_sentiment"),
                logged_timestamp=item.get("logged_timestamp"),
                similarity=0.0,
            )
        )

    short_answer = _synthesize_answer(query, enriched_matches)

    return SearchResponse(
        query=query,
        matches=enriched_matches,
        short_answer=short_answer,
        count=len(enriched_matches),
        search_mode="keyword_fallback",
        note="Embedding service unavailable or unhealthy; fell back to keyword search.",
    )


@router.post("", response_model=SearchResponse)
async def semantic_search(
    payload: SearchRequest,
    ctx: AuthContext = Depends(require_staff),
):
    """
    Search client interactions and CRM memories using 1536-dimensional vector embeddings.
    Calls match_interactions RPC scoped strictly to the caller's accessible advisor IDs.
    Synthesizes a grounded short answer using ONLY the returned matches.
    If query embedding fails or embeddings are unhealthy, falls back to keyword search.
    """
    query = payload.query.strip()
    limit = payload.limit or 5

    # 1. Check if embeddings are healthy and attempt embedding generation
    use_fallback = not is_embedding_healthy()
    query_vector: Optional[List[float]] = None

    if not use_fallback:
        try:
            query_vector = embed_text(query)
        except Exception as exc:
            logger.warning(
                "Query embedding generation failed, falling back to keyword search: %s",
                exc,
            )
            use_fallback = True

    if use_fallback or query_vector is None:
        return _keyword_search_fallback(query=query, limit=limit, ctx=ctx)

    # 2. Call match_interactions for each accessible advisor and merge results.
    # The RPC takes a single p_advisor_id; we fan-out when there are multiple.
    raw_matches: List[Dict] = []
    for adv_id in ctx.accessible_advisor_ids:
        try:
            rpc_res = supabase.rpc(
                "match_interactions",
                {
                    "query_embedding": query_vector,
                    "match_count": limit,
                    "p_advisor_id": adv_id,
                },
            ).execute()
            raw_matches.extend(rpc_res.data or [])
        except Exception as exc:
            logger.error(
                "match_interactions RPC call failed for advisor %s: %s", adv_id, exc
            )
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Vector similarity search failed: {str(exc)}",
            ) from exc

    # De-duplicate by interaction_id and sort by similarity desc
    seen_ids: set = set()
    deduped: List[Dict] = []
    for m in sorted(
        raw_matches, key=lambda x: float(x.get("similarity", 0.0)), reverse=True
    ):
        iid = str(m.get("interaction_id", ""))
        if iid and iid not in seen_ids:
            seen_ids.add(iid)
            deduped.append(m)
    raw_matches = deduped[:limit]

    if not raw_matches:
        return SearchResponse(
            query=query,
            matches=[],
            short_answer="No relevant interactions found.",
            count=0,
            search_mode="semantic",
            note=None,
        )

    # 3. Enrich matches with client full names
    client_ids = list({str(m["client_id"]) for m in raw_matches if m.get("client_id")})
    client_names: Dict[str, str] = {}
    if client_ids:
        try:
            c_res = (
                supabase.table("client_profiles")
                .select("client_id, full_name")
                .in_("client_id", client_ids)
                .execute()
            )
            for c in c_res.data or []:
                client_names[str(c["client_id"])] = c.get("full_name", "")
        except Exception as exc:
            logger.warning("Could not enrich client names for search matches: %s", exc)

    enriched_matches: List[SearchMatch] = []
    for item in raw_matches:
        c_id_str = str(item["client_id"])
        enriched_matches.append(
            SearchMatch(
                interaction_id=UUID(str(item["interaction_id"])),
                client_id=UUID(str(item["client_id"])),
                client_name=client_names.get(c_id_str),
                channel_source=item.get("channel_source", "WhatsApp"),
                raw_content_text=item.get("raw_content_text", ""),
                summary_json=item.get("summary_json"),
                interaction_sentiment=item.get("interaction_sentiment"),
                logged_timestamp=item.get("logged_timestamp"),
                similarity=float(item.get("similarity", 0.0)),
            )
        )

    # 4. Synthesize short answer strictly from retrieved matches
    short_answer = _synthesize_answer(query, enriched_matches)

    return SearchResponse(
        query=query,
        matches=enriched_matches,
        short_answer=short_answer,
        count=len(enriched_matches),
        search_mode="semantic",
        note=None,
    )
