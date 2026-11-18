"""File parsers for RTA transaction feeds (CSV, TXT, XLSX, DBF)."""

import io
import os
import tempfile
from typing import Any, Dict, List
import pandas as pd
from dbfread import DBF

MAX_ROWS_LIMIT = 5000


def parse_file_content(file_name: str, file_bytes: bytes) -> List[Dict[str, Any]]:
    """
    Parses RTA file contents into a list of row dictionaries.
    Supports CSV, TXT (delimited or fixed-width), XLSX, and DBF formats.
    Enforces a strict upper limit of 5000 rows.
    """
    ext = os.path.splitext(file_name)[1].lower()

    if ext == ".csv":
        df = pd.read_csv(io.BytesIO(file_bytes), dtype=str, encoding_errors="replace")
    elif ext == ".txt":
        # Sniff separator; fallback to fixed-width if single column detected
        try:
            df = pd.read_csv(
                io.BytesIO(file_bytes),
                sep=None,
                engine="python",
                dtype=str,
                encoding_errors="replace",
            )
            if len(df.columns) <= 1:
                df = pd.read_fwf(io.BytesIO(file_bytes), dtype=str)
        except Exception:
            df = pd.read_fwf(io.BytesIO(file_bytes), dtype=str)
    elif ext in (".xlsx", ".xls"):
        df = pd.read_excel(io.BytesIO(file_bytes), dtype=str)
    elif ext == ".dbf":
        with tempfile.NamedTemporaryFile(suffix=".dbf", delete=False) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name
        try:
            table = DBF(
                tmp_path, load=True, encoding="latin-1", char_decode_errors="replace"
            )
            records = [dict(rec) for rec in table]
            df = pd.DataFrame(records).astype(str)
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
    else:
        # Default attempt as delimited text / CSV
        df = pd.read_csv(io.BytesIO(file_bytes), dtype=str, encoding_errors="replace")

    # Limit to MAX_ROWS_LIMIT
    df = df.iloc[:MAX_ROWS_LIMIT]

    # Clean column headers
    df.columns = [str(c).strip() for c in df.columns]

    # Replace NaN values with empty string or None
    df = df.where(pd.notnull(df), None)

    return df.to_dict(orient="records")
