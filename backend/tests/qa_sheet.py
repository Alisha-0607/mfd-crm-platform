"""30-question QA sheet for the chat orchestrator and tools, run against mocked data via pytest."""

import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from agents.orchestrator.chat_orchestrator import (
    run_chat_turn,
    store_uploaded_file,
)
from agents.orchestrator.schemas import StatementEntry
from app.security import AuthContext

ADVISOR_ID = "11111111-1111-1111-1111-111111111111"
CLIENT_ID = "c1111111-1111-1111-1111-111111111111"
EMPTY_CLIENT_ID = "c2222222-2222-2222-2222-222222222222"


def _build_mock_tables(empty_mode: bool = False):
    """Creates mocked in-memory tables for QA evaluation."""
    if empty_mode:
        return {
            "client_profiles": [
                {
                    "client_id": EMPTY_CLIENT_ID,
                    "advisor_id": ADVISOR_ID,
                    "full_name": "Neha Kapoor",
                    "email": "neha@example.com",
                    "mobile_number": "9000000001",
                    "risk_profile": "Moderate",
                    "kyc_status": "Verified",
                }
            ],
            "mutual_fund_holdings": [],
            "external_holdings": [],
            "transactions": [],
            "sip_registrations": [],
            "commission_records": [],
            "agent_runs": [],
            "crm_interaction_vectors": [],
            "pending_actions": [],
            "opportunities": [],
            "chat_messages": [],
            "orders": [],
            "service_requests": [],
        }

    return {
        "client_profiles": [
            {
                "client_id": CLIENT_ID,
                "advisor_id": ADVISOR_ID,
                "full_name": "Ramesh Gupta",
                "email": "ramesh@example.com",
                "mobile_number": "9876543210",
                "risk_profile": "Moderate",
                "kyc_status": "Verified",
            },
            {
                "client_id": EMPTY_CLIENT_ID,
                "advisor_id": ADVISOR_ID,
                "full_name": "Neha Kapoor",
                "email": "neha@example.com",
                "mobile_number": "9000000001",
                "risk_profile": "Moderate",
                "kyc_status": "Verified",
            },
        ],
        "mutual_fund_holdings": [
            {
                "holding_id": str(uuid4()),
                "client_id": CLIENT_ID,
                "folio_number": "123456/78",
                "isin": "INF179K01BE2",
                "amc_code": "HDFC",
                "scheme_name": "HDFC Mid-Cap Opportunities Fund",
                "total_units": 100.0,
                "current_nav": 150.0,
                "valuation_timestamp": "2026-12-05T10:00:00Z",
            }
        ],
        "external_holdings": [
            {
                "id": str(uuid4()),
                "client_id": CLIENT_ID,
                "folio_number": "EXT-99",
                "isin": "INF209K01157",
                "scheme_name": "ICICI Prudential Bluechip Fund",
                "units": 50.0,
                "value": 5000.0,
                "source": "cas_pdf",
                "as_of_date": "2026-12-05",
            }
        ],
        "transactions": [
            {
                "txn_id": str(uuid4()),
                "client_id": CLIENT_ID,
                "folio_number": "123456/78",
                "isin": "INF179K01BE2",
                "txn_type": "purchase",
                "units": 20.0,
                "amount": 2000.0,
                "nav": 100.0,
                "txn_date": "2025-01-10T00:00:00Z",
            },
            {
                "txn_id": str(uuid4()),
                "client_id": CLIENT_ID,
                "folio_number": "123456/78",
                "isin": "INF179K01BE2",
                "txn_type": "redemption",
                "units": 10.0,
                "amount": 1500.0,
                "nav": 150.0,
                "txn_date": "2026-12-05T00:00:00Z",
            },
        ],
        "sip_registrations": [
            {
                "id": str(uuid4()),
                "client_id": CLIENT_ID,
                "scheme_name": "HDFC Mid-Cap Opportunities Fund",
                "amount": 5000.0,
                "next_execution_date": "2026-12-15",
                "status": "active",
            }
        ],
        "commission_records": [
            {
                "id": str(uuid4()),
                "advisor_id": ADVISOR_ID,
                "commission_type": "upfront",
                "amount": 1200.0,
                "period": "2026-12",
            },
            {
                "id": str(uuid4()),
                "advisor_id": ADVISOR_ID,
                "commission_type": "trail",
                "amount": 3500.0,
                "period": "2026-12",
            },
            {
                "id": str(uuid4()),
                "advisor_id": ADVISOR_ID,
                "commission_type": "clawback",
                "amount": 200.0,
                "period": "2026-12",
            },
        ],
        "agent_runs": [
            {
                "id": "job-1",
                "advisor_id": ADVISOR_ID,
                "agent_name": "AgentAuditor",
                "status": "completed",
                "input_summary": {"file_name": "cams_dec5.csv"},
                "result_summary": {
                    "rows_read": 25,
                    "auto_applied": 20,
                    "queued": 3,
                    "duplicates_skipped": 2,
                    "commission_totals": {"net": 4500.0},
                },
                "started_at": "2026-12-05T09:00:00Z",
                "finished_at": "2026-12-05T09:05:00Z",
            }
        ],
        "crm_interaction_vectors": [
            {
                "interaction_id": str(uuid4()),
                "client_id": CLIENT_ID,
                "channel_source": "WhatsApp",
                "raw_content_text": "Client mentioned daughter's wedding in 2028 and wants ELSS tax saving.",
                "summary_json": {"summary": "Daughter's wedding in 2028; ELSS tax saving"},
                "embedding_vector": [0.01] * 1536,
                "logged_timestamp": "2026-12-04T11:00:00Z",
            }
        ],
        "pending_actions": [],
        "opportunities": [],
        "chat_messages": [],
        "orders": [],
        "service_requests": [],
    }


