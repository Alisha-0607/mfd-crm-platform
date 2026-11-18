"""Client matching engine using multi-signal scoring, concurrency, caching, and batch LLM disambiguation."""

from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import logging
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field
from rapidfuzz import fuzz

from app.llm import AIUnavailableError, generate_json

logger = logging.getLogger(__name__)


class ClientCandidate(BaseModel):
    client_id: str
    full_name: str
    pan_hash: str
    known_folios: List[str]
    known_isins: List[str]
    known_schemes: List[str]
    history_count: int


class DisambiguationResult(BaseModel):
    chosen_client_id: Optional[str] = Field(
        None, description="Client UUID if confident or best guess, null if unknown"
    )
    confidence: float = Field(
        ..., ge=0.0, le=100.0, description="Resolution confidence score (0-100)"
    )
    reasoning: str = Field(
        ..., description="Explanation of why this candidate was selected or flagged"
    )


class BatchDisambiguationItem(BaseModel):
    item_index: int = Field(..., description="Index of the row in the batch (0-based)")
    chosen_client_id: Optional[str] = Field(
        None, description="Client UUID if confident or best guess, null if unknown"
    )
    confidence: float = Field(
        ..., ge=0.0, le=100.0, description="Resolution confidence score (0-100)"
    )
    reasoning: str = Field(
        ..., description="Explanation of why this candidate was selected or flagged"
    )


class BatchDisambiguationResult(BaseModel):
    resolutions: List[BatchDisambiguationItem]


def _hash_pan(pan: str) -> str:
    """SHA-256 hash of a PAN string (never log the raw value)."""
    return hashlib.sha256(pan.strip().upper().encode()).hexdigest()


def _score_candidate(
    row: Dict[str, Any],
    candidate: ClientCandidate,
    *,
    name_is_unique: bool = True,
) -> Tuple[float, Dict[str, Any]]:
    """
    Computes deterministic multi-signal matching score between a row and a candidate client.

    Signals:
    - Folio match (high weight)
    - ISIN match (medium weight)
    - rapidfuzz token sort ratio on name (high weight)
    - past transaction / holdings count (bonus)
    - SHA-256 PAN hash (when row supplies a PAN column)

    Safety rule — no-folio path:
    An exact name match (name_score == 100) may reach >= 92 ONLY when at least
    one of the following is true:
      (a) the folio_number is already in candidate.known_folios, OR
      (b) the ISIN is already held by that client AND name_is_unique is True, OR
      (c) a SHA-256 PAN hash matches candidate.pan_hash (when row has a 'pan' column).
    When NONE of (a)/(b)/(c) hold the score is capped below 92 and a queue
    reason "new folio, please confirm client" is attached in the signals.

    Two clients with the same or near-identical name must never auto-apply on
    name alone — the caller is responsible for passing name_is_unique=False in
    that case.
    """
    row_folio = (row.get("folio_number") or "").strip().upper()
    row_name = (row.get("investor_name") or "").strip()
    row_isin = (row.get("isin") or "").strip().upper()
    # PAN: hash only if the row supplies it; never log the raw value
    row_pan_raw = (row.get("pan") or "").strip()
    row_pan_hash = _hash_pan(row_pan_raw) if row_pan_raw else ""

    folio_match = bool(row_folio and row_folio in candidate.known_folios)
    isin_match = bool(row_isin and row_isin in candidate.known_isins)
    pan_match = bool(row_pan_hash and row_pan_hash == candidate.pan_hash)
    name_score = (
        fuzz.token_sort_ratio(row_name.lower(), candidate.full_name.lower())
        if row_name
        else 0.0
    )

    queue_reason: Optional[str] = None

    if folio_match:
        # (a) Folio is exact; name provides fine-tuning
        # name >=90 → 92-100 (auto-apply), minor typo 70-85 → 80-90 (middle band)
        base = 60.0
        name_contrib = (name_score / 100.0) * 35.0
        confidence = base + name_contrib
        if isin_match:
            confidence = min(100.0, confidence + 5.0)
    else:
        # No exact folio match — apply safety conditions before allowing >= 92
        if name_score == 100.0:
            # Check safety conditions (b) and (c)
            isin_unique_ok = isin_match and name_is_unique  # (b)
            pan_ok = pan_match  # (c)

            if isin_unique_ok or pan_ok:
                # At least one safety anchor: allow high score
                confidence = 92.0
                if pan_ok:
                    confidence = min(100.0, confidence + 2.0)
                if isin_unique_ok:
                    confidence = min(100.0, confidence + 1.0)
                if candidate.history_count > 0:
                    confidence = min(100.0, confidence + 1.0)
            else:
                # No safety anchor for new-folio exact name — cap below 92
                confidence = 88.0  # lands in middle-band → LLM or queue
                if not name_is_unique:
                    # Duplicate names are even riskier — push further down
                    confidence = 65.0
                queue_reason = "new folio, please confirm client"

        elif name_score >= 85.0:
            confidence = 50.0 + ((name_score - 85.0) / 15.0) * 25.0  # 50 to 75
            if isin_match:
                confidence += 12.0
            if candidate.history_count > 0:
                confidence += 4.0
            if not name_is_unique:
                confidence = min(confidence, 65.0)
        else:
            confidence = (name_score / 100.0) * 45.0

    confidence = round(min(100.0, max(0.0, confidence)), 2)
    debug_signals: Dict[str, Any] = {
        "folio_match": folio_match,
        "isin_match": isin_match,
        "pan_match": pan_match,
        "name_score": name_score,
        "name_is_unique": name_is_unique,
        "history_count": candidate.history_count,
    }
    if queue_reason:
        debug_signals["queue_reason"] = queue_reason
    return confidence, debug_signals


