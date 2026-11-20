"""Database client initialization for Supabase."""

import contextvars
from supabase import Client, create_client
from app.config import settings

db_query_count: contextvars.ContextVar[int] = contextvars.ContextVar(
    "db_query_count", default=0
)


def reset_query_count() -> None:
    db_query_count.set(0)


def get_query_count() -> int:
    return db_query_count.get()


def increment_query_count() -> None:
    try:
        db_query_count.set(db_query_count.get() + 1)
    except Exception:
        pass


def get_supabase_client() -> Client:
    """Initializes and returns a Supabase client using the configured secret key."""
    url = settings.SUPABASE_URL or "https://placeholder.supabase.co"
    key = settings.SUPABASE_SECRET_KEY or "placeholder-key"
    client = create_client(url, key)
    return client


# Singleton client instance for database operations
supabase: Client = get_supabase_client()

# Hook sync postgrest request execution to count queries transparently
try:
    from postgrest._sync.request_builder import SyncRequestBuilder

    _orig_execute = SyncRequestBuilder.execute

    def _counted_execute(self, *args, **kwargs):
        increment_query_count()
        return _orig_execute(self, *args, **kwargs)

    SyncRequestBuilder.execute = _counted_execute
except Exception:
    pass
