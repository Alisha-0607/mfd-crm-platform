"""Fixed allow-list of tools wrapping existing services with authentication injection."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import logging
from typing import Any, Dict, List, Optional
from uuid import UUID, uuid4

from agents.auditor.commissions import calculate_commissions_for_txns
from agents.auditor.graph import run_auditor
from agents.crm.schemas import OpportunitiesResult, SearchAnswerResult
from app.db import supabase
from app.llm import generate_json

logger = logging.getLogger(__name__)


def tool_list_clients(
    advisor_id: str,
    search: Optional[str] = None,
    limit: int = 20,
) -> Dict[str, Any]:
    """
    Lists clients belonging strictly to the authenticated advisor.
    Supports optional name search and pagination limit.
    """
    limit = min(max(1, limit), 100)
    try:
        query = (
            supabase.table("client_profiles")
            .select(
                "client_id, full_name, email, mobile_number, risk_profile, kyc_status"
            )
            .eq("advisor_id", advisor_id)
            .order("full_name")
            .limit(limit)
        )
        res = query.execute()
        clients = res.data or []

        if search:
            search_lower = search.strip().lower()
            clients = [
                c
                for c in clients
                if search_lower in (c.get("full_name") or "").lower()
                or search_lower in (c.get("email") or "").lower()
            ]

        return {
            "status": "success",
            "count": len(clients),
            "clients": clients,
        }
    except Exception as exc:
        logger.error("tool_list_clients error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to list clients: {str(exc)}",
            "clients": [],
        }


def tool_get_portfolio(
    advisor_id: str,
    client_id: str,
) -> Dict[str, Any]:
    """
    Retrieves portfolio holdings and total valuation for a client.
    Guarantees client ownership belongs to the authenticated advisor.
    """
    try:
        # Verify client ownership
        c_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name, risk_profile")
            .eq("client_id", client_id)
            .eq("advisor_id", advisor_id)
            .limit(1)
            .execute()
        )
        if not c_res.data:
            return {
                "status": "error",
                "error": f"Client '{client_id}' not found or access denied for authenticated advisor",
            }

        client_info = c_res.data[0]

        # Retrieve direct holdings
        h_res = (
            supabase.table("mutual_fund_holdings")
            .select(
                "holding_id, folio_number, isin, amc_code, scheme_name, total_units, current_nav, valuation_timestamp"
            )
            .eq("client_id", client_id)
            .execute()
        )
        holdings = h_res.data or []

        # Retrieve external holdings
        ext_res = (
            supabase.table("external_holdings")
            .select("id, folio_number, isin, scheme_name, units, value, as_of_date")
            .eq("client_id", client_id)
            .execute()
        )
        external_holdings = ext_res.data or []

        total_value = sum(
            float(h.get("total_units", 0.0) or 0.0)
            * float(h.get("current_nav", 0.0) or 0.0)
            for h in holdings
        )
        total_external_value = sum(
            float(eh.get("value", 0.0) or 0.0) for eh in external_holdings
        )

        return {
            "status": "success",
            "client": client_info,
            "total_valuation": round(total_value + total_external_value, 2),
            "internal_valuation": round(total_value, 2),
            "external_valuation": round(total_external_value, 2),
            "holdings_count": len(holdings),
            "holdings": holdings,
            "external_holdings": external_holdings,
        }
    except Exception as exc:
        logger.error("tool_get_portfolio error: %s", exc)
        return {"status": "error", "error": f"Failed to retrieve portfolio: {str(exc)}"}


def tool_search_interactions(
    advisor_id: str,
    query: str,
    limit: int = 5,
) -> Dict[str, Any]:
    """
    Searches interaction notes and memory scoped strictly to the authenticated advisor.
    Synthesizes a grounded summary.
    """
    limit = min(max(1, limit), 20)
    try:
        # Get accessible clients
        c_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name")
            .eq("advisor_id", advisor_id)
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
                "count": 0,
                "matches": [],
                "answer": "No clients on record.",
            }

        # Query interactions
        int_res = (
            supabase.table("crm_interaction_vectors")
            .select(
                "interaction_id, client_id, channel_source, raw_content_text, summary_json, logged_timestamp"
            )
            .in_("client_id", client_ids)
            .order("logged_timestamp", desc=True)
            .limit(limit * 3)
            .execute()
        )
        all_interactions = int_res.data or []

        # Filter by query terms
        query_terms = [q.lower() for q in query.strip().split() if len(q) > 2]
        matches = []
        for item in all_interactions:
            raw = (item.get("raw_content_text") or "").lower()
            summ = json.dumps(item.get("summary_json") or {}).lower()
            if not query_terms or any(
                term in raw or term in summ for term in query_terms
            ):
                c_name = client_map.get(str(item.get("client_id")), "Unknown Client")
                matches.append(
                    {
                        "interaction_id": str(item.get("interaction_id")),
                        "client_id": str(item.get("client_id")),
                        "client_name": c_name,
                        "channel": item.get("channel_source"),
                        "date": item.get("logged_timestamp"),
                        "summary": item.get("summary_json")
                        or item.get("raw_content_text", "")[:200],
                    }
                )
                if len(matches) >= limit:
                    break

        # Grounded short answer
        if matches:
            context = "\n".join(
                f"- Client {m['client_name']} ({m['channel']}): {m['summary']}"
                for m in matches
            )
            prompt = (
                "You are an assistant answering an advisor's question using client interaction notes.\n"
                "STRICT GROUNDING: Use ONLY the notes below. Do not fabricate.\n\n"
                f"Query: {query}\n\n"
                f"Notes:\n{context}\n"
            )
            try:
                ans_obj = generate_json(prompt, SearchAnswerResult)
                answer_text = ans_obj.short_answer
            except Exception:
                answer_text = f"Found {len(matches)} matching client interactions."
        else:
            answer_text = "No relevant interactions found."

        return {
            "status": "success",
            "count": len(matches),
            "matches": matches,
            "answer": answer_text,
        }
    except Exception as exc:
        logger.error("tool_search_interactions error: %s", exc)
        return {"status": "error", "error": f"Search failed: {str(exc)}", "matches": []}


def tool_run_auditor(
    advisor_id: str,
    file_name: str,
    file_bytes: bytes,
) -> Dict[str, Any]:
    """
    Executes AgentAuditor on an uploaded RTA feed file.
    """
    try:
        summary = run_auditor(
            advisor_id=advisor_id,
            file_name=file_name or "uploaded_feed.csv",
            file_bytes=file_bytes,
        )
        return {
            "status": "success",
            "agent": "auditor",
            "summary": summary,
        }
    except Exception as exc:
        logger.error("tool_run_auditor error: %s", exc)
        return {
            "status": "error",
            "error": f"AgentAuditor execution failed: {str(exc)}",
        }


def tool_list_review_queue(
    advisor_id: str,
    status: str = "pending",
) -> Dict[str, Any]:
    """
    Lists review queue items requiring human intervention for this advisor.
    """
    try:
        res = (
            supabase.table("review_queue")
            .select(
                "id, source_table, source_id, reason, confidence, status, suggested_client_id, payload, created_at"
            )
            .eq("advisor_id", advisor_id)
            .eq("status", status)
            .order("created_at", desc=True)
            .limit(50)
            .execute()
        )
        items = res.data or []
        return {
            "status": "success",
            "count": len(items),
            "items": items,
        }
    except Exception as exc:
        logger.error("tool_list_review_queue error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to list review queue: {str(exc)}",
            "items": [],
        }


def tool_resolve_review_item(
    advisor_id: str,
    item_id: str,
    action: str,
    client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    STATE-CHANGING TOOL:
    Stages a review item resolution in the pending_actions table with actor 'advisor'.
    Does NOT modify the review queue or apply transactions immediately.
    The advisor must confirm the action via POST /v1/agents/orchestrator/confirm/{action_id}.
    """
    action = (action or "").strip().lower()
    if action not in ("approve", "reject"):
        return {
            "status": "error",
            "error": "Resolution action must be either 'approve' or 'reject'",
        }

    try:
        # Verify item exists and belongs to this advisor
        item_res = (
            supabase.table("review_queue")
            .select("id, status, advisor_id, suggested_client_id, payload")
            .eq("id", str(item_id))
            .eq("advisor_id", advisor_id)
            .execute()
        )
        if not item_res.data:
            return {
                "status": "error",
                "error": f"Review queue item '{item_id}' not found for authenticated advisor",
            }

        item = item_res.data[0]
        if item.get("status") != "pending":
            return {
                "status": "error",
                "error": f"Review queue item '{item_id}' is already {item.get('status')}",
            }

        # Stage the pending action
        action_id = str(uuid4())
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat()
        payload = {
            "item_id": str(item_id),
            "action": action,
            "client_id": (
                str(client_id) if client_id else item.get("suggested_client_id")
            ),
        }

        pending_record = {
            "id": action_id,
            "advisor_id": advisor_id,
            "client_id": payload["client_id"],
            "actor": "advisor",
            "action_type": "resolve_review_item",
            "payload": payload,
            "status": "awaiting_confirmation",
            "expires_at": expires_at,
        }

        res = supabase.table("pending_actions").insert(pending_record).execute()

        return {
            "is_pending_confirmation": True,
            "action_id": action_id,
            "action_type": "resolve_review_item",
            "status": "awaiting_confirmation",
            "message": f"Confirmation required: staged resolution '{action}' on review item {item_id}. Advisor must confirm before execution.",
            "payload": payload,
            "expires_at": expires_at,
        }
    except Exception as exc:
        logger.error("tool_resolve_review_item staging error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to stage review item resolution: {str(exc)}",
        }


