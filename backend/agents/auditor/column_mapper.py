"""Zero-template column mapper using fast-path alias matching, LRU/in-memory caching, and LLM fallback."""

import json
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field

from app.llm import generate_json


class ColumnMapping(BaseModel):
    """Mapping from canonical fields to source column names."""

    investor_name: Optional[str] = Field(
        None, description="Source column name for investor / client name"
    )
    folio_number: Optional[str] = Field(
        None, description="Source column name for folio / account number"
    )
    isin: Optional[str] = Field(
        None, description="Source column name for security ISIN (e.g., INF...)"
    )
    scheme_name: Optional[str] = Field(
        None, description="Source column name for fund/scheme description"
    )
    amc_code: Optional[str] = Field(
        None, description="Source column name for AMC / fund company"
    )
    txn_type: Optional[str] = Field(
        None,
        description="Source column name for transaction type (Purchase, SIP, Redemption, etc.)",
    )
    units: Optional[str] = Field(
        None, description="Source column name for transaction units"
    )
    amount: Optional[str] = Field(
        None, description="Source column name for transaction monetary amount"
    )
    nav: Optional[str] = Field(
        None, description="Source column name for Net Asset Value / unit price"
    )
    txn_date: Optional[str] = Field(
        None, description="Source column name for transaction date"
    )
    brokerage_amount: Optional[str] = Field(
        None, description="Source column name for brokerage / commission amount"
    )


CANONICAL_FIELDS = [
    "investor_name",
    "folio_number",
    "isin",
    "scheme_name",
    "amc_code",
    "txn_type",
    "units",
    "amount",
    "nav",
    "txn_date",
    "brokerage_amount",
]

# Known aliases per canonical field (case-insensitive, ignoring spaces, hyphens, and underscores)
CANONICAL_ALIASES: Dict[str, List[str]] = {
    "investor_name": [
        "investorname",
        "investor",
        "clientname",
        "client",
        "name",
        "customername",
        "applicantname",
        "investorfullname",
        "holdername",
        "invname",
    ],
    "folio_number": [
        "folionumber",
        "folio",
        "foliono",
        "accountnumber",
        "accountno",
        "folioacno",
        "folionum",
    ],
    "isin": ["isin", "isincode", "securityisin", "isinno"],
    "scheme_name": [
        "schemename",
        "scheme",
        "fundname",
        "funddescription",
        "schemedescription",
        "description",
        "fundtitle",
    ],
    "amc_code": [
        "amccode",
        "amc",
        "fundhouse",
        "mutualfundcompany",
        "amcname",
        "fundco",
    ],
    "txn_type": [
        "txntype",
        "transactiontype",
        "transactiondescription",
        "txndescription",
        "trantype",
        "type",
        "transdescription",
        "natureoftransaction",
        "trantypecode",
    ],
    "units": [
        "units",
        "unit",
        "qty",
        "quantity",
        "txnunits",
        "shares",
        "numberofunits",
    ],
    "amount": [
        "amount",
        "totalamount",
        "totalvalue",
        "txnamount",
        "value",
        "netamount",
        "grossamount",
    ],
    "nav": ["nav", "unitprice", "price", "navprice", "netassetvalue", "rate"],
    "txn_date": [
        "txndate",
        "transactiondate",
        "dateoftxn",
        "date",
        "tradedate",
        "transdate",
    ],
    "brokerage_amount": [
        "brokerageamount",
        "brokeragepaid",
        "brokerage",
        "commission",
        "commissionamount",
        "brokeragecomm",
    ],
}

# In-memory mapping cache per unique header set
_COLUMN_MAPPING_CACHE: Dict[Tuple[str, ...], Dict[str, Optional[str]]] = {}


def clear_column_mapping_cache() -> None:
    """Clears the in-memory column mapping cache."""
    _COLUMN_MAPPING_CACHE.clear()


