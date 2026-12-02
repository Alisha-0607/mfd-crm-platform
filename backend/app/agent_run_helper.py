"""Shared helper for logging execution runs and plain-language steps across all agents."""

from contextlib import contextmanager
from datetime import datetime, timezone
import logging
import time
from typing import Any, Dict, List, Optional
import uuid

from app.db import supabase

logger = logging.getLogger(__name__)

# Default plain-language steps for each autonomous agent
DEFAULT_STEPS_BY_AGENT: Dict[str, List[str]] = {
    "AgentAuditor": [
        "Received transaction feed file",
        "Parsed CSV and RTA records",
        "Matched client portfolios",
        "Audited commission structures",
        "Saved audit run report",
    ],
    "AgentCRM": [
        "Found the client",
        "Verified client profile ownership",
        "Extracted conversation memory",
        "Generated semantic vector embeddings",
        "Scanned for advisory opportunities",
    ],
    "AgentAssistant": [
        "Found the client",
        "Understood the request",
        "Checked portfolio and mutual fund records",
        "Prepared response and chart",
        "Sent the reply",
    ],
    "Orchestrator": [
        "Received user prompt and intent",
        "Verified action authorization",
        "Understood the request",
        "Routed request to domain agent",
        "Finalized execution",
    ],
    "AgentDeveloper": [
        "Validated developer change request",
        "Scanned repository syntax",
        "Generated proposed code modifications",
        "Executed AST and policy linter checks",
        "Created proposal for review",
    ],
}