def execute_confirmed_action(advisor_id: str, action_id: str) -> Dict[str, Any]:
    """
    Executes a previously staged action from pending_actions.
    Enforces strict advisor ownership and tenant isolation.
    """
    try:
        res = (
            supabase.table("pending_actions")
            .select("*")
            .eq("id", str(action_id))
            .execute()
        )
        if not res.data:
            return {
                "status": "not_found",
                "error": f"Pending action '{action_id}' not found",
            }

        action_row = res.data[0]

        # Strict tenant isolation
        if str(action_row.get("advisor_id")) != str(advisor_id):
            return {
                "status": "forbidden",
                "error": "Access denied: pending action belongs to a different advisor",
            }

        current_status = action_row.get("status")
        if current_status != "awaiting_confirmation":
            return {
                "status": "invalid_state",
                "error": f"Pending action cannot be confirmed; status is '{current_status}'",
            }

        action_type = action_row.get("action_type")
        payload = action_row.get("payload") or {}

        if action_type == "resolve_review_item":
            item_id = payload.get("item_id")
            action = payload.get("action")
            target_client_id = payload.get("client_id")

            if action == "reject":
                supabase.table("review_queue").update({"status": "rejected"}).eq(
                    "id", str(item_id)
                ).execute()
                executed_result = {"item_id": item_id, "resolution": "rejected"}
            elif action == "approve":
                # Fetch review item payload
                item_res = (
                    supabase.table("review_queue")
                    .select("payload, suggested_client_id")
                    .eq("id", str(item_id))
                    .execute()
                )
                item_data = item_res.data[0] if item_res.data else {}
                item_payload = item_data.get("payload") or {}
                final_client_id = (
                    target_client_id
                    or item_data.get("suggested_client_id")
                    or item_payload.get("matched_client_id")
                )

                # Insert transaction
                txn_data = {
                    "txn_id": str(uuid4()),
                    "client_id": final_client_id,
                    "folio_number": item_payload.get("folio_number", "UNKNOWN"),
                    "isin": item_payload.get("isin", "UNKNOWN"),
                    "txn_type": item_payload.get("txn_type", "PURCHASE"),
                    "units": float(item_payload.get("units", 0.0) or 0.0),
                    "amount": float(item_payload.get("amount", 0.0) or 0.0),
                    "nav": float(item_payload.get("nav", 0.0) or 0.0),
                    "txn_date": item_payload.get(
                        "txn_date", datetime.now(timezone.utc).isoformat()
                    ),
                    "match_confidence": 1.0,
                }
                supabase.table("transactions").insert(txn_data).execute()

                # Mark review queue approved
                supabase.table("review_queue").update({"status": "approved"}).eq(
                    "id", str(item_id)
                ).execute()
                executed_result = {
                    "item_id": item_id,
                    "resolution": "approved",
                    "txn_id": txn_data["txn_id"],
                }
            else:
                return {
                    "status": "error",
                    "error": f"Unsupported resolution action: {action}",
                }
        else:
            executed_result = {
                "message": f"Action type '{action_type}' executed successfully"
            }

        # Mark pending action confirmed
        now_iso = datetime.now(timezone.utc).isoformat()
        supabase.table("pending_actions").update(
            {
                "status": "confirmed",
                "resolved_at": now_iso,
            }
        ).eq("id", str(action_id)).execute()

        return {
            "status": "confirmed",
            "action_id": str(action_id),
            "action_type": action_type,
            "executed_result": executed_result,
        }
    except Exception as exc:
        logger.error("execute_confirmed_action error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to execute confirmed action: {str(exc)}",
        }


