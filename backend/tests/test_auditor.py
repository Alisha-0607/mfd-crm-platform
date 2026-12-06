"""Unit and integration tests for AgentAuditor (all LLM and DB mocked, no real network calls)."""

from datetime import datetime, timezone, timedelta
import io
import time
from unittest.mock import MagicMock, patch, call
import uuid
import pandas as pd
import pytest

from agents.auditor.column_mapper import (
    ColumnMapping,
    map_columns_with_llm,
    clear_column_mapping_cache,
)
from agents.auditor.normalizer import normalize_rows
from agents.auditor.parsers import parse_file_content
from agents.auditor.client_matcher import (
    ClientCandidate,
    match_single_row,
    match_clients_batch,
    DisambiguationResult,
    BatchDisambiguationResult,
    BatchDisambiguationItem,
)
from agents.auditor.commissions import calculate_commissions_for_txns
from agents.auditor.graph import DuplicateFileError, run_auditor
from app.llm import (
    AIUnavailableError,
    generate_json,
    reset_provider_health,
    is_provider_healthy,
    mark_provider_unhealthy,
    reset_ai_calls_count,
)

# ---------------------------------------------------------------------------
# Shared seed-data constants (mirror 03_seed_demo.sql)
# ---------------------------------------------------------------------------
ADVISOR_ID = "31a9167e-7cb1-4293-b7a8-8cc638b25c66"
C1_ID = "c1000000-0000-0000-0000-000000000001"
C2_ID = "c2000000-0000-0000-0000-000000000002"
C3_ID = "c3000000-0000-0000-0000-000000000003"
C4_ID = "c4000000-0000-0000-0000-000000000004"
C5_ID = "c5000000-0000-0000-0000-000000000005"

# ---------------------------------------------------------------------------
# Seed clients / holdings / commissions used across integration tests
# ---------------------------------------------------------------------------
SEED_CLIENTS = [
    {"client_id": C1_ID, "full_name": "Aarav Demo Sharma", "pan_hash": "hash1"},
    {"client_id": C2_ID, "full_name": "Priya Demo Patel", "pan_hash": "hash2"},
    {"client_id": C3_ID, "full_name": "Rohan Demo Iyer", "pan_hash": "hash3"},
    {"client_id": C4_ID, "full_name": "Neha Demo Gupta", "pan_hash": "hash4"},
    {"client_id": C5_ID, "full_name": "Vikram Demo Verma", "pan_hash": "hash5"},
]

SEED_HOLDINGS = [
    {
        "holding_id": "h1",
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "scheme_name": "HDFC Top 100 Fund - Direct Plan - Growth",
        "total_units": 1250.5,
        "current_nav": 97.0,
    },
    {
        "holding_id": "h2",
        "client_id": C1_ID,
        "folio_number": "101/DEMO/02",
        "isin": "INF174K01033",
        "scheme_name": "ICICI Prudential Flexicap Fund - Direct Plan - Growth",
        "total_units": 820.75,
        "current_nav": 68.45,
    },
    {
        "holding_id": "h3",
        "client_id": C2_ID,
        "folio_number": "202/DEMO/01",
        "isin": "INF200K01022",
        "scheme_name": "SBI Bluechip Fund - Direct Plan - Growth",
        "total_units": 3100.25,
        "current_nav": 81.0,
    },
    {
        "holding_id": "h4",
        "client_id": C2_ID,
        "folio_number": "202/DEMO/02",
        "isin": "INF740K01044",
        "scheme_name": "DSP Midcap Fund - Direct Plan - Growth",
        "total_units": 1540.0,
        "current_nav": 124.67,
    },
    {
        "holding_id": "h5",
        "client_id": C3_ID,
        "folio_number": "303/DEMO/01",
        "isin": "INF789K01077",
        "scheme_name": "UTI Nifty 50 Index Fund - Direct Plan - Growth",
        "total_units": 4500.0,
        "current_nav": 165.8,
    },
    {
        "holding_id": "h6",
        "client_id": C4_ID,
        "folio_number": "404/DEMO/01",
        "isin": "INF209K01055",
        "scheme_name": "Mirae Asset Large & Midcap Fund - Direct Plan - Growth",
        "total_units": 2200.125,
        "current_nav": 113.5,
    },
    {
        "holding_id": "h7",
        "client_id": C4_ID,
        "folio_number": "404/DEMO/02",
        "isin": "INF277K01088",
        "scheme_name": "Kotak Emerging Equity Fund - Direct Plan - Growth",
        "total_units": 980.5,
        "current_nav": 98.75,
    },
    {
        "holding_id": "h8",
        "client_id": C5_ID,
        "folio_number": "505/DEMO/01",
        "isin": "INF846K01066",
        "scheme_name": "Axis Small Cap Fund - Direct Plan - Growth",
        "total_units": 1150.0,
        "current_nav": 89.0,
    },
]

