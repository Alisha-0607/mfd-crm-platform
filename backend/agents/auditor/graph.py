"""LangGraph state graph implementation for AgentAuditor with performance hardening, time budgets, and batched DB operations."""

from datetime import datetime, timezone
import hashlib
import json
import logging
import time
from typing import Any, Dict, List, Optional, Tuple
import uuid
from langgraph.graph import END, StateGraph

from app import cache
from app.db import supabase
from app.llm import AIUnavailableError, get_ai_calls_count
from agents.auditor.client_matcher import ClientCandidate, match_clients_batch
from agents.auditor.column_mapper import map_columns_with_llm
from agents.auditor.commissions import calculate_commissions_for_txns
from agents.auditor.normalizer import normalize_rows
from agents.auditor.parsers import parse_file_content
from agents.auditor.state import AuditorState

logger = logging.getLogger(__name__)


class DuplicateFileError(Exception):
    """Raised when a file with the same SHA-256 hash has already been imported."""

    def __init__(
        self, message: str, batch_id: Optional[str] = None, file_hash: str = ""
    ):
        super().__init__(message)
        self.batch_id = batch_id
        self.file_hash = file_hash


def _is_budget_exceeded(state: AuditorState) -> bool:
    """Checks whether the overall time budget has been exceeded."""
    start_t = state.get("start_time", 0.0)
    budget = state.get("time_budget", 90.0)
    return (time.perf_counter() - start_t) >= budget


def node_parse_file(state: AuditorState) -> Dict[str, Any]:
    """Node A: Parse uploaded file into rows (up to 5000 rows)."""
    t0 = time.perf_counter()
    logger.info("Node 'parse_file' started")

    raw_rows = parse_file_content(state["file_name"], state["file_bytes"])

    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info(
        "Node 'parse_file' finished in %.2fms (read %d rows)", dt, len(raw_rows)
    )
    timings = dict(state.get("timings") or {})
    timings["parse_file"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": 0,
    }
    return {"raw_rows": raw_rows, "timings": timings}


