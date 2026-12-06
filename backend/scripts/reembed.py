"""
Re-embeds rows with a NULL embedding in crm_interaction_vectors in batches of 64.
Prints progress after each batch and prints the final count of re-embedded rows upon completion.
"""

import sys
from pathlib import Path
from typing import Any, Dict, List

# Ensure backend root is on sys.path
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.db import supabase  # noqa: E402
from app.llm import embed_text  # noqa: E402

# Must match the vector(1536) column in crm_interaction_vectors.
EMBEDDING_DIM = 1536


def format_interaction_text(row: Dict[str, Any]) -> str:
    """Constructs the passage text from an interaction row for embedding."""
    summary_json = row.get("summary_json")
    summary = ""
    if isinstance(summary_json, dict):
        summary = summary_json.get("summary", "")
    elif isinstance(summary_json, str):
        summary = summary_json
    raw_content = (row.get("raw_content_text") or "")[:800]
    payload = f"Summary: {summary}\nContent: {raw_content}".strip()
    return payload or "Client interaction record"


def reembed_null_rows(batch_size: int = 64) -> int:
    """
    Finds all rows in crm_interaction_vectors with a NULL embedding_vector,
    computes 1536-dimension embeddings in batches of 64,
    updates the database, and prints progress and final count.
    """
    total_reembedded = 0
    batch_index = 0

    while True:
        response = (
            supabase.table("crm_interaction_vectors")
            .select("interaction_id, raw_content_text, summary_json")
            .is_("embedding_vector", "null")
            .limit(batch_size)
            .execute()
        )
        rows: List[Dict[str, Any]] = response.data or []
        if not rows:
            break

        batch_index += 1
        batch_success = 0

        for row in rows:
            interaction_id = row.get("interaction_id")
            text = format_interaction_text(row)
            try:
                vector = embed_text(text, is_query=False)
                if len(vector) != EMBEDDING_DIM:
                    print(
                        f"Warning: expected {EMBEDDING_DIM} dimensions but got "
                        f"{len(vector)} for interaction {interaction_id}"
                    )
                    continue
                supabase.table("crm_interaction_vectors").update(
                    {"embedding_vector": vector}
                ).eq("interaction_id", interaction_id).execute()
                batch_success += 1
                total_reembedded += 1
            except Exception as exc:
                print(f"Error re-embedding interaction {interaction_id}: {exc}")

        print(
            f"Batch {batch_index}: Processed {len(rows)} rows, "
            f"{batch_success} successfully re-embedded (cumulative: {total_reembedded})"
        )

        # Nothing succeeded: stop instead of fetching the same failing rows forever.
        if batch_success == 0:
            print("No rows could be re-embedded in this batch. Stopping.")
            break

        if len(rows) < batch_size:
            break

    print(f"Re-embedding complete. Total rows re-embedded: {total_reembedded}")
    return total_reembedded


if __name__ == "__main__":
    reembed_null_rows(batch_size=64)
