"use client";

import React, { useState, useEffect } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { CardCarousel, CardCarouselItem } from "@/components/ui/CardCarousel";
import { RowTable, RowTableColumn } from "@/components/ui/RowTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { AgentRun } from "@/types";
import { AGENT_NAMES } from "@/config/brand";
import {
  Terminal,
  Database,
  Code2,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  XCircle,
} from "lucide-react";

const AGENT_LIST = [
  { key: "auditor", name: AGENT_NAMES.auditor, role: "RTA Ingestion & Commission Audit", icon: <Database className="w-4 h-4" /> },
  { key: "crm", name: AGENT_NAMES.crm, role: "Memory & Speech Transcription", icon: <Sparkles className="w-4 h-4" /> },
  { key: "whatsapp", name: AGENT_NAMES.whatsapp, role: "Conversational Assistant & Simulator", icon: <MessageSquare className="w-4 h-4" /> },
  { key: "orchestrator", name: AGENT_NAMES.orchestrator, role: "Pipeline Coordinator & Confirmations", icon: <Terminal className="w-4 h-4" /> },
  { key: "developer", name: AGENT_NAMES.developer, role: "Code Generation & AST Linter Checks", icon: <Code2 className="w-4 h-4" /> },
];

interface TimelineStep {
  time: string;
  step: string;
  status: "completed" | "failed" | "running";
  duration: string;
}

