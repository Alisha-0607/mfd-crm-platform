"""Small in-memory TTL cache scoped per advisor_id, extended with Redis caching."""

import logging
import os
import threading
import time
from typing import Any, Dict, Optional, Tuple

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_store: Dict[str, Tuple[float, Any]] = {}  # key -> (expiry, value)

DASHBOARD_TTL = 20  # seconds
COMMISSIONS_TTL = 20

# Redis is skipped for this many seconds after a failure.
REDIS_RETRY_AFTER = 30
REDIS_CONNECT_TIMEOUT = 0.3
REDIS_SOCKET_TIMEOUT = 0.5

_redis_client: Optional[Any] = None
_redis_down_until: float = 0.0


def _redis_url() -> Optional[str]:
    """Return the Redis URL, or None when Redis is disabled or not configured.

    An environment variable that is set but empty switches Redis off
    completely (used by tests). If the variable is not set at all, the
    value from settings (.env) is used.
    """
    env_value = os.getenv("REDIS_URL")
    if env_value is not None:
        return env_value or None
    try:
        from app.config import settings

        return getattr(settings, "REDIS_URL", None) or None
    except Exception:
        return None


def _mark_redis_down() -> None:
    global _redis_down_until
    _redis_down_until = time.monotonic() + REDIS_RETRY_AFTER


def get_redis_client() -> Optional[Any]:
    """Returns singleton Redis client if configured and available, else None."""
    global _redis_client
    if _redis_client is not None:
        return _redis_client
    if time.monotonic() < _redis_down_until:
        return None
    redis_url = _redis_url()
    if not redis_url:
        return None
    try:
        import redis

        _redis_client = redis.Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_connect_timeout=REDIS_CONNECT_TIMEOUT,
            socket_timeout=REDIS_SOCKET_TIMEOUT,
        )
        return _redis_client
    except Exception as exc:
        logger.warning("Redis client initialization failed: %s", exc)
        _mark_redis_down()
        return None


def set_redis_client(client: Optional[Any]) -> None:
    """Explicitly set or reset the Redis client instance (e.g. for testing)."""
    global _redis_client, _redis_down_until
    _redis_client = client
    _redis_down_until = 0.0


def redis_get(key: str) -> Optional[str]:
    """
    Retrieves a string value from Redis by key.
    If Redis is unavailable or fails, returns None and never raises.
    """
    try:
        client = get_redis_client()
        if client is None:
            return None
        return client.get(key)
    except Exception as exc:
        logger.warning("Redis get failed for key %s: %s", key, exc)
        _mark_redis_down()
        return None


def redis_set(key: str, value: str, ttl: int) -> bool:
    """
    Sets a string value in Redis with a TTL in seconds.
    If Redis is unavailable or fails, returns False and never raises.
    """
    try:
        client = get_redis_client()
        if client is None:
            return False
        client.setex(key, ttl, value)
        return True
    except Exception as exc:
        logger.warning("Redis set failed for key %s: %s", key, exc)
        _mark_redis_down()
        return False


def redis_delete(key: str) -> bool:
    """
    Deletes a key from Redis.
    If Redis is unavailable or fails, returns False and never raises.
    """
    try:
        client = get_redis_client()
        if client is None:
            return False
        client.delete(key)
        return True
    except Exception as exc:
        logger.warning("Redis delete failed for key %s: %s", key, exc)
        _mark_redis_down()
        return False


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
    try:
        client = get_redis_client()
        if client is not None and hasattr(client, "flushdb"):
            client.flushdb()
    except Exception:
        _mark_redis_down()