def _normalize_header(h: str) -> str:
    """Normalizes header string by lowercasing and stripping whitespace and underscores."""
    return str(h).strip().lower().replace(" ", "").replace("_", "").replace("-", "")


def match_headers_to_aliases(headers: List[str]) -> Optional[Dict[str, Optional[str]]]:
    """
    Attempts to match raw headers to the canonical schema using exact matches or known aliases.
    Case-insensitive, ignoring spaces and underscores.
    Returns the complete mapping dictionary if all core fields match, otherwise None.
    """
    norm_to_orig = {_normalize_header(h): h for h in headers}
    mapping: Dict[str, Optional[str]] = {}

    for field in CANONICAL_FIELDS:
        matched_header = None
        norm_field = _normalize_header(field)

        # 1. Exact canonical name check
        if norm_field in norm_to_orig:
            matched_header = norm_to_orig[norm_field]
        else:
            # 2. Alias list check
            for alias in CANONICAL_ALIASES.get(field, []):
                norm_alias = _normalize_header(alias)
                if norm_alias in norm_to_orig:
                    matched_header = norm_to_orig[norm_alias]
                    break

        mapping[field] = matched_header

    # Fast-path resolution is valid if core transaction fields are identified
    core_present = (
        mapping.get("investor_name") is not None
        and mapping.get("amount") is not None
        and (mapping.get("folio_number") is not None or mapping.get("isin") is not None)
    )

    if core_present:
        return mapping
    return None


def map_columns_with_llm(raw_rows: List[Dict[str, Any]]) -> Dict[str, Optional[str]]:
    """
    Maps arbitrary RTA column headers to canonical schema.
    1. Checks in-memory cache per unique header set.
    2. Checks canonical schema and known aliases (case-insensitive, ignoring spaces and underscores).
    3. Falls back to LLM if unknown layout, caching the result.
    """
    if not raw_rows:
        return {k: None for k in CANONICAL_FIELDS}

    headers = list(raw_rows[0].keys())
    cache_key = tuple(headers)

    # 1. In-memory cache check
    if cache_key in _COLUMN_MAPPING_CACHE:
        return _COLUMN_MAPPING_CACHE[cache_key]

    # 2. Fast-path alias check
    alias_mapping = match_headers_to_aliases(headers)
    if alias_mapping is not None:
        _COLUMN_MAPPING_CACHE[cache_key] = alias_mapping
        return alias_mapping

    # 3. LLM fallback
    sample_rows = raw_rows[:10]
    prompt = (
        "You are an expert mutual fund registrar and transfer agent (RTA) data engineer. "
        "Analyze the following column headers and sample 10 rows from an RTA mutual fund transaction feed. "
        "Map each canonical field to the EXACT source column header string. "
        "If a canonical field does not exist in the source data, set its value to null.\n\n"
        f"Available source column headers:\n{json.dumps(headers, indent=2)}\n\n"
        f"Sample data rows (up to 10 rows):\n{json.dumps(sample_rows, indent=2, default=str)}\n\n"
        "Canonical fields to map:\n"
        "- investor_name: investor / client full name\n"
        "- folio_number: folio or account number\n"
        "- isin: 12-character ISIN code (often starts with INF)\n"
        "- scheme_name: mutual fund scheme or fund title\n"
        "- amc_code: Asset Management Company / Mutual Fund house (e.g., HDFC, SBI, ICICI)\n"
        "- txn_type: transaction description / mode (Purchase, SIP, Redemption, etc.)\n"
        "- units: number of mutual fund units transacted\n"
        "- amount: total transaction value in INR\n"
        "- nav: Net Asset Value per unit\n"
        "- txn_date: transaction date\n"
        "- brokerage_amount: distributor commission or brokerage amount\n"
    )

    mapping_obj = generate_json(prompt, ColumnMapping)
    res = mapping_obj.model_dump()
    _COLUMN_MAPPING_CACHE[cache_key] = res
    return res
