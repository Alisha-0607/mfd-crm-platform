"""Chat Orchestrator: Tools, intent handling, confirmation cards, order confirm/cancel, portfolio & statement replies, advisor handoff, and CRM/chat persistence."""

import base64
from datetime import datetime, timedelta, timezone
import difflib
import logging
import re
import threading
from typing import Any, Callable, Dict, List, Optional, Tuple
from uuid import uuid4

from agents.auditor.graph import run_auditor
from agents.orchestrator.capital_gains import (
    compute_fifo_realized_gains,
    flag_capital_gains_request_for_advisor,
    format_capital_gains_response_text,
)
from agents.orchestrator.execution_adapter import default_execution_adapter
from agents.orchestrator.file_detector import FileType, detect_file_type
from agents.orchestrator.portfolio import (
    fetch_client_portfolio_data,
    format_portfolio_summary_text,
    generate_portfolio_chart_png,
)
from agents.orchestrator.statement_parser import (
    PasswordProtectedPDFError,
    parse_cas_pdf_bytes,
    parse_statement_image_gemini,
    store_external_holdings,
)
from app.config import settings
from app.db import supabase
from app.jobs import create_job, format_job_summary, update_job
from app.llm import embed_text, is_embedding_healthy, run_llm_tool_loop
from app.security import AuthContext

logger = logging.getLogger(__name__)

# In-memory store for uploaded file bytes before background job starts: file_id -> (file_name, file_bytes)
_UPLOADED_FILES: Dict[str, Tuple[str, bytes]] = {}


def store_uploaded_file(file_name: str, file_bytes: bytes) -> str:
    """Stores uploaded file bytes in memory and returns a unique file_id."""
    file_id = str(uuid4())
    _UPLOADED_FILES[file_id] = (file_name, file_bytes)
    return file_id


def get_uploaded_file(file_id: str) -> Optional[Tuple[str, bytes]]:
    """Retrieves file_name and file_bytes for a given file_id."""
    return _UPLOADED_FILES.get(file_id)


# ============================================================================
# Intent Guards (Greetings -> Model, Investment Advice -> Advisor Handoff)
# ============================================================================

_ADVICE_PATTERNS: List[re.Pattern] = [
    re.compile(r"\bshould i\b", re.IGNORECASE),
    re.compile(r"\bshall i\b", re.IGNORECASE),
    re.compile(r"\bshould we\b", re.IGNORECASE),
    re.compile(r"\bsell\b", re.IGNORECASE),
    re.compile(r"\bredeem all\b", re.IGNORECASE),
    re.compile(r"\bexit\b", re.IGNORECASE),
    re.compile(r"\bswitch\b", re.IGNORECASE),
    re.compile(r"\bhold or\b", re.IGNORECASE),
    re.compile(r"\bwhich fund\b", re.IGNORECASE),
    re.compile(r"\bbest fund\b", re.IGNORECASE),
    re.compile(r"\bbetter fund\b", re.IGNORECASE),
    re.compile(r"\brecommend\b", re.IGNORECASE),
    re.compile(r"\bsuggest\b", re.IGNORECASE),
    re.compile(r"\bwill it go up\b", re.IGNORECASE),
    re.compile(r"\bwill it fall\b", re.IGNORECASE),
    re.compile(r"\bexpected return\b", re.IGNORECASE),
    re.compile(r"\bguaranteed\b", re.IGNORECASE),
    re.compile(r"\bguarantee\b", re.IGNORECASE),
    re.compile(r"\bsafe to\b", re.IGNORECASE),
    re.compile(r"\bworth it\b", re.IGNORECASE),
    re.compile(r"\bis it good\b", re.IGNORECASE),
    re.compile(r"\bpredict(?:ion|s)?\b", re.IGNORECASE),
    re.compile(r"\bforecast\b", re.IGNORECASE),
    re.compile(r"\bfuture return", re.IGNORECASE),
    re.compile(r"\bhow much return", re.IGNORECASE),
    re.compile(r"\bwhat return", re.IGNORECASE),
    re.compile(r"\breturns?\s+(?:next|in\s+\d+|will)\b", re.IGNORECASE),
    re.compile(
        r"\bwill\s+(?:it|this|the\s+market|nifty|sensex|fund)\s+(?:go\s+up|fall|rise|drop|beat|outperform)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bdouble\s+my\s+money\b", re.IGNORECASE),
    re.compile(r"\btarget\s+nav\b", re.IGNORECASE),
    re.compile(r"\badvise\s+me\b", re.IGNORECASE),
    re.compile(r"\binvestment\s+advice\b", re.IGNORECASE),
    re.compile(r"\bwhere\s+(?:should|can)\s+i\s+invest\b", re.IGNORECASE),
    re.compile(r"\bgood\s+time\s+to\s+invest\b", re.IGNORECASE),
    re.compile(r"\bmarket\s+outlook\b", re.IGNORECASE),
]

_EXPLICIT_PURCHASE_RE = re.compile(
    r"^\s*(?:please\s+)?(?:invest|buy|purchase|start\s+sip|sip|lumpsum)\b.*\b\d+\b",
    re.IGNORECASE,
)
_INFORMATIONAL_RE = re.compile(
    r"^\s*(?:portfolio|capital gains?|show my|send my)\b",
    re.IGNORECASE,
)

_GREETING_TOKENS = {
    "hi",
    "hello",
    "hey",
    "help",
    "menu",
    "namaste",
    "namaskar",
    "hola",
    "greetings",
}

_GREETING_PHRASES = [
    re.compile(
        r"^\s*(?:hi|hello|hey|help|menu|namaste|namaskar)(?:\s+there|\s+all|\s+sir|\s+maam|\s+bot)?[\s!.,?]*$",
        re.IGNORECASE,
    ),
    re.compile(
        r"^\s*good\s+(?:morning|afternoon|evening|day)[\s!.,?]*$",
        re.IGNORECASE,
    ),
]


def is_greeting(text: str) -> bool:
    """Return True if text is a greeting like 'hi', 'hello', 'namaste', etc."""
    if not text:
        return False
    clean = re.sub(r"[^\w\s]", "", text.lower()).strip()
    if not clean:
        return False
    if clean in _GREETING_TOKENS:
        return True
    if any(pat.match(text) for pat in _GREETING_PHRASES):
        return True
    words = clean.split()
    if words and words[0] in _GREETING_TOKENS and len(words) <= 3:
        return True
    return False


def is_advice_question(text: str) -> bool:
    """Return True if text seeks investment advice/recommendations (never greetings)."""
    clean = (text or "").strip()
    if not clean or is_greeting(clean):
        return False
    if _EXPLICIT_PURCHASE_RE.search(clean):
        return False
    if _INFORMATIONAL_RE.search(clean):
        return False
    return any(pat.search(clean) for pat in _ADVICE_PATTERNS)


# ============================================================================
# Tool Definitions for Model Exposure (OpenAI / LiteLLM standard schemas)
# ============================================================================