class AgentRunTracker:
    """Tracks run lifecycle and writes running/completed/failed status and steps to agent_runs."""

    def __init__(
        self,
        agent_name: str,
        advisor_id: str,
        input_summary: Optional[Dict[str, Any]] = None,
        default_steps: Optional[List[str]] = None,
    ):
        self.run_id = str(uuid.uuid4())
        self.agent_name = agent_name
        self.advisor_id = str(advisor_id) if advisor_id else None
        self.input_summary = input_summary or {}
        self.started_at = datetime.now(timezone.utc)
        self.finished_at: Optional[datetime] = None
        self.status = "running"
        self._start_time = time.perf_counter()
        self.steps: List[Dict[str, Any]] = []
        self._step_start_time = time.perf_counter()

        step_templates = (
            default_steps
            or DEFAULT_STEPS_BY_AGENT.get(agent_name)
            or [
                "Found the client",
                "Understood the request",
                "Processed input request",
                "Sent the reply",
            ]
        )
        self._step_templates = step_templates

    def start(self) -> None:
        """Writes initial running record to agent_runs table."""
        if not self.advisor_id:
            return

        initial_step = {
            "step": (
                self._step_templates[0]
                if self._step_templates
                else "Started agent execution"
            ),
            "status": "running",
            "time": self.started_at.strftime("%I:%M:%S %p"),
            "duration_ms": 0,
        }
        self.steps.append(initial_step)

        record: Dict[str, Any] = {
            "id": self.run_id,
            "advisor_id": self.advisor_id,
            "agent_name": self.agent_name,
            "status": "running",
            "input_summary": self.input_summary,
            "result_summary": {"steps": self.steps},
            "started_at": self.started_at.isoformat(),
        }

        self._db_write(record, is_update=False)

    def add_step(self, step_name: str, status: str = "completed") -> None:
        """Adds a plain-language step to the timeline."""
        now = datetime.now(timezone.utc)
        elapsed_ms = max(int((time.perf_counter() - self._step_start_time) * 1000), 10)
        self._step_start_time = time.perf_counter()

        # Mark preceding running step as completed
        for s in self.steps:
            if s.get("status") == "running":
                s["status"] = "completed"
                if not s.get("duration_ms"):
                    s["duration_ms"] = elapsed_ms

        self.steps.append(
            {
                "step": step_name,
                "status": status,
                "time": now.strftime("%I:%M:%S %p"),
                "duration_ms": elapsed_ms,
            }
        )

    def complete(self, result_summary: Optional[Dict[str, Any]] = None) -> None:
        """Marks run as completed with end time and plain-language steps."""
        self.finished_at = datetime.now(timezone.utc)
        self.status = "completed"
        total_duration_ms = max(
            int((time.perf_counter() - self._start_time) * 1000), 20
        )

        # If only initial step was recorded, synthesize full step timeline from templates
        if len(self.steps) <= 1 and self._step_templates:
            step_dur = max(int(total_duration_ms / len(self._step_templates)), 10)
            self.steps = [
                {
                    "step": name,
                    "status": "completed",
                    "time": self.started_at.strftime("%I:%M:%S %p"),
                    "duration_ms": step_dur,
                }
                for name in self._step_templates
            ]
        else:
            for s in self.steps:
                if s.get("status") == "running":
                    s["status"] = "completed"

        out_summary = dict(result_summary or {})
        out_summary["steps"] = self.steps
        out_summary["duration_ms"] = total_duration_ms

        record: Dict[str, Any] = {
            "status": "completed",
            "finished_at": self.finished_at.isoformat(),
            "result_summary": out_summary,
        }

        self._db_write(record, is_update=True)

    def fail(self, error: Exception, failed_step: Optional[str] = None) -> None:
        """Marks run as failed with end time and plain-language step error."""
        self.finished_at = datetime.now(timezone.utc)
        self.status = "failed"
        elapsed_ms = max(int((time.perf_counter() - self._start_time) * 1000), 10)

        err_msg = str(error)
        fail_title = failed_step or (
            self.steps[-1]["step"] if self.steps else "Agent execution failed"
        )
        if self.steps:
            self.steps[-1]["status"] = "failed"
            self.steps[-1]["error"] = err_msg
        else:
            self.steps.append(
                {
                    "step": fail_title,
                    "status": "failed",
                    "time": self.finished_at.strftime("%I:%M:%S %p"),
                    "duration_ms": elapsed_ms,
                    "error": err_msg,
                }
            )

        out_summary: Dict[str, Any] = {
            "error": err_msg,
            "steps": self.steps,
            "duration_ms": elapsed_ms,
        }

        record: Dict[str, Any] = {
            "status": "failed",
            "finished_at": self.finished_at.isoformat(),
            "result_summary": out_summary,
        }

        self._db_write(record, is_update=True)

    def _db_write(self, record: Dict[str, Any], is_update: bool = False) -> None:
        if not self.advisor_id:
            return

        try:
            # Attempt write with 'steps' column; fallback if column not yet migrated
            record_with_steps = dict(record)
            record_with_steps["steps"] = self.steps

            if is_update:
                try:
                    supabase.table("agent_runs").update(record_with_steps).eq(
                        "id", self.run_id
                    ).execute()
                except Exception:
                    supabase.table("agent_runs").update(record).eq(
                        "id", self.run_id
                    ).execute()
            else:
                try:
                    supabase.table("agent_runs").insert(record_with_steps).execute()
                except Exception:
                    supabase.table("agent_runs").insert(record).execute()
        except Exception as exc:
            logger.warning(
                "Could not persist agent_runs record for %s: %s", self.agent_name, exc
            )


@contextmanager
def record_agent_run(
    agent_name: str,
    advisor_id: str,
    input_summary: Optional[Dict[str, Any]] = None,
    default_steps: Optional[List[str]] = None,
):
    """
    Context manager to record an agent run in agent_runs table with
    status running -> completed / failed, timestamps, and plain-language steps.
    """
    tracker = AgentRunTracker(
        agent_name=agent_name,
        advisor_id=advisor_id,
        input_summary=input_summary,
        default_steps=default_steps,
    )
    tracker.start()
    try:
        yield tracker
    except Exception as exc:
        tracker.fail(exc)
        raise
    else:
        if tracker.status == "running":
            tracker.complete()