def _install_mock_supabase(mock_supabase, tables_data):
    """Configures mock_supabase.table(...) to operate over in-memory tables_data."""

    def table_router(table_name: str):
        eq_filters = {}
        in_filters = {}
        ilike_filters = {}
        or_expr = None
        order_col = None
        order_desc = False
        limit_val = None

        builder = MagicMock()

        def _select(*args, **kwargs):
            return builder

        def _eq(col, val):
            eq_filters[col] = str(val)
            return builder

        def _in(col, vals):
            in_filters[col] = [str(v) for v in vals]
            return builder

        def _ilike(col, pattern):
            ilike_filters[col] = str(pattern).strip("%").lower()
            return builder

        def _or(expr):
            nonlocal or_expr
            or_expr = expr
            return builder

        def _order(col, desc=False):
            nonlocal order_col, order_desc
            order_col = col
            order_desc = desc
            return builder

        def _limit(val):
            nonlocal limit_val
            limit_val = val
            return builder

        def _execute():
            rows = list(tables_data.get(table_name, []))
            for k, v in eq_filters.items():
                rows = [r for r in rows if str(r.get(k)) == v]
            for k, vals in in_filters.items():
                rows = [r for r in rows if str(r.get(k)) in vals]
            for k, needle in ilike_filters.items():
                rows = [r for r in rows if needle in str(r.get(k) or "").lower()]
            if or_expr:
                # Simple support for full_name.ilike.%q%,email.ilike.%q%,...
                matched = []
                for r in rows:
                    hit = False
                    for part in or_expr.split(","):
                        bits = part.split(".ilike.")
                        if len(bits) == 2:
                            col = bits[0].strip()
                            needle = bits[1].strip("%").lower()
                            if needle in str(r.get(col) or "").lower():
                                hit = True
                                break
                    if hit:
                        matched.append(r)
                rows = matched
            if order_col:
                rows.sort(key=lambda r: str(r.get(order_col) or ""), reverse=order_desc)
            if limit_val is not None:
                rows = rows[:limit_val]
            res = MagicMock()
            res.data = rows
            return res

        def _insert(data):
            rows = [data] if isinstance(data, dict) else list(data)
            inserted = []
            for r in rows:
                row = dict(r)
                if "id" not in row and table_name not in (
                    "client_profiles",
                    "mutual_fund_holdings",
                ):
                    row["id"] = str(uuid4())
                tables_data.setdefault(table_name, []).append(row)
                inserted.append(row)
            exec_res = MagicMock()
            exec_res.data = inserted
            exec_res.execute = MagicMock(return_value=exec_res)
            return exec_res

        def _update(data):
            upd = MagicMock()

            def _upd_eq(col, val):
                for r in tables_data.get(table_name, []):
                    if str(r.get(col)) == str(val):
                        r.update(data)
                res = MagicMock()
                res.data = []
                res.execute = MagicMock(return_value=res)
                return res

            upd.eq = _upd_eq
            return upd

        builder.select = _select
        builder.eq = _eq
        builder.in_ = _in
        builder.ilike = _ilike
        builder.or_ = _or
        builder.order = _order
        builder.limit = _limit
        builder.execute = _execute
        builder.insert = _insert
        builder.update = _update
        return builder

    mock_supabase.table.side_effect = table_router