STAFF_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "query_portfolio",
            "description": "Retrieve portfolio valuation, advisory + external holdings, and allocation chart for a client by name or client ID.",
            "parameters": {
                "type": "object",
                "properties": {
                    "client_name": {
                        "type": "string",
                        "description": "Full or partial name of the client to look up",
                    },
                    "client_id": {
                        "type": "string",
                        "description": "Client profile UUID if known",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_client_by_name",
            "description": "Search client directory by name, email, or mobile number within your accessible advisors.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Client name, email, or phone number to search",
                    }
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "capital_gains_summary",
            "description": "Compute indicative FIFO realized capital gains for a client (strictly indicative, no tax advice).",
            "parameters": {
                "type": "object",
                "properties": {
                    "client_name": {
                        "type": "string",
                        "description": "Full or partial name of the client",
                    },
                    "client_id": {
                        "type": "string",
                        "description": "Client profile UUID if known",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "log_crm_interaction",
            "description": "Stage an interaction note or meeting summary to log into a client's CRM history. Writing data requires user confirmation before saving.",
            "parameters": {
                "type": "object",
                "properties": {
                    "client_name": {
                        "type": "string",
                        "description": "Name of the client",
                    },
                    "client_id": {
                        "type": "string",
                        "description": "Client UUID if known",
                    },
                    "notes": {
                        "type": "string",
                        "description": "Interaction notes, discussion details, or summary to log",
                    },
                    "channel": {
                        "type": "string",
                        "enum": ["InAppChat", "VoiceCall", "Email"],
                        "description": "Communication channel (default: InAppChat)",
                    },
                },
                "required": ["notes"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "commission_summary",
            "description": "Get commission summary (upfront, trail, clawback, and net commissions) across accessible advisors.",
            "parameters": {
                "type": "object",
                "properties": {
                    "period": {
                        "type": "string",
                        "description": "Optional period filter like '2025-01' or 'latest'",
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "import_status",
            "description": "Check the status and progress of an RTA feed import job or latest background import run.",
            "parameters": {
                "type": "object",
                "properties": {
                    "job_id": {
                        "type": "string",
                        "description": "Optional background job ID / agent run ID",
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_client_summary",
            "description": "Get a comprehensive client summary combining portfolio holdings, SIP records, and CRM interaction notes.",
            "parameters": {
                "type": "object",
                "properties": {
                    "client_name": {
                        "type": "string",
                        "description": "Full or partial name of the client",
                    },
                    "client_id": {
                        "type": "string",
                        "description": "Client profile UUID if known",
                    },
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_interactions",
            "description": "Search CRM interaction notes and chat history for a client or topic.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Keywords or topic to search in interaction notes",
                    },
                    "client_name": {
                        "type": "string",
                        "description": "Optional client name filter",
                    },
                    "client_id": {
                        "type": "string",
                        "description": "Optional client UUID filter",
                    },
                },
                "required": ["query"],
            },
        },
    },
]

CLIENT_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "query_portfolio",
            "description": "Retrieve your current mutual fund portfolio holdings (advisory + external), valuation, and scheme allocation.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_client_summary",
            "description": "Get your total net worth summary, scheme asset allocation, next scheduled SIP deduction, and insurance premium date.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "capital_gains_summary",
            "description": "Get your indicative FIFO realized capital gains summary and notify your advisor to share your statement.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "place_order",
            "description": "Stage a mutual fund lumpsum or SIP purchase instruction. Presents a confirmation card before execution or routes high-value orders for advisor approval.",
            "parameters": {
                "type": "object",
                "properties": {
                    "scheme_query": {
                        "type": "string",
                        "description": "Mutual fund scheme name or keywords",
                    },
                    "amount": {
                        "type": "number",
                        "description": "Investment amount in INR",
                    },
                    "order_type": {
                        "type": "string",
                        "enum": ["lumpsum", "sip"],
                        "description": "Order type: lumpsum or sip",
                    },
                },
                "required": ["scheme_query", "amount"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "service_request",
            "description": "Stage a new service request (e.g., Account Statement, KYC Update, Address Change, Portfolio Review). Writing data requires your confirmation before submission.",
            "parameters": {
                "type": "object",
                "properties": {
                    "request_type": {
                        "type": "string",
                        "description": "Type of service request (e.g., 'Account Statement', 'KYC Update', 'Portfolio Consultation')",
                    },
                    "description": {
                        "type": "string",
                        "description": "Detailed explanation of what you need",
                    },
                    "priority": {
                        "type": "string",
                        "enum": ["low", "medium", "high"],
                        "description": "Priority level (default: medium)",
                    },
                },
                "required": ["request_type", "description"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "handoff_to_advisor",
            "description": "Escalate a question or request to the client's human financial advisor when advice, recommendations, or personal assistance is needed.",
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": {
                        "type": "string",
                        "description": "Brief summary of why advisor attention is requested",
                    }
                },
                "required": ["reason"],
            },
        },
    },
]


def get_tools_for_role(role: str) -> List[Dict[str, Any]]:
    """Returns the allow-list of tools for the caller's role."""
    if role == "client":
        return CLIENT_TOOLS
    return STAFF_TOOLS


# ============================================================================
# Client Lookup Helper
# ============================================================================


def _resolve_target_client(
    ctx: AuthContext,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    default_client_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Resolves a client profile within the caller's access boundaries."""
    target_id = (
        ctx.client_id if ctx.role == "client" else (client_id or default_client_id)
    )

    try:
        if target_id:
            query = (
                supabase.table("client_profiles")
                .select("client_id, advisor_id, full_name, risk_profile, kyc_status")
                .eq("client_id", str(target_id))
            )
            if ctx.role != "client":
                query = query.in_("advisor_id", ctx.accessible_advisor_ids)
            res = query.limit(1).execute()
            if res.data:
                return res.data[0]
            return None

        if client_name and ctx.role != "client":
            res = (
                supabase.table("client_profiles")
                .select("client_id, advisor_id, full_name, risk_profile, kyc_status")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .ilike("full_name", f"%{client_name.strip()}%")
                .limit(1)
                .execute()
            )
            if res.data:
                return res.data[0]
    except Exception as exc:
        logger.warning("Error resolving target client: %s", exc)

    return None


# ============================================================================
# Plain-Words Source Attribution Helpers
# ============================================================================


def _format_plain_date(ts_str: Optional[str]) -> Optional[str]:
    """Formats an ISO date/timestamp string into plain words like '5 Dec'."""
    if not ts_str:
        return None
    try:
        clean = str(ts_str).strip()
        if "T" in clean:
            dt = datetime.fromisoformat(clean.replace("Z", "+00:00"))
        else:
            dt = datetime.fromisoformat(clean[:10])
        return f"{dt.day} {dt.strftime('%b')}"
    except Exception:
        return None


def _get_latest_import_date(advisor_ids: Optional[List[str]] = None) -> Optional[str]:
    """Looks up the latest AgentAuditor import date in plain words like '5 Dec'."""
    try:
        query = (
            supabase.table("agent_runs")
            .select("started_at, finished_at")
            .eq("agent_name", "AgentAuditor")
        )
        if advisor_ids:
            query = query.in_("advisor_id", advisor_ids)
        res = query.order("started_at", desc=True).limit(1).execute()
        if res.data:
            row = res.data[0]
            return _format_plain_date(row.get("finished_at") or row.get("started_at"))
    except Exception:
        pass
    return None


# ============================================================================
# Tool Implementation Helpers
# ============================================================================


def execute_query_portfolio(
    ctx: AuthContext,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Retrieves consolidated portfolio holdings (advisory + external) and valuation."""
    client_info = _resolve_target_client(
        ctx,
        client_name=client_name,
        client_id=client_id,
        default_client_id=default_client_id,
    )
    if not client_info:
        return {
            "status": "error",
            "has_data": False,
            "message": "No client data found. Please provide a valid client name.",
            "source_description": "client records",
        }

    target_client_id = str(client_info["client_id"])
    full_name = client_info.get("full_name", "Investor")

    try:
        data = fetch_client_portfolio_data(target_client_id)
        adv_holdings = data["advisory_holdings"]
        ext_holdings = data["external_holdings"]
        total_count = len(adv_holdings) + len(ext_holdings)

        if total_count == 0:
            return {
                "status": "success",
                "has_data": False,
                "client_name": full_name,
                "risk_profile": client_info.get("risk_profile"),
                "total_valuation": 0.0,
                "advisory_valuation": 0.0,
                "external_valuation": 0.0,
                "holdings_count": 0,
                "schemes": [],
                "summary_text": f"I have no portfolio holdings data on record for {full_name}.",
                "message": f"I have no portfolio holdings data on record for {full_name}.",
                "source_description": "portfolio records",
                "target_client_id": target_client_id,
            }

        latest_ext_date = next(
            (
                _format_plain_date(h.get("as_of_date"))
                for h in ext_holdings
                if h.get("as_of_date")
            ),
            None,
        )
        latest_import_date = _get_latest_import_date(
            ctx.accessible_advisor_ids if ctx.role != "client" else None
        )
        date_label = latest_ext_date or latest_import_date
        if date_label:
            source_desc = f"from your latest import on {date_label}"
        else:
            source_desc = "from your portfolio holdings"

        summary_text = format_portfolio_summary_text(data, client_name=full_name)
        chart_png = generate_portfolio_chart_png(data)
        chart_b64 = base64.b64encode(chart_png).decode("utf-8") if chart_png else None

        schemes_summary = [
            {
                "scheme_name": h.get("scheme_name"),
                "units": round(float(h.get("units", 0.0) or 0.0), 4),
                "nav": round(float(h.get("nav", 0.0) or 0.0), 2),
                "value": round(float(h.get("value", 0.0) or 0.0), 2),
                "source": h.get("type", "advisory"),
            }
            for h in (adv_holdings + ext_holdings)[:10]
        ]

        return {
            "status": "success",
            "has_data": True,
            "client_name": full_name,
            "risk_profile": client_info.get("risk_profile"),
            "total_valuation": round(data["combined_total"], 2),
            "advisory_valuation": round(data["advisory_total"], 2),
            "external_valuation": round(data["external_total"], 2),
            "holdings_count": total_count,
            "schemes": schemes_summary,
            "summary_text": summary_text,
            "source_description": source_desc,
            "chart_image_base64": chart_b64,
            "target_client_id": target_client_id,
        }
    except Exception as exc:
        logger.error("execute_query_portfolio error: %s", exc)
        return {"status": "error", "message": f"Failed to retrieve portfolio: {exc}"}


def execute_capital_gains_summary(
    ctx: AuthContext,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Computes indicative FIFO realized gains and flags advisor for statement delivery."""
    client_info = _resolve_target_client(
        ctx,
        client_name=client_name,
        client_id=client_id,
        default_client_id=default_client_id,
    )
    if not client_info:
        return {
            "status": "error",
            "has_data": False,
            "message": "No client data found for capital gains summary.",
            "source_description": "transaction history",
        }

    cid = str(client_info["client_id"])
    adv_id = str(
        client_info.get("advisor_id")
        or (
            ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
        )
    )
    full_name = client_info.get("full_name", "Investor")

    indicative_gain, redemptions_count = compute_fifo_realized_gains(cid)
    has_txns = redemptions_count > 0
    latest_txn_date = None
    try:
        tx_res = (
            supabase.table("transactions")
            .select("txn_date")
            .eq("client_id", cid)
            .order("txn_date", desc=True)
            .limit(1)
            .execute()
        )
        if tx_res.data:
            has_txns = True
            latest_txn_date = _format_plain_date(tx_res.data[0].get("txn_date"))
    except Exception:
        pass

    if not has_txns:
        return {
            "status": "success",
            "has_data": False,
            "client_name": full_name,
            "indicative_gain": 0.0,
            "redemptions_count": 0,
            "summary_text": f"I have no transaction data on record for {full_name} to compute capital gains.",
            "message": f"I have no transaction data on record for {full_name} to compute capital gains.",
            "source_description": "transaction history",
            "target_client_id": cid,
        }

    flag_capital_gains_request_for_advisor(adv_id, cid, full_name, indicative_gain)
    response_text = format_capital_gains_response_text(
        indicative_gain, redemptions_count, client_name=full_name
    )
    source_desc = (
        f"from your transaction history up to {latest_txn_date}"
        if latest_txn_date
        else "from your transaction history"
    )

    return {
        "status": "success",
        "has_data": True,
        "client_name": full_name,
        "indicative_gain": round(indicative_gain, 2),
        "redemptions_count": redemptions_count,
        "summary_text": response_text,
        "source_description": source_desc,
        "target_client_id": cid,
    }


def execute_place_order_stage(
    ctx: AuthContext,
    scheme_query: str,
    amount: float,
    order_type: str = "lumpsum",
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Stages a mutual fund purchase order with KYC check, fuzzy scheme match, and threshold routing."""
    client_info = _resolve_target_client(ctx, default_client_id=default_client_id)
    if not client_info:
        return {
            "status": "error",
            "message": "Could not identify investor profile for order placement.",
        }

    cid = str(client_info["client_id"])
    adv_id = str(
        client_info.get("advisor_id")
        or (
            ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
        )
    )
    kyc_status = str(client_info.get("kyc_status") or "Pending")

    if kyc_status.strip().lower() != "verified":
        return {
            "status": "kyc_blocked",
            "message": (
                f"KYC Verification Required: Under SEBI regulations, investments can only be processed "
                f"for clients with 'Verified' KYC status. Current KYC status is '{kyc_status}'."
            ),
            "target_client_id": cid,
        }

    try:
        numeric_amount = float(amount)
    except (TypeError, ValueError):
        numeric_amount = 0.0

    if numeric_amount <= 0:
        return {
            "status": "error",
            "message": "Please specify a positive investment amount in INR.",
        }

    clean_order_type = "sip" if str(order_type).strip().lower() == "sip" else "lumpsum"

    known_holdings: List[Dict[str, Any]] = []
    try:
        h_res = (
            supabase.table("mutual_fund_holdings")
            .select("isin, scheme_name")
            .eq("client_id", cid)
            .execute()
        )
        known_holdings.extend(h_res.data or [])
        all_h = (
            supabase.table("mutual_fund_holdings")
            .select("isin, scheme_name")
            .limit(100)
            .execute()
        )
        for h in all_h.data or []:
            if h not in known_holdings:
                known_holdings.append(h)
    except Exception as exc:
        logger.warning("Error querying holdings for scheme matching: %s", exc)

    scheme_names = [
        h.get("scheme_name", "") for h in known_holdings if h.get("scheme_name")
    ]
    best_matches = difflib.get_close_matches(
        scheme_query, scheme_names, n=1, cutoff=0.35
    )
    if not best_matches:
        return {
            "status": "scheme_not_found",
            "message": f"We could not find a recognized fund matching '{scheme_query}' in our scheme master.",
            "target_client_id": cid,
        }

    matched_scheme = best_matches[0]
    matched_isin = next(
        (
            h.get("isin") or "INF000000000"
            for h in known_holdings
            if h.get("scheme_name") == matched_scheme
        ),
        "INF000000000",
    )

    threshold = float(
        getattr(settings, "CHAT_HIGH_VALUE_THRESHOLD", None)
        or getattr(settings, "WHATSAPP_HIGH_VALUE_THRESHOLD", 50000.0)
        or 50000.0
    )
    now = datetime.now(timezone.utc)

    if numeric_amount > threshold:
        action_id = str(uuid4())
        expires_at = (now + timedelta(hours=24)).isoformat()
        supabase.table("pending_actions").insert(
            {
                "id": action_id,
                "advisor_id": adv_id,
                "client_id": cid,
                "actor": "advisor",
                "action_type": "purchase_advisor_approval",
                "payload": {
                    "scheme_name": matched_scheme,
                    "isin": matched_isin,
                    "amount": numeric_amount,
                    "order_type": clean_order_type,
                    "threshold": threshold,
                },
                "status": "pending_advisor_approval",
                "expires_at": expires_at,
            }
        ).execute()

        return {
            "status": "pending_advisor_approval",
            "action_id": action_id,
            "scheme_name": matched_scheme,
            "amount": numeric_amount,
            "order_type": clean_order_type,
            "message": (
                f"High-Value Order Queued for Advisor Approval: {matched_scheme} "
                f"(₹{numeric_amount:,.2f}, {clean_order_type.upper()}) exceeds the automated limit "
                f"of ₹{threshold:,.2f} and has been routed to your financial advisor for authorization."
            ),
            "target_client_id": cid,
        }

    action_id = str(uuid4())
    expires_at = (now + timedelta(minutes=10)).isoformat()
    supabase.table("pending_actions").insert(
        {
            "id": action_id,
            "advisor_id": adv_id,
            "client_id": cid,
            "actor": "client",
            "action_type": "purchase_confirmation",
            "payload": {
                "scheme_name": matched_scheme,
                "isin": matched_isin,
                "amount": numeric_amount,
                "order_type": clean_order_type,
            },
            "status": "awaiting_confirmation",
            "expires_at": expires_at,
        }
    ).execute()

    return {
        "requires_confirmation": True,
        "action_id": action_id,
        "action_type": "purchase_confirmation",
        "title": "Confirm Mutual Fund Order",
        "description": f"{clean_order_type.upper()} investment in {matched_scheme}",
        "details": {
            "Scheme": matched_scheme,
            "Amount": numeric_amount,
            "Order Type": clean_order_type.upper(),
            "Valid For": "10 minutes",
        },
        "message": f"Please confirm your {clean_order_type.upper()} order of ₹{numeric_amount:,.2f} in {matched_scheme}.",
        "target_client_id": cid,
    }


def execute_handoff_to_advisor(
    ctx: AuthContext,
    reason: str,
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Creates a human advisor handoff in pending_actions and opportunities."""
    client_info = _resolve_target_client(ctx, default_client_id=default_client_id)
    cid = (
        str(client_info["client_id"])
        if client_info
        else (ctx.client_id or default_client_id or "")
    )
    adv_id = (
        str(client_info["advisor_id"])
        if client_info and client_info.get("advisor_id")
        else (
            ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
        )
    )
    client_name = (
        client_info.get("full_name", "Investor") if client_info else "Investor"
    )

    if cid:
        try:
            supabase.table("pending_actions").insert(
                {
                    "advisor_id": adv_id,
                    "client_id": cid,
                    "actor": "advisor",
                    "action_type": "human_handoff",
                    "payload": {
                        "original_message": reason[:500],
                        "client_name": client_name,
                        "reason": "Client message requires human advisor attention (advice/recommendation request).",
                    },
                    "status": "pending_advisor_review",
                }
            ).execute()
        except Exception as exc:
            logger.warning("Could not create handoff pending_action: %s", exc)

        try:
            supabase.table("opportunities").insert(
                {
                    "advisor_id": adv_id,
                    "client_id": cid,
                    "opportunity_type": "client_human_handoff",
                    "reason": f"Client {client_name} requested advisor assistance or investment advice: '{reason[:120]}'",
                    "suggested_message": f"Hello {client_name}, I saw your message regarding investment advisory. When would be a good time for a quick call today?",
                    "status": "new",
                }
            ).execute()
        except Exception as exc:
            logger.warning("Could not create handoff opportunity: %s", exc)

    reply = (
        "Connecting You with Your Advisor\n\n"
        "I'm sorry, I cannot provide personalized investment advice, return predictions, or market guarantees. "
        "I've passed your message to your financial advisor, who will review it and get back to you shortly."
    )
    return {
        "status": "handed_to_human",
        "needs_human": True,
        "message": reply,
        "target_client_id": cid or None,
    }


def execute_search_client_by_name(ctx: AuthContext, query: str) -> Dict[str, Any]:
    """Staff only: Searches clients by name, email, or mobile."""
    if ctx.role == "client":
        return {
            "status": "error",
            "message": "Permission denied: Client role cannot search clients.",
        }

    try:
        clean_q = query.strip()
        res = (
            supabase.table("client_profiles")
            .select(
                "client_id, full_name, email, mobile_number, risk_profile, kyc_status"
            )
            .in_("advisor_id", ctx.accessible_advisor_ids)
            .or_(
                f"full_name.ilike.%{clean_q}%,email.ilike.%{clean_q}%,mobile_number.ilike.%{clean_q}%"
            )
            .limit(10)
            .execute()
        )
        clients = res.data or []
        formatted_clients = [
            {
                "name": c.get("full_name"),
                "email": c.get("email"),
                "phone": c.get("mobile_number"),
                "risk_profile": c.get("risk_profile"),
                "kyc_status": c.get("kyc_status"),
                "client_id": str(c.get("client_id")),
            }
            for c in clients
        ]
        return {
            "status": "success",
            "count": len(formatted_clients),
            "clients": formatted_clients,
        }
    except Exception as exc:
        logger.error("execute_search_client_by_name error: %s", exc)
        return {"status": "error", "message": f"Search failed: {exc}"}


def _map_channel_to_db(channel: str) -> str:
    """Maps UI/API channel labels to crm_interaction_vectors check constraint values."""
    if channel in ("VoiceCall", "Email", "WhatsApp"):
        return channel
    # In-app chat maps to the existing DB check constraint value until schema enum is expanded
    return "WhatsApp"


def execute_log_crm_interaction_stage(
    ctx: AuthContext,
    notes: str,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    channel: str = "InAppChat",
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Staff only: Stages a CRM interaction note requiring human confirmation before writing."""
    if ctx.role == "client":
        return {
            "status": "error",
            "message": "Permission denied: Clients cannot log staff CRM notes.",
        }

    client_info = _resolve_target_client(
        ctx,
        client_name=client_name,
        client_id=client_id,
        default_client_id=default_client_id,
    )
    resolved_client_id = str(client_info["client_id"]) if client_info else None
    display_name = (
        (client_info.get("full_name") if client_info else None)
        or client_name
        or "Client"
    )

    if not resolved_client_id:
        try:
            c_res = (
                supabase.table("client_profiles")
                .select("client_id, full_name")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .limit(1)
                .execute()
            )
            if c_res.data:
                resolved_client_id = str(c_res.data[0]["client_id"])
                display_name = c_res.data[0].get("full_name", display_name)
        except Exception:
            pass

    if not resolved_client_id:
        return {
            "status": "error",
            "message": "No client profile found to attach the CRM interaction note.",
        }

    action_id = str(uuid4())
    display_channel = (
        channel if channel in ("InAppChat", "VoiceCall", "Email") else "InAppChat"
    )
    payload = {
        "client_name": display_name,
        "client_id": resolved_client_id,
        "channel": _map_channel_to_db(display_channel),
        "display_channel": display_channel,
        "notes": notes,
    }

    try:
        supabase.table("pending_actions").insert(
            {
                "id": action_id,
                "advisor_id": ctx.user_id,
                "client_id": resolved_client_id,
                "actor": "advisor",
                "action_type": "log_crm_interaction",
                "payload": payload,
                "status": "awaiting_confirmation",
                "expires_at": (
                    datetime.now(timezone.utc) + timedelta(hours=24)
                ).isoformat(),
            }
        ).execute()

        return {
            "requires_confirmation": True,
            "action_id": action_id,
            "action_type": "log_crm_interaction",
            "title": "Log CRM Interaction",
            "description": f"Record interaction note for {display_name}",
            "details": {
                "Client": display_name,
                "Channel": display_channel,
                "Notes": notes,
            },
            "message": f"Confirmation required: Would you like to record this CRM interaction note for {display_name}?",
            "target_client_id": resolved_client_id,
        }
    except Exception as exc:
        logger.error("Failed to stage log_crm_interaction: %s", exc)
        return {
            "status": "error",
            "message": f"Failed to stage CRM interaction note: {exc}",
        }


def execute_commission_summary(
    ctx: AuthContext, period: Optional[str] = None
) -> Dict[str, Any]:
    """Staff only: Summarizes commissions for accessible advisors."""
    if ctx.role == "client":
        return {
            "status": "error",
            "message": "Permission denied: Client role cannot access commissions.",
        }

    try:
        query = (
            supabase.table("commission_records")
            .select("commission_type, amount, period")
            .in_("advisor_id", ctx.accessible_advisor_ids)
        )
        if period and period.lower() != "latest":
            query = query.ilike("period", f"%{period.strip()}%")

        res = query.execute()
        records = res.data or []

        if not records:
            return {
                "status": "success",
                "has_data": False,
                "period": period or "All time",
                "total_records": 0,
                "upfront_commission": 0.0,
                "trail_commission": 0.0,
                "clawback_commission": 0.0,
                "net_commission": 0.0,
                "message": f"I have no commission data on record for {period or 'the requested period'}.",
                "source_description": "commission records",
            }

        upfront = sum(
            float(r.get("amount", 0.0) or 0.0)
            for r in records
            if r.get("commission_type") == "upfront"
        )
        trail = sum(
            float(r.get("amount", 0.0) or 0.0)
            for r in records
            if r.get("commission_type") == "trail"
        )
        clawback = sum(
            float(r.get("amount", 0.0) or 0.0)
            for r in records
            if r.get("commission_type") == "clawback"
        )
        net = upfront + trail - clawback

        return {
            "status": "success",
            "has_data": True,
            "period": period or "All time",
            "total_records": len(records),
            "upfront_commission": round(upfront, 2),
            "trail_commission": round(trail, 2),
            "clawback_commission": round(clawback, 2),
            "net_commission": round(net, 2),
            "source_description": f"from your commission records ({period or 'all time'})",
        }
    except Exception as exc:
        logger.error("execute_commission_summary error: %s", exc)
        return {
            "status": "error",
            "message": f"Failed to calculate commission summary: {exc}",
        }


def execute_import_status(
    ctx: AuthContext, job_id: Optional[str] = None
) -> Dict[str, Any]:
    """Checks progress or summary of an import job or latest AgentAuditor run."""
    try:
        query = (
            supabase.table("agent_runs").select("*").eq("agent_name", "AgentAuditor")
        )
        if ctx.role != "client":
            query = query.in_("advisor_id", ctx.accessible_advisor_ids)

        if job_id:
            query = query.eq("id", str(job_id))
        else:
            query = query.order("started_at", desc=True).limit(1)

        res = query.execute()
        if not res.data:
            return {
                "status": "not_found",
                "has_data": False,
                "message": "I have no import job data on record.",
                "source_description": "import job records",
            }

        job = res.data[0]
        run_status = job.get("status", "completed")
        res_summary = job.get("result_summary") or {}
        inp_summary = job.get("input_summary") or {}
        file_name = inp_summary.get("file_name", "Feed file")
        date_str = _format_plain_date(job.get("finished_at") or job.get("started_at"))
        source_desc = (
            f"from your latest import on {date_str}"
            if date_str
            else "from your latest import"
        )

        rows_read = res_summary.get("rows_read", 0)
        auto_applied = res_summary.get("auto_applied", 0)
        queued = res_summary.get("queued", 0)
        duplicates = res_summary.get("duplicates_skipped", 0)
        comm_totals = res_summary.get("commission_totals") or {}
        net_comm = comm_totals.get("net", 0.0)

        plain_summary = (
            f"Import for {file_name}: {rows_read} rows processed. "
            f"{auto_applied} transactions applied, {queued} queued for review, "
            f"and {duplicates} duplicates skipped. Net commission: ₹{net_comm:,.2f} "
            f"({source_desc})."
        )

        return {
            "status": run_status,
            "has_data": True,
            "job_id": job.get("id"),
            "file_name": file_name,
            "rows_read": rows_read,
            "auto_applied": auto_applied,
            "queued": queued,
            "duplicates_skipped": duplicates,
            "net_commission": round(float(net_comm or 0.0), 2),
            "summary": plain_summary,
            "source_description": source_desc,
        }
    except Exception as exc:
        logger.error("execute_import_status error: %s", exc)
        return {
            "status": "error",
            "message": f"Failed to retrieve import status: {exc}",
        }


def execute_get_client_summary(
    ctx: AuthContext,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Gets net worth, asset allocation, next SIP, and CRM interaction notes for a client."""
    client_info = _resolve_target_client(
        ctx,
        client_name=client_name,
        client_id=client_id,
        default_client_id=default_client_id,
    )
    if not client_info:
        return {
            "status": "error",
            "has_data": False,
            "message": "I have no client profile data on record for that request.",
            "source_description": "client records",
        }

    cid = str(client_info["client_id"])
    full_name = client_info.get("full_name", "Investor")
    try:
        data = fetch_client_portfolio_data(cid)
        holdings_count = len(data["advisory_holdings"]) + len(data["external_holdings"])

        next_sip = None
        try:
            sip_res = (
                supabase.table("sip_registrations")
                .select("next_execution_date, amount, scheme_name")
                .eq("client_id", cid)
                .eq("status", "active")
                .order("next_execution_date")
                .limit(1)
                .execute()
            )
            if sip_res.data:
                next_sip = sip_res.data[0]
        except Exception:
            pass

        recent_interactions: List[Dict[str, Any]] = []
        try:
            int_res = (
                supabase.table("crm_interaction_vectors")
                .select(
                    "interaction_id, client_id, channel_source, raw_content_text, summary_json, logged_timestamp"
                )
                .eq("client_id", cid)
                .order("logged_timestamp", desc=True)
                .limit(10)
                .execute()
            )
            for row in int_res.data or []:
                summ = row.get("summary_json") or {}
                recent_interactions.append(
                    {
                        "date": row.get("logged_timestamp"),
                        "channel": row.get("channel_source"),
                        "summary": (
                            summ.get("summary") if isinstance(summ, dict) else str(summ)
                        ),
                        "raw_content_text": row.get("raw_content_text", ""),
                    }
                )
        except Exception as exc:
            logger.warning("Failed to read crm_interaction_vectors in summary: %s", exc)

        has_data = (
            holdings_count > 0 or next_sip is not None or len(recent_interactions) > 0
        )
        if not has_data:
            return {
                "status": "success",
                "has_data": False,
                "client_name": full_name,
                "net_worth": 0.0,
                "advisory_net_worth": 0.0,
                "external_net_worth": 0.0,
                "holdings_count": 0,
                "next_sip_date": None,
                "next_sip_amount": None,
                "next_premium_date": None,
                "interactions_count": 0,
                "recent_interactions": [],
                "message": f"I have no portfolio, SIP, or interaction data on record for {full_name}.",
                "source_description": "portfolio and CRM records",
                "target_client_id": cid,
            }

        latest_import_date = _get_latest_import_date(
            ctx.accessible_advisor_ids if ctx.role != "client" else None
        )
        sources: List[str] = []
        if holdings_count > 0:
            if latest_import_date:
                sources.append(f"your latest import on {latest_import_date}")
            else:
                sources.append("your portfolio holdings")
        if next_sip is not None:
            sources.append("SIP records")
        if recent_interactions:
            sources.append("CRM interaction notes")
        source_desc = (
            "from " + " and ".join(sources) if sources else "from your records"
        )

        return {
            "status": "success",
            "has_data": True,
            "client_name": full_name,
            "risk_profile": client_info.get("risk_profile"),
            "kyc_status": client_info.get("kyc_status"),
            "net_worth": round(data["combined_total"], 2),
            "advisory_net_worth": round(data["advisory_total"], 2),
            "external_net_worth": round(data["external_total"], 2),
            "holdings_count": holdings_count,
            "next_sip_date": next_sip.get("next_execution_date") if next_sip else None,
            "next_sip_amount": next_sip.get("amount") if next_sip else None,
            "next_premium_date": None,
            "interactions_count": len(recent_interactions),
            "recent_interactions": recent_interactions,
            "source_description": source_desc,
            "target_client_id": cid,
        }
    except Exception as exc:
        logger.error("execute_get_client_summary error: %s", exc)
        return {"status": "error", "message": f"Failed to load summary: {exc}"}


def execute_search_interactions(
    ctx: AuthContext,
    query: str,
    client_name: Optional[str] = None,
    client_id: Optional[str] = None,
    default_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Staff only: Searches crm_interaction_vectors for client facts and chat/call notes."""
    if ctx.role == "client":
        return {
            "status": "error",
            "has_data": False,
            "message": "Permission denied: Client role cannot search all interactions.",
        }

    client_info = None
    if client_name or client_id or default_client_id:
        client_info = _resolve_target_client(
            ctx,
            client_name=client_name,
            client_id=client_id,
            default_client_id=default_client_id,
        )

    try:
        if client_info:
            client_ids = [str(client_info["client_id"])]
            client_map = {
                str(client_info["client_id"]): client_info.get("full_name", "Client")
            }
        else:
            c_res = (
                supabase.table("client_profiles")
                .select("client_id, full_name")
                .in_("advisor_id", ctx.accessible_advisor_ids)
                .execute()
            )
            client_rows = c_res.data or []
            client_ids = [str(c["client_id"]) for c in client_rows]
            client_map = {
                str(c["client_id"]): c.get("full_name", "Unknown") for c in client_rows
            }

        if not client_ids:
            return {
                "status": "success",
                "has_data": False,
                "count": 0,
                "matches": [],
                "message": "I have no client interaction data on record.",
                "source_description": "CRM interaction notes",
            }

        int_res = (
            supabase.table("crm_interaction_vectors")
            .select(
                "interaction_id, client_id, channel_source, raw_content_text, summary_json, logged_timestamp"
            )
            .in_("client_id", client_ids)
            .order("logged_timestamp", desc=True)
            .limit(20)
            .execute()
        )
        rows = int_res.data or []
        terms = [t.lower() for t in (query or "").strip().split() if len(t) > 2]
        matches: List[Dict[str, Any]] = []
        for row in rows:
            raw = (row.get("raw_content_text") or "").lower()
            summ = str(row.get("summary_json") or "").lower()
            if not terms or any(t in raw or t in summ for t in terms):
                cid = str(row.get("client_id"))
                matches.append(
                    {
                        "interaction_id": str(row.get("interaction_id") or ""),
                        "client_id": cid,
                        "client_name": client_map.get(cid, "Client"),
                        "channel": row.get("channel_source"),
                        "date": row.get("logged_timestamp"),
                        "raw_content_text": row.get("raw_content_text", ""),
                        "summary": row.get("summary_json") or {},
                    }
                )

        if not matches:
            return {
                "status": "success",
                "has_data": False,
                "count": 0,
                "matches": [],
                "message": "I have no matching interaction notes on record.",
                "source_description": "CRM interaction notes",
            }

        return {
            "status": "success",
            "has_data": True,
            "count": len(matches),
            "matches": matches[:10],
            "source_description": "from your CRM interaction notes",
            "target_client_id": (
                matches[0]["client_id"] if len(client_ids) == 1 else None
            ),
        }
    except Exception as exc:
        logger.error("execute_search_interactions error: %s", exc)
        return {
            "status": "error",
            "has_data": False,
            "message": f"Failed to search interactions: {exc}",
        }


def execute_service_request_stage(
    ctx: AuthContext,
    request_type: str,
    description: str,
    priority: str = "medium",
) -> Dict[str, Any]:
    """Client only: Stages a service request requiring confirmation before creation."""
    if ctx.role != "client" or not ctx.client_id:
        return {
            "status": "error",
            "message": "Only client role can raise service requests.",
        }

    action_id = str(uuid4())
    payload = {
        "request_type": request_type,
        "description": description,
        "priority": priority if priority in ("low", "medium", "high") else "medium",
    }

    try:
        advisor_id = (
            ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
        )
        supabase.table("pending_actions").insert(
            {
                "id": action_id,
                "advisor_id": advisor_id,
                "client_id": ctx.client_id,
                "actor": "client",
                "action_type": "create_service_request",
                "payload": payload,
                "status": "awaiting_confirmation",
                "expires_at": (
                    datetime.now(timezone.utc) + timedelta(hours=24)
                ).isoformat(),
            }
        ).execute()

        return {
            "requires_confirmation": True,
            "action_id": action_id,
            "action_type": "create_service_request",
            "title": "Submit Service Request",
            "description": f"{request_type}: {description}",
            "details": {
                "Request Type": request_type,
                "Description": description,
                "Priority": payload["priority"].capitalize(),
            },
            "message": f"Confirmation required: Would you like to submit this service request for '{request_type}'?",
        }
    except Exception as exc:
        logger.error("Failed to stage service request: %s", exc)
        return {"status": "error", "message": f"Failed to stage service request: {exc}"}


# ============================================================================
# Central Tool Dispatcher
# ============================================================================


def make_tool_executor(
    ctx: AuthContext, default_client_id: Optional[str] = None
) -> Callable[[str, Dict[str, Any]], Any]:
    """Creates a role-checked tool executor closure for the current request."""

    def executor(tool_name: str, args: Dict[str, Any]) -> Any:
        logger.info("Executing tool '%s' for role '%s'", tool_name, ctx.role)

        if tool_name == "query_portfolio":
            return execute_query_portfolio(
                ctx=ctx,
                client_name=args.get("client_name"),
                client_id=args.get("client_id"),
                default_client_id=default_client_id,
            )
        elif tool_name == "search_client_by_name":
            return execute_search_client_by_name(ctx=ctx, query=args.get("query", ""))
        elif tool_name == "capital_gains_summary":
            return execute_capital_gains_summary(
                ctx=ctx,
                client_name=args.get("client_name"),
                client_id=args.get("client_id"),
                default_client_id=default_client_id,
            )
        elif tool_name == "place_order":
            return execute_place_order_stage(
                ctx=ctx,
                scheme_query=args.get("scheme_query", ""),
                amount=args.get("amount", 0),
                order_type=args.get("order_type", "lumpsum"),
                default_client_id=default_client_id,
            )
        elif tool_name == "handoff_to_advisor":
            return execute_handoff_to_advisor(
                ctx=ctx,
                reason=args.get("reason", "Client requested advisor assistance."),
                default_client_id=default_client_id,
            )
        elif tool_name == "log_crm_interaction":
            return execute_log_crm_interaction_stage(
                ctx=ctx,
                notes=args.get("notes", ""),
                client_name=args.get("client_name"),
                client_id=args.get("client_id"),
                channel=args.get("channel", "InAppChat"),
                default_client_id=default_client_id,
            )
        elif tool_name in ("commission_summary", "get_commission_summary"):
            return execute_commission_summary(ctx=ctx, period=args.get("period"))
        elif tool_name in ("import_status", "get_import_status"):
            return execute_import_status(ctx=ctx, job_id=args.get("job_id"))
        elif tool_name == "get_client_summary":
            return execute_get_client_summary(
                ctx=ctx,
                client_name=args.get("client_name"),
                client_id=args.get("client_id"),
                default_client_id=default_client_id,
            )
        elif tool_name == "search_interactions":
            return execute_search_interactions(
                ctx=ctx,
                query=args.get("query", ""),
                client_name=args.get("client_name"),
                client_id=args.get("client_id"),
                default_client_id=default_client_id,
            )
        elif tool_name in ("service_request", "create_service_request"):
            return execute_service_request_stage(
                ctx=ctx,
                request_type=args.get("request_type", "General Query"),
                description=args.get("description", ""),
                priority=args.get("priority", "medium"),
            )
        else:
            return {"status": "error", "message": f"Unknown tool '{tool_name}'"}

    return executor


# ============================================================================
# Confirmations & Cancel Actions
# ============================================================================


def confirm_chat_action(action_id: str, ctx: AuthContext) -> Dict[str, Any]:
    """Executes a confirmed state-changing action from pending_actions."""
    try:
        res = (
            supabase.table("pending_actions")
            .select("*")
            .eq("id", str(action_id))
            .execute()
        )
        if not res.data:
            return {"status": "not_found", "message": "Pending confirmation not found."}

        action_row = res.data[0]
        current_status = action_row.get("status")

        if current_status != "awaiting_confirmation":
            return {
                "status": "invalid_state",
                "message": f"Action is already {current_status}.",
            }

        # Tenant isolation
        if ctx.role == "client":
            if str(action_row.get("client_id")) != str(ctx.client_id):
                return {"status": "forbidden", "message": "Access denied."}
        else:
            if str(action_row.get("advisor_id")) not in ctx.accessible_advisor_ids:
                return {"status": "forbidden", "message": "Access denied."}

        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()

        # Check expiration if present
        expires_at_str = action_row.get("expires_at")
        if expires_at_str:
            try:
                expires_at = datetime.fromisoformat(
                    expires_at_str.replace("Z", "+00:00")
                )
                if now > expires_at:
                    supabase.table("pending_actions").update(
                        {"status": "expired", "resolved_at": now_iso}
                    ).eq("id", str(action_id)).execute()
                    return {
                        "status": "invalid_state",
                        "message": "Your confirmation window has expired. Please initiate the request again.",
                    }
            except Exception:
                pass

        action_type = action_row.get("action_type")
        payload = action_row.get("payload") or {}

        if action_type == "purchase_confirmation":
            c_id = str(action_row.get("client_id") or ctx.client_id or "")
            adv_id = str(action_row.get("advisor_id") or ctx.user_id)
            scheme_name = payload.get("scheme_name", "Mutual Fund Scheme")
            isin = payload.get("isin", "INF000000000")
            amount = float(payload.get("amount") or 0.0)
            order_type = payload.get("order_type", "lumpsum")

            exec_result = default_execution_adapter.execute_order(
                advisor_id=adv_id,
                client_id=c_id,
                isin=isin,
                scheme_name=scheme_name,
                order_type=order_type,
                amount=amount,
            )

            supabase.table("orders").insert(
                {
                    "advisor_id": adv_id,
                    "client_id": c_id,
                    "isin": isin,
                    "scheme_name": scheme_name,
                    "order_type": order_type,
                    "amount": amount,
                    "status": exec_result.status,
                    "exchange_ref": exec_result.exchange_ref,
                }
            ).execute()

            supabase.table("pending_actions").update(
                {"status": "confirmed", "resolved_at": now_iso}
            ).eq("id", str(action_id)).execute()

            return {
                "status": "confirmed",
                "action_type": action_type,
                "exchange_ref": exec_result.exchange_ref,
                "message": (
                    f"Order placed successfully (Ref: {exec_result.exchange_ref}) for "
                    f"{scheme_name} — ₹{amount:,.2f} ({order_type.upper()})."
                ),
            }

        elif action_type == "log_crm_interaction":
            c_id = payload.get("client_id")
            notes = payload.get("notes", "")
            channel = _map_channel_to_db(payload.get("channel", "InAppChat"))
            client_name = payload.get("client_name", "Client")

            supabase.table("crm_interaction_vectors").insert(
                {
                    "client_id": c_id,
                    "channel_source": channel,
                    "raw_content_text": notes,
                    "summary_json": {
                        "summary": notes,
                        "type": "advisor_interaction_note",
                        "source": "in_app_chat",
                    },
                    "logged_timestamp": now_iso,
                }
            ).execute()

            supabase.table("pending_actions").update(
                {"status": "confirmed", "resolved_at": now_iso}
            ).eq("id", str(action_id)).execute()

            return {
                "status": "confirmed",
                "action_type": action_type,
                "message": f"Interaction note for {client_name} successfully saved to CRM.",
            }

        elif action_type == "create_service_request":
            c_id = action_row.get("client_id") or ctx.client_id
            adv_id = action_row.get("advisor_id")
            req_type = payload.get("request_type", "General Query")
            desc = payload.get("description", "")
            priority = payload.get("priority", "medium")

            supabase.table("service_requests").insert(
                {
                    "client_id": c_id,
                    "advisor_id": adv_id,
                    "request_type": req_type,
                    "description": desc,
                    "priority": priority,
                    "status": "open",
                }
            ).execute()

            supabase.table("pending_actions").update(
                {"status": "confirmed", "resolved_at": now_iso}
            ).eq("id", str(action_id)).execute()

            return {
                "status": "confirmed",
                "action_type": action_type,
                "message": f"Service request '{req_type}' has been submitted to your advisor.",
            }

        else:
            supabase.table("pending_actions").update(
                {"status": "confirmed", "resolved_at": now_iso}
            ).eq("id", str(action_id)).execute()

            return {
                "status": "confirmed",
                "action_type": action_type,
                "message": f"Action '{action_type}' confirmed successfully.",
            }

    except Exception as exc:
        logger.error("confirm_chat_action error: %s", exc)
        return {"status": "error", "message": f"Failed to confirm action: {exc}"}


def cancel_chat_action(action_id: str, ctx: AuthContext) -> Dict[str, Any]:
    """Cancels a pending state-changing action with tenant isolation."""
    try:
        res = (
            supabase.table("pending_actions")
            .select("id, advisor_id, client_id, status")
            .eq("id", str(action_id))
            .execute()
        )
        if not res.data:
            return {"status": "not_found", "message": "Pending action not found."}

        action_row = res.data[0]
        if ctx.role == "client":
            if str(action_row.get("client_id")) != str(ctx.client_id):
                return {"status": "forbidden", "message": "Access denied."}
        else:
            if str(action_row.get("advisor_id")) not in ctx.accessible_advisor_ids:
                return {"status": "forbidden", "message": "Access denied."}

        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("pending_actions").update(
            {"status": "cancelled", "resolved_at": now_iso}
        ).eq("id", str(action_id)).execute()
        return {"status": "cancelled", "message": "Action was cancelled."}
    except Exception as exc:
        logger.error("cancel_chat_action error: %s", exc)
        return {"status": "error", "message": f"Failed to cancel action: {exc}"}


# ============================================================================
# Statement Parsing & Background Import Job Management
# ============================================================================


def process_chat_statement_upload(
    ctx: AuthContext,
    file_name: str,
    file_bytes: bytes,
    target_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Parses an uploaded CAS PDF or statement image and stores external holdings."""
    fallback_adv_id = (
        ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
    )
    job_id = create_job(
        user_id=ctx.user_id,
        job_type="statement_upload",
        advisor_id=fallback_adv_id,
        client_id=target_client_id,
        file_name=file_name,
        message="Queued statement upload...",
    )

    client_info = _resolve_target_client(ctx, default_client_id=target_client_id)
    if not client_info:
        err_msg = "Please select or specify a client before uploading a CAS statement."
        update_job(job_id, status="failed", progress=100, error_message=err_msg)
        return {
            "status": "statement_missing_client",
            "reply": err_msg,
            "job": {
                "job_id": job_id,
                "status": "failed",
                "progress": 100,
                "file_name": file_name,
                "message": err_msg,
            },
        }

    cid = str(client_info["client_id"])
    adv_id = str(client_info.get("advisor_id") or fallback_adv_id)
    client_name = client_info.get("full_name", "Investor")
    lower_name = file_name.lower()

    update_job(
        job_id,
        status="running",
        progress=40,
        message="Parsing statement holdings...",
    )

    if lower_name.endswith(".pdf") or file_bytes.startswith(b"%PDF-"):
        try:
            holdings = parse_cas_pdf_bytes(file_bytes)
            count = store_external_holdings(cid, holdings, source="cas_pdf")
            summary_text = format_job_summary(
                rows_imported=count, rows_need_review=0, rows_duplicates=0
            )
            update_job(
                job_id,
                status="done",
                progress=100,
                rows_imported=count,
                rows_need_review=0,
                rows_duplicates=0,
                message=summary_text,
            )
            return {
                "status": "statement_stored",
                "target_client_id": cid,
                "reply": (
                    f"CAS Statement Processed Successfully for {client_name}. "
                    f"Extracted and added {count} holding(s) to external holdings. "
                    f"Ask for portfolio valuation to view the updated combined summary."
                ),
                "job": {
                    "job_id": job_id,
                    "status": "done",
                    "progress": 100,
                    "file_name": file_name,
                    "summary": summary_text,
                    "rows_imported": count,
                    "rows_need_review": 0,
                    "rows_duplicates": 0,
                },
            }
        except PasswordProtectedPDFError:
            try:
                supabase.table("opportunities").insert(
                    {
                        "advisor_id": adv_id,
                        "client_id": cid,
                        "opportunity_type": "password_protected_statement_received",
                        "reason": f"Client {client_name} uploaded a password-protected CAS statement PDF in chat. Coordinate directly with the client to obtain authorization.",
                        "suggested_message": f"Hello {client_name}, I saw that you uploaded your CAS statement."
                        "To keep your information secure, please give me a quick call so I can help unlock and import your holdings.",
                        "status": "new",
                    }
                ).execute()
            except Exception as opp_err:
                logger.warning(
                    "Could not persist opportunity for protected PDF: %s", opp_err
                )

            summary_text = format_job_summary(
                rows_imported=0, rows_need_review=1, rows_duplicates=0
            )
            update_job(
                job_id,
                status="done",
                progress=100,
                rows_imported=0,
                rows_need_review=1,
                rows_duplicates=0,
                message=summary_text,
            )
            return {
                "status": "password_protected_pdf",
                "target_client_id": cid,
                "reply": (
                    "Password-Protected Statement Detected. For your financial security, "
                    "please NEVER share your statement passwords in chat. "
                    "Your advisor has been notified and will coordinate with you directly."
                ),
                "job": {
                    "job_id": job_id,
                    "status": "done",
                    "progress": 100,
                    "file_name": file_name,
                    "summary": summary_text,
                    "rows_imported": 0,
                    "rows_need_review": 1,
                    "rows_duplicates": 0,
                },
            }
        except Exception as exc:
            logger.error("Failed to parse CAS PDF: %s", exc)
            err_msg = "We encountered an issue reading this PDF statement format. Please verify the file or contact your advisor."
            update_job(job_id, status="failed", progress=100, error_message=err_msg)
            return {
                "status": "statement_parse_failed",
                "target_client_id": cid,
                "reply": err_msg,
                "job": {
                    "job_id": job_id,
                    "status": "failed",
                    "progress": 100,
                    "file_name": file_name,
                    "message": err_msg,
                },
            }

    # Image statement
    mime_type = "image/png" if lower_name.endswith(".png") else "image/jpeg"
    try:
        holdings = parse_statement_image_gemini(file_bytes, mime_type=mime_type)
        count = store_external_holdings(cid, holdings, source="statement_image")
        summary_text = format_job_summary(
            rows_imported=count, rows_need_review=0, rows_duplicates=0
        )
        update_job(
            job_id,
            status="done",
            progress=100,
            rows_imported=count,
            rows_need_review=0,
            rows_duplicates=0,
            message=summary_text,
        )
        return {
            "status": "statement_stored",
            "target_client_id": cid,
            "reply": (
                f"Statement Image Scanned Successfully for {client_name}. "
                f"Identified {count} holding(s) and added them to external holdings."
            ),
            "job": {
                "job_id": job_id,
                "status": "done",
                "progress": 100,
                "file_name": file_name,
                "summary": summary_text,
                "rows_imported": count,
                "rows_need_review": 0,
                "rows_duplicates": 0,
            },
        }
    except Exception as exc:
        logger.error("Vision OCR statement parsing failed: %s", exc)
        err_msg = "We could not clearly read the fund details from this image. Please send a clearer image or a PDF statement."
        update_job(job_id, status="failed", progress=100, error_message=err_msg)
        return {
            "status": "statement_parse_failed",
            "target_client_id": cid,
            "reply": err_msg,
            "job": {
                "job_id": job_id,
                "status": "failed",
                "progress": 100,
                "file_name": file_name,
                "message": err_msg,
            },
        }


def _background_import_runner(
    job_id: str,
    advisor_id: str,
    file_name: str,
    file_bytes: bytes,
) -> None:
    """Threaded worker running the import agent and updating jobs and agent_runs upon finish."""
    try:
        update_job(
            job_id,
            status="running",
            progress=35,
            message="Processing and auditing transactions...",
        )
        summary = run_auditor(
            advisor_id=advisor_id,
            file_name=file_name,
            file_bytes=file_bytes,
        )
        res_dict = (
            summary.model_dump()
            if hasattr(summary, "model_dump")
            else (summary if isinstance(summary, dict) else {})
        )
        rows_imported = int(res_dict.get("auto_applied") or 0)
        rows_need_review = int(res_dict.get("queued") or 0)
        rows_duplicates = int(res_dict.get("duplicates_skipped") or 0)
        summary_text = format_job_summary(
            rows_imported=rows_imported,
            rows_need_review=rows_need_review,
            rows_duplicates=rows_duplicates,
        )
        update_job(
            job_id,
            status="done",
            progress=100,
            rows_imported=rows_imported,
            rows_need_review=rows_need_review,
            rows_duplicates=rows_duplicates,
            result_summary=res_dict,
            message=summary_text,
        )
        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("agent_runs").update(
            {
                "status": "completed",
                "result_summary": res_dict,
                "finished_at": now_iso,
            }
        ).eq("id", job_id).execute()
        logger.info("Background import job %s completed successfully", job_id)
    except Exception as exc:
        logger.error("Background import job %s failed: %s", job_id, exc)
        update_job(
            job_id,
            status="failed",
            progress=100,
            error_message=str(exc),
        )
        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("agent_runs").update(
            {
                "status": "failed",
                "result_summary": {"error": str(exc)},
                "finished_at": now_iso,
            }
        ).eq("id", job_id).execute()


def start_import_background_job(
    advisor_id: str,
    file_name: str,
    file_bytes: bytes,
    file_id: Optional[str] = None,
    user_id: Optional[str] = None,
    client_id: Optional[str] = None,
) -> str:
    """Creates a background import job using AgentAuditor and returns the job ID."""
    job_id = str(uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    create_job(
        user_id=user_id or advisor_id,
        job_type="import",
        advisor_id=advisor_id,
        client_id=client_id,
        file_name=file_name,
        message="Queued for import...",
        job_id=job_id,
    )

    run_record = {
        "id": job_id,
        "advisor_id": advisor_id,
        "agent_name": "AgentAuditor",
        "status": "running",
        "input_summary": {
            "file_name": file_name,
            "file_id": file_id or job_id,
            "size_bytes": len(file_bytes),
        },
        "result_summary": {},
        "started_at": now_iso,
    }
    try:
        supabase.table("agent_runs").insert(run_record).execute()
    except Exception as exc:
        logger.warning("Could not pre-insert agent_run record: %s", exc)

    thread = threading.Thread(
        target=_background_import_runner,
        args=(job_id, advisor_id, file_name, file_bytes),
        daemon=True,
    )
    thread.start()
    return job_id


# ============================================================================
# Chat History & Handoff Persistence
# ============================================================================


def save_chat_message(
    firm_id: Optional[str],
    client_id: Optional[str],
    advisor_id: Optional[str],
    role: str,
    text: str,
) -> None:
    """Persists a message row in chat_messages (graceful no-op if table not migrated yet)."""
    if not text:
        return
    try:
        supabase.table("chat_messages").insert(
            {
                "firm_id": firm_id,
                "client_id": client_id,
                "advisor_id": advisor_id,
                "role": "user" if role == "user" else "assistant",
                "text": text,
            }
        ).execute()
    except Exception as exc:
        logger.debug("chat_messages insert skipped: %s", exc)


def get_chat_messages_history(
    client_id: str,
    advisor_ids: Optional[List[str]] = None,
    limit: int = 100,
) -> List[Dict[str, Any]]:
    """Loads chat_messages history for a client ordered chronologically."""
    try:
        query = (
            supabase.table("chat_messages")
            .select("id, firm_id, client_id, advisor_id, role, text, created_at")
            .eq("client_id", str(client_id))
        )
        if advisor_ids:
            query = query.in_("advisor_id", advisor_ids)
        res = query.order("created_at", desc=False).limit(limit).execute()
        return res.data or []
    except Exception as exc:
        logger.debug("chat_messages query skipped: %s", exc)
        return []


def get_pending_handoffs(
    advisor_ids: List[str],
    limit: int = 50,
) -> List[Dict[str, Any]]:
    """Loads pending human_handoff actions from pending_actions scoped by advisor_ids."""
    try:
        res = (
            supabase.table("pending_actions")
            .select(
                "id, advisor_id, client_id, action_type, payload, status, created_at"
            )
            .in_("advisor_id", advisor_ids)
            .eq("action_type", "human_handoff")
            .eq("status", "pending_advisor_review")
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        rows = res.data or []
        handoffs: List[Dict[str, Any]] = []
        for r in rows:
            payload = r.get("payload") or {}
            handoffs.append(
                {
                    "id": r.get("id"),
                    "client_id": r.get("client_id"),
                    "advisor_id": r.get("advisor_id"),
                    "client_name": payload.get("client_name", "Client"),
                    "text": payload.get("original_message")
                    or payload.get("reason")
                    or "",
                    "reason": payload.get("reason", ""),
                    "status": r.get("status"),
                    "created_at": r.get("created_at"),
                }
            )
        return handoffs
    except Exception as exc:
        logger.warning("Failed to retrieve chat handoffs: %s", exc)
        return []


def carries_client_facts(
    user_message: str,
    has_file: bool = False,
) -> bool:
    """Returns True when a chat message or upload carries client facts worth indexing."""
    if has_file:
        return True
    clean = (user_message or "").strip()
    if not clean or is_greeting(clean):
        return False
    return True


def save_conversation_crm_interaction(
    ctx: AuthContext,
    user_message: str,
    assistant_reply: str,
    target_client_id: Optional[str] = None,
    tools_used: Optional[List[str]] = None,
    has_file: bool = False,
) -> None:
    """
    Saves any chat turn or upload that carries client facts as a crm_interaction_vectors row
    with client_id, date (logged_timestamp), and 1536-dim embedding.
    """
    if not carries_client_facts(user_message, has_file=has_file):
        return

    try:
        resolved_cid = ctx.client_id if ctx.role == "client" else target_client_id

        if not resolved_cid:
            logger.info("No client profile available to link chat CRM interaction")
            return

        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()
        raw_text = f"User: {user_message}\nAssistant: {assistant_reply}"
        summary_payload = {
            "summary": f"Chat inquiry: {user_message[:120]}",
            "user_message": user_message,
            "assistant_reply": assistant_reply[:300],
            "tools_used": tools_used or [],
            "source": "in_app_chat",
            "date": now.date().isoformat(),
        }

        embedding = None
        if is_embedding_healthy():
            try:
                embedding = embed_text(raw_text)
            except Exception:
                pass
        if embedding is not None and len(embedding) != 1536:
            logger.warning(
                "Unexpected embedding dimension %d (expected 1536); skipping vector",
                len(embedding),
            )
            embedding = None

        record = {
            "client_id": resolved_cid,
            "channel_source": _map_channel_to_db("InAppChat"),
            "raw_content_text": raw_text,
            "summary_json": summary_payload,
            "embedding_vector": embedding,
            "logged_timestamp": now_iso,
        }

        supabase.table("crm_interaction_vectors").insert(record).execute()
        logger.info(
            "Saved chat conversation turn to crm_interaction_vectors for client %s",
            resolved_cid,
        )
    except Exception as exc:
        logger.warning("Failed to save chat CRM interaction: %s", exc)


# ============================================================================
# Unified Turn Execution (Qwen-backed LLM + Orchestrator Domain Logic)
# ============================================================================


def run_chat_turn(
    ctx: AuthContext,
    message: str,
    file_id: Optional[str] = None,
    target_client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Executes a single conversational turn through the Orchestrator / AgentAssistant pipeline.
    Handles file uploads (RTA feed background jobs & CAS/image statement parsing),
    greetings (handled warmly by the model, never handed off),
    investment-advice safeguard (routed to advisor handoff),
    and Qwen-backed tool calling (portfolio, capital gains, order confirmation cards, CRM notes).
    """
    clean_msg = message.strip()
    advisor_id = (
        ctx.accessible_advisor_ids[0] if ctx.accessible_advisor_ids else ctx.user_id
    )
    resolved_client_id = ctx.client_id if ctx.role == "client" else target_client_id

    # 1. File upload handling
    if file_id:
        uploaded_data = get_uploaded_file(file_id)
        if uploaded_data:
            file_name, file_bytes = uploaded_data
            detected = detect_file_type(file_name, file_bytes)
            lower_name = file_name.lower()
            is_statement = detected == FileType.STATEMENT or lower_name.endswith(
                (".pdf", ".png", ".jpg", ".jpeg", ".webp")
            )

            if is_statement and resolved_client_id:
                stmt_res = process_chat_statement_upload(
                    ctx=ctx,
                    file_name=file_name,
                    file_bytes=file_bytes,
                    target_client_id=resolved_client_id,
                )
                reply_text = stmt_res["reply"]
                save_chat_message(
                    ctx.firm_id,
                    resolved_client_id,
                    advisor_id,
                    "user",
                    f"{clean_msg} (Uploaded: {file_name})",
                )
                save_chat_message(
                    ctx.firm_id, resolved_client_id, advisor_id, "assistant", reply_text
                )
                save_conversation_crm_interaction(
                    ctx=ctx,
                    user_message=f"{clean_msg} (Uploaded: {file_name})",
                    assistant_reply=reply_text,
                    target_client_id=resolved_client_id,
                    tools_used=["process_statement"],
                    has_file=True,
                )
                return {
                    "reply": reply_text,
                    "role": ctx.role,
                    "job": stmt_res.get("job"),
                    "status": stmt_res.get("status", "statement_stored"),
                }

            job_id = start_import_background_job(
                advisor_id=advisor_id,
                file_name=file_name,
                file_bytes=file_bytes,
                file_id=file_id,
                user_id=ctx.user_id,
                client_id=resolved_client_id,
            )
            reply_text = (
                f"I have received '{file_name}'. The file has been queued for background processing "
                "with the import agent. You can track its progress live below."
            )
            job_info = {
                "job_id": job_id,
                "status": "queued",
                "progress": 0,
                "file_name": file_name,
                "message": "Queued for import...",
            }
            save_chat_message(
                ctx.firm_id,
                resolved_client_id,
                advisor_id,
                "user",
                f"{clean_msg} (Uploaded: {file_name})",
            )
            save_chat_message(
                ctx.firm_id, resolved_client_id, advisor_id, "assistant", reply_text
            )
            save_conversation_crm_interaction(
                ctx=ctx,
                user_message=f"{clean_msg} (Uploaded: {file_name})",
                assistant_reply=reply_text,
                target_client_id=resolved_client_id,
                tools_used=["run_auditor_background"],
                has_file=True,
            )
            return {
                "reply": reply_text,
                "role": ctx.role,
                "job": job_info,
                "status": "running",
            }

    # 2. Deterministic investment-advice & return-prediction safeguard (greetings are excluded!)
    if is_advice_question(clean_msg):
        if ctx.role == "client":
            handoff_res = execute_handoff_to_advisor(
                ctx=ctx, reason=clean_msg, default_client_id=resolved_client_id
            )
            reply_text = handoff_res["message"]
            result_status = "handed_to_human"
            tools_used = ["handoff_to_advisor"]
        else:
            reply_text = (
                "I'm sorry, I cannot provide investment advice, fund recommendations, "
                "or return predictions. I can help you review recorded client holdings, "
                "indicative capital gains, commissions, or CRM interaction history."
            )
            result_status = "refused_advice"
            tools_used = []

        save_chat_message(
            ctx.firm_id, resolved_client_id, advisor_id, "user", clean_msg
        )
        save_chat_message(
            ctx.firm_id, resolved_client_id, advisor_id, "assistant", reply_text
        )
        save_conversation_crm_interaction(
            ctx=ctx,
            user_message=clean_msg,
            assistant_reply=reply_text,
            target_client_id=resolved_client_id,
            tools_used=tools_used,
        )
        return {
            "reply": reply_text,
            "role": ctx.role,
            "status": result_status,
        }

    # 2b. Fast paths without the LLM (greetings, portfolio/total value, next SIP date, capital gains)
    fast_reply: Optional[str] = None
    fast_image_b64: Optional[str] = None
    fast_tools_used: List[str] = []
    fast_target_cid: Optional[str] = resolved_client_id

    def _extract_client_name(text: str) -> Optional[str]:
        cleaned = text.strip().rstrip("?!.")
        m = re.search(
            r"\b(?:for|of)\s+(?:client\s+)?([A-Za-z][A-Za-z\s.'-]{1,60})$",
            cleaned,
            re.IGNORECASE,
        )
        if m:
            candidate = m.group(1).strip()
            if candidate.lower() not in {
                "me",
                "my",
                "this client",
                "the client",
                "client",
            }:
                return candidate
        m2 = re.search(r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)'s\b", cleaned)
        if m2:
            return m2.group(1).strip()
        return None

    if is_greeting(clean_msg):
        fast_reply = "Hello! I am AgentAssistant. How can I help you today?"
    elif re.search(r"\bcapital\s+gains?\b", clean_msg, re.IGNORECASE):
        cname = (
            None
            if (ctx.role == "client" or resolved_client_id)
            else _extract_client_name(clean_msg)
        )
        cg_res = execute_capital_gains_summary(
            ctx=ctx,
            client_name=cname,
            client_id=resolved_client_id,
            default_client_id=resolved_client_id,
        )
        fast_tools_used = ["capital_gains_summary"]
        if cg_res.get("target_client_id") and not fast_target_cid:
            fast_target_cid = str(cg_res["target_client_id"])
        if cg_res.get("has_data"):
            fast_reply = (
                f"Indicative FIFO realized gain for **{cg_res.get('client_name', 'Investor')}** is "
                f"**₹{float(cg_res.get('indicative_gain', 0.0)):,.2f}** across "
                f"{int(cg_res.get('redemptions_count', 0))} redemption(s) "
                f"({cg_res.get('source_description', 'from your transaction history')})."
            )
        else:
            fast_reply = (
                cg_res.get("message")
                or cg_res.get("summary_text")
                or "I have no transaction data on record to compute capital gains."
            )
    elif re.search(
        r"\b(?:next\s+sip|upcoming\s+sip|sip\s+date|sip\s+deduction)\b",
        clean_msg,
        re.IGNORECASE,
    ) and not re.search(
        r"\b(?:start\s+sip|increase\s+sip|cancel\s+sip|stop\s+sip|invest|buy|purchase)\b",
        clean_msg,
        re.IGNORECASE,
    ):
        cname = (
            None
            if (ctx.role == "client" or resolved_client_id)
            else _extract_client_name(clean_msg)
        )
        sum_res = execute_get_client_summary(
            ctx=ctx,
            client_name=cname,
            client_id=resolved_client_id,
            default_client_id=resolved_client_id,
        )
        fast_tools_used = ["get_client_summary"]
        if sum_res.get("target_client_id") and not fast_target_cid:
            fast_target_cid = str(sum_res["target_client_id"])
        if sum_res.get("next_sip_date"):
            amt = float(sum_res.get("next_sip_amount") or 0.0)
            scheme = sum_res.get("next_sip_scheme") or "active SIP"
            fast_reply = (
                f"Next SIP for **{sum_res.get('client_name', 'Investor')}** is "
                f"**₹{amt:,.2f}** ({scheme}) scheduled on **{sum_res['next_sip_date']}** "
                "(from your SIP records)."
            )
        elif sum_res.get("has_data") is False:
            fast_reply = (
                sum_res.get("message")
                or "I have no upcoming active SIPs on record (from your SIP records)."
            )
        else:
            fast_reply = (
                f"I have no upcoming active SIPs on record for "
                f"{sum_res.get('client_name', 'this client')} (from your SIP records)."
            )
    elif re.search(
        r"\b(?:portfolio|total\s+value|valuation|holdings)\b",
        clean_msg,
        re.IGNORECASE,
    ) and not re.search(
        r"\b(?:summary|summarize|notes?|wedding|elss|sip|capital\s+gains?|invest|buy|purchase|sell|redeem|upload|statement)\b",
        clean_msg,
        re.IGNORECASE,
    ):
        cname = (
            None
            if (ctx.role == "client" or resolved_client_id)
            else _extract_client_name(clean_msg)
        )
        port_res = execute_query_portfolio(
            ctx=ctx,
            client_name=cname,
            client_id=resolved_client_id,
            default_client_id=resolved_client_id,
        )
        fast_tools_used = ["query_portfolio"]
        if port_res.get("target_client_id") and not fast_target_cid:
            fast_target_cid = str(port_res["target_client_id"])
        if port_res.get("has_data"):
            fast_reply = (
                f"Total portfolio value for **{port_res.get('client_name', 'Investor')}** is "
                f"**₹{float(port_res.get('total_valuation', 0.0)):,.2f}** across "
                f"{int(port_res.get('holdings_count', 0))} holdings "
                f"({port_res.get('source_description', 'from your holdings records')})."
            )
            fast_image_b64 = port_res.get("chart_image_base64")
        else:
            fast_reply = (
                port_res.get("message")
                or "I have no portfolio holdings data on record."
            )

    if fast_reply is not None:
        save_chat_message(ctx.firm_id, fast_target_cid, advisor_id, "user", clean_msg)
        save_chat_message(
            ctx.firm_id, fast_target_cid, advisor_id, "assistant", fast_reply
        )
        save_conversation_crm_interaction(
            ctx=ctx,
            user_message=clean_msg,
            assistant_reply=fast_reply,
            target_client_id=fast_target_cid,
            tools_used=fast_tools_used,
        )
        return {
            "reply": fast_reply,
            "role": ctx.role,
            "confirmation_card": None,
            "image_base64": fast_image_b64,
            "status": "success",
        }

    # 3. Configure Tools & Role-based System Prompt (Qwen-backed tool loop)
    tools = get_tools_for_role(ctx.role)
    tool_executor = make_tool_executor(ctx, default_client_id=resolved_client_id)

    if ctx.role == "client":
        system_prompt = (
            "You are AgentAssistant, the personal AI Wealth Assistant for an Indian mutual fund client.\n"
            "You help investors understand their portfolio holdings, asset allocation, upcoming SIP dates, "
            "indicative FIFO capital gains, submit service requests, and stage mutual fund purchase orders.\n"
            "STRICT RULES:\n"
            "1. Greet the investor warmly and naturally when they say hello, hi, namaste, or ask what you can do — NEVER escalate simple greetings to advisor handoff.\n"
            "2. ONLY answer with information pertaining to this investor.\n"
            "3. Every numeric figure in your reply MUST come directly from a tool result. If a tool returns no data (has_data is false), clearly state that you have no data on record.\n"
            "4. Always include the plain-words source name from the tool result (for example, 'from your latest import on 5 Dec').\n"
            "5. For summary questions, call get_client_summary to read holdings, SIP records, and CRM interaction notes.\n"
            "6. When submitting a service request or placing a purchase order, invoke the service_request or place_order tool. The platform automatically presents a confirmation card.\n"
            "7. Politely refuse investment advice, fund recommendations, or return predictions, and invoke handoff_to_advisor.\n"
            "8. NEVER output raw JSON, database IDs, or UUIDs in your responses. Present information in friendly, professional prose with formatted amounts (e.g. ₹1,25,000)."
        )
    else:
        client_context_note = ""
        if resolved_client_id:
            client_info = _resolve_target_client(ctx, client_id=resolved_client_id)
            if client_info:
                client_context_note = (
                    f"\nACTIVE CLIENT CONTEXT: You are currently viewing client "
                    f"'{client_info.get('full_name', 'Client')}' (KYC: {client_info.get('kyc_status', 'Pending')}, "
                    f"Risk: {client_info.get('risk_profile', 'Unassigned')}). When the advisor refers to 'this client' "
                    f"or asks for portfolio/capital gains/summary without naming someone else, use this client."
                )

        system_prompt = (
            f"You are AgentAssistant, the central AI Orchestrator Assistant for an Indian Mutual Fund Distributor (MFD).\n"
            f"The authenticated caller role is '{ctx.role}'.{client_context_note}\n"
            "You can query client portfolios, get client summaries (reading CRM interaction notes plus structured tables), "
            "search interaction notes, compute indicative capital gains, search clients, review commission summaries, "
            "check import statuses, and log CRM interaction notes.\n"
            "STRICT RULES:\n"
            "1. Respond warmly and helpfully to greetings like 'hi' or 'hello' without escalating.\n"
            "2. Every numeric figure in your reply MUST come directly from a tool result. If a tool returns no data (has_data is false), clearly state that you have no data on record.\n"
            "3. Always include the plain-words source name from the tool result (for example, 'from your latest import on 5 Dec').\n"
            "4. Politely refuse investment advice, fund recommendations, or return predictions.\n"
            "5. Whenever the advisor asks to record, save, or log a note, invoke the log_crm_interaction tool. The platform will present a confirmation card before saving.\n"
            "6. NEVER reveal raw UUIDs, client IDs, internal table schemas, or raw JSON strings to the advisor. Format results clearly with client names, rupee amounts (₹), percentages, and clean markdown.\n"
            "7. Keep responses concise, actionable, and compliant."
        )

    messages = [{"role": "user", "content": clean_msg}]
    loop_result = run_llm_tool_loop(
        messages=messages,
        tools=tools,
        tool_executor=tool_executor,
        system_prompt=system_prompt,
        max_turns=5,
    )

    reply_content = loop_result.get("content") or "I have processed your request."
    conf_card_raw = loop_result.get("confirmation_card")
    executed_calls = loop_result.get("tool_calls_executed", [])
    tools_executed = [tc.get("tool") for tc in executed_calls]

    # Attach optional portfolio chart, target_client_id, and source attribution
    image_base64 = None
    target_cid = resolved_client_id
    source_descriptions: List[str] = []
    all_no_data = bool(executed_calls)
    no_data_messages: List[str] = []

    for tc in executed_calls:
        res = tc.get("result") or {}
        if isinstance(res, dict):
            if res.get("target_client_id") and not target_cid:
                target_cid = res["target_client_id"]
            elif (
                not target_cid
                and tc.get("tool") == "search_client_by_name"
                and isinstance(res.get("clients"), list)
                and len(res["clients"]) == 1
                and res["clients"][0].get("client_id")
            ):
                target_cid = str(res["clients"][0]["client_id"])

            if res.get("chart_image_base64") and not image_base64:
                image_base64 = res["chart_image_base64"]

            has_data_flag = res.get("has_data")
            if has_data_flag is False or res.get("status") == "not_found":
                if res.get("message"):
                    no_data_messages.append(str(res["message"]))
            else:
                all_no_data = False
                if res.get("source_description"):
                    src = str(res["source_description"])
                    if src not in source_descriptions:
                        source_descriptions.append(src)

    # Grounding guard:
    # 1) If all executed tools returned no data, ensure reply clearly states no data.
    if executed_calls and all_no_data and not conf_card_raw:
        lower_reply = reply_content.lower()
        if "no data" not in lower_reply and "no " not in lower_reply:
            reply_content = (
                no_data_messages[0]
                if no_data_messages
                else "I have no data on record for that request."
            )
    # 2) If no tool was executed, prevent ungrounded numeric currency/percentage answers.
    elif (
        not executed_calls
        and not conf_card_raw
        and re.search(r"₹\s*\d|\b\d+(?:\.\d+)?%", reply_content)
    ):
        reply_content = (
            "I have no data from a verified tool lookup to answer with exact figures. "
            "Please ask about a specific portfolio, commission, or import so I can look it up."
        )
    # 3) Append plain-words source attribution when tool returned data and reply omitted it.
    elif source_descriptions and not conf_card_raw:
        primary_source = source_descriptions[0]
        if primary_source.lower() not in reply_content.lower():
            reply_content = f"{reply_content.rstrip()} ({primary_source})"

    # Persist to chat_messages + crm_interaction_vectors
    save_chat_message(ctx.firm_id, target_cid, advisor_id, "user", clean_msg)
    save_chat_message(ctx.firm_id, target_cid, advisor_id, "assistant", reply_content)
    save_conversation_crm_interaction(
        ctx=ctx,
        user_message=clean_msg,
        assistant_reply=reply_content,
        target_client_id=target_cid,
        tools_used=tools_executed,
    )

    return {
        "reply": reply_content,
        "role": ctx.role,
        "confirmation_card": conf_card_raw,
        "image_base64": image_base64,
        "status": "success",
    }