DEFAULT_RULES = [
    {
        "amc_code": "HDFC_MF",
        "upfront_pct": 0.50,
        "trail_pct_annual": 0.75,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
    {
        "amc_code": "SBI_MF",
        "upfront_pct": 0.40,
        "trail_pct_annual": 0.70,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
    {
        "amc_code": "UTI_MF",
        "upfront_pct": 0.35,
        "trail_pct_annual": 0.65,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
    {
        "amc_code": "MIRAE_ASSET",
        "upfront_pct": 0.50,
        "trail_pct_annual": 0.80,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
    {
        "amc_code": "AXIS_MF",
        "upfront_pct": 0.55,
        "trail_pct_annual": 0.80,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
    {
        "amc_code": "DSP_MF",
        "upfront_pct": 0.60,
        "trail_pct_annual": 0.85,
        "clawback_window_days": 365,
        "advisor_id": None,
        "is_active": True,
    },
]


# ---------------------------------------------------------------------------
# Helper: build a mock_supabase.table side_effect for integration tests
# ---------------------------------------------------------------------------
def _build_mock_table(
    *,
    clients=None,
    holdings=None,
    existing_txns=None,
    past_purchases=None,
    rules=None,
    existing_queue=None,
    inserted_txn_id=None,
):
    """Returns a mock_table function pre-wired to return the supplied seed data."""
    clients = clients or SEED_CLIENTS
    holdings = holdings or SEED_HOLDINGS
    existing_txns = existing_txns or []
    past_purchases = past_purchases or []
    rules = rules or DEFAULT_RULES
    existing_queue = existing_queue or []

    # Capture these in the outer scope so inner lambdas close over the right values
    _existing_txns = existing_txns
    _past_purchases = past_purchases
    _existing_queue = existing_queue

    def _mock(table_name):
        tbl = MagicMock()

        if table_name == "client_profiles":
            tbl.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=clients
            )

        elif table_name == "mutual_fund_holdings":
            tbl.select.return_value.in_.return_value.execute.return_value = MagicMock(
                data=holdings
            )
            tbl.select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
                data=holdings[:1]
            )
            tbl.update.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[]
            )
            tbl.insert.return_value.execute.return_value = MagicMock(data=[])

        elif table_name == "transactions":
            # Build a fresh selector each time .select() is called so counters don't bleed.
            def txn_select(*a, **kw):
                sel = MagicMock()
                call_n = [0]  # mutable list to allow mutation inside nested function

                def in_side(*a2, **kw2):
                    call_n[0] += 1
                    inner = MagicMock()
                    if call_n[0] == 1:
                        # First .in_(client_ids) → existing txns (used by node_persist dedup)
                        # or first .in_(client_ids) in node_match_clients loading candidates
                        inner.execute.return_value = MagicMock(data=_existing_txns)

                        # Second chained .in_(txn_type_list) → past_purchases (clawback)
                        def in2(*a3, **kw3):
                            inner2 = MagicMock()
                            inner2.execute.return_value = MagicMock(
                                data=_past_purchases
                            )
                            return inner2

                        inner.in_ = in2
                    else:
                        inner.execute.return_value = MagicMock(data=_existing_txns)
                        inner.in_.return_value.execute.return_value = MagicMock(
                            data=_past_purchases
                        )
                    return inner

                sel.in_ = in_side
                return sel

            tbl.select.side_effect = txn_select
            _txn_id = inserted_txn_id or str(uuid.uuid4())
            tbl.insert.return_value.execute.return_value = MagicMock(
                data=[{"txn_id": _txn_id}]
            )

        elif table_name == "commission_rules":
            tbl.select.return_value.eq.return_value.or_.return_value.execute.return_value = MagicMock(
                data=rules
            )

        elif table_name == "review_queue":
            # .select().eq(advisor_id).eq(status).execute() → existing queued payloads for dedup
            tbl.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
                data=_existing_queue
            )
            tbl.insert.return_value.execute.return_value = MagicMock(data=[])

        elif table_name in ("commission_records", "agent_runs"):
            tbl.insert.return_value.execute.return_value = MagicMock(data=[])

        return tbl

    return _mock


# ============================================================================
# 1. FILE PARSING TESTS
# ============================================================================


def test_parse_csv_file():
    csv_data = "name,folio,amount\nAarav,101/DEMO/01,25000\nPriya,202/DEMO/01,41000\n"
    rows = parse_file_content("test.csv", csv_data.encode("utf-8"))
    assert len(rows) == 2
    assert rows[0]["name"] == "Aarav"
    assert rows[1]["folio"] == "202/DEMO/01"


def test_parse_txt_delimited_and_fwf():
    # Tab delimited
    tsv_data = "name\tfolio\tamount\nAarav\t101/DEMO/01\t25000\n"
    rows = parse_file_content("test.txt", tsv_data.encode("utf-8"))
    assert len(rows) == 1
    assert rows[0]["name"] == "Aarav"

    # Fixed-width format
    fwf_data = "NAME       FOLIO        AMOUNT\nAarav      101/DEMO/01  25000 \n"
    rows_fwf = parse_file_content("test_fwf.txt", fwf_data.encode("utf-8"))
    assert len(rows_fwf) == 1
    assert "Aarav" in rows_fwf[0]["NAME"]


def test_parse_xlsx_file():
    df = pd.DataFrame(
        [{"investor_name": "Rohan", "folio_number": "303/DEMO/01", "amount": "50000"}]
    )
    buf = io.BytesIO()
    df.to_excel(buf, index=False)
    rows = parse_file_content("test.xlsx", buf.getvalue())
    assert len(rows) == 1
    assert rows[0]["investor_name"] == "Rohan"


def test_parse_row_limit_enforced():
    # Generate 5500 rows to ensure 5000 row cap is enforced
    lines = ["id,val"] + [f"{i},data_{i}" for i in range(5500)]
    csv_bytes = "\n".join(lines).encode("utf-8")
    rows = parse_file_content("large.csv", csv_bytes)
    assert len(rows) == 5000


# ============================================================================
# 2. COLUMN MAPPING TESTS
# ============================================================================


def test_column_mapping_canonical_fast_path():
    raw_rows = [
        {
            "investor_name": "Aarav Sharma",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "SIP",
            "amount": "25000",
            "units": "250",
            "nav": "100",
            "txn_date": "2024-11-01",
            "amc_code": "HDFC_MF",
            "scheme_name": "HDFC Top 100",
            "brokerage_amount": "125",
        }
    ]
    mapping = map_columns_with_llm(raw_rows)
    assert mapping["investor_name"] == "investor_name"
    assert mapping["folio_number"] == "folio_number"
    assert mapping["isin"] == "isin"


@patch("agents.auditor.column_mapper.generate_json")
def test_column_mapping_llm_zero_template(mock_generate_json):
    raw_rows = [
        {
            "Custom_Holder": "Priyah Pattel",
            "Custom_Folio": "202/DEMO/01",
            "Custom_Security": "INF200K01022",
            "Custom_Action": "BUY",
            "Custom_Total": "41000",
            "Custom_Qty": "500",
            "Custom_Price": "82",
            "Custom_Date": "02/11/2024",
            "Custom_FundHouse": "SBI MF",
            "Custom_Scheme": "SBI Bluechip",
            "Custom_Fee": "164",
        }
    ]

    mock_generate_json.return_value = ColumnMapping(
        investor_name="Custom_Holder",
        folio_number="Custom_Folio",
        isin="Custom_Security",
        scheme_name="Custom_Scheme",
        amc_code="Custom_FundHouse",
        txn_type="Custom_Action",
        units="Custom_Qty",
        amount="Custom_Total",
        nav="Custom_Price",
        txn_date="Custom_Date",
        brokerage_amount="Custom_Fee",
    )

    mapping = map_columns_with_llm(raw_rows)
    assert mapping["investor_name"] == "Custom_Holder"
    assert mapping["folio_number"] == "Custom_Folio"
    assert mapping["amount"] == "Custom_Total"
    assert mock_generate_json.call_count == 1

    # Verify only headers and sample <=10 rows are in prompt
    prompt_sent = mock_generate_json.call_args[0][0]
    assert "Custom_Holder" in prompt_sent
    assert "Sample data rows" in prompt_sent


# ============================================================================
# 3. NORMALIZATION TESTS
# ============================================================================


def test_normalization_deterministic():
    raw_rows = [
        {
            "client": "  Mr. Aarav  Demo  Sharma  ",
            "folio": " /101/demo/01/ ",
            "isin": " inf965501011 ",
            "scheme": "  HDFC Top 100 Fund  ",
            "amc": "HDFC Mutual Fund",
            "type": "SIP PURCHASE (AUTO DEBIT)",
            "units": "1,250.5000",
            "amount": "₹1,25,050.00",
            "nav": "",
            "date": "15/09/2024",
            "brokerage": "625.25",
        }
    ]
    mapping = {
        "investor_name": "client",
        "folio_number": "folio",
        "isin": "isin",
        "scheme_name": "scheme",
        "amc_code": "amc",
        "txn_type": "type",
        "units": "units",
        "amount": "amount",
        "nav": "nav",
        "txn_date": "date",
        "brokerage_amount": "brokerage",
    }

    normalized = normalize_rows(raw_rows, mapping)
    assert len(normalized) == 1
    row = normalized[0]

    assert row["investor_name"] == "Mr. Aarav Demo Sharma"
    assert row["folio_number"] == "101/DEMO/01"
    assert row["isin"] == "INF965501011"
    assert row["amc_code"] == "HDFC_MF"
    assert row["txn_type"] == "SIP"
    assert row["units"] == 1250.5
    assert row["amount"] == 125050.0
    # Auto-calculated NAV
    assert row["nav"] == 100.0
    assert "2024-09-15" in row["txn_date"]
    assert row["brokerage_amount"] == 625.25


def test_normalization_redemption_and_calc():
    raw_rows = [
        {
            "c_name": "Priya Patel",
            "f_no": "202/DEMO/01",
            "isin_code": "INF200K01022",
            "sch": "SBI Bluechip",
            "amc_name": "SBI",
            "tx_mode": "REDEMPTION / SELL",
            "u_qty": "100.0",
            "val": "",
            "price": "80.0",
            "d": "2024-10-10",
        }
    ]
    mapping = {
        "investor_name": "c_name",
        "folio_number": "f_no",
        "isin": "isin_code",
        "scheme_name": "sch",
        "amc_code": "amc_name",
        "txn_type": "tx_mode",
        "units": "u_qty",
        "amount": "val",
        "nav": "price",
        "txn_date": "d",
        "brokerage_amount": None,
    }
    normalized = normalize_rows(raw_rows, mapping)
    row = normalized[0]
    assert row["txn_type"] == "REDEMPTION"
    assert row["amount"] == 8000.0  # units * nav
    assert row["amc_code"] == "SBI_MF"


# ============================================================================
# 4. MATCHING THRESHOLDS & CONFIDENCE TESTS (around 92%)
# ============================================================================


def test_matching_threshold_high_confidence_auto_apply():
    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="dummy_hash",
        known_folios=["101/DEMO/01", "101/DEMO/02"],
        known_isins=["INF965501011"],
        known_schemes=["HDFC Top 100"],
        history_count=5,
    )

    row = {
        "investor_name": "Aarav Demo Sharma",
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "scheme_name": "HDFC Top 100",
        "amount": 25000.0,
    }

    res = match_single_row(row, [candidate])
    assert res["matched_client_id"] == candidate.client_id
    assert res["confidence"] >= 92.0
    assert res["decision"] == "auto_apply"


@patch("agents.auditor.client_matcher.generate_json")
def test_matching_threshold_middle_band_llm_disambiguation(mock_generate_json):
    # Candidate with folio match, but name has misspelling -> triggers middle band
    candidate1 = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="hash1",
        known_folios=["101/DEMO/01"],
        known_isins=["INF965501011"],
        known_schemes=["HDFC Top 100"],
        history_count=2,
    )
    candidate2 = ClientCandidate(
        client_id=C2_ID,
        full_name="Priya Demo Patel",
        pan_hash="hash2",
        known_folios=["202/DEMO/01"],
        known_isins=[],
        known_schemes=[],
        history_count=1,
    )

    # Typo: "Arav Shrama"
    row = {
        "investor_name": "Arav Shrama",
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "scheme_name": "HDFC Top 100",
        "amount": 25000.0,
    }

    # Scenario A: LLM recognizes typo and confirms with 95 confidence -> auto-apply
    mock_generate_json.return_value = DisambiguationResult(
        chosen_client_id=candidate1.client_id,
        confidence=95.0,
        reasoning="Name typo of Aarav Sharma with matching folio 101/DEMO/01",
    )

    res_a = match_single_row(row, [candidate1, candidate2])
    assert res_a["decision"] == "auto_apply"
    assert res_a["confidence"] == 95.0
    assert res_a["matched_client_id"] == candidate1.client_id

    # Scenario B: LLM is uncertain (confidence 85 < 92) -> review_queue
    mock_generate_json.return_value = DisambiguationResult(
        chosen_client_id=candidate1.client_id,
        confidence=85.0,
        reasoning="Plausible typo but uncertain",
    )

    res_b = match_single_row(row, [candidate1, candidate2])
    assert res_b["decision"] == "review_queue"
    assert res_b["confidence"] == 85.0


def test_matching_low_confidence_missing_folio_and_unknown_client():
    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="hash1",
        known_folios=["101/DEMO/01"],
        known_isins=["INF965501011"],
        known_schemes=[],
        history_count=1,
    )

    row = {
        "investor_name": "Unknown Investor Person",
        "folio_number": "",
        "isin": "INF999999999",
        "scheme_name": "Unknown Scheme",
        "amount": 10000.0,
    }

    res = match_single_row(row, [candidate])
    assert res["decision"] == "review_queue"
    assert res["confidence"] < 92.0


# ============================================================================
# 5. COMMISSION & CLAWBACK TESTS
# ============================================================================


def test_commission_upfront_and_trail_calculation():
    advisor_id = "adv-123"
    applied_txns = [
        {
            "txn_id": "t1",
            "client_id": "c1",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "amc_code": "HDFC_MF",
            "txn_type": "PURCHASE",
            "amount": 25000.0,
            "units": 250.0,
            "nav": 100.0,
            "txn_date": "2024-11-01T10:00:00Z",
            "brokerage_amount": 125.0,
        }
    ]

    rules_by_amc = {
        "HDFC_MF": {
            "upfront_pct": 0.50,
            "trail_pct_annual": 0.75,
            "clawback_window_days": 365,
        }
    }

    holdings_snapshot = {("c1", "101/DEMO/01", "INF965501011"): {"total_units": 250.0}}

    comm_records, leak_items, totals = calculate_commissions_for_txns(
        advisor_id=advisor_id,
        applied_txns=applied_txns,
        rules_by_amc=rules_by_amc,
        holdings_snapshot=holdings_snapshot,
        past_purchases=[],
    )

    # 1. Upfront = 25000 * 0.50% = 125.0
    assert totals["upfront"] == 125.0
    # 2. Monthly trail = (250 units * 100 nav * 0.75%) / 12 = 15.62
    assert totals["trail"] == 15.62
    assert totals["clawback"] == 0.0
    assert totals["commission_leaks"] == 0

    assert len(comm_records) == 2
    types = [r["commission_type"] for r in comm_records]
    assert "upfront" in types
    assert "trail" in types


