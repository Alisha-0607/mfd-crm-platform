"""Commission calculation engine for upfront, trail, clawback, and commission leakage."""

from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple


def calculate_commissions_for_txns(
    advisor_id: str,
    applied_txns: List[Dict[str, Any]],
    rules_by_amc: Dict[str, Dict[str, Any]],
    holdings_snapshot: Dict[Tuple[str, str, str], Dict[str, Any]],
    past_purchases: List[Dict[str, Any]],
    tolerance: float = 2.0,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Dict[str, float]]:
    """
    Computes upfront, trail, clawback commissions and identifies commission leaks.
    Returns:
    - commission_records: List of records to insert into commission_records table
    - leak_review_items: List of commission leak items to insert into review_queue
    - totals_summary: Dict of aggregated commission amounts
    """
    records_to_insert = []
    leak_review_items = []

    total_upfront = 0.0
    total_trail = 0.0
    total_clawback = 0.0
    total_leaks = 0

    for txn in applied_txns:
        txn_id = txn.get("txn_id")
        client_id = txn.get("client_id") or txn.get("matched_client_id")
        folio = txn.get("folio_number", "")
        isin = txn.get("isin", "")
        amc_code = txn.get("amc_code", "OTHER_MF")
        txn_type = txn.get("txn_type", "PURCHASE")
        amount = float(txn.get("amount", 0.0))
        units = float(txn.get("units", 0.0))
        nav = float(txn.get("nav", 0.0))
        brokerage_reported = txn.get("brokerage_amount")

        # Parse date
        txn_date_str = txn.get("txn_date", "")
        try:
            txn_date = datetime.fromisoformat(txn_date_str.replace("Z", "+00:00"))
        except Exception:
            txn_date = datetime.now()
        period = txn_date.strftime("%Y-%m")

        # Resolve commission rule for this AMC
        rule = (
            rules_by_amc.get(amc_code)
            or rules_by_amc.get("DEFAULT")
            or {
                "upfront_pct": 0.50,
                "trail_pct_annual": 0.75,
                "clawback_window_days": 365,
            }
        )

        upfront_pct = float(rule.get("upfront_pct", 0.0))
        trail_pct_annual = float(rule.get("trail_pct_annual", 0.0))
        clawback_days = int(rule.get("clawback_window_days", 365))

        expected_commission = 0.0

        # 1. Upfront commission on Purchases / SIPs
        if txn_type in ("PURCHASE", "SIP"):
            upfront_amt = round(amount * (upfront_pct / 100.0), 2)
            expected_commission = upfront_amt
            if upfront_amt > 0:
                total_upfront += upfront_amt
                records_to_insert.append(
                    {
                        "advisor_id": advisor_id,
                        "txn_id": txn_id,
                        "commission_type": "upfront",
                        "amount": upfront_amt,
                        "period": period,
                    }
                )

        # 2. Monthly trail commission on updated holding value
        holding_key = (str(client_id), folio, isin)
        holding_data = holdings_snapshot.get(holding_key, {})
        holding_units = float(holding_data.get("total_units", units))
        holding_val = round(holding_units * nav, 2)
        if holding_val > 0 and trail_pct_annual > 0:
            monthly_trail = round((holding_val * (trail_pct_annual / 100.0)) / 12.0, 2)
            if monthly_trail > 0:
                total_trail += monthly_trail
                records_to_insert.append(
                    {
                        "advisor_id": advisor_id,
                        "txn_id": txn_id,
                        "commission_type": "trail",
                        "amount": monthly_trail,
                        "period": period,
                    }
                )

        # 3. Clawback calculation on Redemptions within clawback window
        if txn_type in ("REDEMPTION", "SWITCH_OUT"):
            # Check if any prior purchase exists within clawback window
            prior_within_window = False
            for p in past_purchases:
                if (
                    str(p.get("client_id")) == str(client_id)
                    and p.get("folio_number") == folio
                    and p.get("isin") == isin
                ):
                    p_date_str = p.get("txn_date", "")
                    try:
                        p_date = datetime.fromisoformat(
                            p_date_str.replace("Z", "+00:00")
                        )
                        delta_days = (txn_date - p_date).days
                        if 0 <= delta_days <= clawback_days:
                            prior_within_window = True
                            break
                    except Exception:
                        pass

            if prior_within_window:
                clawback_amt = round(amount * (upfront_pct / 100.0), 2)
                if clawback_amt > 0:
                    total_clawback += clawback_amt
                    records_to_insert.append(
                        {
                            "advisor_id": advisor_id,
                            "txn_id": txn_id,
                            "commission_type": "clawback",
                            "amount": clawback_amt,
                            "period": period,
                        }
                    )

        # 4. Commission leakage check
        if brokerage_reported is not None and float(brokerage_reported) > 0:
            reported_val = float(brokerage_reported)
            diff = abs(reported_val - expected_commission)
            if diff > tolerance:
                total_leaks += 1
                leak_review_items.append(
                    {
                        "source_table": "commission_records",
                        "source_id": txn_id,
                        "reason": (
                            f"Commission leak detected: RTA reported brokerage Rs {reported_val:.2f} "
                            f"differs from calculated commission Rs {expected_commission:.2f} "
                            f"(diff: Rs {reported_val - expected_commission:+.2f})"
                        ),
                        "confidence": 100.0,
                        "status": "pending",
                        "advisor_id": advisor_id,
                        "payload": {
                            "reported_brokerage": reported_val,
                            "calculated_brokerage": expected_commission,
                            "difference": round(reported_val - expected_commission, 2),
                            "folio_number": folio,
                            "isin": isin,
                            "amc_code": amc_code,
                        },
                    }
                )

    totals = {
        "upfront": round(total_upfront, 2),
        "trail": round(total_trail, 2),
        "clawback": round(total_clawback, 2),
        "commission_leaks": total_leaks,
    }
    return records_to_insert, leak_review_items, totals