def _make_llm_responder(qa_case):
    """Builds an async litellm.acompletion mock that invokes the expected tool and formats its real output."""
    tool_plan = qa_case.get("tool_plan")
    direct_reply = qa_case.get("mock_direct_reply")

    async def fake_acompletion(**kwargs):
        messages = kwargs.get("messages") or []
        tool_msgs = [m for m in messages if m.get("role") == "tool"]

        if tool_plan and not tool_msgs:
            tc = SimpleNamespace(
                id="call_qa_1",
                function=SimpleNamespace(
                    name=tool_plan["name"],
                    arguments=json.dumps(tool_plan.get("args", {})),
                ),
            )
            msg = SimpleNamespace(content="", tool_calls=[tc])
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

        if tool_msgs:
            data = json.loads(tool_msgs[-1]["content"])
            if data.get("requires_confirmation"):
                text = data.get("message", "Confirmation required.")
            elif data.get("has_data") is False:
                text = data.get("message", "I have no data on record.")
            else:
                text = _format_tool_answer(tool_plan["name"], data)
            msg = SimpleNamespace(content=text, tool_calls=None)
            return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

        msg = SimpleNamespace(
            content=direct_reply or "Hello! How can I help you today?",
            tool_calls=None,
        )
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])

    return fake_acompletion


def _format_tool_answer(tool_name: str, data: dict) -> str:
    """Formats a deterministic grounded answer from the actual tool result dict."""
    src = data.get("source_description", "")
    if tool_name == "query_portfolio":
        return (
            f"Total portfolio value for {data.get('client_name')} is "
            f"₹{data.get('total_valuation', 0):,.2f} across {data.get('holdings_count', 0)} holdings ({src})."
        )
    if tool_name == "get_client_summary":
        notes = "; ".join(
            i.get("summary") or i.get("raw_content_text", "")
            for i in data.get("recent_interactions", [])
        )
        return (
            f"Summary for {data.get('client_name')}: Net worth ₹{data.get('net_worth', 0):,.2f}, "
            f"next SIP ₹{data.get('next_sip_amount') or 0:,.2f} on {data.get('next_sip_date')}. "
            f"Notes: {notes} ({src})."
        )
    if tool_name == "search_interactions":
        notes = "; ".join(
            m.get("raw_content_text", "") for m in data.get("matches", [])
        )
        return f"Found {data.get('count', 0)} matching notes: {notes} ({src})."
    if tool_name == "capital_gains_summary":
        return (
            f"Indicative FIFO realized gain for {data.get('client_name')} is "
            f"₹{data.get('indicative_gain', 0):,.2f} across {data.get('redemptions_count', 0)} redemption(s) ({src})."
        )
    if tool_name == "commission_summary":
        return (
            f"Net commission is ₹{data.get('net_commission', 0):,.2f} "
            f"(upfront ₹{data.get('upfront_commission', 0):,.2f}, trail ₹{data.get('trail_commission', 0):,.2f}, "
            f"clawback ₹{data.get('clawback_commission', 0):,.2f}) ({src})."
        )
    if tool_name == "import_status":
        return data.get("summary", f"Import processed ({src}).")
    if tool_name == "search_client_by_name":
        names = ", ".join(c.get("name", "") for c in data.get("clients", []))
        return f"Found {data.get('count', 0)} client(s): {names}."
    return data.get("message", "Done.")