def node_map_columns(state: AuditorState) -> Dict[str, Any]:
    """Node B: Column mapping using cache, alias fast-path, or LLM fallback."""
    t0 = time.perf_counter()
    logger.info("Node 'map_columns' started")

    timings = dict(state.get("timings") or {})
    if _is_budget_exceeded(state):
        logger.warning("Time budget reached before map_columns")
        dt_sec = round(time.perf_counter() - t0, 4)
        timings["map_columns"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {"column_mapping": {}, "time_budget_hit": True, "timings": timings}

    raw_rows = state.get("raw_rows", [])
    try:
        mapping = map_columns_with_llm(raw_rows)
        dt = (time.perf_counter() - t0) * 1000.0
        dt_sec = round(time.perf_counter() - t0, 4)
        logger.info("Node 'map_columns' finished in %.2fms", dt)
        timings["map_columns"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {"column_mapping": mapping, "timings": timings}
    except AIUnavailableError as exc:
        logger.error("AI unavailable during column mapping: %s", exc)
        dt = (time.perf_counter() - t0) * 1000.0
        dt_sec = round(time.perf_counter() - t0, 4)
        logger.info("Node 'map_columns' finished in %.2fms (AI unavailable)", dt)
        timings["map_columns"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {
            "column_mapping": {},
            "ai_unavailable_rows": len(raw_rows),
            "timings": timings,
        }


def node_normalize(state: AuditorState) -> Dict[str, Any]:
    """Node C: Deterministic Python normalization of rows, with per-row error isolation."""
    t0 = time.perf_counter()
    logger.info("Node 'normalize' started")

    raw_rows = state.get("raw_rows", [])
    column_mapping = state.get("column_mapping", {})
    timings = dict(state.get("timings") or {})

    # If column mapping failed due to AI unavailable, send all to failed_rows
    if state.get("ai_unavailable_rows", 0) > 0 and not any(column_mapping.values()):
        failed = [
            {
                "row_index": i,
                "raw_row": r,
                "error": "AI unavailable during column mapping",
                "ai_unavailable": True,
            }
            for i, r in enumerate(raw_rows)
        ]
        dt = (time.perf_counter() - t0) * 1000.0
        dt_sec = round(time.perf_counter() - t0, 4)
        logger.info(
            "Node 'normalize' finished in %.2fms (all rows queued due to AI unavailable)",
            dt,
        )
        timings["normalize"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {"normalized_rows": [], "failed_rows": failed, "timings": timings}

    normalized_rows: List[Dict[str, Any]] = []
    failed_rows: List[Dict[str, Any]] = []
    budget_hit = False

    for i, raw_row in enumerate(raw_rows):
        if _is_budget_exceeded(state):
            budget_hit = True
            failed_rows.append(
                {"row_index": i, "raw_row": raw_row, "error": "time budget reached"}
            )
            continue

        try:
            result = normalize_rows([raw_row], column_mapping)
            if result:
                normalized_rows.extend(result)
        except Exception as exc:
            mapped_fields = {}
            for k in ("investor_name", "folio_number", "isin", "txn_type", "txn_date"):
                col = column_mapping.get(k)
                if col and col in raw_row and raw_row[col] is not None:
                    mapped_fields[k] = str(raw_row[col]).strip()
            failed_rows.append(
                {
                    "row_index": i,
                    "raw_row": raw_row,
                    "mapped_fields": mapped_fields,
                    "error": str(exc),
                }
            )

    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info(
        "Node 'normalize' finished in %.2fms (normalized=%d, failed=%d)",
        dt,
        len(normalized_rows),
        len(failed_rows),
    )
    timings["normalize"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": 0,
    }
    return {
        "normalized_rows": normalized_rows,
        "failed_rows": failed_rows,
        "time_budget_hit": state.get("time_budget_hit", False) or budget_hit,
        "timings": timings,
    }


def _load_advisor_candidates(
    advisor_id: str,
) -> Tuple[List[ClientCandidate], List[Dict[str, Any]], List[Dict[str, Any]], int]:
    """
    Fetches candidate clients and their transaction/holding history for an advisor.
    Returns (candidates, raw_holdings_data, raw_txns_data, db_round_trips_count).
    """
    db_calls = 0

    # 1. Fetch clients
    clients_res = (
        supabase.table("client_profiles")
        .select("client_id, full_name, pan_hash")
        .eq("advisor_id", advisor_id)
        .execute()
    )
    db_calls += 1
    clients_data = clients_res.data or []
    if not clients_data:
        return [], [], [], db_calls

    client_ids = [c["client_id"] for c in clients_data]

    # 2. Fetch holdings for these clients
    holdings_res = (
        supabase.table("mutual_fund_holdings")
        .select(
            "holding_id, client_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav"
        )
        .in_("client_id", client_ids)
        .execute()
    )
    db_calls += 1
    holdings_data = holdings_res.data or []

    # 3. Fetch past transactions for these clients
    txns_res = (
        supabase.table("transactions")
        .select(
            "txn_id, client_id, folio_number, isin, txn_type, units, amount, nav, txn_date"
        )
        .in_("client_id", client_ids)
        .execute()
    )
    db_calls += 1
    txns_data = txns_res.data or []

    # Aggregate by client_id
    candidates = []
    for c in clients_data:
        cid = str(c["client_id"])
        c_holdings = [h for h in holdings_data if str(h.get("client_id")) == cid]
        c_txns = [t for t in txns_data if str(t.get("client_id")) == cid]

        folios = list(
            {
                h["folio_number"].strip().upper()
                for h in c_holdings
                if h.get("folio_number")
            }
            | {
                t["folio_number"].strip().upper()
                for t in c_txns
                if t.get("folio_number")
            }
        )
        isins = list(
            {h["isin"].strip().upper() for h in c_holdings if h.get("isin")}
            | {t["isin"].strip().upper() for t in c_txns if t.get("isin")}
        )
        schemes = list({h["scheme_name"] for h in c_holdings if h.get("scheme_name")})

        candidates.append(
            ClientCandidate(
                client_id=cid,
                full_name=c["full_name"],
                pan_hash=c.get("pan_hash", ""),
                known_folios=folios,
                known_isins=isins,
                known_schemes=schemes,
                history_count=len(c_txns),
            )
        )

    return candidates, holdings_data, txns_data, db_calls


def node_match_clients(state: AuditorState) -> Dict[str, Any]:
    """Node D: Multi-signal scoring, concurrency, and batch LLM disambiguation."""
    t0 = time.perf_counter()
    logger.info("Node 'match_clients' started")

    db_trips = state.get("db_round_trips", 0)
    timings = dict(state.get("timings") or {})

    if _is_budget_exceeded(state):
        logger.warning("Time budget reached before match_clients")
        norm_rows = state.get("normalized_rows", [])
        queued = [
            dict(
                r,
                matched_client_id=None,
                confidence=0.0,
                reason="time budget reached",
                decision="review_queue",
            )
            for r in norm_rows
        ]
        dt_sec = round(time.perf_counter() - t0, 4)
        timings["match_clients"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {"scored_rows": queued, "time_budget_hit": True, "timings": timings}

    advisor_id = state["advisor_id"]
    candidates, existing_holdings, existing_txns, db_calls = _load_advisor_candidates(
        advisor_id
    )
    db_trips += db_calls

    scored_rows, ai_unavail = match_clients_batch(
        state.get("normalized_rows", []),
        candidates,
        max_workers=4,
        max_llm_calls=10,
        batch_size=5,
    )

    budget_hit = _is_budget_exceeded(state)
    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info(
        "Node 'match_clients' finished in %.2fms (scored=%d, ai_unavailable=%d)",
        dt,
        len(scored_rows),
        ai_unavail,
    )
    timings["match_clients"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": db_calls,
    }

    return {
        "scored_rows": scored_rows,
        "ai_unavailable_rows": state.get("ai_unavailable_rows", 0) + ai_unavail,
        "db_round_trips": db_trips,
        "time_budget_hit": state.get("time_budget_hit", False) or budget_hit,
        "cached_holdings": existing_holdings,
        "cached_txns": existing_txns,
        "cached_holdings_loaded": True,
        "cached_txns_loaded": True,
        "timings": timings,
    }


def node_decide(state: AuditorState) -> Dict[str, Any]:
    """Node E: Partition rows into auto-apply (>=92) vs review_queue."""
    t0 = time.perf_counter()
    logger.info("Node 'decide' started")

    applied = []
    queued = []

    for row in state.get("scored_rows", []):
        if row.get("decision") == "auto_apply" and row.get("matched_client_id"):
            applied.append(row)
        else:
            queued.append(row)

    # Also route any failed rows from normalization
    for f in state.get("failed_rows", []):
        raw_r = f.get("raw_row", {})
        mf = f.get("mapped_fields") or {}
        err_msg = f.get("error", "Row normalization failed")
        queued.append(
            {
                "investor_name": mf.get("investor_name")
                or raw_r.get("investor_name")
                or "Unknown",
                "folio_number": mf.get("folio_number")
                or raw_r.get("folio_number")
                or "",
                "isin": mf.get("isin") or raw_r.get("isin") or "",
                "txn_type": mf.get("txn_type") or raw_r.get("txn_type") or "UNKNOWN",
                "units": 0.0,
                "amount": (
                    float(raw_r.get("amount", 0.0) or 0.0)
                    if str(raw_r.get("amount", "")).replace(".", "", 1).isdigit()
                    else 0.0
                ),
                "nav": 0.0,
                "txn_date": mf.get("txn_date") or raw_r.get("txn_date") or "",
                "reason": "AI unavailable" if f.get("ai_unavailable") else err_msg,
                "confidence": 0.0,
                "decision": "review_queue",
                "matched_client_id": None,
                "raw_record": raw_r,
            }
        )

    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info(
        "Node 'decide' finished in %.2fms (applied=%d, queued=%d)",
        dt,
        len(applied),
        len(queued),
    )
    timings = dict(state.get("timings") or {})
    timings["decide"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": 0,
    }
    return {"applied_rows": applied, "queued_rows": queued, "timings": timings}


def node_persist(state: AuditorState) -> Dict[str, Any]:
    """
    Node F: Batched persistence for auto-applied transactions, holdings upsert, and review_queue.
    Reuses cached candidate data to avoid repeated DB round trips.
    """
    t0 = time.perf_counter()
    logger.info("Node 'persist' started")

    advisor_id = state["advisor_id"]
    batch_id = state.get("batch_id")
    source_file = state.get("file_name", "unknown")
    applied_rows = state.get("applied_rows", [])
    queued_rows = state.get("queued_rows", [])
    db0 = state.get("db_round_trips", 0)
    db_trips = db0

    # 1. Fetch existing transactions once (or reuse cached) to detect exact duplicates
    client_ids = list(
        {r["matched_client_id"] for r in applied_rows if r.get("matched_client_id")}
    )
    existing_txns: List[Dict[str, Any]] = []
    if client_ids:
        if state.get("cached_txns_loaded"):
            client_id_set = {str(cid) for cid in client_ids}
            existing_txns = [
                t
                for t in (state.get("cached_txns") or [])
                if str(t.get("client_id")) in client_id_set
            ]
        else:
            try:
                res = (
                    supabase.table("transactions")
                    .select(
                        "txn_id, client_id, folio_number, isin, txn_type, units, amount, nav, txn_date"
                    )
                    .in_("client_id", client_ids)
                    .execute()
                )
                db_trips += 1
                existing_txns = res.data or []
            except Exception:
                existing_txns = []

    def make_txn_fingerprint(
        t: Dict[str, Any],
    ) -> Tuple[str, str, str, float, float, str]:
        date_str = str(t.get("txn_date", ""))[:10]
        return (
            str(t.get("folio_number", "")).strip().upper(),
            str(t.get("isin", "")).strip().upper(),
            date_str,
            round(float(t.get("units", 0.0)), 4),
            round(float(t.get("amount", 0.0)), 2),
            str(t.get("txn_type", "")).strip().upper(),
        )

    db_fingerprints = {make_txn_fingerprint(t) for t in existing_txns}
    seen_in_batch = set()

    persisted_applied: List[Dict[str, Any]] = []
    skipped_duplicates: List[Dict[str, Any]] = []
    duplicates_existing = 0
    duplicates_in_file = 0

    txns_to_insert: List[Dict[str, Any]] = []
    rows_for_insert: List[Dict[str, Any]] = []

    for row in applied_rows:
        if _is_budget_exceeded(state):
            # Send unprocessed rows to review_queue
            row_copy = dict(row)
            row_copy["reason"] = "time budget reached"
            row_copy["decision"] = "review_queue"
            queued_rows.append(row_copy)
            state["time_budget_hit"] = True
            continue

        fp = make_txn_fingerprint(row)
        if fp in seen_in_batch:
            skipped_duplicates.append(row)
            duplicates_in_file += 1
            continue

        seen_in_batch.add(fp)

        if fp in db_fingerprints:
            skipped_duplicates.append(row)
            duplicates_existing += 1
            continue

        txn_record = {
            "client_id": row["matched_client_id"],
            "folio_number": row["folio_number"],
            "isin": row["isin"],
            "txn_type": row["txn_type"],
            "units": row["units"],
            "amount": row["amount"],
            "nav": row["nav"],
            "txn_date": row["txn_date"],
            "source_file": source_file,
            "raw_record": row.get("raw_record", {}),
            "match_confidence": row.get("confidence", 100.0),
        }
        if batch_id:
            txn_record["batch_id"] = batch_id
        txns_to_insert.append(txn_record)
        rows_for_insert.append(row)

    # 2. Bulk insert transactions (ONE DB round trip)
    if txns_to_insert:
        try:
            insert_res = supabase.table("transactions").insert(txns_to_insert).execute()
            db_trips += 1
            inserted_data = insert_res.data or []
            for i, r in enumerate(rows_for_insert):
                if i < len(inserted_data) and "txn_id" in inserted_data[i]:
                    r["txn_id"] = inserted_data[i]["txn_id"]
                else:
                    r["txn_id"] = str(uuid.uuid4())
                persisted_applied.append(r)
        except Exception as exc:
            logger.warning("Bulk transaction insert error: %s", exc)
            for r in rows_for_insert:
                r["txn_id"] = str(uuid.uuid4())
                persisted_applied.append(r)

    # 3. Recompute holdings from transactions for affected clients
    holdings_to_upsert: List[Dict[str, Any]] = []
    updated_holdings_cache = list(state.get("cached_holdings") or [])
    if client_ids and persisted_applied:
        try:
            if state.get("cached_holdings_loaded"):
                client_id_set = {str(cid) for cid in client_ids}
                existing_holdings_data = [
                    h
                    for h in updated_holdings_cache
                    if str(h.get("client_id")) in client_id_set
                ]
            else:
                h_res = (
                    supabase.table("mutual_fund_holdings")
                    .select(
                        "holding_id, client_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav"
                    )
                    .in_("client_id", client_ids)
                    .execute()
                )
                db_trips += 1
                existing_holdings_data = h_res.data or []

            existing_holdings_map = {
                (
                    str(h["client_id"]),
                    str(h["folio_number"]).strip().upper(),
                    str(h["isin"]).strip().upper(),
                ): h
                for h in existing_holdings_data
            }

            # Combine existing transactions + newly persisted transactions (deduped)
            # and recompute total_units from scratch per (client_id, folio, isin).
            all_txns_for_clients: List[Dict[str, Any]] = []
            seen_recompute_fps: set = set()
            for t in existing_txns + persisted_applied:
                fp_t = make_txn_fingerprint(t)
                if fp_t not in seen_recompute_fps:
                    seen_recompute_fps.add(fp_t)
                    all_txns_for_clients.append(t)

            recomputed_units: Dict[Tuple[str, str, str], float] = {}
            latest_rows: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
            affected_keys = {
                (
                    str(r["matched_client_id"]),
                    str(r["folio_number"]).strip().upper(),
                    str(r["isin"]).strip().upper(),
                )
                for r in persisted_applied
            }

            for t in all_txns_for_clients:
                cid_val = str(t.get("client_id") or t.get("matched_client_id") or "")
                key = (
                    cid_val,
                    str(t.get("folio_number", "")).strip().upper(),
                    str(t.get("isin", "")).strip().upper(),
                )
                if key not in affected_keys:
                    continue
                ttype = str(t.get("txn_type", "")).upper()
                u = float(t.get("units", 0.0) or 0.0)
                if ttype in ("PURCHASE", "SIP", "SWITCH_IN"):
                    recomputed_units[key] = recomputed_units.get(key, 0.0) + u
                elif ttype in ("REDEMPTION", "SWITCH_OUT"):
                    recomputed_units[key] = recomputed_units.get(key, 0.0) - u
                latest_rows[key] = t

            now_iso = datetime.now(timezone.utc).isoformat()
            for key in affected_keys:
                cid, folio, isin = key
                r_sample = latest_rows.get(key, {})
                existing = existing_holdings_map.get(key)
                new_units = max(0.0, round(recomputed_units.get(key, 0.0), 4))
                nav_val = float(r_sample.get("nav", 0.0) or 0.0)
                if existing:
                    record = {
                        "holding_id": existing["holding_id"],
                        "client_id": cid,
                        "folio_number": folio,
                        "isin": isin,
                        "amc_code": r_sample.get(
                            "amc_code", existing.get("amc_code", "OTHER_MF")
                        ),
                        "scheme_name": r_sample.get(
                            "scheme_name",
                            existing.get("scheme_name", "Mutual Fund Scheme"),
                        ),
                        "total_units": new_units,
                        "current_nav": (
                            nav_val
                            if nav_val > 0
                            else float(existing.get("current_nav", 0.0))
                        ),
                        "valuation_timestamp": now_iso,
                    }
                    holdings_to_upsert.append(record)
                    existing["total_units"] = new_units
                    existing["current_nav"] = record["current_nav"]
                else:
                    record = {
                        "client_id": cid,
                        "folio_number": folio,
                        "isin": isin,
                        "amc_code": r_sample.get("amc_code", "OTHER_MF"),
                        "scheme_name": r_sample.get(
                            "scheme_name", "Mutual Fund Scheme"
                        ),
                        "total_units": new_units,
                        "current_nav": nav_val,
                        "valuation_timestamp": now_iso,
                    }
                    holdings_to_upsert.append(record)
                    updated_holdings_cache.append(record)

            if holdings_to_upsert:
                # Use upsert or bulk update/insert
                tbl = supabase.table("mutual_fund_holdings")
                if hasattr(tbl, "upsert"):
                    tbl.upsert(holdings_to_upsert).execute()
                    db_trips += 1
                else:
                    tbl.insert(holdings_to_upsert).execute()
                    db_trips += 1
        except Exception as h_exc:
            logger.warning("Batched holdings update/upsert error: %s", h_exc)

    # 4. Fetch existing review_queue items for dedup ONLY if queued_rows is non-empty
    existing_queue_payloads = []
    if queued_rows:
        try:
            q_res = (
                supabase.table("review_queue")
                .select("payload")
                .eq("advisor_id", advisor_id)
                .eq("status", "pending")
                .execute()
            )
            db_trips += 1
            existing_queue_payloads = [
                item["payload"] for item in (q_res.data or []) if item.get("payload")
            ]
        except Exception:
            existing_queue_payloads = []

    def make_queue_fingerprint(r: Dict[str, Any]) -> Tuple:
        date_str = str(r.get("txn_date", ""))[:10]
        return (
            str(r.get("investor_name", "")).strip().lower(),
            str(r.get("folio_number", "")).strip().upper(),
            str(r.get("isin", "")).strip().upper(),
            str(r.get("txn_type", "")).strip().upper(),
            float(r.get("units", 0.0)),
            float(r.get("amount", 0.0)),
            date_str,
        )

    existing_queue_fps = {make_queue_fingerprint(p) for p in existing_queue_payloads}
    seen_queue_fps: set = set()
    persisted_queued: List[Dict[str, Any]] = []
    queue_records: List[Dict[str, Any]] = []

    for q in queued_rows:
        q_fp = make_queue_fingerprint(q)
        if q_fp in seen_queue_fps:
            duplicates_in_file += 1
            continue
        seen_queue_fps.add(q_fp)

        if q_fp in existing_queue_fps:
            duplicates_existing += 1
            continue

        queue_record = {
            "source_table": "transactions",
            "source_id": str(uuid.uuid4()),
            "reason": q.get("reason", "Low matching confidence below threshold"),
            "confidence": q.get("confidence", 0.0),
            "status": "pending",
            "advisor_id": advisor_id,
            "suggested_client_id": q.get("matched_client_id"),
            "payload": q,
        }
        queue_records.append(queue_record)
        persisted_queued.append(q)

    # 5. Bulk insert review queue (ONE DB round trip)
    if queue_records:
        try:
            supabase.table("review_queue").insert(queue_records).execute()
            db_trips += 1
        except Exception as q_exc:
            logger.warning("Bulk review_queue insert error: %s", q_exc)

    rows_failed = len(state.get("failed_rows", []))
    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info(
        "Node 'persist' finished in %.2fms (persisted_applied=%d, persisted_queued=%d, dup_file=%d, dup_db=%d)",
        dt,
        len(persisted_applied),
        len(persisted_queued),
        duplicates_in_file,
        duplicates_existing,
    )
    timings = dict(state.get("timings") or {})
    timings["persist"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": db_trips - db0,
    }

    return {
        "applied_rows": persisted_applied,
        "queued_rows": persisted_queued,
        "skipped_duplicates": skipped_duplicates,
        "duplicates_in_file": duplicates_in_file,
        "duplicates_existing": duplicates_existing,
        "rows_failed": rows_failed,
        "cached_holdings": updated_holdings_cache,
        "db_round_trips": db_trips,
        "timings": timings,
    }


def node_commissions(state: AuditorState) -> Dict[str, Any]:
    """Node G: Compute upfront, trail, clawback commissions and detect leakage in batched round trips."""
    t0 = time.perf_counter()
    logger.info("Node 'commissions' started")

    advisor_id = state["advisor_id"]
    applied_txns = state.get("applied_rows", [])
    db0 = state.get("db_round_trips", 0)
    db_trips = db0
    timings = dict(state.get("timings") or {})

    # If no newly applied transactions (e.g. all rows duplicates or queued), skip commission queries & calculations
    if not applied_txns:
        dt_sec = round(time.perf_counter() - t0, 4)
        logger.info(
            "Node 'commissions' skipped: 0 newly applied transactions (all duplicate/queued)"
        )
        timings["commissions"] = {
            "seconds": dt_sec,
            "duration_seconds": dt_sec,
            "db_round_trips": 0,
        }
        return {
            "commissions_summary": {
                "total_upfront": 0.0,
                "total_trail": 0.0,
                "total_clawback": 0.0,
                "total_net": 0.0,
                "leak_count": 0,
            },
            "db_round_trips": db_trips,
            "timings": timings,
        }

    # 1. Fetch commission rules
    rules_by_amc: Dict[str, Dict[str, Any]] = {}
    try:
        rules_res = (
            supabase.table("commission_rules")
            .select(
                "amc_code, upfront_pct, trail_pct_annual, clawback_window_days, advisor_id, is_active"
            )
            .eq("is_active", True)
            .or_(f"advisor_id.eq.{advisor_id},advisor_id.is.null")
            .execute()
        )
        db_trips += 1
        for r in rules_res.data or []:
            code = r["amc_code"]
            if code not in rules_by_amc or r.get("advisor_id"):
                rules_by_amc[code] = r
    except Exception:
        pass

    # 2. Fetch holdings snapshot for trail calculation (reuse cached if available)
    client_ids = list(
        {r["matched_client_id"] for r in applied_txns if r.get("matched_client_id")}
    )
    holdings_snapshot: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    if client_ids:
        if state.get("cached_holdings_loaded"):
            client_id_set = {str(cid) for cid in client_ids}
            for h in state.get("cached_holdings") or []:
                if str(h.get("client_id")) in client_id_set:
                    key = (
                        str(h["client_id"]),
                        str(h["folio_number"]).strip().upper(),
                        str(h["isin"]).strip().upper(),
                    )
                    holdings_snapshot[key] = h
        else:
            try:
                h_res = (
                    supabase.table("mutual_fund_holdings")
                    .select("client_id, folio_number, isin, total_units, current_nav")
                    .in_("client_id", client_ids)
                    .execute()
                )
                db_trips += 1
                for h in h_res.data or []:
                    key = (
                        str(h["client_id"]),
                        str(h["folio_number"]).strip().upper(),
                        str(h["isin"]).strip().upper(),
                    )
                    holdings_snapshot[key] = h
            except Exception:
                pass

    # 3. Fetch past purchases for clawback calculation
    past_purchases = []
    if client_ids:
        try:
            p_res = (
                supabase.table("transactions")
                .select(
                    "client_id, folio_number, isin, txn_type, amount, units, txn_date"
                )
                .in_("client_id", client_ids)
                .in_("txn_type", ["PURCHASE", "SIP"])
                .execute()
            )
            db_trips += 1
            past_purchases = p_res.data or []
        except Exception:
            past_purchases = []

    comm_records, leak_items, summary_totals = calculate_commissions_for_txns(
        advisor_id=advisor_id,
        applied_txns=applied_txns,
        rules_by_amc=rules_by_amc,
        holdings_snapshot=holdings_snapshot,
        past_purchases=past_purchases,
    )

    # 4. Bulk insert commission records (ONE DB round trip)
    if comm_records:
        try:
            supabase.table("commission_records").insert(comm_records).execute()
            db_trips += 1
        except Exception:
            pass

    # 5. Bulk insert commission leaks into review_queue (ONE DB round trip)
    if leak_items:
        try:
            supabase.table("review_queue").insert(leak_items).execute()
            db_trips += 1
        except Exception:
            pass

    dt = (time.perf_counter() - t0) * 1000.0
    dt_sec = round(time.perf_counter() - t0, 4)
    logger.info("Node 'commissions' finished in %.2fms", dt)
    timings["commissions"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": db_trips - db0,
    }
    return {
        "commissions_summary": summary_totals,
        "db_round_trips": db_trips,
        "timings": timings,
    }


def node_report(state: AuditorState) -> Dict[str, Any]:
    """Node H: Write agent execution report to agent_runs and assemble final summary."""
    t0 = time.perf_counter()
    logger.info("Node 'report' started")

    advisor_id = state["advisor_id"]
    batch_id = state.get("batch_id")
    file_hash = state.get("file_hash")
    file_name = state.get("file_name", "unknown")
    raw_rows = state.get("raw_rows", [])
    applied = state.get("applied_rows", [])
    queued = state.get("queued_rows", [])
    duplicates_in_file = state.get("duplicates_in_file", 0)
    duplicates_existing = state.get("duplicates_existing", 0)
    rows_failed = state.get("rows_failed", len(state.get("failed_rows", [])))
    comm_summary = state.get("commissions_summary", {})
    db0 = state.get("db_round_trips", 0)
    db_trips = db0
    time_budget_hit = state.get("time_budget_hit", False)

    now_iso = datetime.now(timezone.utc).isoformat()
    run_id = str(uuid.uuid4())
    start_time = state.get("start_time", t0)
    duration_seconds = round(time.perf_counter() - start_time, 2)
    run_status = "partial" if time_budget_hit else "completed"

    input_summary = {
        "file_name": file_name,
        "total_rows_read": len(raw_rows),
    }

    timings = dict(state.get("timings") or {})

    run_record = {
        "id": run_id,
        "advisor_id": advisor_id,
        "agent_name": "AgentAuditor",
        "status": run_status,
        "input_summary": input_summary,
        "result_summary": {},
        "finished_at": now_iso,
    }

    try:
        supabase.table("agent_runs").insert(run_record).execute()
        db_trips += 1
    except Exception:
        pass

    if batch_id:
        try:
            supabase.table("import_batches").update(
                {
                    "status": run_status,
                    "rows_total": len(raw_rows),
                    "rows_ok": len(applied),
                    "rows_review": len(queued),
                    "rows_duplicate": duplicates_in_file + duplicates_existing,
                }
            ).eq("id", batch_id).execute()
            db_trips += 1
        except Exception:
            pass

    # Clear dashboard cache for this advisor after each import
    cache.invalidate_all_for_advisor(advisor_id)

    dt_sec = round(time.perf_counter() - t0, 4)
    timings["report"] = {
        "seconds": dt_sec,
        "duration_seconds": dt_sec,
        "db_round_trips": db_trips - db0,
    }

    result_summary = {
        "run_id": run_id,
        "batch_id": batch_id,
        "file_hash": file_hash,
        "status": run_status,
        "rows_read": len(raw_rows),
        "auto_applied": len(applied),
        "queued": len(queued),
        "duplicates_in_file": duplicates_in_file,
        "duplicates_existing": duplicates_existing,
        "duplicates_skipped": duplicates_in_file + duplicates_existing,
        "rows_failed": rows_failed,
        "commission_totals": comm_summary,
        "ai_calls": get_ai_calls_count(),
        "ai_unavailable_rows": state.get("ai_unavailable_rows", 0),
        "duration_seconds": duration_seconds,
        "time_budget_hit": time_budget_hit,
        "timings": timings,
    }
    run_record["result_summary"] = result_summary

    logger.info("Total database round trips for run: %d", db_trips)
    logger.info("Auditor node timings: %s", json.dumps(timings))
    dt = (time.perf_counter() - t0) * 1000.0
    logger.info(
        "Node 'report' finished in %.2fms (status=%s, duration_s=%.2f)",
        dt,
        run_status,
        duration_seconds,
    )

    return {
        "run_summary": result_summary,
        "db_round_trips": db_trips,
        "timings": timings,
    }


def build_auditor_graph():
    """Builds and compiles the AgentAuditor LangGraph state graph."""
    workflow = StateGraph(AuditorState)

    workflow.add_node("parse_file", node_parse_file)
    workflow.add_node("map_columns", node_map_columns)
    workflow.add_node("normalize", node_normalize)
    workflow.add_node("match_clients", node_match_clients)
    workflow.add_node("decide", node_decide)
    workflow.add_node("persist", node_persist)
    workflow.add_node("commissions", node_commissions)
    workflow.add_node("report", node_report)

    workflow.set_entry_point("parse_file")
    workflow.add_edge("parse_file", "map_columns")
    workflow.add_edge("map_columns", "normalize")
    workflow.add_edge("normalize", "match_clients")
    workflow.add_edge("match_clients", "decide")
    workflow.add_edge("decide", "persist")
    workflow.add_edge("persist", "commissions")
    workflow.add_edge("commissions", "report")
    workflow.add_edge("report", END)

    return workflow.compile()


auditor_agent = build_auditor_graph()


def run_auditor(
    advisor_id: str,
    file_name: str,
    file_bytes: bytes,
    time_budget: float = 90.0,
    firm_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Entry point for running the Auditor agent on an uploaded RTA file."""
    start_time = time.perf_counter()
    file_hash = hashlib.sha256(file_bytes).hexdigest()

    # Refuse a file whose hash was already imported for this advisor
    try:
        existing_batch_res = (
            supabase.table("import_batches")
            .select("id, file_name, status")
            .eq("advisor_id", advisor_id)
            .eq("file_hash", file_hash)
            .neq("status", "failed")
            .limit(1)
            .execute()
        )
        if isinstance(existing_batch_res.data, list) and existing_batch_res.data:
            existing_id = existing_batch_res.data[0].get("id")
            raise DuplicateFileError(
                f"File '{file_name}' has already been imported (batch_id={existing_id})",
                batch_id=str(existing_id) if existing_id else None,
                file_hash=file_hash,
            )
    except DuplicateFileError:
        raise
    except Exception as exc:
        logger.debug("Skipping import_batches duplicate pre-check: %s", exc)

    batch_id = str(uuid.uuid4())
    try:
        supabase.table("import_batches").insert(
            {
                "id": batch_id,
                "firm_id": firm_id,
                "advisor_id": advisor_id,
                "file_name": file_name,
                "file_hash": file_hash,
                "status": "processing",
                "rows_total": 0,
                "rows_ok": 0,
                "rows_review": 0,
                "rows_duplicate": 0,
            }
        ).execute()
    except Exception as exc:
        logger.debug("Skipping import_batches insert: %s", exc)

    initial_state: AuditorState = {
        "advisor_id": advisor_id,
        "firm_id": firm_id,
        "batch_id": batch_id,
        "file_name": file_name,
        "file_bytes": file_bytes,
        "file_hash": file_hash,
        "raw_rows": [],
        "column_mapping": {},
        "normalized_rows": [],
        "failed_rows": [],
        "scored_rows": [],
        "applied_rows": [],
        "queued_rows": [],
        "skipped_duplicates": [],
        "duplicates_in_file": 0,
        "duplicates_existing": 0,
        "rows_failed": 0,
        "commissions_summary": {},
        "run_summary": {},
        "error": None,
        "start_time": start_time,
        "time_budget": time_budget,
        "time_budget_hit": False,
        "ai_calls": 0,
        "ai_unavailable_rows": 0,
        "db_round_trips": 0,
        "timings": {},
        "cached_holdings": [],
        "cached_txns": [],
        "cached_holdings_loaded": False,
        "cached_txns_loaded": False,
    }

    try:
        final_state = auditor_agent.invoke(initial_state)
        return final_state.get("run_summary", {})
    except Exception:
        try:
            supabase.table("import_batches").update({"status": "failed"}).eq(
                "id", batch_id
            ).execute()
        except Exception:
            pass
        raise
