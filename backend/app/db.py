"""Database client initialization for Supabase."""

from supabase import Client, create_client
from app.config import settings


def get_supabase_client() -> Client:
    """Initializes and returns a Supabase client using the configured secret key."""
    url = settings.SUPABASE_URL or "https://placeholder.supabase.co"
    key = settings.SUPABASE_SECRET_KEY or "placeholder-key"
    return create_client(url, key)


# Singleton client instance for database operations
supabase: Client = get_supabase_client()