def test_clawback_calculation_within_window():
    advisor_id = "adv-123"
    # Past purchase 60 days ago
    past_date = (datetime.now(timezone.utc) - timedelta(days=60)).isoformat()
    past_purchases = [
        {
            "client_id": "c1",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "PURCHASE",
            "amount": 50000.0,
            "units": 500.0,
            "txn_date": past_date,
        }
    ]

    # Current redemption
    applied_txns = [
        {
            "txn_id": "t_redemption",
            "client_id": "c1",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "amc_code": "HDFC_MF",
            "txn_type": "REDEMPTION",
            "amount": 10000.0,
            "units": 100.0,
            "nav": 100.0,
            "txn_date": datetime.now(timezone.utc).isoformat(),
            "brokerage_amount": 0.0,
        }
    ]

    rules_by_amc = {
        "HDFC_MF": {
            "upfront_pct": 0.50,
            "trail_pct_annual": 0.75,
            "clawback_window_days": 365,
        }
    }

    comm_records, leak_items, totals = calculate_commissions_for_txns(
        advisor_id=advisor_id,
        applied_txns=applied_txns,
        rules_by_amc=rules_by_amc,
        holdings_snapshot={},
        past_purchases=past_purchases,
    )

    # Clawback = 10000 * 0.50% = 50.0
    assert totals["clawback"] == 50.0
    clawback_records = [r for r in comm_records if r["commission_type"] == "clawback"]
    assert len(clawback_records) == 1
    assert clawback_records[0]["amount"] == 50.0


def test_commission_leak_detection():
    advisor_id = "adv-123"
    # Calculated upfront: 25000 * 0.50% = 125.0
    # But RTA file says brokerage paid is 100.0 (leak of 25.0)
    applied_txns = [
        {
            "txn_id": "t1",
            "client_id": "c1",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "amc_code": "HDFC_MF",
            "txn_type": "PURCHASE",
            "amount": 25000.0,
            "units": 250.0,
            "nav": 100.0,
            "txn_date": "2024-11-01T10:00:00Z",
            "brokerage_amount": 100.0,
        }
    ]

    rules_by_amc = {
        "HDFC_MF": {
            "upfront_pct": 0.50,
            "trail_pct_annual": 0.75,
            "clawback_window_days": 365,
        }
    }

    _, leak_items, totals = calculate_commissions_for_txns(
        advisor_id=advisor_id,
        applied_txns=applied_txns,
        rules_by_amc=rules_by_amc,
        holdings_snapshot={},
        past_purchases=[],
        tolerance=2.0,
    )

    assert totals["commission_leaks"] == 1
    assert len(leak_items) == 1
    assert "Commission leak detected" in leak_items[0]["reason"]
    assert leak_items[0]["payload"]["difference"] == -25.0


# ============================================================================
# 6. END-TO-END AUDITOR RUN & DUPLICATE SKIPPING TESTS (original)
# ============================================================================


def test_auditor_graph_duplicate_skipping(mock_supabase):
    advisor_id = ADVISOR_ID

    # Mock advisor clients
    clients_mock = MagicMock()
    clients_mock.data = [
        {
            "client_id": C1_ID,
            "full_name": "Aarav Demo Sharma",
            "pan_hash": "hash1",
        }
    ]

    # Mock holdings
    holdings_mock = MagicMock()
    holdings_mock.data = [
        {
            "holding_id": "h1",
            "client_id": C1_ID,
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "scheme_name": "HDFC Top 100",
            "total_units": 1000.0,
            "current_nav": 100.0,
        }
    ]

    # Mock existing transactions: exactly matches our first row
    existing_txns_mock = MagicMock()
    existing_txns_mock.data = [
        {
            "txn_id": "b1000000-0000-0000-0000-000000000001",
            "client_id": C1_ID,
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "SIP",
            "units": 250.0,
            "amount": 25000.0,
            "txn_date": "2024-11-01T00:00:00Z",
        }
    ]

    rules_mock = MagicMock()
    rules_mock.data = [
        {
            "amc_code": "HDFC_MF",
            "upfront_pct": 0.50,
            "trail_pct_annual": 0.75,
            "clawback_window_days": 365,
            "advisor_id": None,
            "is_active": True,
        }
    ]

    generic_success = MagicMock()
    generic_success.data = [{"txn_id": str(uuid.uuid4())}]

    def mock_table(table_name):
        tbl = MagicMock()
        if table_name == "client_profiles":
            tbl.select.return_value.eq.return_value.execute.return_value = clients_mock
        elif table_name == "mutual_fund_holdings":
            tbl.select.return_value.in_.return_value.execute.return_value = (
                holdings_mock
            )
            tbl.select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value = (
                holdings_mock
            )
            tbl.update.return_value.eq.return_value.execute.return_value = (
                generic_success
            )
            tbl.insert.return_value.execute.return_value = generic_success
        elif table_name == "transactions":
            tbl.select.return_value.in_.return_value.execute.return_value = (
                existing_txns_mock
            )
            tbl.select.return_value.in_.return_value.in_.return_value.execute.return_value = MagicMock(
                data=[]
            )
            tbl.insert.return_value.execute.return_value = generic_success
        elif table_name == "commission_rules":
            tbl.select.return_value.eq.return_value.or_.return_value.execute.return_value = (
                rules_mock
            )
        elif table_name in ("commission_records", "review_queue", "agent_runs"):
            tbl.insert.return_value.execute.return_value = generic_success
            tbl.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[]
            )
        return tbl

    mock_supabase.table.side_effect = mock_table

    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,250.0,25000.0,100.0,2024-11-01,125.0\n"
    )

    summary = run_auditor(advisor_id, "test.csv", csv_data.encode("utf-8"))
    assert summary["rows_read"] == 1
    assert summary["duplicates_skipped"] == 1
    assert summary["auto_applied"] == 0


# ============================================================================
# 7. REVIEW QUEUE API RESOLUTION TESTS
# ============================================================================


def test_review_queue_api_endpoints(client, mock_supabase):
    advisor_id = ADVISOR_ID
    item_id = str(uuid.uuid4())

    # Mock API key verification
    mock_supabase.table(
        "api_keys"
    ).select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"id": "k1", "advisor_id": advisor_id, "is_active": True}
    ]
    mock_supabase.table(
        "api_keys"
    ).update.return_value.eq.return_value.execute.return_value.data = []

    # Mock pending review items
    mock_item = {
        "id": item_id,
        "source_table": "transactions",
        "source_id": str(uuid.uuid4()),
        "reason": "Low matching confidence below threshold",
        "confidence": 88.5,
        "status": "pending",
        "advisor_id": advisor_id,
        "suggested_client_id": C1_ID,
        "payload": {
            "investor_name": "Aarav Sharma",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "PURCHASE",
            "units": 100.0,
            "amount": 10000.0,
            "nav": 100.0,
            "txn_date": "2024-11-01T00:00:00Z",
            "amc_code": "HDFC_MF",
        },
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    mock_supabase.table(
        "review_queue"
    ).select.return_value.eq.return_value.eq.return_value.order.return_value.execute.return_value.data = [
        mock_item
    ]
    mock_supabase.table(
        "review_queue"
    ).select.return_value.in_.return_value.eq.return_value.order.return_value.execute.return_value.data = [
        mock_item
    ]

    headers = {"X-API-Key": "test_key"}

    # 1. GET /v1/review-queue
    res = client.get("/v1/review-queue", headers=headers)
    print(res.text)
    assert res.status_code == 200
    items = res.json()
    assert len(items) == 1
    assert items[0]["id"] == item_id

    # 2. POST /v1/review-queue/{id}/resolve (approve)
    mock_supabase.table(
        "review_queue"
    ).select.return_value.eq.return_value.eq.return_value.execute.return_value.data = [
        mock_item
    ]
    mock_supabase.table(
        "client_profiles"
    ).select.return_value.eq.return_value.eq.return_value.execute.return_value.data = [
        {"client_id": C1_ID}
    ]
    mock_supabase.table(
        "transactions"
    ).insert.return_value.execute.return_value.data = [{"txn_id": str(uuid.uuid4())}]
    mock_supabase.table(
        "mutual_fund_holdings"
    ).select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value.data = (
        []
    )
    mock_supabase.table(
        "mutual_fund_holdings"
    ).insert.return_value.execute.return_value.data = []
    mock_supabase.table(
        "commission_rules"
    ).select.return_value.eq.return_value.or_.return_value.execute.return_value.data = (
        []
    )
    mock_supabase.table(
        "review_queue"
    ).update.return_value.eq.return_value.execute.return_value.data = []

    resolve_res = client.post(
        f"/v1/review-queue/{item_id}/resolve",
        headers=headers,
        json={"action": "approve", "client_id": C1_ID},
    )
    assert resolve_res.status_code == 200
    res_json = resolve_res.json()
    assert res_json["status"] == "approved"
    assert "txn_id" in res_json

    # 3. POST /v1/review-queue/{id}/resolve (reject)
    reject_res = client.post(
        f"/v1/review-queue/{item_id}/resolve",
        headers=headers,
        json={"action": "reject"},
    )
    assert reject_res.status_code == 200
    assert reject_res.json()["status"] == "rejected"


@patch("app.routers.agents.run_auditor")
def test_auditor_run_api_endpoint(mock_run_auditor, client, mock_supabase):
    advisor_id = ADVISOR_ID

    # Mock API key verification
    mock_supabase.table(
        "api_keys"
    ).select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"id": "k1", "advisor_id": advisor_id, "is_active": True}
    ]
    mock_supabase.table(
        "api_keys"
    ).update.return_value.eq.return_value.execute.return_value.data = []

    mock_run_auditor.return_value = {
        "run_id": "test-run-123",
        "rows_read": 5,
        "auto_applied": 4,
        "queued": 1,
        "duplicates_skipped": 0,
        "duplicates_in_file": 0,
        "duplicates_existing": 0,
        "rows_failed": 0,
        "commission_totals": {
            "upfront": 500.0,
            "trail": 50.0,
            "clawback": 0.0,
            "commission_leaks": 0,
        },
    }

    headers = {"X-API-Key": "test_key"}
    files = {"file": ("test.csv", b"investor_name,amount\nAarav,25000\n", "text/csv")}

    res = client.post("/v1/agents/auditor/run", headers=headers, files=files)
    assert res.status_code == 200
    data = res.json()
    assert data["run_id"] == "test-run-123"
    assert data["rows_read"] == 5
    assert data["auto_applied"] == 4
    assert data["queued"] == 1