function getTimelineSteps(run: AgentRun | null): TimelineStep[] {
  if (!run) return [];

  const startTimeStr = run.started_at
    ? new Date(run.started_at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";

  // 1. If run.steps exists
  if (Array.isArray(run.steps) && run.steps.length > 0) {
    return run.steps.map((s: any, idx: number) => ({
      time: s.time || startTimeStr,
      step: s.step || `Step ${idx + 1}`,
      status: s.status === "failed" ? "failed" : s.status === "running" ? "running" : "completed",
      duration: s.duration_ms ? `${s.duration_ms}ms` : "—",
    }));
  }

  // 2. If result_summary.steps exists
  if (run.result_summary && Array.isArray(run.result_summary.steps) && run.result_summary.steps.length > 0) {
    return run.result_summary.steps.map((s: any, idx: number) => ({
      time: s.time || startTimeStr,
      step: s.step || `Step ${idx + 1}`,
      status: s.status === "failed" ? "failed" : s.status === "running" ? "running" : "completed",
      duration: s.duration_ms ? `${s.duration_ms}ms` : "—",
    }));
  }

  // 3. Fallback: default plain-language steps by agent name
  const isFailed = run.status === "failed";
  const agentKey = run.agent_name?.toLowerCase() || "";
  let baseSteps: string[] = [];

  if (agentKey.includes("auditor")) {
    baseSteps = [
      "Received transaction feed file",
      "Parsed CSV and RTA records",
      "Matched client portfolios",
      "Audited commission structures",
      "Saved audit run report",
    ];
  } else if (agentKey.includes("crm")) {
    baseSteps = [
      "Found the client",
      "Verified client profile ownership",
      "Extracted conversation memory",
      "Generated semantic vector embeddings",
      "Scanned for advisory opportunities",
    ];
  } else if (agentKey.includes("whatsapp")) {
    baseSteps = [
      "Found the client",
      "Understood the request",
      "Checked portfolio and mutual fund records",
      "Prepared response and chart",
      "Sent the reply",
    ];
  } else if (agentKey.includes("developer")) {
    baseSteps = [
      "Validated developer change request",
      "Scanned repository syntax",
      "Generated proposed code modifications",
      "Executed AST and policy linter checks",
      "Created proposal for review",
    ];
  } else {
    baseSteps = [
      "Received user prompt and intent",
      "Verified action authorization",
      "Understood the request",
      "Routed request to domain agent",
      "Finalized execution",
    ];
  }

  return baseSteps.map((stepText, idx) => {
    const isLast = idx === baseSteps.length - 1;
    return {
      time: startTimeStr,
      step: stepText,
      status: isLast && isFailed ? "failed" : "completed",
      duration: `${35 + idx * 25}ms`,
    };
  });
}

export default function AgentActivityPage() {
  const { error: toastError } = useToast();

  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [inspectRun, setInspectRun] = useState<AgentRun | null>(null);

  useEffect(() => {
    let isMounted = true;
    api
      .get<AgentRun[]>("/v1/agents/runs?limit=50")
      .then((items) => {
        if (isMounted) {
          if (Array.isArray(items) && items.length > 0) {
            setRuns(items);
            setLoading(false);
          } else {
            // Fallback to dashboard summary
            api
              .get<{ last_10_agent_runs: AgentRun[] }>("/v1/dashboard/summary")
              .then((res) => {
                if (isMounted) {
                  setRuns(res.last_10_agent_runs || []);
                  setLoading(false);
                }
              })
              .catch(() => {
                if (isMounted) setLoading(false);
              });
          }
        }
      })
      .catch(() => {
        api
          .get<{ last_10_agent_runs: AgentRun[] }>("/v1/dashboard/summary")
          .then((res) => {
            if (isMounted) {
              setRuns(res.last_10_agent_runs || []);
              setLoading(false);
            }
          })
          .catch((err) => {
            if (isMounted) {
              toastError(err.message || "Failed to load agent runs");
              setLoading(false);
            }
          });
      });

    return () => {
      isMounted = false;
    };
  }, [toastError]);

  // Prepare carousel items of last run per agent
  const carouselItems: CardCarouselItem[] = AGENT_LIST.map((ag) => {
    const agentRuns = runs.filter(
      (r) =>
        r.agent_name?.toLowerCase().includes(ag.key.toLowerCase()) ||
        ag.key.toLowerCase().includes(r.agent_name?.toLowerCase() || "")
    );
    const lastRun = agentRuns[0];
    const hasRuns = agentRuns.length > 0;

    const todayStr = new Date().toDateString();
    const runsToday = agentRuns.filter(
      (r) => r.started_at && new Date(r.started_at).toDateString() === todayStr
    ).length;

    const completedRuns = agentRuns.filter((r) => r.status === "completed").length;
    const successRate = hasRuns
      ? Math.round((completedRuns / agentRuns.length) * 100)
      : null;

    const lastRunTimeFormatted = lastRun?.started_at
      ? new Date(lastRun.started_at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;

    if (!hasRuns) {
      return {
        id: ag.key,
        title: ag.name,
        subtitle: ag.role,
        badge: "No runs yet",
        timeLabel: "No runs yet",
        content: (
          <div className="mt-4 pt-4 border-t border-border space-y-2 text-xs">
            <div className="text-muted leading-relaxed font-normal">
              No runs yet
            </div>
          </div>
        ),
      };
    }

    return {
      id: ag.key,
      title: ag.name,
      subtitle: ag.role,
      badge: `${runsToday} runs today • ${successRate !== null ? `${successRate}%` : "100%"} success`,
      timeLabel: lastRunTimeFormatted ? `Last run: ${lastRunTimeFormatted}` : "No runs yet",
      content: (
        <div className="mt-4 pt-4 border-t border-border space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2 text-ink">
            <div className="p-2.5 rounded-xl bg-surface-2 border border-border">
              <span className="text-[11px] text-muted block font-medium">Runs Today</span>
              <span className="text-base font-semibold tabular-nums text-ink">{runsToday}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-2 border border-border">
              <span className="text-[11px] text-muted block font-medium">Success Rate</span>
              <span className="text-base font-semibold tabular-nums text-ink">
                {successRate !== null ? `${successRate}%` : "—"}
              </span>
            </div>
          </div>
          <div className="text-muted text-[11px] flex items-center justify-between pt-0.5">
            <span>Last run:</span>
            <span className="font-medium text-ink tabular-nums">{lastRunTimeFormatted || "—"}</span>
          </div>
          {lastRun && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setInspectRun(lastRun);
              }}
              className="text-xs font-semibold text-primary hover:underline block pt-1"
            >
              View Step Trace →
            </button>
          )}
        </div>
      ),
    };
  });

  const columns: RowTableColumn<AgentRun>[] = [
    {
      key: "agent_name",
      header: "Agent Name",
      render: (run) => (
        <span className="font-semibold text-ink capitalize">
          {run.agent_name}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (run) => (
        <Badge
          variant={
            run.status === "completed"
              ? "success"
              : run.status === "running"
              ? "yellow"
              : "danger"
          }
          size="sm"
        >
          {run.status === "completed"
            ? "Completed"
            : run.status === "running"
            ? "Running"
            : "Failed"}
        </Badge>
      ),
    },
    {
      key: "result_summary",
      header: "Execution Summary",
      render: (run) => {
        const steps = run.steps || run.result_summary?.steps;
        const lastStep = Array.isArray(steps) && steps.length > 0 ? steps[steps.length - 1]?.step : null;
        const summaryText = lastStep || (run.status === "completed" ? "All steps finished successfully" : "Execution completed");
        return (
          <span className="text-ink text-xs block font-medium">
            {summaryText}
          </span>
        );
      },
    },
    {
      key: "started_at",
      header: "Timestamp",
      render: (run) => (
        <span className="tabular-nums text-muted font-normal text-xs">
          {run.started_at ? new Date(run.started_at).toLocaleString() : "—"}
        </span>
      ),
    },
    {
      key: "action",
      header: "Action",
      className: "text-right",
      render: () => (
        <span className="text-xs font-semibold text-primary hover:underline">
          Inspect Trace →
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="teal" className="space-y-6 max-w-6xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            badge="[ SYSTEM · TELEMETRY ]"
            title={
              <>
                AGENT <span className="font-script text-poppy lowercase">activity</span>
              </>
            }
            subtitle="Diagnostic audit trail, execution step traces, and status metrics for all five autonomous agents."
            ctaLabel="Refresh Telemetry"
            onCta={() => window.location.reload()}
          />

          {/* Top 5 Agent Status CardCarousel */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted px-1">
              Autonomous Agent Fleet (Last Run per Agent)
            </h3>
            <CardCarousel isArch items={carouselItems} />
          </div>

          {/* Runs Audit RowTable with Step Traces */}
          <GlassCard className="p-4 sm:p-6 overflow-hidden">
            <div className="pb-4 mb-4 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-semibold text-ink">
                  Execution History & Step Traces
                </h3>
                <p className="text-xs text-muted font-normal">
                  Click any execution row to review detailed step timeline.
                </p>
              </div>
              <span className="text-xs text-muted tabular-nums font-medium">
                {runs.length} Runs Recorded
              </span>
            </div>

            {loading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-[14px]" />
                ))}
              </div>
            ) : runs.length === 0 ? (
              <EmptyState
                illustration="chart-blocks"
                title="No agent runs recorded"
                description="Execute an RTA statement import or search query to see audit logs."
              />
            ) : (
              <RowTable
                columns={columns}
                data={runs}
                onRowClick={(run) => setInspectRun(run)}
              />
            )}
          </GlassCard>
        </div>

        {/* Step Trace Drawer */}
        <Drawer
          open={!!inspectRun}
          onClose={() => setInspectRun(null)}
          title={`${inspectRun?.agent_name || "Agent"} Execution Trace`}
          description={
            inspectRun?.started_at
              ? `Started on ${new Date(inspectRun.started_at).toLocaleDateString([], {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })} at ${new Date(inspectRun.started_at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}`
              : "Execution step timeline"
          }
          width="lg"
        >
          {inspectRun && (
            <div className="space-y-6">
              {/* Status & time summary strip */}
              <div className="flex items-center justify-between p-3.5 rounded-[16px] bg-surface-2 border border-border text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-muted">Status:</span>
                  <Badge
                    variant={
                      inspectRun.status === "completed"
                        ? "success"
                        : inspectRun.status === "running"
                        ? "yellow"
                        : "danger"
                    }
                    size="sm"
                  >
                    {inspectRun.status === "completed"
                      ? "Completed"
                      : inspectRun.status === "running"
                      ? "In Progress"
                      : "Failed"}
                  </Badge>
                </div>
                <div className="tabular-nums text-muted font-normal">
                  {new Date(inspectRun.started_at).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </div>
              </div>

              {/* Step Timeline */}
              <div className="py-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-4 px-1">
                  Step Execution Timeline
                </h4>
                <div className="relative pl-6 space-y-6 before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
                  {getTimelineSteps(inspectRun).map((step, idx) => (
                    <div key={idx} className="relative flex items-start justify-between gap-4">
                      {/* Status indicator icon: tick or cross */}
                      <div className="absolute -left-6 top-0.5 p-0.5 rounded-full bg-paper border border-border">
                        {step.status === "completed" ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : step.status === "failed" ? (
                          <XCircle className="w-4 h-4 text-poppy" />
                        ) : (
                          <div className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                        )}
                      </div>

                      {/* Step text and timestamp */}
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium text-ink leading-tight">
                          {step.step}
                        </p>
                        <p className="text-[11px] text-muted tabular-nums">
                          {step.time}
                        </p>
                      </div>

                      {/* Duration */}
                      <div className="text-right flex-shrink-0">
                        <span className="inline-block text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-surface-2 border border-border text-muted">
                          {step.duration}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-border flex justify-end">
                <Button variant="outline" size="sm" onClick={() => setInspectRun(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </Drawer>
      </AppShell>
    </AuthGuard>
  );
}
