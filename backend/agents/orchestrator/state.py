"""State definition for the LangGraph Orchestrator workflow."""

from typing import Any, Dict, List, Optional
from typing_extensions import TypedDict


class OrchestratorState(TypedDict):
    """Execution state for the Orchestrator agent graph."""

    advisor_id: str
    user_text: Optional[str]
    file_bytes: Optional[bytes]
    file_name: Optional[str]
    file_mime_type: Optional[str]
    detected_file_type: Optional[str]
    step_count: int
    step_traces: List[Dict[str, Any]]
    current_tool: Optional[str]
    current_tool_args: Optional[Dict[str, Any]]
    tool_results: List[Dict[str, Any]]
    pending_confirmation: Optional[Dict[str, Any]]
    final_output: Optional[str]
    status: str
    run_id: str
    started_at: str