# ============================================================================
# 8. NEW: clean file → 6 auto-applied, 0 queued
# ============================================================================


@patch("agents.auditor.client_matcher.generate_json")
def test_clean_file_all_auto_applied(mock_matcher_llm, mock_supabase):
    """
    rta_clean.csv: 6 rows, standard headers, exact names + folios.
    All should auto-apply; no LLM disambiguation needed (heuristic ≥92).
    """
    # canonical headers → fast-path in column_mapper (no LLM for column mapping)
    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[], existing_queue=[]
    )

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,280.0000,26600.00,95.00,2026-11-02,133.00\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,550.0000,44550.00,81.00,2026-11-03,178.20\n"
        "Rohan Demo Iyer,303/DEMO/01,INF789K01077,UTI Nifty 50 Index Fund - Direct Plan - Growth,UTI_MF,PURCHASE,320.0000,53440.00,167.00,2026-11-03,187.04\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,SIP,460.0000,51980.00,113.00,2026-11-04,259.90\n"
        "Vikram Demo Verma,505/DEMO/01,INF846K01066,Axis Small Cap Fund - Direct Plan - Growth,AXIS_MF,PURCHASE,220.0000,19580.00,89.00,2026-11-05,107.69\n"
        "Priya Demo Patel,202/DEMO/02,INF740K01044,DSP Midcap Fund - Direct Plan - Growth,DSP_MF,PURCHASE,400.0000,50200.00,125.50,2026-11-06,301.20\n"
    )

    summary = run_auditor(ADVISOR_ID, "rta_clean.csv", clean_csv.encode("utf-8"))

    assert summary["rows_read"] == 6
    assert summary["auto_applied"] == 6
    assert summary["queued"] == 0
    assert summary["duplicates_skipped"] == 0
    assert summary.get("rows_failed", 0) == 0
    # LLM for disambiguation should NOT have been called (all heuristic ≥92)
    mock_matcher_llm.assert_not_called()


# ============================================================================
# 9. NEW: messy file → rows_read 8, auto_applied 5, queued 2, dup_in_file 1,
#         ≥1 clawback, ≥1 commission leak
# ============================================================================


@patch("agents.auditor.column_mapper.generate_json")
@patch("agents.auditor.client_matcher.generate_json")
def test_messy_file_expected_summary(mock_matcher_llm, mock_mapper_llm, mock_supabase):
    """
    rta_messy.csv: 8 rows, non-standard headers, dates 2026-11-08 to 2026-11-12.
    R1 auto-apply, R2 auto-apply, R3 LLM→95→auto-apply, R4 LLM→70→queue,
    R5 no match→queue, R6 in-file dup of R1, R7 REDEMPTION→auto+clawback,
    R8 PURCHASE far brokerage→auto+leak.
    """
    # LLM column mapper: return messy-header mapping
    mock_mapper_llm.return_value = ColumnMapping(
        investor_name="Client_Name",
        folio_number="Folio_No",
        isin="Security_ISIN",
        scheme_name="Fund_Description",
        amc_code="AMC",
        txn_type="Transaction_Description",
        units="Qty",
        amount="Total_Value",
        nav="Unit_Price",
        txn_date="Date_Of_Txn",
        brokerage_amount="Brokerage_Paid",
    )

    # R7 (REDEMPTION 12/11/2026) needs a past SIP purchase so clawback fires.
    # We pre-load R1's SIP (08/11/2026) as an already-existing purchase.
    sip_r1_date = "2026-11-08T00:00:00+00:00"
    past_sip = {
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "txn_type": "SIP",
        "amount": 29100.0,
        "units": 300.0,
        "txn_date": sip_r1_date,
    }

    # LLM matcher responses: called only for middle-band rows
    # R3 "Arav Shrama" folio match → score ~80 → middle band → LLM returns 95
    # R4 "Priyah Pattel" no folio → score low → LLM returns 70
    # R5 "Ramesh Bhattacharya" unknown folio → no middle band, score very low (<70)
    disambiguation_responses = iter(
        [
            # R3: LLM resolves typo with high confidence → auto_apply
            DisambiguationResult(
                chosen_client_id=C1_ID,
                confidence=95.0,
                reasoning="Folio 101/DEMO/01 matches client 1; name is a typo of Aarav Demo Sharma",
            ),
            # R4: LLM uncertain → review_queue
            DisambiguationResult(
                chosen_client_id=C2_ID,
                confidence=70.0,
                reasoning="Priyah Pattel may be Priya Demo Patel but no folio to confirm",
            ),
        ]
    )
    mock_matcher_llm.side_effect = lambda *a, **kw: next(disambiguation_responses)

    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[],  # no pre-existing txns → no DB-level duplicates
        past_purchases=[past_sip],
        existing_queue=[],
    )

    messy_csv = (
        "Client_Name,Folio_No,Security_ISIN,Fund_Description,AMC,Transaction_Description,Qty,Total_Value,Unit_Price,Date_Of_Txn,Brokerage_Paid\n"
        # R1 auto-apply
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        # R2 auto-apply
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,600.0000,48600.00,81.00,09/11/2026,194.40\n"
        # R3 misspelled → LLM 95 → auto-apply
        "Arav Shrama,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,250.0000,24000.00,96.00,10/11/2026,120.00\n"
        # R4 bad name + no folio → LLM 70 → review queue
        "Priyah Pattel,,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,400.0000,32400.00,81.00,10/11/2026,129.60\n"
        # R5 unknown → review queue
        "Ramesh Bhattacharya,999/UNKN/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,PURCHASE,100.0000,9700.00,97.00,11/11/2026,48.50\n"
        # R6 exact duplicate of R1 → duplicates_in_file
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        # R7 redemption → auto-apply + clawback (SIP from R1 is within 365d window)
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,REDEMPTION,100.0000,9700.00,97.00,12/11/2026,0.00\n"
        # R8 big brokerage mismatch → auto-apply + commission leak
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,PURCHASE,500.0000,56750.00,113.50,12/11/2026,999.99\n"
    )

    summary = run_auditor(ADVISOR_ID, "rta_messy.csv", messy_csv.encode("utf-8"))

    assert summary["rows_read"] == 8
    assert summary["auto_applied"] == 5  # R1, R2, R3, R7, R8
    assert summary["queued"] == 2  # R4, R5
    assert summary["duplicates_in_file"] == 1  # R6 is exact dup of R1
    assert summary["duplicates_existing"] == 0  # no pre-existing DB matches
    assert summary["duplicates_skipped"] == 1  # = in_file + existing
    assert summary.get("rows_failed", 0) == 0

    # Clawback: R7 redemption within 365d of past SIP
    comm = summary.get("commission_totals", {})
    assert comm.get("clawback", 0) > 0, "Expected at least one clawback commission"

    # Commission leak: R8 brokerage 999.99 vs expected 0.50% * 56750 = 283.75
    assert comm.get("commission_leaks", 0) >= 1, "Expected at least one commission leak"


# ============================================================================
# 10. NEW: re-upload messy → all 8 counted as existing duplicates
# ============================================================================


