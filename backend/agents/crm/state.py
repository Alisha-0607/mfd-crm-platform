"""State definition for AgentCRM LangGraph workflow."""

from typing import Any, Dict, List, Optional, TypedDict


class CRMState(TypedDict, total=False):
    """Execution state passed between AgentCRM graph nodes."""

    advisor_id: str
    client_id: str
    channel_source: str
    raw_text: Optional[str]
    audio_bytes: Optional[bytes]
    audio_filename: Optional[str]
    transcript: str
    labeled_transcript: str
    extraction: Dict[str, Any]
    embedding_vector: Optional[List[float]]
    interaction_id: Optional[str]
    opportunities: List[Dict[str, Any]]
    error: Optional[str]
