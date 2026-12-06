"""Deterministic Python cleaning and normalization for RTA transaction records."""

from datetime import timezone
import math
import re
from typing import Any, Dict, List, Optional
from dateutil import parser as date_parser

_ISIN_RE = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")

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


def _parse_float_strict(val: Any, field_name: str) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("none", "nan", "null", "<na>", "-"):
        return None
    cleaned = re.sub(r"^(?:Rs\.?|INR)\s*", "", s, flags=re.IGNORECASE)
    cleaned = re.sub(r"[₹$,\s]", "", cleaned)
    try:
        num = float(cleaned)
    except (ValueError, TypeError) as exc:
        raise ValueError(f"Invalid numeric value for {field_name}: '{s}'") from exc
    if math.isnan(num) or math.isinf(num):
        raise ValueError(f"Invalid numeric value for {field_name}: '{s}'")
    return num


def _parse_date_strict(val: Any) -> str:
    if val is None:
        raise ValueError("Missing transaction date")
    s = str(val).strip()
    if not s or s.lower() in ("none", "nan", "null", "<na>"):
        raise ValueError("Missing transaction date")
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
    except Exception as exc:
        raise ValueError(f"Invalid transaction date: '{s}'") from exc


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
        if not isin or not _ISIN_RE.match(isin):
            raise ValueError(f"Invalid ISIN format: '{isin or 'missing'}'")

        scheme_name = _clean_str(get_mapped("scheme_name"))
        amc_code = _normalize_amc_code(get_mapped("amc_code"), scheme_name)
        txn_type = _normalize_txn_type(get_mapped("txn_type"))

        units_opt = _parse_float_strict(get_mapped("units"), "units")
        amount_opt = _parse_float_strict(get_mapped("amount"), "amount")
        nav_opt = _parse_float_strict(get_mapped("nav"), "nav")
        brokerage_opt = _parse_float_strict(
            get_mapped("brokerage_amount"), "brokerage_amount"
        )

        if units_opt is not None and units_opt < 0:
            raise ValueError(f"Units cannot be negative: {units_opt}")
        if amount_opt is not None and amount_opt < 0:
            raise ValueError(f"Amount cannot be negative: {amount_opt}")
        if nav_opt is not None and nav_opt < 0:
            raise ValueError(f"NAV cannot be negative: {nav_opt}")
        if brokerage_opt is not None and brokerage_opt < 0:
            raise ValueError(f"Brokerage amount cannot be negative: {brokerage_opt}")

        units = units_opt if units_opt is not None else 0.0
        amount = amount_opt if amount_opt is not None else 0.0
        nav = nav_opt if nav_opt is not None else 0.0
        brokerage_amount = brokerage_opt if brokerage_opt is not None else 0.0

        # Reconcile units, amount, and nav if one is missing
        if nav <= 0 and units > 0 and amount > 0:
            nav = round(amount / units, 4)
        elif amount <= 0 and units > 0 and nav > 0:
            amount = round(units * nav, 2)
        elif units <= 0 and amount > 0 and nav > 0:
            units = round(amount / nav, 4)

        if units == 0.0 and amount == 0.0:
            raise ValueError("Both units and amount are missing or zero")

        txn_date = _parse_date_strict(get_mapped("txn_date"))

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
