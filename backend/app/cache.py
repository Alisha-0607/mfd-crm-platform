"""Small in-memory TTL cache scoped per advisor_id."""

import time
import threading
from typing import Any, Dict, Optional, Tuple

_lock = threading.Lock()
_store: Dict[str, Tuple[float, Any]] = {}  # key -> (expiry, value)

DASHBOARD_TTL = 20  # seconds
COMMISSIONS_TTL = 20


def _make_key(namespace: str, advisor_id: str) -> str:
    return f"{namespace}:{advisor_id}"


def get(namespace: str, advisor_id: str) -> Optional[Any]:
    key = _make_key(namespace, advisor_id)
    with _lock:
        entry = _store.get(key)
        if entry and time.monotonic() < entry[0]:
            return entry[1]
        if entry:
            del _store[key]
    return None


def set(namespace: str, advisor_id: str, value: Any, ttl: int) -> None:
    key = _make_key(namespace, advisor_id)
    with _lock:
        _store[key] = (time.monotonic() + ttl, value)


def invalidate(namespace: str, advisor_id: str) -> None:
    key = _make_key(namespace, advisor_id)
    with _lock:
        _store.pop(key, None)


def invalidate_all_for_advisor(advisor_id: str) -> None:
    with _lock:
        keys = [k for k in _store if k.endswith(f":{advisor_id}")]
        for k in keys:
            del _store[k]


def clear_all() -> None:
    with _lock:
        _store.clear()