def _build_single_prompt(
    row: Dict[str, Any], prompt_candidates: List[Dict[str, Any]]
) -> str:
    return (
        "You are a mutual fund client identification specialist for an Indian distributor CRM. "
        "We have an ambiguous transaction row from an RTA feed that needs precise client attribution.\n\n"
        f"Transaction Record:\n"
        f"- Investor Name: {row.get('investor_name')}\n"
        f"- Folio: {row.get('folio_number')}\n"
        f"- ISIN: {row.get('isin')}\n"
        f"- Scheme: {row.get('scheme_name')}\n"
        f"- AMC: {row.get('amc_code')}\n"
        f"- Amount: {row.get('amount')}\n"
        f"- Date: {row.get('txn_date')}\n\n"
        f"Candidate Clients:\n{json.dumps(prompt_candidates, indent=2)}\n\n"
        "Task:\n"
        "1. Analyze whether this transaction belongs to one of the candidates.\n"
        "2. If an obvious minor typo or sound-alike name matches a candidate with matching folio/scheme, "
        "select that client and return a high confidence (>= 92).\n"
        "3. If truly ambiguous or evidence is insufficient, assign confidence < 92 and provide your best guess.\n"
        "4. Return strict JSON with chosen_client_id, confidence (0-100), and reasoning."
    )