@patch("agents.auditor.column_mapper.generate_json")
@patch("agents.auditor.client_matcher.generate_json")
def test_re_upload_messy_gives_all_existing_duplicates(
    mock_matcher_llm, mock_mapper_llm, mock_supabase
):
    """
    Re-uploading the same messy file after a first run should produce
    zero new auto-applied, zero new queue items, and all 8 rows accounted for
    as existing duplicates (5 DB-level + 2 queue-level + 1 in-file).
    """
    mock_mapper_llm.return_value = ColumnMapping(
        investor_name="Client_Name",
        folio_number="Folio_No",
        isin="Security_ISIN",
        scheme_name="Fund_Description",
        amc_code="AMC",
        txn_type="Transaction_Description",
        units="Qty",
        amount="Total_Value",
        nav="Unit_Price",
        txn_date="Date_Of_Txn",
        brokerage_amount="Brokerage_Paid",
    )

    # Simulate that first upload persisted R1,R2,R3,R7,R8 as transactions
    persisted_txns = [
        {
            "txn_id": str(uuid.uuid4()),
            "client_id": C1_ID,
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "SIP",
            "units": 300.0,
            "amount": 29100.0,
            "txn_date": "2026-11-08T00:00:00+00:00",
        },
        {
            "txn_id": str(uuid.uuid4()),
            "client_id": C2_ID,
            "folio_number": "202/DEMO/01",
            "isin": "INF200K01022",
            "txn_type": "PURCHASE",
            "units": 600.0,
            "amount": 48600.0,
            "txn_date": "2026-11-09T00:00:00+00:00",
        },
        {
            "txn_id": str(uuid.uuid4()),
            "client_id": C1_ID,
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "SIP",
            "units": 250.0,
            "amount": 24000.0,
            "txn_date": "2026-11-10T00:00:00+00:00",
        },
        {
            "txn_id": str(uuid.uuid4()),
            "client_id": C1_ID,
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "txn_type": "REDEMPTION",
            "units": 100.0,
            "amount": 9700.0,
            "txn_date": "2026-11-12T00:00:00+00:00",
        },
        {
            "txn_id": str(uuid.uuid4()),
            "client_id": C4_ID,
            "folio_number": "404/DEMO/01",
            "isin": "INF209K01055",
            "txn_type": "PURCHASE",
            "units": 500.0,
            "amount": 56750.0,
            "txn_date": "2026-11-12T00:00:00+00:00",
        },
    ]

    # Simulate that first upload queued R4 and R5
    queued_payloads = [
        {
            "investor_name": "priyah pattel",
            "folio_number": "",
            "isin": "INF200K01022",
            "txn_type": "PURCHASE",
            "units": 400.0,
            "amount": 32400.0,
            "txn_date": "2026-11-10",
        },
        {
            "investor_name": "ramesh bhattacharya",
            "folio_number": "999/UNKN/01",
            "isin": "INF965501011",
            "txn_type": "PURCHASE",
            "units": 100.0,
            "amount": 9700.0,
            "txn_date": "2026-11-11",
        },
    ]
    existing_queue_items = [{"payload": p} for p in queued_payloads]

    # On re-upload, R3 "Arav Shrama" and R4 "Priyah Pattel" may still hit middle band
    # but their DB txns / queue payloads should block them before any new insert.
    # Still need to satisfy LLM mock in case matching is called for middle-band rows.
    disambiguation_responses = iter(
        [
            DisambiguationResult(
                chosen_client_id=C1_ID, confidence=95.0, reasoning="Typo match"
            ),
            DisambiguationResult(
                chosen_client_id=C2_ID, confidence=70.0, reasoning="Uncertain"
            ),
        ]
    )
    mock_matcher_llm.side_effect = lambda *a, **kw: next(
        disambiguation_responses,
        DisambiguationResult(
            chosen_client_id=None, confidence=20.0, reasoning="No match"
        ),
    )

    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=persisted_txns,
        existing_queue=existing_queue_items,
    )

    messy_csv = (
        "Client_Name,Folio_No,Security_ISIN,Fund_Description,AMC,Transaction_Description,Qty,Total_Value,Unit_Price,Date_Of_Txn,Brokerage_Paid\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,600.0000,48600.00,81.00,09/11/2026,194.40\n"
        "Arav Shrama,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,250.0000,24000.00,96.00,10/11/2026,120.00\n"
        "Priyah Pattel,,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,400.0000,32400.00,81.00,10/11/2026,129.60\n"
        "Ramesh Bhattacharya,999/UNKN/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,PURCHASE,100.0000,9700.00,97.00,11/11/2026,48.50\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,REDEMPTION,100.0000,9700.00,97.00,12/11/2026,0.00\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,PURCHASE,500.0000,56750.00,113.50,12/11/2026,999.99\n"
    )

    summary = run_auditor(ADVISOR_ID, "rta_messy.csv", messy_csv.encode("utf-8"))

    assert summary["rows_read"] == 8
    assert (
        summary["auto_applied"] == 0
    ), f"Expected 0 new auto-applied, got {summary['auto_applied']}"
    assert summary["queued"] == 0, f"Expected 0 new queued, got {summary['queued']}"

    # R6 is always an in-file duplicate of R1
    assert summary["duplicates_in_file"] == 1

    # 5 previously-persisted txns + 2 previously-queued rows = 7 existing dups
    assert (
        summary["duplicates_existing"] >= 7
    ), f"Expected ≥7 existing duplicates, got {summary['duplicates_existing']}"

    # Total skipped = 1 in-file + ≥7 existing = 8
    assert summary["duplicates_skipped"] == 8


# ============================================================================
# 11. NEW: duplicate check runs AFTER matching (not silently pre-match)
# ============================================================================


def test_duplicate_check_runs_after_matching(mock_supabase):
    """
    Verify that a row is matched first, THEN checked against existing txns.
    The transaction insert must NOT be called — meaning the row was matched
    (client_id assigned) and THEN skipped as a duplicate, not silently dropped
    before matching.
    """
    # Pre-load ONE existing transaction that exactly matches our test row
    existing_txn = {
        "txn_id": "b1000000-0000-0000-0000-000000000001",
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "txn_type": "SIP",
        "units": 250.0,
        "amount": 25000.0,
        "txn_date": "2024-11-01T00:00:00+00:00",
    }

    insert_tracker = {"called": False}
    generic_ok = MagicMock(data=[{"txn_id": str(uuid.uuid4())}])

    def mock_table(table_name):
        tbl = MagicMock()
        if table_name == "client_profiles":
            tbl.select.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[
                    {
                        "client_id": C1_ID,
                        "full_name": "Aarav Demo Sharma",
                        "pan_hash": "hash1",
                    }
                ]
            )
        elif table_name == "mutual_fund_holdings":
            tbl.select.return_value.in_.return_value.execute.return_value = MagicMock(
                data=SEED_HOLDINGS[:2]
            )
            tbl.select.return_value.eq.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
                data=SEED_HOLDINGS[:1]
            )
            tbl.update.return_value.eq.return_value.execute.return_value = generic_ok
            tbl.insert.return_value.execute.return_value = generic_ok
        elif table_name == "transactions":
            # Return the existing txn so the duplicate fingerprint fires
            tbl.select.return_value.in_.return_value.execute.return_value = MagicMock(
                data=[existing_txn]
            )
            tbl.select.return_value.in_.return_value.in_.return_value.execute.return_value = MagicMock(
                data=[]
            )

            def track_insert(*a, **kw):
                insert_tracker["called"] = True
                return MagicMock(data=[{"txn_id": str(uuid.uuid4())}])

            tbl.insert.side_effect = track_insert
        elif table_name == "commission_rules":
            tbl.select.return_value.eq.return_value.or_.return_value.execute.return_value = MagicMock(
                data=DEFAULT_RULES
            )
        elif table_name in ("commission_records", "review_queue", "agent_runs"):
            tbl.insert.return_value.execute.return_value = generic_ok
            tbl.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
                data=[]
            )
        return tbl

    mock_supabase.table.side_effect = mock_table

    # Canonical headers → fast-path column mapping, no LLM for column mapper
    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,250.0,25000.0,100.0,2024-11-01,125.0\n"
    )

    summary = run_auditor(ADVISOR_ID, "test.csv", csv_data.encode("utf-8"))

    # Row should be a duplicate (existing), NOT auto-applied
    assert (
        summary["auto_applied"] == 0
    ), f"Expected 0 auto-applied (duplicate should be skipped), got {summary['auto_applied']}"
    assert (
        summary["duplicates_existing"] >= 1
    ), f"Expected ≥1 duplicates_existing, got {summary.get('duplicates_existing', 'KEY MISSING')}"
    assert summary["duplicates_skipped"] >= 1

    # The critical assertion: transactions.insert() must NOT have been called.
    # This proves the row was matched (client_id resolved) THEN duplicate-detected,
    # not silently dropped before matching.
    assert not insert_tracker[
        "called"
    ], "transactions.insert() was called — duplicate was not properly skipped after matching!"


# ============================================================================
# NEW SAFETY TESTS: same-name clients, new-folio unique name, clean file
# ============================================================================


def test_same_name_clients_never_auto_apply_on_name_alone():
    """
    Two clients with the same (or near-identical) name must NEVER be auto-applied
    on name match alone — both should end up in review_queue.
    """
    import hashlib

    # Two clients who share the same name — only their client_id differs
    candidate_a = ClientCandidate(
        client_id="dup-a-0000-0000-0000-000000000001",
        full_name="Priya Sharma",
        pan_hash=hashlib.sha256(b"AABCP1234A").hexdigest(),
        known_folios=["FOLIO_A_01"],
        known_isins=["INF111111111"],
        known_schemes=[],
        history_count=3,
    )
    candidate_b = ClientCandidate(
        client_id="dup-b-0000-0000-0000-000000000002",
        full_name="Priya Sharma",
        pan_hash=hashlib.sha256(b"AABCP9999Z").hexdigest(),
        known_folios=["FOLIO_B_01"],
        known_isins=["INF222222222"],
        known_schemes=[],
        history_count=1,
    )

    # Row with an exact name match but a BRAND-NEW folio (not in either candidate)
    row_new_folio = {
        "investor_name": "Priya Sharma",
        "folio_number": "FOLIO_NEW_99",
        "isin": "INF333333333",  # not held by either
        "scheme_name": "Some Scheme",
        "amount": 10000.0,
    }

    res = match_single_row(row_new_folio, [candidate_a, candidate_b])
    assert (
        res["decision"] == "review_queue"
    ), f"Same-name clients must never auto-apply on name alone; got decision={res['decision']}"
    assert (
        res["confidence"] < 92.0
    ), f"Confidence must be < 92 when two clients share the same name; got {res['confidence']}"

    # Also check: near-identical names (slight spelling variation) should behave the same
    candidate_c = ClientCandidate(
        client_id="dup-c-0000-0000-0000-000000000003",
        full_name="Priya Sharmas",  # extra 's'
        pan_hash=hashlib.sha256(b"AABCP3333B").hexdigest(),
        known_folios=["FOLIO_C_01"],
        known_isins=[],
        known_schemes=[],
        history_count=0,
    )
    # Row matching candidate_a exactly, but candidate_c is near-identical
    row_vs_near = {
        "investor_name": "Priya Sharma",
        "folio_number": "FOLIO_NEW_77",
        "isin": "INF444444444",
        "scheme_name": "Another Scheme",
        "amount": 5000.0,
    }
    res2 = match_single_row(row_vs_near, [candidate_a, candidate_c])
    assert (
        res2["decision"] == "review_queue"
    ), "Near-identical name pair must not auto-apply without folio/ISIN/PAN anchor"


def test_new_folio_unique_name_no_isin_no_pan_queued_with_reason():
    """
    Exact name match with a unique name but new folio, no ISIN overlap, no PAN —
    must be queued (< 92) with reason containing 'new folio, please confirm client'.
    """
    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="somehash",
        known_folios=["101/DEMO/01", "101/DEMO/02"],
        known_isins=["INF965501011", "INF174K01033"],
        known_schemes=[],
        history_count=5,
    )

    row = {
        "investor_name": "Aarav Demo Sharma",  # exact match
        "folio_number": "BRAND/NEW/999",  # folio NOT in known_folios
        "isin": "INF999XXXXXXX",  # ISIN NOT in known_isins
        "scheme_name": "New Scheme",
        "amount": 15000.0,
        # no 'pan' key — PAN anchor unavailable
    }

    # Only one candidate → name IS unique in the roster
    res = match_single_row(row, [candidate])
    assert (
        res["decision"] == "review_queue"
    ), f"New folio with no ISIN/PAN anchor must go to review_queue; got {res['decision']}"
    assert (
        res["confidence"] < 92.0
    ), f"Score must be < 92 for new folio without safety anchor; got {res['confidence']}"
    assert (
        "new folio" in res["reason"].lower()
    ), f"Reason should mention 'new folio'; got: {res['reason']!r}"