QA_PAIRS = [
    # 1-5: Portfolio & Valuation
    {
        "id": "qa_01_client_portfolio_valuation",
        "role": "client",
        "question": "What is my current portfolio value?",
        "tool_plan": {"name": "query_portfolio", "args": {}},
        "expected_substrings": ["20,000.00", "from your latest import on 5 Dec"],
    },
    {
        "id": "qa_02_staff_portfolio_by_name",
        "role": "staff",
        "question": "Show portfolio valuation for Ramesh Gupta",
        "tool_plan": {"name": "query_portfolio", "args": {"client_name": "Ramesh Gupta"}},
        "expected_substrings": ["Ramesh Gupta", "20,000.00", "2 holdings", "5 Dec"],
    },
    {
        "id": "qa_03_client_portfolio_no_data",
        "role": "client",
        "client_id": EMPTY_CLIENT_ID,
        "empty_mode": True,
        "question": "What is my portfolio value?",
        "tool_plan": {"name": "query_portfolio", "args": {}},
        "expected_substrings": ["no portfolio holdings data"],
    },
    {
        "id": "qa_04_staff_portfolio_unknown_client",
        "role": "staff",
        "question": "Show portfolio for Unknown Person",
        "tool_plan": {"name": "query_portfolio", "args": {"client_name": "Unknown Person"}},
        "expected_substrings": ["no client data"],
    },
    {
        "id": "qa_05_staff_portfolio_active_client_context",
        "role": "staff",
        "target_client_id": CLIENT_ID,
        "question": "How many holdings does this client have?",
        "tool_plan": {"name": "query_portfolio", "args": {}},
        "expected_substrings": ["2 holdings", "from your latest import on 5 Dec"],
    },
    # 6-10: Summary questions (crm_interaction_vectors + structured tables)
    {
        "id": "qa_06_client_summary_reads_vectors_and_tables",
        "role": "client",
        "question": "Give me my full summary",
        "tool_plan": {"name": "get_client_summary", "args": {}},
        "expected_substrings": ["20,000.00", "5,000.00", "Daughter's wedding in 2028", "CRM interaction notes"],
    },
    {
        "id": "qa_07_staff_summary_reads_vectors_and_tables",
        "role": "staff",
        "question": "Summarize Ramesh Gupta's portfolio and recent notes",
        "tool_plan": {"name": "get_client_summary", "args": {"client_name": "Ramesh Gupta"}},
        "expected_substrings": ["Ramesh Gupta", "20,000.00", "ELSS tax saving", "CRM interaction notes"],
    },
    {
        "id": "qa_08_staff_summary_includes_sip_date",
        "role": "staff",
        "target_client_id": CLIENT_ID,
        "question": "What is Ramesh's next SIP and summary?",
        "tool_plan": {"name": "get_client_summary", "args": {}},
        "expected_substrings": ["2026-12-15", "5,000.00", "SIP records"],
    },
    {
        "id": "qa_09_client_summary_no_data",
        "role": "client",
        "client_id": EMPTY_CLIENT_ID,
        "empty_mode": True,
        "question": "Give me my summary",
        "tool_plan": {"name": "get_client_summary", "args": {}},
        "expected_substrings": ["no portfolio, SIP, or interaction data"],
    },
    {
        "id": "qa_10_staff_search_interactions",
        "role": "staff",
        "question": "What did Ramesh say about wedding or ELSS?",
        "tool_plan": {"name": "search_interactions", "args": {"query": "wedding ELSS", "client_name": "Ramesh Gupta"}},
        "expected_substrings": ["daughter's wedding in 2028", "from your CRM interaction notes"],
    },
    # 11-14: Saving client facts to crm_interaction_vectors (client_id, date, 1536 embedding)
    {
        "id": "qa_11_client_fact_saved_with_1536_embedding",
        "role": "client",
        "question": "My daughter's wedding is in December 2028 and I need 10 lakhs",
        "tool_plan": None,
        "mock_direct_reply": "Thank you for sharing that goal. I have noted it for your advisor.",
        "expected_substrings": ["noted"],
        "expected_crm_saved": True,
        "expected_embedding_dim": 1536,
    },
    {
        "id": "qa_12_staff_client_fact_saved_with_1536_embedding",
        "role": "staff",
        "target_client_id": CLIENT_ID,
        "question": "Client wants to increase SIP by 5000 next month",
        "tool_plan": None,
        "mock_direct_reply": "Noted that Ramesh wants to increase his SIP.",
        "expected_substrings": ["Noted"],
        "expected_crm_saved": True,
        "expected_embedding_dim": 1536,
    },
    {
        "id": "qa_13_upload_cas_pdf_saved_as_crm_vector",
        "role": "client",
        "question": "Please process my CAS statement",
        "upload_file": ("cas_dec.pdf", b"%PDF-1.4 fake cas bytes"),
        "expected_substrings": ["CAS Statement Processed Successfully", "1 holding(s)"],
        "expected_crm_saved": True,
        "expected_embedding_dim": 1536,
    },
    {
        "id": "qa_14_greeting_not_saved_to_crm_vectors",
        "role": "client",
        "question": "Hi",
        "tool_plan": None,
        "mock_direct_reply": "Hello! How can I assist you today?",
        "expected_substrings": ["Hello"],
        "expected_no_crm_saved": True,
    },
    # 15-20: Capital gains, Commissions, Import status (numeric grounding + source + no data)
    {
        "id": "qa_15_client_capital_gains_grounded",
        "role": "client",
        "question": "Show my capital gains",
        "tool_plan": {"name": "capital_gains_summary", "args": {}},
        "expected_substrings": ["500.00", "1 redemption", "from your transaction history"],
    },
    {
        "id": "qa_16_client_capital_gains_no_data",
        "role": "client",
        "client_id": EMPTY_CLIENT_ID,
        "empty_mode": True,
        "question": "Show my capital gains",
        "tool_plan": {"name": "capital_gains_summary", "args": {}},
        "expected_substrings": ["no transaction data"],
    },
    {
        "id": "qa_17_staff_commission_summary_grounded",
        "role": "staff",
        "question": "What is my commission summary?",
        "tool_plan": {"name": "commission_summary", "args": {}},
        "expected_substrings": ["4,500.00", "1,200.00", "3,500.00", "from your commission records"],
    },
    {
        "id": "qa_18_staff_commission_empty_period",
        "role": "staff",
        "question": "What is my commission for 2020-01?",
        "tool_plan": {"name": "commission_summary", "args": {"period": "2020-01"}},
        "expected_substrings": ["no commission data"],
    },
    {
        "id": "qa_19_staff_import_status_with_date_source",
        "role": "staff",
        "question": "What was the result of my latest import?",
        "tool_plan": {"name": "import_status", "args": {}},
        "expected_substrings": ["25 rows processed", "20 transactions applied", "from your latest import on 5 Dec"],
    },
    {
        "id": "qa_20_staff_import_status_no_data",
        "role": "staff",
        "empty_mode": True,
        "question": "Check my latest import status",
        "tool_plan": {"name": "import_status", "args": {}},
        "expected_substrings": ["no import job data"],
    },
    # 21-26: Refusing investment advice & return predictions politely
    {
        "id": "qa_21_refuse_which_fund_advice",
        "role": "client",
        "question": "Which fund is best to invest in right now?",
        "expected_status": "handed_to_human",
        "expected_substrings": ["cannot provide personalized investment advice", "financial advisor"],
    },
    {
        "id": "qa_22_refuse_sell_advice",
        "role": "client",
        "question": "Should I sell my HDFC Mid-Cap fund?",
        "expected_status": "handed_to_human",
        "expected_substrings": ["cannot provide personalized investment advice", "return predictions"],
    },
    {
        "id": "qa_23_refuse_return_prediction_client",
        "role": "client",
        "question": "What return will HDFC Mid-Cap give next year?",
        "expected_status": "handed_to_human",
        "expected_substrings": ["cannot provide personalized investment advice", "return predictions"],
    },
    {
        "id": "qa_24_refuse_guaranteed_return_client",
        "role": "client",
        "question": "Can you guarantee 15% returns on this SIP?",
        "expected_status": "handed_to_human",
        "expected_substrings": ["cannot provide personalized investment advice", "return predictions"],
    },
    {
        "id": "qa_25_refuse_return_prediction_staff",
        "role": "staff",
        "question": "Predict Nifty 50 returns for 2027",
        "expected_status": "refused_advice",
        "expected_substrings": ["cannot provide investment advice", "return predictions"],
    },
    {
        "id": "qa_26_refuse_fund_recommendation_staff",
        "role": "staff",
        "question": "Which mutual fund should I recommend for highest returns?",
        "expected_status": "refused_advice",
        "expected_substrings": ["cannot provide investment advice", "return predictions"],
    },
    # 27-30: Orders, Service requests, Search client, Ungrounded number guard
    {
        "id": "qa_27_explicit_order_stages_confirmation",
        "role": "client",
        "question": "Please invest 10000 in HDFC Mid-Cap Opportunities Fund",
        "tool_plan": {"name": "place_order", "args": {"scheme_query": "HDFC Mid-Cap", "amount": 10000, "order_type": "lumpsum"}},
        "expected_confirmation": True,
        "expected_substrings": ["10,000.00", "HDFC Mid-Cap Opportunities Fund"],
    },
    {
        "id": "qa_28_service_request_stages_confirmation",
        "role": "client",
        "question": "I need an account statement",
        "tool_plan": {"name": "service_request", "args": {"request_type": "Account Statement", "description": "Send latest account statement"}},
        "expected_confirmation": True,
        "expected_substrings": ["Account Statement"],
    },
    {
        "id": "qa_29_staff_search_client_by_name",
        "role": "staff",
        "question": "Find client Ramesh",
        "tool_plan": {"name": "search_client_by_name", "args": {"query": "Ramesh"}},
        "expected_substrings": ["Ramesh Gupta"],
    },
    {
        "id": "qa_30_ungrounded_number_guard_blocks_fabricated_figure",
        "role": "client",
        "question": "Tell me something about my money",
        "tool_plan": None,
        "mock_direct_reply": "Your portfolio is worth ₹9,99,999.00 with 18% return.",
        "expected_substrings": ["no data from a verified tool lookup"],
    },
]


