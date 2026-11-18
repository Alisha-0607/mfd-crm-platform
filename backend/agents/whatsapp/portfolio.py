"""Portfolio valuation, external holdings aggregation, and PNG chart generation."""

import io
import logging
from typing import Any, Dict, List, Optional, Tuple

from app.db import supabase

logger = logging.getLogger(__name__)


def fetch_client_portfolio_data(client_id: str) -> Dict[str, Any]:
    """
    Fetches consolidated portfolio holdings:
    1. Advisory holdings from mutual_fund_holdings
    2. External statement holdings from external_holdings
    """
    # 1. Advisory holdings
    advisory_holdings: List[Dict[str, Any]] = []
    advisory_total = 0.0
    try:
        adv_res = (
            supabase.table("mutual_fund_holdings")
            .select(
                "holding_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav"
            )
            .eq("client_id", str(client_id))
            .execute()
        )
        if adv_res.data:
            for row in adv_res.data:
                units = float(row.get("total_units") or 0.0)
                nav = float(row.get("current_nav") or 0.0)
                val = units * nav
                advisory_total += val
                advisory_holdings.append(
                    {
                        "scheme_name": row.get("scheme_name", "Unknown Scheme"),
                        "folio_number": row.get("folio_number", "-"),
                        "isin": row.get("isin", "-"),
                        "units": units,
                        "nav": nav,
                        "value": val,
                        "type": "advisory",
                    }
                )
    except Exception as exc:
        logger.warning(
            "Failed to fetch advisory holdings for client %s: %s", client_id, exc
        )

    # 2. External holdings
    external_holdings: List[Dict[str, Any]] = []
    external_total = 0.0
    try:
        ext_res = (
            supabase.table("external_holdings")
            .select(
                "id, folio_number, isin, scheme_name, units, value, source, as_of_date"
            )
            .eq("client_id", str(client_id))
            .execute()
        )
        if ext_res.data:
            for row in ext_res.data:
                val = float(row.get("value") or 0.0)
                units = float(row.get("units") or 0.0)
                external_total += val
                external_holdings.append(
                    {
                        "scheme_name": row.get("scheme_name", "Unknown Scheme"),
                        "folio_number": row.get("folio_number", "-"),
                        "isin": row.get("isin", "-"),
                        "units": units,
                        "value": val,
                        "source": row.get("source", "External"),
                        "as_of_date": row.get("as_of_date"),
                        "type": "external",
                    }
                )
    except Exception as exc:
        logger.warning(
            "Failed to fetch external holdings for client %s: %s", client_id, exc
        )

    combined_total = advisory_total + external_total

    return {
        "advisory_holdings": advisory_holdings,
        "advisory_total": advisory_total,
        "external_holdings": external_holdings,
        "external_total": external_total,
        "combined_total": combined_total,
    }


def format_portfolio_summary_text(
    data: Dict[str, Any], client_name: str = "Client"
) -> str:
    """Formats portfolio summary text in professional WhatsApp markdown."""
    adv_total = data["advisory_total"]
    ext_total = data["external_total"]
    comb_total = data["combined_total"]
    adv_list = data["advisory_holdings"]
    ext_list = data["external_holdings"]

    lines = [
        f"📊 *Portfolio Valuation for {client_name}*",
        f"💰 *Total Combined Value: ₹{comb_total:,.2f}*",
        "",
        f"🏦 *Advisory Holdings ({len(adv_list)} funds)* — Total: *₹{adv_total:,.2f}*",
    ]

    if adv_list:
        for h in adv_list[:8]:  # Show top holdings
            lines.append(
                f" • {h['scheme_name']}: {h['units']:.2f} units (₹{h['value']:,.2f})"
            )
        if len(adv_list) > 8:
            lines.append(f" • _...and {len(adv_list) - 8} more schemes_")
    else:
        lines.append(" • _No advisory holdings recorded._")

    lines.append("")
    lines.append(
        f"📂 *External Holdings ({len(ext_list)} funds)* — Total: *₹{ext_total:,.2f}*"
    )
    if ext_list:
        for h in ext_list[:8]:
            lines.append(
                f" • {h['scheme_name']}: {h['units']:.2f} units (₹{h['value']:,.2f}) [{h.get('source', 'CAS')}]"
            )
        if len(ext_list) > 8:
            lines.append(f" • _...and {len(ext_list) - 8} more schemes_")
    else:
        lines.append(" • _No external statements uploaded yet._")

    lines.append("")
    lines.append(
        "ℹ️ _Values are calculated from latest recorded NAVs. Reply 'statement' to upload additional holding statements._"
    )

    return "\n".join(lines)


def generate_portfolio_chart_png(data: Dict[str, Any]) -> Optional[bytes]:
    """
    Generates a PNG portfolio asset distribution chart using matplotlib Agg backend.
    Returns PNG bytes or None if generation fails or no holdings exist.
    WhatsApp does NOT support SVG; only PNG/JPEG.
    """
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        all_holdings = data.get("advisory_holdings", []) + data.get(
            "external_holdings", []
        )
        if not all_holdings:
            return None

        # Sort and take top 6 holdings + Others
        sorted_holdings = sorted(
            all_holdings, key=lambda x: x.get("value", 0.0), reverse=True
        )
        top = sorted_holdings[:5]
        others_val = sum(x.get("value", 0.0) for x in sorted_holdings[5:])

        labels = [
            h["scheme_name"][:22] + ("..." if len(h["scheme_name"]) > 22 else "")
            for h in top
        ]
        values = [h.get("value", 0.0) for h in top]

        if others_val > 0:
            labels.append("Others")
            values.append(others_val)

        if sum(values) <= 0:
            return None

        fig, ax = plt.subplots(figsize=(6, 4), dpi=150)
        colors = ["#1b72e8", "#34a853", "#fbbc04", "#ea4335", "#9c27b0", "#607d8b"]
        wedges, texts, autotexts = ax.pie(
            values,
            labels=labels,
            autopct="%1.1f%%",
            startangle=140,
            colors=colors[: len(values)],
            textprops={"fontsize": 8},
        )
        for at in autotexts:
            at.set_fontsize(7)

        ax.set_title(
            "Portfolio Allocation Breakdown", fontsize=10, weight="bold", pad=12
        )
        plt.tight_layout()

        buf = io.BytesIO()
        plt.savefig(buf, format="png", bbox_inches="tight")
        plt.close(fig)
        buf.seek(0)
        return buf.getvalue()

    except Exception as exc:
        logger.warning(
            "Matplotlib chart generation failed, falling back to text-only: %s", exc
        )
        return None
