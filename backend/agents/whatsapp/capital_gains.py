"""Indicative FIFO realized capital gains calculation and advisor notification."""

from collections import deque
import logging
from typing import Any, Dict, List, Tuple

from app.db import supabase

logger = logging.getLogger(__name__)


def compute_fifo_realized_gains(client_id: str) -> Tuple[float, int]:
    """
    Computes indicative realized gains using First-In, First-Out (FIFO) matching.
    Strictly indicative; performs NO tax computation and NO tax advice.
    Returns (total_indicative_gain, redemptions_processed_count).
    """
    try:
        tx_res = (
            supabase.table("transactions")
            .select(
                "txn_id, folio_number, isin, txn_type, units, amount, nav, txn_date"
            )
            .eq("client_id", str(client_id))
            .order("txn_date", desc=False)
            .execute()
        )
        transactions = tx_res.data or []
    except Exception as exc:
        logger.warning("Failed to fetch transactions for client %s: %s", client_id, exc)
        return 0.0, 0

    if not transactions:
        return 0.0, 0

    # Group transactions by ISIN
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for tx in transactions:
        isin = tx.get("isin", "UNKNOWN")
        grouped.setdefault(isin, []).append(tx)

    total_realized_gain = 0.0
    redemptions_count = 0

    buy_types = {"purchase", "sip", "switch_in", "dividend_reinvestment", "buy"}
    sell_types = {"redemption", "sell", "switch_out"}

    for isin, txns in grouped.items():
        buy_queue: deque[Dict[str, float]] = deque()

        for tx in txns:
            raw_type = str(tx.get("txn_type", "")).strip().lower().replace(" ", "_")
            units = abs(float(tx.get("units") or 0.0))
            nav = float(tx.get("nav") or 0.0)
            amount = float(tx.get("amount") or 0.0)
            if nav <= 0 and units > 0 and amount > 0:
                nav = amount / units

            is_sell = any(st in raw_type for st in sell_types)
            is_buy = any(bt in raw_type for bt in buy_types) or (
                not is_sell and units > 0
            )

            if is_buy and not is_sell:
                if units > 0:
                    buy_queue.append({"units": units, "nav": nav})
            elif is_sell:
                redemptions_count += 1
                remaining_sell_units = units
                while remaining_sell_units > 0 and buy_queue:
                    earliest_buy = buy_queue[0]
                    avail_units = earliest_buy["units"]
                    buy_nav = earliest_buy["nav"]

                    if avail_units <= remaining_sell_units:
                        matched = avail_units
                        buy_queue.popleft()
                        remaining_sell_units -= matched
                    else:
                        matched = remaining_sell_units
                        earliest_buy["units"] -= matched
                        remaining_sell_units = 0.0

                    realized = (nav - buy_nav) * matched
                    total_realized_gain += realized

    return total_realized_gain, redemptions_count


def flag_capital_gains_request_for_advisor(
    advisor_id: str,
    client_id: str,
    client_name: str,
    indicative_gain: float,
) -> None:
    """
    Flags the capital gains statement request in the system for advisor follow-up.
    """
    logger.info(
        "Flagging capital gains request for advisor %s, client %s (Gain: ₹%.2f)",
        advisor_id,
        client_id,
        indicative_gain,
    )
    try:
        opp_record = {
            "advisor_id": str(advisor_id),
            "client_id": str(client_id),
            "opportunity_type": "capital_gains_statement_request",
            "reason": f"Client {client_name} requested a Capital Gains statement via WhatsApp (Indicative FIFO gain: ₹{indicative_gain:,.2f}).",
            "suggested_message": f"Hello {client_name}, I have noted your request for a capital gains statement. I will share the statement with you shortly. Any figures shown so far are indicative only.",
            "status": "new",
        }
        supabase.table("opportunities").insert(opp_record).execute()
    except Exception as exc:
        logger.warning(
            "Could not persist advisor opportunity for capital gains request: %s", exc
        )


def format_capital_gains_response_text(
    indicative_gain: float,
    redemptions_count: int,
    client_name: str = "Client",
) -> str:
    """
    Formats compliant response for capital gains inquiry:
    - Provides indicative realized gain based on FIFO
    - States strictly that no tax computation or tax advice is provided
    - Informs that advisor will share the CAMS/KFintech capital gains statement
    """
    gain_prefix = "+" if indicative_gain >= 0 else "-"
    formatted_gain = f"₹{abs(indicative_gain):,.2f}"

    lines = [
        f"📑 *Indicative Capital Gains Summary for {client_name}*",
        "",
        f"• *Indicative Realized Gains (FIFO):* *{gain_prefix}{formatted_gain}*",
        f"• *Historical Redemptions Evaluated:* {redemptions_count} transaction(s)",
        "",
        "⚠️ *Important Regulatory & Tax Notice:*",
        "This figure is purely an *indicative calculation* based on FIFO purchase matching. It *does not constitute tax computation or tax advice*, and does not account for indexation, grandfathering (LTCG under Section 112A), or applicable surcharges.",  # noqa: E501
        "",
        "📌 *Next Step:*",
        "We have flagged this request for your advisor, who will review your portfolio and share your *CAMS/KFintech Capital Gains Statement* directly with you.",
    ]
    return "\n".join(lines)
