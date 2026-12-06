"""State definition for AgentAuditor LangGraph workflow."""

from typing import Any, Dict, List, Optional, TypedDict


class AuditorState(TypedDict, total=False):
    """Execution state for AgentAuditor pipeline."""

    advisor_id: str
    firm_id: Optional[str]
    batch_id: Optional[str]
    file_name: str
    file_bytes: bytes
    file_hash: Optional[str]
    raw_rows: List[Dict[str, Any]]
    column_mapping: Dict[str, Optional[str]]
    normalized_rows: List[Dict[str, Any]]
    failed_rows: List[Dict[str, Any]]
    scored_rows: List[Dict[str, Any]]
    applied_rows: List[Dict[str, Any]]
    queued_rows: List[Dict[str, Any]]
    skipped_duplicates: List[Dict[str, Any]]
    duplicates_in_file: int
    duplicates_existing: int
    rows_failed: int
    commissions_summary: Dict[str, Any]
    run_summary: Dict[str, Any]
    error: Optional[str]
    start_time: float
    time_budget: float
    time_budget_hit: bool
    ai_calls: int
    ai_unavailable_rows: int
    db_round_trips: int
    timings: Dict[str, Dict[str, Any]]
    cached_holdings: List[Dict[str, Any]]
    cached_txns: List[Dict[str, Any]]
    cached_holdings_loaded: bool
    cached_txns_loaded: bool