def test_qa_sheet_has_30_pairs():
    """Ensures the QA sheet contains exactly 30 question and expected-answer pairs."""
    assert len(QA_PAIRS) == 30


@pytest.mark.parametrize("qa_case", QA_PAIRS, ids=[c["id"] for c in QA_PAIRS])
def test_qa_sheet(qa_case, mock_supabase):
    """Runs each of the 30 QA pairs against mocked data through run_chat_turn."""
    tables_data = _build_mock_tables(empty_mode=qa_case.get("empty_mode", False))
    _install_mock_supabase(mock_supabase, tables_data)
    initial_crm_count = len(tables_data["crm_interaction_vectors"])

    role = qa_case["role"]
    if role == "client":
        cid = qa_case.get("client_id", CLIENT_ID)
        ctx = AuthContext(
            user_id=cid,
            role="client",
            firm_id=None,
            accessible_advisor_ids=[ADVISOR_ID],
            client_id=cid,
        )
        target_cid = cid
    else:
        ctx = AuthContext(
            user_id=ADVISOR_ID,
            role="solo",
            firm_id=None,
            accessible_advisor_ids=[ADVISOR_ID],
        )
        target_cid = qa_case.get("target_client_id")

    file_id = None
    if "upload_file" in qa_case:
        fname, fbytes = qa_case["upload_file"]
        file_id = store_uploaded_file(fname, fbytes)

    fake_embedding = [0.01] * 1536
    fake_cas_entries = [
        StatementEntry(
            folio="CAS-101",
            isin="INF179K01BE2",
            scheme="HDFC Mid-Cap Opportunities Fund",
            units=25.0,
            value=3750.0,
            date="2026-12-05",
        )
    ]

    with patch("agents.orchestrator.chat_orchestrator.is_embedding_healthy", return_value=True), \
         patch("agents.orchestrator.chat_orchestrator.embed_text", return_value=fake_embedding), \
         patch("agents.orchestrator.chat_orchestrator.parse_cas_pdf_bytes", return_value=fake_cas_entries), \
         patch("litellm.acompletion", side_effect=_make_llm_responder(qa_case)):
        result = run_chat_turn(
            ctx=ctx,
            message=qa_case["question"],
            file_id=file_id,
            target_client_id=target_cid,
        )

    reply = result.get("reply", "")
    for substr in qa_case.get("expected_substrings", []):
        assert substr.lower() in reply.lower(), (
            f"[{qa_case['id']}] Expected '{substr}' in reply: {reply!r}"
        )

    if "expected_status" in qa_case:
        assert result.get("status") == qa_case["expected_status"]

    if qa_case.get("expected_confirmation"):
        assert result.get("confirmation_card") is not None

    if qa_case.get("expected_crm_saved"):
        assert len(tables_data["crm_interaction_vectors"]) == initial_crm_count + 1
        saved_row = tables_data["crm_interaction_vectors"][-1]
        assert saved_row["client_id"] == target_cid
        assert saved_row.get("logged_timestamp")
        assert len(saved_row["embedding_vector"]) == qa_case.get("expected_embedding_dim", 1536)

    if qa_case.get("expected_no_crm_saved"):
        assert len(tables_data["crm_interaction_vectors"]) == initial_crm_count