def match_single_row(
    row: Dict[str, Any],
    candidates: List[ClientCandidate],
) -> Dict[str, Any]:
    """
    Matches a single normalized row against an advisor's clients.
    If confidence falls in the ambiguous middle band (70 - 91.99), invokes LLM disambiguation.
    """
    if not candidates:
        return {
            "matched_client_id": None,
            "confidence": 0.0,
            "reason": "No clients registered for this advisor",
            "decision": "review_queue",
        }

    row_name = (row.get("investor_name") or "").strip().lower()
    # Determine whether this name is unique among the advisor's client roster.
    # Two candidates whose normalised names fuzzy-match above 90 are considered
    # near-identical; in that case name_is_unique = False for ALL of them.
    name_match_counts: Dict[str, int] = {}
    for c in candidates:
        key = c.full_name.strip().lower()
        name_match_counts[key] = name_match_counts.get(key, 0) + 1

    def _is_unique_for(c: ClientCandidate) -> bool:
        # Exact duplicates
        if name_match_counts.get(c.full_name.strip().lower(), 1) > 1:
            return False
        # Near-identical (fuzzy > 90) among other candidates
        for other in candidates:
            if other.client_id == c.client_id:
                continue
            if fuzz.token_sort_ratio(row_name, other.full_name.strip().lower()) > 90:
                return False
        return True

    scored_candidates = []
    for c in candidates:
        score, signals = _score_candidate(row, c, name_is_unique=_is_unique_for(c))
        scored_candidates.append((score, c, signals))

    # Sort descending by score
    scored_candidates.sort(key=lambda x: x[0], reverse=True)
    top_score, top_candidate, top_signals = scored_candidates[0]
    runner_up = scored_candidates[1] if len(scored_candidates) > 1 else None

    # Propagate new-folio queue reason if set by scorer
    new_folio_reason: Optional[str] = top_signals.get("queue_reason")

    # Check for ambiguous middle band: score between 70 and 91.99, or runner-up is very close
    is_middle_band = 70.0 <= top_score < 92.0
    is_close_contest = (
        runner_up and (top_score - runner_up[0] < 8.0) and top_score >= 65.0
    )

    if is_middle_band or is_close_contest:
        candidates_to_present = scored_candidates[:3]
        prompt_candidates = [
            {
                "client_id": cand.client_id,
                "full_name": cand.full_name,
                "known_folios": cand.known_folios,
                "known_isins": cand.known_isins,
                "heuristic_score": s,
                "signals": sig,
            }
            for s, cand, sig in candidates_to_present
        ]

        prompt = _build_single_prompt(row, prompt_candidates)

        try:
            disambiguation = generate_json(prompt, DisambiguationResult)
            final_client_id = disambiguation.chosen_client_id or top_candidate.client_id
            final_confidence = round(disambiguation.confidence, 2)
            reason = disambiguation.reasoning
        except AIUnavailableError:
            # Keep the deterministic reason already computed; never overwrite it.
            final_client_id = top_candidate.client_id
            final_confidence = top_score
            _base_reason = (
                new_folio_reason or f"Heuristic match score: {top_score:.2f}%"
            )
            reason = f"{_base_reason} (AI unavailable)"
            return {
                "matched_client_id": (
                    final_client_id if final_confidence > 30.0 else None
                ),
                "confidence": final_confidence,
                "reason": reason,
                "decision": "review_queue",
                "ai_unavailable": True,
            }
        except Exception:
            final_client_id = top_candidate.client_id
            final_confidence = top_score
            reason = f"Heuristic match score: {top_score:.2f}% (LLM disambiguation unavailable)"
    else:
        final_client_id = top_candidate.client_id if top_score > 30.0 else None
        final_confidence = top_score
        reason = f"Heuristic multi-signal match confidence: {top_score:.2f}%"

    # Decision threshold: 92.0
    if final_confidence >= 92.0 and final_client_id:
        decision = "auto_apply"
    else:
        decision = "review_queue"
        # Override with specific new-folio reason when scorer flagged it
        if new_folio_reason and final_confidence < 92.0:
            reason = new_folio_reason
        elif final_confidence < 92.0 and final_client_id:
            reason = f"Confidence {final_confidence:.2f}% is below 92% auto-apply threshold. Best guess: {top_candidate.full_name} ({final_client_id})"
        elif not final_client_id:
            reason = "No matching client could be identified with sufficient certainty."

    return {
        "matched_client_id": final_client_id,
        "confidence": final_confidence,
        "reason": reason,
        "decision": decision,
    }


def _make_row_cache_key(row: Dict[str, Any]) -> Tuple:
    """Normalized cache key for a row to prevent duplicate disambiguation LLM calls."""
    return (
        str(row.get("investor_name") or "").strip().lower(),
        str(row.get("folio_number") or "").strip().upper(),
        str(row.get("isin") or "").strip().upper(),
        str(row.get("scheme_name") or "").strip().lower(),
    )


