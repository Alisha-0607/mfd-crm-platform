"use client";

import React, { useState, useEffect } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { PageHeader } from "@/components/ui/PageHeader";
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

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          {/* Header */}
          <PageHeader
            title="Autonomous Agent Run Logs & Telemetry"
            subtitle="Diagnostic audit trail, execution step traces, and status metrics for all five autonomous agents."
          />

          {/* Top 5 Agent Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            {AGENT_LIST.map((ag) => {
              const lastRun = getLastRunForAgent(ag.key);
              const isSuccess = lastRun?.status === "completed";

              return (
                <Card
                  key={ag.key}
                  className="p-4 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between shadow-xs"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="p-2 rounded-full bg-black/5 dark:bg-white/10 text-ink border-[1.5px] border-border/20">
                        {ag.icon}
                      </div>
                      <Badge
                        variant={
                          lastRun ? (isSuccess ? "success" : "warning") : "default"
                        }
                        size="sm"
                      >
                        {lastRun?.status || "Idle"}
                      </Badge>
                    </div>

                    <h3 className="text-xs font-heading font-bold text-ink truncate">
                      {ag.name}
                    </h3>
                    <p className="text-[10px] text-muted mt-0.5 line-clamp-2 font-medium">
                      {ag.role}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t-[1.5px] border-border/10 text-[10px] text-muted tabular-nums font-mono">
                    {lastRun?.started_at
                      ? `Last: ${new Date(lastRun.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : "Awaiting trigger"}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Runs Audit Table with Step Traces */}
          <Card className="bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card overflow-hidden shadow-xs">
            <div className="p-4 sm:p-5 border-b-[1.5px] border-border/10 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                Execution History & Step Traces
              </h3>
              <span className="text-xs text-muted tabular-nums font-bold">
                {runs.length} Runs Recorded
              </span>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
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
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b-[1.5px] border-border/10 bg-black/[0.02] dark:bg-white/[0.02] text-muted uppercase font-bold text-[11px]">
                      <th className="py-3 px-4">Agent Name</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Execution Summary</th>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/10 text-ink">
                    {runs.map((run) => (
                      <tr
                        key={run.id}
                        onClick={() => setInspectRun(run)}
                        className="cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                      >
                        <td className="py-3.5 px-4 font-bold capitalize">
                          {run.agent_name}
                        </td>
                        <td className="py-3.5 px-4">
                          <Badge
                            variant={
                              run.status === "completed"
                                ? "success"
                                : run.status === "running"
                                ? "warning"
                                : "danger"
                            }
                            size="sm"
                          >
                            {run.status}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 text-muted max-w-xs truncate font-mono text-[11px]">
                          {run.result_summary
                            ? JSON.stringify(run.result_summary)
                            : run.input_summary
                            ? JSON.stringify(run.input_summary)
                            : "Standard execution"}
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-muted font-medium">
                          {run.started_at
                            ? new Date(run.started_at).toLocaleString()
                            : "—"}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <Button variant="ghost" size="sm">
                            Inspect Trace →
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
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
              <div className="flex items-center justify-between p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-xs">
                <div>
                  <span className="font-bold text-muted">Status:</span>{" "}
                  <span className="font-bold uppercase text-ink">
                    {inspectRun.status}
                  </span>
                </div>
                <div className="tabular-nums text-muted font-medium">
                  {new Date(inspectRun.started_at).toLocaleString()}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">
                  Input Parameters
                </h4>
                <pre className="p-3.5 rounded-[14px] bg-surface border-[1.5px] border-border dark:border-border-card text-ink text-[11px] font-mono overflow-x-auto max-h-40">
                  {JSON.stringify(inspectRun.input_summary || {}, null, 2)}
                </pre>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">
                  Execution Output & Trace
                </h4>
                <pre className="p-3.5 rounded-[14px] bg-surface border-[1.5px] border-border dark:border-border-card text-ink text-[11px] font-mono overflow-x-auto max-h-56">
                  {JSON.stringify(inspectRun.result_summary || inspectRun, null, 2)}
                </pre>
              </div>

              <div className="pt-3 flex justify-end">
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