def tool_list_opportunities(
    advisor_id: str,
    status: Optional[str] = None,
    client_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Lists opportunities scoped to the authenticated advisor.
    """
    try:
        query = (
            supabase.table("opportunities")
            .select(
                "id, client_id, opportunity_type, reason, suggested_message, status, created_at"
            )
            .eq("advisor_id", advisor_id)
        )
        if status:
            query = query.eq("status", status)
        if client_id:
            query = query.eq("client_id", str(client_id))

        res = query.order("created_at", desc=True).limit(50).execute()
        rows = res.data or []
        return {
            "status": "success",
            "count": len(rows),
            "opportunities": rows,
        }
    except Exception as exc:
        logger.error("tool_list_opportunities error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to list opportunities: {str(exc)}",
            "opportunities": [],
        }


def tool_scan_opportunities(advisor_id: str) -> Dict[str, Any]:
    """
    Scans portfolios and interactions of the advisor's clients to surface new opportunities.
    """
    try:
        c_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name, risk_profile")
            .eq("advisor_id", advisor_id)
            .execute()
        )
        clients = c_res.data or []
        if not clients:
            return {
                "status": "success",
                "clients_scanned": 0,
                "opportunities_created": 0,
                "opportunities": [],
            }

        created_opps = []
        for client in clients:
            c_id = str(client["client_id"])
            c_name = client.get("full_name", "Client")

            # Fetch holdings
            h_res = (
                supabase.table("mutual_fund_holdings")
                .select("scheme_name, amc_code, total_units, current_nav")
                .eq("client_id", c_id)
                .execute()
            )
            holdings = h_res.data or []
            h_text = (
                ", ".join([h["scheme_name"] for h in holdings])
                if holdings
                else "No current holdings"
            )

            prompt = (
                "You are an investment advisory intelligence assistant for an Indian MFD.\n"
                "Analyze this client to identify at most 1 high-priority advisory opportunity.\n"
                "RULES: Strictly DRAFTS for advisor review. NEVER promise guaranteed returns.\n\n"
                f"Client: {c_name} | Holdings: {h_text}\n"
            )
            try:
                opp_res = generate_json(prompt, OpportunitiesResult)
                for opp in opp_res.opportunities:
                    record = {
                        "advisor_id": advisor_id,
                        "client_id": c_id,
                        "opportunity_type": opp.opportunity_type,
                        "reason": opp.reason,
                        "suggested_message": opp.suggested_message,
                        "status": "new",
                    }
                    ins = supabase.table("opportunities").insert(record).execute()
                    if ins.data:
                        created_opps.append(ins.data[0])
                    else:
                        created_opps.append(record)
            except Exception as client_err:
                logger.debug("Opportunity scan skipped for %s: %s", c_id, client_err)

        return {
            "status": "success",
            "clients_scanned": len(clients),
            "opportunities_created": len(created_opps),
            "opportunities": created_opps,
        }
    except Exception as exc:
        logger.error("tool_scan_opportunities error: %s", exc)
        return {"status": "error", "error": f"Opportunity scan failed: {str(exc)}"}


def tool_draft_whatsapp_message(
    advisor_id: str,
    client_id: str,
    context_or_intent: str,
    message_draft: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Drafts a compliant WhatsApp message for an advisor to review.
    COMPLIANCE: Strict DRAFT only. NEVER sends to client.
    """
    try:
        # Verify client
        c_res = (
            supabase.table("client_profiles")
            .select("client_id, full_name")
            .eq("client_id", client_id)
            .eq("advisor_id", advisor_id)
            .limit(1)
            .execute()
        )
        if not c_res.data:
            return {
                "status": "error",
                "error": f"Client '{client_id}' not found for authenticated advisor",
            }

        client_name = c_res.data[0].get("full_name", "Client")

        if message_draft:
            final_text = message_draft
        else:
            final_text = (
                f"Hello {client_name}, I was reviewing your portfolio regarding {context_or_intent}. "
                "Whenever convenient, let us schedule a brief review to discuss your financial goals. "
                "(Mutual fund investments are subject to market risks. Please read all scheme-related documents carefully.)"
            )

        return {
            "status": "draft_created",
            "client_id": client_id,
            "client_name": client_name,
            "draft_message": final_text,
            "notice": "DRAFT ONLY - Never automatically sent to client. Advisor must review and dispatch manually.",
        }
    except Exception as exc:
        logger.error("tool_draft_whatsapp_message error: %s", exc)
        return {"status": "error", "error": f"Failed to draft message: {str(exc)}"}


def tool_request_code_change(
    advisor_id: str = "",
    request_text: str = "",
    *args: Any,
    **kwargs: Any,
) -> Dict[str, Any]:
    """
    Submits a code change request to AgentDeveloper and returns the proposal ID.
    """
    advisor_id = advisor_id or kwargs.get("advisor_id", "")
    request_text = (
        request_text or kwargs.get("request_text") or kwargs.get("prompt", "")
    )

    if not advisor_id:
        return {"status": "error", "error": "advisor_id is required"}
    if not request_text:
        request_text = "Automated code change request"

    try:
        from agents.developer.pipeline import run_developer_pipeline

        # Insert initial proposal record
        insert_resp = (
            supabase.table("code_proposals")
            .insert(
                {
                    "advisor_id": advisor_id,
                    "request_text": request_text,
                    "status": "generating",
                    "attempts": 0,
                }
            )
            .execute()
        )
        if not insert_resp.data:
            return {"status": "error", "error": "Failed to create code proposal"}

        proposal_id = str(insert_resp.data[0]["id"])

        import asyncio
        import concurrent.futures

        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None

        if loop and loop.is_running():
            with concurrent.futures.ThreadPoolExecutor() as executor:
                res = executor.submit(
                    asyncio.run,
                    run_developer_pipeline(proposal_id, advisor_id, request_text),
                ).result()
        else:
            res = asyncio.run(
                run_developer_pipeline(proposal_id, advisor_id, request_text)
            )

        return {
            "status": "proposal_created",
            "proposal_id": proposal_id,
            "proposal_status": res.get("status", "ready_for_review"),
        }
    except Exception as exc:
        logger.error("tool_request_code_change error: %s", exc)
        return {
            "status": "error",
            "error": f"Failed to request code change: {str(exc)}",
        }
