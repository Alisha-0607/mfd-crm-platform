"""Small helpers for building login contexts in tests."""

from typing import List, Optional

from app.security import AuthContext


def make_ctx(
    advisor_id,
    role: str = "solo",
    firm_id: Optional[str] = None,
    accessible: Optional[List[str]] = None,
    client_id: Optional[str] = None,
) -> AuthContext:
    """Builds an AuthContext for tests that override verify_api_key."""
    return AuthContext(
        user_id=str(advisor_id),
        role=role,
        firm_id=firm_id,
        accessible_advisor_ids=(
            accessible if accessible is not None else [str(advisor_id)]
        ),
        client_id=client_id,
    )
