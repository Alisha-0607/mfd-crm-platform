"""Deterministic Python cleaning and normalization for RTA transaction records."""

from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional
from dateutil import parser as date_parser

# Known AMC standard mappings
AMC_LOOKUP = {
    "HDFC": "HDFC_MF",
    "ICICI": "ICICI_PRU_MF",
    "SBI": "SBI_MF",
    "DSP": "DSP_MF",
    "UTI": "UTI_MF",
    "MIRAE": "MIRAE_ASSET",
    "KOTAK": "KOTAK_MF",
    "AXIS": "AXIS_MF",
}


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    if not s or s.lower() in ("none", "nan", "null", "<na>"):
        return ""
    return " ".join(s.split()) if s else ""


def _parse_float(val: Any) -> float:
    if val is None:
        return 0.0
    s = str(val).strip()
    if not s or s.lower() in ("none", "nan", "null", "-"):
        return 0.0
    # Remove currency symbols, commas, spaces
    cleaned = re.sub(r"[^\d.-]", "", s)
    try:
        return abs(float(cleaned))
    except (ValueError, TypeError):
        return 0.0


def _parse_date(val: Any) -> str:
    if val is None:
        return datetime.now(timezone.utc).isoformat()
    s = str(val).strip()
    if not s or s.lower() in ("none", "nan", "null"):
        return datetime.now(timezone.utc).isoformat()
    try:
        # If starts with 4-digit year (YYYY-MM-DD or YYYY/MM/DD), parse with yearfirst
        if re.match(r"^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}", s):
            parsed = date_parser.parse(s, yearfirst=True, dayfirst=False)
        else:
            # Handles dayfirst formats common in Indian RTA files (e.g. 15/09/2024 or 15-09-2024)
            parsed = date_parser.parse(s, dayfirst=True)

        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.isoformat()
    except Exception:
        return datetime.now(timezone.utc).isoformat()


def _normalize_txn_type(val: Any) -> str:
    s = _clean_str(val).upper()
    if not s:
        return "PURCHASE"

    if "SWITCH IN" in s:
        return "SWITCH_IN"
    if "SWITCH OUT" in s:
        return "SWITCH_OUT"
    if any(k in s for k in ("SIP", "SYSTEMATIC", "AUTO DEBIT", "AUTO_DEBIT")):
        return "SIP"
    if any(k in s for k in ("REDEMPTION", "REDEEM", "SELL", "WITHDRAWAL", "SWP")):
        return "REDEMPTION"
    if "DIVIDEND" in s:
        return "DIVIDEND"
    if any(k in s for k in ("PURCHASE", "BUY", "SUBSCRIPTION", "ADDITIONAL")):
        return "PURCHASE"

    return "PURCHASE"


def _normalize_amc_code(amc_val: Any, scheme_val: Any) -> str:
    s = _clean_str(amc_val).upper()
    if s:
        for prefix, code in AMC_LOOKUP.items():
            if prefix in s:
                return code
        return s.replace(" ", "_")

    # Fallback: infer from scheme name
    scheme = _clean_str(scheme_val).upper()
    for prefix, code in AMC_LOOKUP.items():
        if prefix in scheme:
            return code

    return "OTHER_MF"


def normalize_rows(
    raw_rows: List[Dict[str, Any]],
    mapping: Dict[str, Optional[str]],
) -> List[Dict[str, Any]]:
    """
    Cleans and normalizes every raw row deterministically using column_mapping.
    Dates, numbers, whitespace, casing, and transaction types are standardized.
    """
    normalized_list = []

    for raw in raw_rows:

        def get_mapped(canonical_key: str) -> Any:
            col_name = mapping.get(canonical_key)
            if col_name and col_name in raw:
                return raw[col_name]
            return None

        # Clean individual canonical fields
        investor_name = _clean_str(get_mapped("investor_name"))
        folio_number = _clean_str(get_mapped("folio_number")).upper()
        # Remove trailing/leading slashes
        folio_number = folio_number.strip("/")

        isin = _clean_str(get_mapped("isin")).upper()
        scheme_name = _clean_str(get_mapped("scheme_name"))
        amc_code = _normalize_amc_code(get_mapped("amc_code"), scheme_name)
        txn_type = _normalize_txn_type(get_mapped("txn_type"))

        units = _parse_float(get_mapped("units"))
        amount = _parse_float(get_mapped("amount"))
        nav = _parse_float(get_mapped("nav"))

        # Reconcile units, amount, and nav if one is missing
        if nav <= 0 and units > 0 and amount > 0:
            nav = round(amount / units, 4)
        elif amount <= 0 and units > 0 and nav > 0:
            amount = round(units * nav, 2)
        elif units <= 0 and amount > 0 and nav > 0:
            units = round(amount / nav, 4)

        txn_date = _parse_date(get_mapped("txn_date"))
        brokerage_amount = _parse_float(get_mapped("brokerage_amount"))

        normalized_list.append(
            {
                "investor_name": investor_name,
                "folio_number": folio_number,
                "isin": isin,
                "scheme_name": scheme_name,
                "amc_code": amc_code,
                "txn_type": txn_type,
                "units": units,
                "amount": amount,
                "nav": nav,
                "txn_date": txn_date,
                "brokerage_amount": brokerage_amount,
                "raw_record": raw,
            }
        )

    return normalized_list
