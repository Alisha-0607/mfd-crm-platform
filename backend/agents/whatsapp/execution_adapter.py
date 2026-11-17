"""Execution adapter interface and MockExchangeAdapter implementation."""

from abc import ABC, abstractmethod
import logging
from typing import Any, Dict
import uuid

from agents.whatsapp.schemas import OrderExecutionResult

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
        metadata: Dict[str, Any] = None,
    ) -> OrderExecutionResult:
        """Executes mutual fund order and returns order reference."""
        pass


class MockExchangeAdapter(ExecutionAdapter):
    """
    Mock exchange adapter simulating BSE StarMF / NSE NMF II order routing.
    Strictly simulated; performs NO real money movement.
    Always flags results as simulated.
    """

    def execute_order(
        self,
        advisor_id: str,
        client_id: str,
        isin: str,
        scheme_name: str,
        order_type: str,
        amount: float,
        metadata: Dict[str, Any] = None,
    ) -> OrderExecutionResult:
        logger.info(
            "[SIMULATED EXECUTION] Routing %s order for %s (ISIN: %s), Amount: ₹%.2f (Advisor: %s, Client: %s)",
            order_type.upper(),
            scheme_name,
            isin,
            amount,
            advisor_id,
            client_id,
        )

        sim_ref = f"SIM-BSE-{uuid.uuid4().hex[:10].upper()}"

        return OrderExecutionResult(
            success=True,
            exchange_ref=sim_ref,
            status="simulated_success",
            simulated=True,
            message=f"Order successfully simulated on exchange mock: Ref {sim_ref}",
            metadata={
                "adapter": "MockExchangeAdapter",
                "simulated": True,
                "note": "NO real money movement has occurred; strictly sandbox simulation.",
                "amount": amount,
                "order_type": order_type,
                "isin": isin,
                "scheme_name": scheme_name,
            },
        )


default_execution_adapter = MockExchangeAdapter()