def match_clients_batch(
    rows: List[Dict[str, Any]],
    candidates: List[ClientCandidate],
    max_workers: int = 4,
    max_llm_calls: int = 10,
    batch_size: int = 5,
) -> Tuple[List[Dict[str, Any]], int]:
    """
    Scores all rows in batch against advisor candidate clients with:
    - Middle band filtering for LLM disambiguation
    - In-memory cache for duplicate rows in file
    - Cap at 10 LLM calls per file (overflow rows go to review_queue with 'disambiguation limit reached')
    - Batched prompts (up to 5 rows per call)
    - Concurrent execution pool (max 4 workers)
    Returns (scored_rows, ai_unavailable_rows_count).
    """
    if not candidates:
        empty_res = []
        for r in rows:
            row_dict = dict(r)
            row_dict.update(
                {
                    "matched_client_id": None,
                    "confidence": 0.0,
                    "reason": "No clients registered for this advisor",
                    "decision": "review_queue",
                }
            )
            empty_res.append(row_dict)
        return empty_res, 0

    # Pre-build name uniqueness map for the full candidate roster.
    # A name is "unique" only if no other candidate has the same or near-identical name.
    name_uniqueness_cache: Dict[str, bool] = {}
    cand_names_lower = [c.full_name.strip().lower() for c in candidates]

    def _is_name_unique(candidate: ClientCandidate) -> bool:
        cid = candidate.client_id
        if cid in name_uniqueness_cache:
            return name_uniqueness_cache[cid]
        my_name = candidate.full_name.strip().lower()
        for other_name in cand_names_lower:
            if other_name == my_name:
                continue  # skip self
            if fuzz.token_sort_ratio(my_name, other_name) > 90:
                name_uniqueness_cache[cid] = False
                return False
        name_uniqueness_cache[cid] = True
        return True

    # Step 1: Pre-score each row deterministically
    intermediate_rows: List[Dict[str, Any]] = []
    uncertain_indices: List[int] = []

    for idx, r in enumerate(rows):
        scored_candidates = []
        for c in candidates:
            score, signals = _score_candidate(r, c, name_is_unique=_is_name_unique(c))
            scored_candidates.append((score, c, signals))

        scored_candidates.sort(key=lambda x: x[0], reverse=True)
        top_score, top_candidate, top_signals = scored_candidates[0]
        runner_up = scored_candidates[1] if len(scored_candidates) > 1 else None

        is_middle_band = 70.0 <= top_score < 92.0
        is_close_contest = (
            runner_up and (top_score - runner_up[0] < 8.0) and top_score >= 65.0
        )

        row_dict = dict(r)
        row_dict["_top_candidate"] = top_candidate
        row_dict["_top_score"] = top_score
        row_dict["_scored_candidates"] = scored_candidates
        row_dict["_queue_reason"] = top_signals.get("queue_reason")

        if is_middle_band or is_close_contest:
            uncertain_indices.append(idx)
        else:
            final_client_id = top_candidate.client_id if top_score > 30.0 else None
            final_confidence = top_score
            queue_reason: Optional[str] = row_dict.get("_queue_reason")
            if final_confidence >= 92.0 and final_client_id:
                decision = "auto_apply"
                reason = (
                    f"Heuristic multi-signal match confidence: {final_confidence:.2f}%"
                )
            else:
                decision = "review_queue"
                if queue_reason:
                    reason = queue_reason
                elif final_confidence < 92.0 and final_client_id:
                    reason = f"Confidence {final_confidence:.2f}% is below 92% auto-apply threshold. Best guess: {top_candidate.full_name} ({final_client_id})"
                else:
                    reason = "No matching client could be identified with sufficient certainty."

            row_dict.update(
                {
                    "matched_client_id": final_client_id,
                    "confidence": final_confidence,
                    "reason": reason,
                    "decision": decision,
                }
            )
        intermediate_rows.append(row_dict)

    # Step 2: Handle uncertain rows using cache, capping, and batching
    disambiguation_cache: Dict[Tuple, Dict[str, Any]] = {}
    rows_to_call: List[Tuple[int, Dict[str, Any]]] = []
    ai_unavailable_count = 0

    for idx in uncertain_indices:
        r = intermediate_rows[idx]
        cache_key = _make_row_cache_key(r)
        if cache_key in disambiguation_cache:
            r.update(disambiguation_cache[cache_key])
        else:
            rows_to_call.append((idx, r))

    # Apply disambiguation cap: up to max_llm_calls batches
    # Each call can batch up to batch_size rows
    max_rows_within_cap = max_llm_calls * batch_size
    eligible_to_call = rows_to_call[:max_rows_within_cap]
    overflow_rows = rows_to_call[max_rows_within_cap:]

    # Overflow rows go to review queue with reason "disambiguation limit reached"
    for idx, r in overflow_rows:
        top_cand = r["_top_candidate"]
        top_sc = r["_top_score"]
        res = {
            "matched_client_id": top_cand.client_id,
            "confidence": top_sc,
            "reason": "disambiguation limit reached",
            "decision": "review_queue",
        }
        r.update(res)
        disambiguation_cache[_make_row_cache_key(r)] = res

    # Chunk eligible rows into batches of up to batch_size
    batches = [
        eligible_to_call[i : i + batch_size]
        for i in range(0, len(eligible_to_call), batch_size)
    ]

    def _execute_batch(
        batch: List[Tuple[int, Dict[str, Any]]],
    ) -> List[Tuple[int, Dict[str, Any]]]:
        results: List[Tuple[int, Dict[str, Any]]] = []

        # If batch is single-row, preserve DisambiguationResult schema for compatibility with existing mocks
        if len(batch) == 1:
            row_idx, row_data = batch[0]
            candidates_to_present = row_data["_scored_candidates"][:3]
            prompt_candidates = [
                {
                    "client_id": cand.client_id,
                    "full_name": cand.full_name,
                    "known_folios": cand.known_folios,
                    "known_isins": cand.known_isins,
                    "heuristic_score": s,
                    "signals": sig,
                }
                for s, cand, sig in candidates_to_present
            ]
            prompt = _build_single_prompt(row_data, prompt_candidates)

            try:
                dis_res = generate_json(prompt, DisambiguationResult)
                final_cid = (
                    dis_res.chosen_client_id or row_data["_top_candidate"].client_id
                )
                final_conf = round(dis_res.confidence, 2)
                dec = (
                    "auto_apply" if final_conf >= 92.0 and final_cid else "review_queue"
                )
                res_dict = {
                    "matched_client_id": final_cid,
                    "confidence": final_conf,
                    "reason": dis_res.reasoning,
                    "decision": dec,
                }
            except AIUnavailableError:
                top_cand = row_data["_top_candidate"]
                top_sc = row_data["_top_score"]
                _det_reason = (
                    row_data.get("_queue_reason")
                    or f"Heuristic match score: {top_sc:.2f}%"
                )
                res_dict = {
                    "matched_client_id": top_cand.client_id if top_sc > 30.0 else None,
                    "confidence": top_sc,
                    "reason": f"{_det_reason} (AI unavailable)",
                    "decision": "review_queue",
                    "ai_unavailable": True,
                }
            except Exception as e:
                top_cand = row_data["_top_candidate"]
                top_sc = row_data["_top_score"]
                res_dict = {
                    "matched_client_id": top_cand.client_id,
                    "confidence": top_sc,
                    "reason": f"Heuristic match score: {top_sc:.2f}% (LLM disambiguation error: {e})",
                    "decision": "review_queue",
                }
            results.append((row_idx, res_dict))
            return results

        # Multi-row batch
        batch_prompt_items = []
        for i, (row_idx, row_data) in enumerate(batch):
            candidates_to_present = row_data["_scored_candidates"][:3]
            prompt_candidates = [
                {
                    "client_id": cand.client_id,
                    "full_name": cand.full_name,
                    "known_folios": cand.known_folios,
                    "known_isins": cand.known_isins,
                    "heuristic_score": s,
                    "signals": sig,
                }
                for s, cand, sig in candidates_to_present
            ]
            batch_prompt_items.append(
                {
                    "item_index": i,
                    "investor_name": row_data.get("investor_name"),
                    "folio_number": row_data.get("folio_number"),
                    "isin": row_data.get("isin"),
                    "scheme_name": row_data.get("scheme_name"),
                    "amount": row_data.get("amount"),
                    "candidates": prompt_candidates,
                }
            )

        batch_prompt = (
            "You are a mutual fund client identification specialist for an Indian distributor CRM. "
            "Resolve each ambiguous transaction record in this batch by matching it to the best candidate.\n\n"
            f"Batch Transactions:\n{json.dumps(batch_prompt_items, indent=2)}\n\n"
            "For each item, return chosen_client_id, confidence (0-100), and reasoning."
        )

        try:
            batch_res = generate_json(batch_prompt, BatchDisambiguationResult)
            res_by_index = {item.item_index: item for item in batch_res.resolutions}
            for i, (row_idx, row_data) in enumerate(batch):
                item = res_by_index.get(i)
                if item:
                    final_cid = (
                        item.chosen_client_id or row_data["_top_candidate"].client_id
                    )
                    final_conf = round(item.confidence, 2)
                    dec = (
                        "auto_apply"
                        if final_conf >= 92.0 and final_cid
                        else "review_queue"
                    )
                    res_dict = {
                        "matched_client_id": final_cid,
                        "confidence": final_conf,
                        "reason": item.reasoning,
                        "decision": dec,
                    }
                else:
                    top_cand = row_data["_top_candidate"]
                    top_sc = row_data["_top_score"]
                    res_dict = {
                        "matched_client_id": top_cand.client_id,
                        "confidence": top_sc,
                        "reason": "Missing from batch disambiguation response",
                        "decision": "review_queue",
                    }
                results.append((row_idx, res_dict))
        except AIUnavailableError:
            for row_idx, row_data in batch:
                top_cand = row_data["_top_candidate"]
                top_sc = row_data["_top_score"]
                _det_reason = (
                    row_data.get("_queue_reason")
                    or f"Heuristic match score: {top_sc:.2f}%"
                )
                results.append(
                    (
                        row_idx,
                        {
                            "matched_client_id": (
                                top_cand.client_id if top_sc > 30.0 else None
                            ),
                            "confidence": top_sc,
                            "reason": f"{_det_reason} (AI unavailable)",
                            "decision": "review_queue",
                            "ai_unavailable": True,
                        },
                    )
                )
        except Exception as exc:
            for row_idx, row_data in batch:
                top_cand = row_data["_top_candidate"]
                top_sc = row_data["_top_score"]
                results.append(
                    (
                        row_idx,
                        {
                            "matched_client_id": top_cand.client_id,
                            "confidence": top_sc,
                            "reason": f"Disambiguation error: {exc}",
                            "decision": "review_queue",
                        },
                    )
                )

        return results

    # Execute batches concurrently with ThreadPoolExecutor (max 4 workers)
    if batches:
        num_workers = min(max_workers, len(batches))
        with ThreadPoolExecutor(max_workers=num_workers) as executor:
            futures = [executor.submit(_execute_batch, b) for b in batches]
            for fut in as_completed(futures):
                batch_results = fut.result()
                for r_idx, r_dict in batch_results:
                    intermediate_rows[r_idx].update(r_dict)
                    cache_key = _make_row_cache_key(intermediate_rows[r_idx])
                    disambiguation_cache[cache_key] = r_dict
                    if r_dict.get("ai_unavailable"):
                        ai_unavailable_count += 1

    # Cleanup temporary helper keys
    final_rows: List[Dict[str, Any]] = []
    for r in intermediate_rows:
        r.pop("_top_candidate", None)
        r.pop("_top_score", None)
        r.pop("_scored_candidates", None)
        r.pop("_queue_reason", None)
        final_rows.append(r)

    return final_rows, ai_unavailable_count
