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
} from "lucide-react";

const AGENT_LIST = [
  { key: "auditor", name: AGENT_NAMES.auditor, role: "RTA Ingestion & Commission Audit", icon: <Database className="w-4 h-4" /> },
  { key: "crm", name: AGENT_NAMES.crm, role: "1536-dim Memory & Speech Transcription", icon: <Sparkles className="w-4 h-4" /> },
  { key: "whatsapp", name: AGENT_NAMES.whatsapp, role: "Conversational Assistant & Simulator", icon: <MessageSquare className="w-4 h-4" /> },
  { key: "orchestrator", name: AGENT_NAMES.orchestrator, role: "Pipeline Coordinator & Confirmations", icon: <Terminal className="w-4 h-4" /> },
  { key: "developer", name: AGENT_NAMES.developer, role: "Code Generation & AST Linter Checks", icon: <Code2 className="w-4 h-4" /> },
];

export default function AgentActivityPage() {
  const { error: toastError } = useToast();

  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [inspectRun, setInspectRun] = useState<AgentRun | null>(null);

  useEffect(() => {
    let isMounted = true;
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

    return () => {
      isMounted = false;
    };
  }, [toastError]);

  const getLastRunForAgent = (agentKey: string): AgentRun | undefined => {
    return runs.find(
      (r) =>
        r.agent_name?.toLowerCase().includes(agentKey.toLowerCase()) ||
        agentKey.toLowerCase().includes(r.agent_name?.toLowerCase() || "")
    );
  };

  // Prepare carousel items of last run per agent
  const carouselItems: CardCarouselItem[] = AGENT_LIST.map((ag) => {
    const lastRun = getLastRunForAgent(ag.key);
    const isSuccess = lastRun?.status === "completed";
    return {
      id: ag.key,
      title: ag.name,
      subtitle: ag.role,
      badge: lastRun?.status || "idle",
      timeLabel: lastRun?.started_at
        ? new Date(lastRun.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " • Today"
        : "Awaiting Trigger",
      content: (
        <div className="mt-4 pt-4 border-t border-border space-y-2 text-xs">
          <div className="text-muted leading-relaxed font-normal">
            {lastRun?.result_summary
              ? typeof lastRun.result_summary === "string"
                ? lastRun.result_summary
                : lastRun.result_summary.summary || JSON.stringify(lastRun.result_summary)
              : "Standing by for autonomous execution triggers."}
          </div>
          {lastRun && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setInspectRun(lastRun);
              }}
              className="text-xs font-semibold text-primary hover:underline block pt-2"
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
          {run.status}
        </Badge>
      ),
    },
    {
      key: "result_summary",
      header: "Execution Summary",
      render: (run) => (
        <span className="text-muted max-w-xs truncate font-mono text-[11px] block">
          {run.result_summary
            ? JSON.stringify(run.result_summary)
            : run.input_summary
            ? JSON.stringify(run.input_summary)
            : "Standard execution"}
        </span>
      ),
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
      render: (run) => (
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
                  Click any execution row to review detailed input and output logs.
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
          title={`Agent Trace: ${inspectRun?.agent_name || "Run"}`}
          description={`Run ID: ${inspectRun?.id || ""}`}
          width="lg"
        >
          {inspectRun && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-[16px] bg-surface-2 border border-border text-xs">
                <div>
                  <span className="font-medium text-muted">Status:</span>{" "}
                  <span className="font-semibold uppercase text-ink">
                    {inspectRun.status}
                  </span>
                </div>
                <div className="tabular-nums text-muted font-normal">
                  {new Date(inspectRun.started_at).toLocaleString()}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                  Input Parameters
                </h4>
                <pre className="p-4 rounded-[16px] bg-surface-2 border border-border text-ink text-[11px] font-mono overflow-x-auto max-h-40 leading-relaxed">
                  {JSON.stringify(inspectRun.input_summary || {}, null, 2)}
                </pre>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                  Execution Output & Trace
                </h4>
                <pre className="p-4 rounded-[16px] bg-surface-2 border border-border text-ink text-[11px] font-mono overflow-x-auto max-h-56 leading-relaxed">
                  {JSON.stringify(inspectRun.result_summary || inspectRun, null, 2)}
                </pre>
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