def test_new_folio_unique_name_isin_held_auto_applies():
    """
    Exact name match, unique name, folio is new BUT the ISIN is already held by that
    client — safety condition (b) is satisfied → score >= 92 → auto_apply.
    """
    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="somehash",
        known_folios=["101/DEMO/01"],
        known_isins=["INF965501011"],
        known_schemes=[],
        history_count=5,
    )

    row = {
        "investor_name": "Aarav Demo Sharma",
        "folio_number": "BRAND/NEW/999",  # new folio
        "isin": "INF965501011",  # but ISIN IS held by this client
        "scheme_name": "HDFC Top 100",
        "amount": 25000.0,
    }

    # Only one candidate → name IS unique
    res = match_single_row(row, [candidate])
    assert (
        res["decision"] == "auto_apply"
    ), f"ISIN anchor + unique name should auto-apply; got {res['decision']}"
    assert res["confidence"] >= 92.0


def test_new_folio_pan_match_auto_applies():
    """
    Exact name match, new folio, no ISIN overlap, BUT the row supplies a PAN column
    whose SHA-256 matches the candidate — safety condition (c) → auto_apply.
    """
    import hashlib

    raw_pan = "AABCP1234A"
    pan_hash = hashlib.sha256(raw_pan.encode()).hexdigest()

    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash=pan_hash,
        known_folios=["101/DEMO/01"],
        known_isins=["INF965501011"],
        known_schemes=[],
        history_count=2,
    )

    row = {
        "investor_name": "Aarav Demo Sharma",
        "folio_number": "BRAND/NEW/999",  # new folio
        "isin": "INF999XXXXXXX",  # ISIN not held
        "scheme_name": "Some Scheme",
        "amount": 10000.0,
        "pan": raw_pan,  # PAN supplied; must hash to candidate.pan_hash
    }

    res = match_single_row(row, [candidate])
    assert (
        res["decision"] == "auto_apply"
    ), f"PAN anchor should allow auto-apply on new folio; got {res['decision']}"
    assert res["confidence"] >= 92.0


def test_clean_file_zero_llm_all_6_auto_applied_with_seed_folios(mock_supabase):
    """
    rta_clean.csv (6 rows, known folios, seed data present) must:
    - auto_apply all 6 rows (via folio match path, score ≥ 92)
    - require 0 LLM calls (column mapper + client matcher both silent)
    The safety changes must NOT break this existing clean-file behaviour.
    """
    clear_column_mapping_cache()
    reset_provider_health()
    reset_ai_calls_count()
    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[], existing_queue=[]
    )

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,280.0000,26600.00,95.00,2026-11-02,133.00\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,550.0000,44550.00,81.00,2026-11-03,178.20\n"
        "Rohan Demo Iyer,303/DEMO/01,INF789K01077,UTI Nifty 50 Index Fund - Direct Plan - Growth,UTI_MF,PURCHASE,320.0000,53440.00,167.00,2026-11-03,187.04\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,SIP,460.0000,51980.00,113.00,2026-11-04,259.90\n"
        "Vikram Demo Verma,505/DEMO/01,INF846K01066,Axis Small Cap Fund - Direct Plan - Growth,AXIS_MF,PURCHASE,220.0000,19580.00,89.00,2026-11-05,107.69\n"
        "Priya Demo Patel,202/DEMO/02,INF740K01044,DSP Midcap Fund - Direct Plan - Growth,DSP_MF,PURCHASE,400.0000,50200.00,125.50,2026-11-06,301.20\n"
    )

    with patch("agents.auditor.column_mapper.generate_json") as mock_mapper_llm, patch(
        "agents.auditor.client_matcher.generate_json"
    ) as mock_matcher_llm:

        summary = run_auditor(ADVISOR_ID, "rta_clean.csv", clean_csv.encode("utf-8"))

        assert summary["rows_read"] == 6
        assert summary["auto_applied"] == 6, (
            f"All 6 clean rows must auto-apply; got auto_applied={summary['auto_applied']}, "
            f"queued={summary.get('queued', '?')}"
        )
        assert summary["queued"] == 0
        assert summary["ai_calls"] == 0
        mock_mapper_llm.assert_not_called()
        mock_matcher_llm.assert_not_called()


# ============================================================================
# 12. PART 3 TESTS: PERFORMANCE, CIRCUIT BREAKER, RESILIENCE, DB BATCHING
# ============================================================================


def test_part3_clean_file_zero_llm_calls(mock_supabase):
    """Clean file (6 standard rows) must require ZERO LLM calls, even on empty holdings."""
    clear_column_mapping_cache()
    reset_provider_health()
    mock_supabase.table.side_effect = _build_mock_table(
        holdings=[], existing_txns=[], existing_queue=[]
    )

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,280.0000,26600.00,95.00,2026-11-02,133.00\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,550.0000,44550.00,81.00,2026-11-03,178.20\n"
        "Rohan Demo Iyer,303/DEMO/01,INF789K01077,UTI Nifty 50 Index Fund - Direct Plan - Growth,UTI_MF,PURCHASE,320.0000,53440.00,167.00,2026-11-03,187.04\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,SIP,460.0000,51980.00,113.00,2026-11-04,259.90\n"
        "Vikram Demo Verma,505/DEMO/01,INF846K01066,Axis Small Cap Fund - Direct Plan - Growth,AXIS_MF,PURCHASE,220.0000,19580.00,89.00,2026-11-05,107.69\n"
        "Priya Demo Patel,202/DEMO/02,INF740K01044,DSP Midcap Fund - Direct Plan - Growth,DSP_MF,PURCHASE,400.0000,50200.00,125.50,2026-11-06,301.20\n"
    )

    with patch("agents.auditor.column_mapper.generate_json") as mock_mapper_llm, patch(
        "agents.auditor.client_matcher.generate_json"
    ) as mock_matcher_llm:

        summary = run_auditor(ADVISOR_ID, "rta_clean.csv", clean_csv.encode("utf-8"))

        assert summary["rows_read"] == 6
        assert summary["auto_applied"] == 6
        assert summary["queued"] == 0
        assert summary["ai_calls"] == 0
        mock_mapper_llm.assert_not_called()
        mock_matcher_llm.assert_not_called()


@patch("agents.auditor.client_matcher.generate_json")
def test_part3_messy_file_at_most_5_llm_calls(mock_matcher_llm, mock_supabase):
    """
    Messy file runs with at most 5 LLM calls and produces expected business outcomes:
    8 read, 5 applied, 2 queued, 1 in-file duplicate, >=1 clawback, >=1 leak.
    """
    clear_column_mapping_cache()
    reset_provider_health()

    mock_matcher_llm.return_value = DisambiguationResult(
        chosen_client_id=C1_ID,
        confidence=95.0,
        reasoning="Typo match resolved with high confidence",
    )

    past_sip = {
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "txn_type": "SIP",
        "amount": 29100.0,
        "units": 300.0,
        "txn_date": "2026-11-08T00:00:00+00:00",
    }

    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[],
        past_purchases=[past_sip],
        existing_queue=[],
    )

    messy_csv = (
        "Client_Name,Folio_No,Security_ISIN,Fund_Description,AMC,Transaction_Description,Qty,Total_Value,Unit_Price,Date_Of_Txn,Brokerage_Paid\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,600.0000,48600.00,81.00,09/11/2026,194.40\n"
        "Arav Shrama,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,250.0000,24000.00,96.00,10/11/2026,120.00\n"
        "Priyah Pattel,,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,400.0000,32400.00,81.00,10/11/2026,129.60\n"
        "Ramesh Bhattacharya,999/UNKN/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,PURCHASE,100.0000,9700.00,97.00,11/11/2026,48.50\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,300.0000,29100.00,97.00,08/11/2026,145.50\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,REDEMPTION,100.0000,9700.00,97.00,12/11/2026,0.00\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,PURCHASE,500.0000,56750.00,113.50,12/11/2026,999.99\n"
    )

    summary = run_auditor(ADVISOR_ID, "rta_messy.csv", messy_csv.encode("utf-8"))

    assert summary["rows_read"] == 8
    assert summary["auto_applied"] == 5
    assert summary["queued"] == 2
    assert summary["duplicates_in_file"] == 1
    assert summary["duplicates_skipped"] == 1
    assert summary["ai_calls"] <= 5
    assert summary["commission_totals"]["clawback"] > 0
    assert summary["commission_totals"]["commission_leaks"] >= 1


def test_part3_circuit_breaker_gemini_503_and_recovery():
    """
    Circuit breaker:
    1. When Gemini returns 503, retries once, then marks Gemini unhealthy for 60s.
    2. Subsequent calls within 60s bypass Gemini and use Groq directly without trying Gemini.
    3. After 60s window, Gemini is tried again.
    """
    from app.config import settings

    reset_provider_health()
    clear_column_mapping_cache()

    calls = []

    def mock_gemini(prompt, schema):
        calls.append("gemini")
        raise Exception("503 UNAVAILABLE: backend overloaded")

    def mock_groq(prompt, schema):
        calls.append("groq")
        return '{"investor_name": "Aarav"}', 10, 10

    # Clear any model overrides from a local .env so the order is gemini -> groq
    with patch.object(settings, "LLM_PRIMARY_PROVIDER", "gemini"), patch.object(
        settings, "LLM_MODEL_PRIMARY", ""
    ), patch.object(settings, "LLM_MODEL_FALLBACK_1", ""), patch.object(
        settings, "LLM_MODEL_FALLBACK_2", ""
    ), patch(
        "app.llm._call_gemini", side_effect=mock_gemini
    ), patch(
        "app.llm._call_groq", side_effect=mock_groq
    ), patch(
        "time.sleep", return_value=None
    ):

        # Call 1: Gemini fails (attempt 1, backoff, attempt 2) -> marks unhealthy for 60s -> Groq succeeds
        res1 = generate_json("dummy prompt", ColumnMapping)
        assert res1.investor_name == "Aarav"
        assert calls == ["gemini", "gemini", "groq"]
        assert not is_provider_healthy("gemini")

        # Call 2: Within 60s window, Gemini is NOT called; straight to Groq
        calls.clear()
        res2 = generate_json("dummy prompt", ColumnMapping)
        assert res2.investor_name == "Aarav"
        assert calls == ["groq"]

        # Call 3: Advance time beyond 60s -> Gemini has recovered and is tried again
        with patch("time.time", return_value=time.time() + 65.0):
            calls.clear()

            def mock_gemini_ok(prompt, schema):
                calls.append("gemini")
                return '{"investor_name": "GeminiRecovered"}', 10, 10

            with patch("app.llm._call_gemini", side_effect=mock_gemini_ok):
                res3 = generate_json("dummy prompt", ColumnMapping)
                assert res3.investor_name == "GeminiRecovered"
                assert "gemini" in calls


