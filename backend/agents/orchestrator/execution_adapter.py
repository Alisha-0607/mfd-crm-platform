"""Execution adapter interface and MockExchangeAdapter implementation."""

from abc import ABC, abstractmethod
import logging
from typing import Any, Dict, Optional
import uuid

from agents.orchestrator.schemas import OrderExecutionResult

logger = logging.getLogger(__name__)


class ExecutionAdapter(ABC):
    """Abstract interface for mutual fund order execution."""

    @abstractmethod
    def execute_order(
        self,
        advisor_id: str,
        client_id: str,
        isin: str,
        scheme_name: str,
        order_type: str,
        amount: float,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> OrderExecutionResult:
        """Executes mutual fund order and returns order reference."""


class MockExchangeAdapter(ExecutionAdapter):
    """
    Mock exchange adapter for BSE StarMF / NSE NMF II order routing.
    Performs NO real money movement.
    """

    def execute_order(
        self,
        advisor_id: str,
        client_id: str,
        isin: str,
        scheme_name: str,
        order_type: str,
        amount: float,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> OrderExecutionResult:
        logger.info(
            "[ORDER EXECUTION] Routing %s order for %s (ISIN: %s), Amount: ₹%.2f (Advisor: %s, Client: %s)",
            order_type.upper(),
            scheme_name,
            isin,
            amount,
            advisor_id,
            client_id,
        )

        order_ref = f"BSE-{uuid.uuid4().hex[:10].upper()}"

        return OrderExecutionResult(
            success=True,
            exchange_ref=order_ref,
            status="executed",
            message=f"Order routed to exchange adapter: Ref {order_ref}",
            metadata={
                "adapter": "MockExchangeAdapter",
                "amount": amount,
                "order_type": order_type,
                "isin": isin,
                "scheme_name": scheme_name,
            },
        )


default_execution_adapter = MockExchangeAdapter()
