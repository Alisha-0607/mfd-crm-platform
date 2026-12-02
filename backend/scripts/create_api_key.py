"""CLI tool to generate and register a new API key for an advisor."""

import argparse
import hashlib
from pathlib import Path
import secrets
import sys

# Ensure backend directory is in python search path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db import supabase  # noqa: E402


def generate_and_store_api_key(advisor_id: str, name: str = "default") -> str:
    """
    Generates a cryptographically secure token, hashes it with SHA-256,
    and stores only the hash in the api_keys database table.
    Returns the plain token.
    """
    raw_key = secrets.token_urlsafe(32)
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()

    try:
        supabase.table("api_keys").insert(
            {
                "advisor_id": advisor_id,
                "name": name,
                "key_hash": key_hash,
                "is_active": True,
            }
        ).execute()
    except Exception as exc:
        print(f"Error registering API key in database: {exc}", file=sys.stderr)
        sys.exit(1)

    return raw_key


def main():
    parser = argparse.ArgumentParser(
        description="Create a secure API key for an advisor."
    )
    parser.add_argument("advisor_id", help="UUID of the advisor")
    parser.add_argument(
        "--name", default="default", help="Descriptive name or label for the API key"
    )
    args = parser.parse_args()

    raw_key = generate_and_store_api_key(advisor_id=args.advisor_id, name=args.name)

    print("\n" + "=" * 60)
    print("API KEY GENERATED SUCCESSFULLY")
    print("=" * 60)
    print(f"Advisor ID: {args.advisor_id}")
    print(f"Key Label : {args.name}")
    print(f"API Key   : {raw_key}")
    print("=" * 60)
    print("WARNING: Store this key securely now. For security reasons,")
    print("only the SHA-256 hash is saved and this plain key CANNOT be shown again.")
    print("=" * 60 + "\n")


if __name__ == "__main__":
    main()