def test_part3_both_providers_failing_completes_with_ai_unavailable(mock_supabase):
    """
    When all LLM providers fail, the Auditor run still completes,
    affected rows go to review_queue with reason 'AI unavailable',
    summary reports ai_unavailable_rows, and no exception reaches the caller.
    """
    reset_provider_health()
    clear_column_mapping_cache()
    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[], existing_queue=[]
    )

    # Unmapped layout that requires LLM
    custom_csv = (
        "X_NAME,X_FOLIO,X_ISIN,X_TYPE,X_AMT\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,SIP,25000\n"
    )

    with patch("app.llm._call_gemini", side_effect=Exception("503 UNAVAILABLE")), patch(
        "app.llm._call_groq", side_effect=Exception("503 Service Unavailable")
    ), patch("time.sleep", return_value=None):

        summary = run_auditor(ADVISOR_ID, "custom.csv", custom_csv.encode("utf-8"))

        assert summary["rows_read"] == 1
        assert summary["auto_applied"] == 0
        assert summary["queued"] == 1
        assert summary["ai_unavailable_rows"] == 1


def test_part3_disambiguation_cap_and_batching():
    """
    Disambiguation is capped at 10 LLM calls per file.
    Rows beyond cap go to review_queue with 'disambiguation limit reached'.
    Batches up to 5 rows per call.
    """
    candidate = ClientCandidate(
        client_id=C1_ID,
        full_name="Aarav Demo Sharma",
        pan_hash="hash1",
        known_folios=["101/DEMO/01"],
        known_isins=["INF965501011"],
        known_schemes=[],
        history_count=1,
    )

    # Generate 65 unique rows with typo names and matching folios (all fall in middle band)
    rows = [
        {
            "investor_name": f"Arav Shrama {i}",
            "folio_number": "101/DEMO/01",
            "isin": "INF965501011",
            "scheme_name": "HDFC Top 100",
            "amount": 10000.0 + i,
        }
        for i in range(65)
    ]

    llm_call_count = [0]

    def mock_gen_json(prompt, schema):
        llm_call_count[0] += 1
        if schema == BatchDisambiguationResult:
            # Parse batch prompt to see how many items
            items = []
            for i in range(5):
                items.append(
                    BatchDisambiguationItem(
                        item_index=i,
                        chosen_client_id=C1_ID,
                        confidence=95.0,
                        reasoning="Batch resolved",
                    )
                )
            return BatchDisambiguationResult(resolutions=items)
        return DisambiguationResult(
            chosen_client_id=C1_ID, confidence=95.0, reasoning="Resolved"
        )

    with patch(
        "agents.auditor.client_matcher.generate_json", side_effect=mock_gen_json
    ):
        scored, ai_unavail = match_clients_batch(
            rows, [candidate], max_workers=4, max_llm_calls=10, batch_size=5
        )

        # Capped at exactly 10 LLM calls
        assert llm_call_count[0] <= 10

        # Up to 50 rows resolved within cap, remaining 15 rows overflow
        overflow_count = sum(
            1 for r in scored if r.get("reason") == "disambiguation limit reached"
        )
        assert overflow_count == 15
        for r in scored[50:]:
            assert r["reason"] == "disambiguation limit reached"
            assert r["decision"] == "review_queue"


def test_part3_time_budget_hit_returns_partial(mock_supabase):
    """When time budget is exceeded, run completes with status 'partial' and time_budget_hit=True."""
    orig_table = _build_mock_table(existing_txns=[], existing_queue=[])
    agent_runs_inserted = []

    def mock_table(table_name):
        tbl = orig_table(table_name)
        if table_name == "agent_runs":

            def track_insert(payload):
                agent_runs_inserted.append(payload)
                return MagicMock(data=[])

            tbl.insert.side_effect = track_insert
        return tbl

    mock_supabase.table.side_effect = mock_table

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,280,26600,95,2026-11-02,133\n"
    )

    # Set time_budget to 0 seconds so budget is immediately hit
    summary = run_auditor(
        ADVISOR_ID, "clean.csv", clean_csv.encode("utf-8"), time_budget=0.0
    )

    assert summary["time_budget_hit"] is True
    # The run status inserted into agent_runs should have been 'partial'
    assert len(agent_runs_inserted) >= 1
    assert agent_runs_inserted[0].get("status") == "partial"


def test_part3_db_round_trips_stay_below_bound(mock_supabase):
    """Batched DB calls keep total round trips below 12 for both clean and messy files."""
    clear_column_mapping_cache()
    reset_provider_health()

    db_execute_count = [0]
    orig_mock_table = _build_mock_table(existing_txns=[], existing_queue=[])

    def counting_mock_table(table_name):
        tbl = orig_mock_table(table_name)
        orig_execute = tbl.execute if hasattr(tbl, "execute") else None

        def wrap(fn):
            def _wrapped(*a, **kw):
                db_execute_count[0] += 1
                return fn(*a, **kw)

            return _wrapped

        for op in ("select", "insert", "update", "upsert"):
            if hasattr(tbl, op):
                old_op = getattr(tbl, op)

                def make_op_wrapper(old):
                    def op_wrapper(*a, **kw):
                        res = old(*a, **kw)
                        if hasattr(res, "execute"):
                            res.execute = wrap(res.execute)
                        for chain in ("eq", "in_", "or_", "order", "limit"):
                            if hasattr(res, chain):
                                old_chain = getattr(res, chain)

                                def make_chain_wrapper(oc):
                                    def chain_wrapper(*ca, **ckw):
                                        cres = oc(*ca, **ckw)
                                        if hasattr(cres, "execute"):
                                            cres.execute = wrap(cres.execute)
                                        return cres

                                    return chain_wrapper

                                setattr(res, chain, make_chain_wrapper(old_chain))
                        return res

                    return op_wrapper

                setattr(tbl, op, make_op_wrapper(old_op))
        return tbl

    mock_supabase.table.side_effect = counting_mock_table

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,280,26600,95,2026-11-02,133\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip,SBI_MF,PURCHASE,550,44550,81,2026-11-03,178\n"
    )

    db_execute_count[0] = 0
    summary = run_auditor(ADVISOR_ID, "rta_clean.csv", clean_csv.encode("utf-8"))
    assert (
        db_execute_count[0] <= 12
    ), f"Expected <= 12 DB round trips, got {db_execute_count[0]}"


def test_benchmark_rta_clean_all_duplicates_with_timings(mock_supabase):
    """
    FIX 8 Benchmark: rta_clean.csv (6 rows, 0 AI calls, all duplicates).
    Verifies:
    - 'timings' object present with seconds and db_round_trips per graph node
    - commissions node skipped (0 db round trips, 0 commissions computed)
    - review_queue lookup skipped in persist when 0 queued rows
    - all 6 rows correctly identified as duplicates
    """
    clear_column_mapping_cache()
    reset_provider_health()
    reset_ai_calls_count()

    existing_all_6 = [
        {
            "txn_id": f"txn-{i}",
            "client_id": cid,
            "folio_number": folio,
            "isin": isin,
            "txn_type": ttype,
            "units": units,
            "amount": amt,
            "txn_date": dt,
        }
        for i, (cid, folio, isin, ttype, units, amt, dt) in enumerate(
            [
                (
                    C1_ID,
                    "101/DEMO/01",
                    "INF965501011",
                    "SIP",
                    280.0,
                    26600.0,
                    "2026-11-02",
                ),
                (
                    C2_ID,
                    "202/DEMO/01",
                    "INF200K01022",
                    "PURCHASE",
                    550.0,
                    44550.0,
                    "2026-11-03",
                ),
                (
                    C3_ID,
                    "303/DEMO/01",
                    "INF789K01077",
                    "PURCHASE",
                    320.0,
                    53440.0,
                    "2026-11-03",
                ),
                (
                    C4_ID,
                    "404/DEMO/01",
                    "INF209K01055",
                    "SIP",
                    460.0,
                    51980.0,
                    "2026-11-04",
                ),
                (
                    C5_ID,
                    "505/DEMO/01",
                    "INF846K01066",
                    "PURCHASE",
                    220.0,
                    19580.0,
                    "2026-11-05",
                ),
                (
                    C2_ID,
                    "202/DEMO/02",
                    "INF740K01044",
                    "PURCHASE",
                    400.0,
                    50200.0,
                    "2026-11-06",
                ),
            ]
        )
    ]

    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=existing_all_6,
        existing_queue=[],
    )

    clean_csv = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100 Fund - Direct Plan - Growth,HDFC_MF,SIP,280.0000,26600.00,95.00,2026-11-02,133.00\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip Fund - Direct Plan - Growth,SBI_MF,PURCHASE,550.0000,44550.00,81.00,2026-11-03,178.20\n"
        "Rohan Demo Iyer,303/DEMO/01,INF789K01077,UTI Nifty 50 Index Fund - Direct Plan - Growth,UTI_MF,PURCHASE,320.0000,53440.00,167.00,2026-11-03,187.04\n"
        "Neha Demo Gupta,404/DEMO/01,INF209K01055,Mirae Asset Large & Midcap Fund - Direct Plan - Growth,MIRAE_ASSET,SIP,460.0000,51980.00,113.00,2026-11-04,259.90\n"
        "Vikram Demo Verma,505/DEMO/01,INF846K01066,Axis Small Cap Fund - Direct Plan - Growth,AXIS_MF,PURCHASE,220.0000,19580.00,89.00,2026-11-05,107.69\n"
        "Priya Demo Patel,202/DEMO/02,INF740K01044,DSP Midcap Fund - Direct Plan - Growth,DSP_MF,PURCHASE,400.0000,50200.00,125.50,2026-11-06,301.20\n"
    )

    with patch("agents.auditor.column_mapper.generate_json") as mock_mapper, patch(
        "agents.auditor.client_matcher.generate_json"
    ) as mock_matcher:
        summary = run_auditor(ADVISOR_ID, "rta_clean.csv", clean_csv.encode("utf-8"))

        mock_mapper.assert_not_called()
        mock_matcher.assert_not_called()

    assert summary["rows_read"] == 6
    assert summary["auto_applied"] == 0
    assert summary["queued"] == 0
    assert summary["duplicates_existing"] == 6
    assert summary["duplicates_skipped"] == 6
    assert summary["ai_calls"] == 0

    # Verify timings structure
    assert "timings" in summary, "Run summary must contain 'timings' object"
    timings = summary["timings"]
    expected_nodes = [
        "parse_file",
        "map_columns",
        "normalize",
        "match_clients",
        "decide",
        "persist",
        "commissions",
        "report",
    ]
    for node in expected_nodes:
        assert node in timings, f"Node {node} missing from timings"
        assert "seconds" in timings[node] or "duration_seconds" in timings[node]
        assert "db_round_trips" in timings[node]

    # Verify commissions was skipped
    assert (
        timings["commissions"]["db_round_trips"] == 0
    ), "Commissions node must have 0 DB round trips on all-duplicate run"


