"""Test for non-blocking concurrent request execution."""

import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock

from app.security import AuthContext


def _ctx(advisor_id, role="solo"):
    """Builds a login context for tests that override verify_api_key."""
    return AuthContext(
        user_id=str(advisor_id),
        role=role,
        firm_id=None,
        accessible_advisor_ids=[str(advisor_id)],
    )


def test_concurrent_slow_db_requests_overlap(client, mock_supabase):
    """Verifies that two slow mocked DB calls in concurrent requests overlap in time."""
    timings = []

    def slow_execute(*args, **kwargs):
        t_start = time.monotonic()
        time.sleep(0.12)
        t_end = time.monotonic()
        timings.append((t_start, t_end))
        mock_res = MagicMock()
        mock_res.data = []
        mock_res.count = 0
        return mock_res

    select_chain = mock_supabase.table.return_value.select.return_value
    # The clients route may filter with .eq() or .in_(); slow both.
    select_chain.eq.return_value.order.return_value.range.return_value.execute.side_effect = (
        slow_execute
    )
    select_chain.in_.return_value.order.return_value.range.return_value.execute.side_effect = (
        slow_execute
    )

    from app.main import app
    from app.security import verify_api_key

    app.dependency_overrides[verify_api_key] = lambda: _ctx(
        "00000000-0000-0000-0000-000000000001"
    )
    try:
        with ThreadPoolExecutor(max_workers=2) as executor:
            f1 = executor.submit(lambda: client.get("/v1/clients"))
            f2 = executor.submit(lambda: client.get("/v1/clients"))
            r1 = f1.result()
            r2 = f2.result()
    finally:
        app.dependency_overrides.pop(verify_api_key, None)

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert len(timings) >= 2

    # Check that executions overlapped in time
    sorted_timings = sorted(timings, key=lambda x: x[0])
    assert (
        sorted_timings[1][0] < sorted_timings[0][1]
    ), "Concurrent DB calls should overlap in time"