# ============================================================================
# 13. IMPORT AUDIT, VALIDATION, IDEMPOTENCY & CACHE INVALIDATION TESTS
# ============================================================================


def test_duplicate_file_hash_refused_by_auditor(mock_supabase):
    """Uploading a file whose SHA-256 hash was already imported raises DuplicateFileError."""
    orig_table = _build_mock_table()

    def mock_table(table_name):
        tbl = orig_table(table_name)
        if table_name == "import_batches":
            tbl.select.return_value.eq.return_value.eq.return_value.neq.return_value.limit.return_value.execute.return_value = MagicMock(
                data=[{"id": "batch-existing-1", "file_name": "rta.csv", "status": "completed"}]
            )
        return tbl

    mock_supabase.table.side_effect = mock_table

    csv_bytes = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,100,10000,100,2026-11-02,50\n"
    ).encode("utf-8")

    with pytest.raises(DuplicateFileError):
        run_auditor(ADVISOR_ID, "rta.csv", csv_bytes)


@patch("app.routers.agents.run_auditor")
def test_duplicate_file_hash_returns_409_from_router(
    mock_run_auditor, client, mock_supabase
):
    """POST /v1/agents/auditor/run returns HTTP 409 when file hash was already imported."""
    mock_supabase.table(
        "api_keys"
    ).select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        {"id": "k1", "advisor_id": ADVISOR_ID, "is_active": True}
    ]
    mock_supabase.table(
        "api_keys"
    ).update.return_value.eq.return_value.execute.return_value.data = []

    mock_run_auditor.side_effect = DuplicateFileError(
        "File 'rta.csv' has already been imported", batch_id="b-1"
    )

    headers = {"X-API-Key": "test_key"}
    files = {"file": ("rta.csv", b"investor_name,amount\nAarav,25000\n", "text/csv")}

    res = client.post("/v1/agents/auditor/run", headers=headers, files=files)
    assert res.status_code == 409
    assert "already been imported" in res.json()["detail"].lower()


def test_same_transaction_across_files_is_idempotent(mock_supabase):
    """Same (folio, isin, date, units, amount, type) in a new file creates no duplicate."""
    clear_column_mapping_cache()
    existing_txn = {
        "txn_id": "txn-existing-1",
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "txn_type": "SIP",
        "units": 280.0,
        "amount": 26600.0,
        "nav": 95.0,
        "txn_date": "2026-11-02T00:00:00+00:00",
    }
    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[existing_txn], existing_queue=[]
    )

    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,280.0,26600.0,95.0,2026-11-02,133.0\n"
    )
    summary = run_auditor(ADVISOR_ID, "second_file.csv", csv_data.encode("utf-8"))

    assert summary["rows_read"] == 1
    assert summary["auto_applied"] == 0
    assert summary["duplicates_existing"] == 1
    assert summary["duplicates_skipped"] == 1


def test_validation_bad_rows_sent_to_review_queue_never_dropped(mock_supabase):
    """Bad date, non-numeric, negative units, and invalid ISIN go to review_queue with plain reasons."""
    clear_column_mapping_cache()
    orig_table = _build_mock_table(existing_txns=[], existing_queue=[])
    queued_inserted = []

    def mock_table(table_name):
        tbl = orig_table(table_name)
        if table_name == "review_queue":

            def track_insert(records):
                queued_inserted.extend(records)
                return MagicMock(data=[])

            tbl.insert.side_effect = track_insert
        return tbl

    mock_supabase.table.side_effect = mock_table

    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,100.0,10000.0,100.0,2026-11-02,50.0\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,100.0,10000.0,100.0,not-a-date,50.0\n"
        "Priya Demo Patel,202/DEMO/01,INF200K01022,SBI Bluechip,SBI_MF,PURCHASE,abc,10000.0,100.0,2026-11-03,40.0\n"
        "Rohan Demo Iyer,303/DEMO/01,INF789K01077,UTI Nifty 50,UTI_MF,PURCHASE,-50.0,5000.0,100.0,2026-11-03,20.0\n"
        "Neha Demo Gupta,404/DEMO/01,BADISIN,Mirae Asset,MIRAE_ASSET,SIP,200.0,20000.0,100.0,2026-11-04,80.0\n"
    )
    summary = run_auditor(ADVISOR_ID, "validation.csv", csv_data.encode("utf-8"))

    assert summary["rows_read"] == 5
    assert summary["auto_applied"] == 1
    assert summary["queued"] == 4
    assert len(queued_inserted) == 4
    reasons = [item["reason"].lower() for item in queued_inserted]
    assert any("date" in r for r in reasons)
    assert any("numeric" in r for r in reasons)
    assert any("negative" in r for r in reasons)
    assert any("isin" in r for r in reasons)


def test_recompute_holdings_and_batch_id_linked_on_import(mock_supabase):
    """Imports link transactions to batch_id, update import_batches, and recompute holdings."""
    clear_column_mapping_cache()
    prior_txn = {
        "txn_id": "txn-prior-1",
        "client_id": C1_ID,
        "folio_number": "101/DEMO/01",
        "isin": "INF965501011",
        "txn_type": "SIP",
        "units": 200.0,
        "amount": 19000.0,
        "nav": 95.0,
        "txn_date": "2026-10-02T00:00:00+00:00",
    }
    orig_table = _build_mock_table(existing_txns=[prior_txn], existing_queue=[])
    inserted_txns = []
    upserted_holdings = []
    batch_updates = []

    def mock_table(table_name):
        tbl = orig_table(table_name)
        if table_name == "transactions":

            def track_txn_insert(records):
                inserted_txns.extend(records)
                return MagicMock(data=[{"txn_id": str(uuid.uuid4())} for _ in records])

            tbl.insert.side_effect = track_txn_insert
        elif table_name == "mutual_fund_holdings":

            def track_upsert(records):
                upserted_holdings.extend(records)
                return MagicMock(data=records)

            tbl.upsert.side_effect = track_upsert
        elif table_name == "import_batches":
            tbl.select.return_value.eq.return_value.eq.return_value.neq.return_value.limit.return_value.execute.return_value = MagicMock(
                data=[]
            )

            def track_update(payload):
                batch_updates.append(payload)
                upd = MagicMock()
                upd.eq.return_value.execute.return_value = MagicMock(data=[payload])
                return upd

            tbl.update.side_effect = track_update
        return tbl

    mock_supabase.table.side_effect = mock_table

    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,300.0,28500.0,95.0,2026-11-02,142.5\n"
    )
    summary = run_auditor(ADVISOR_ID, "batch_test.csv", csv_data.encode("utf-8"))

    assert summary["auto_applied"] == 1
    assert summary["batch_id"] is not None
    assert len(inserted_txns) == 1
    assert inserted_txns[0]["batch_id"] == summary["batch_id"]
    assert len(upserted_holdings) == 1
    assert upserted_holdings[0]["total_units"] == 500.0
    assert len(batch_updates) == 1
    assert batch_updates[0]["status"] == "completed"
    assert batch_updates[0]["rows_total"] == 1
    assert batch_updates[0]["rows_ok"] == 1
    assert batch_updates[0]["rows_review"] == 0
    assert batch_updates[0]["rows_duplicate"] == 0


def test_dashboard_cache_cleared_after_import(mock_supabase):
    """Dashboard cache for the advisor is invalidated after an import completes."""
    from app import cache

    clear_column_mapping_cache()
    mock_supabase.table.side_effect = _build_mock_table(
        existing_txns=[], existing_queue=[]
    )

    cache.set("dashboard", ADVISOR_ID, {"total_aum": 99999.0}, 60)
    assert cache.get("dashboard", ADVISOR_ID) is not None

    csv_data = (
        "investor_name,folio_number,isin,scheme_name,amc_code,txn_type,units,amount,nav,txn_date,brokerage_amount\n"
        "Aarav Demo Sharma,101/DEMO/01,INF965501011,HDFC Top 100,HDFC_MF,SIP,100.0,10000.0,100.0,2026-11-02,50.0\n"
    )
    run_auditor(ADVISOR_ID, "cache_clear.csv", csv_data.encode("utf-8"))

    assert cache.get("dashboard", ADVISOR_ID) is None
