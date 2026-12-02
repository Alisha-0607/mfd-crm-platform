"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { StatCard } from "@/components/ui/StatCard";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge } from "@/components/ui/Badge";
import { UsageChart } from "@/components/platform/UsageChart";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { FirmUsageItem, PlatformUsageResponse } from "@/types";
import {
  Activity,
  Cpu,
  UploadCloud,
  Users,
  RefreshCw,
  Search,
  ShieldCheck,
  Building2,
  BarChart3,
} from "lucide-react";

export default function PlatformUsagePage() {
  const { error: toastError } = useToast();

  const [usageData, setUsageData] = useState<FirmUsageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  const fetchUsage = useCallback(() => {
    setLoading(true);
    api
      .get<PlatformUsageResponse>("/v1/platform/usage")
      .then((res) => {
        setUsageData(res.items || []);
        setLoading(false);
      })
      .catch((err) => {
        setLoading(false);
        toastError(err instanceof Error ? err.message : "Failed to load usage counters");
      });
  }, [toastError]);

  useEffect(() => {
    fetchUsage();
  }, [fetchUsage]);

  // Aggregate telemetry counts only (Zero client PII)
  const totals = useMemo(() => {
    return usageData.reduce(
      (acc, item) => ({
        apiCalls: acc.apiCalls + (item.api_calls || 0),
        aiCalls: acc.aiCalls + (item.ai_calls || 0),
        imports: acc.imports + (item.imports || 0),
        activeAdvisors: acc.activeAdvisors + (item.active_users || 0),
      }),
      { apiCalls: 0, aiCalls: 0, imports: 0, activeAdvisors: 0 }
    );
  }, [usageData]);

  const filteredUsage = useMemo(() => {
    if (!searchQuery.trim()) return usageData;
    return usageData.filter((item) =>
      item.firm_name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [usageData, searchQuery]);

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="cerulean" className="space-y-8">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-6">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border bg-sand text-ink border-line mb-3 select-none">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-poppy" />
                <span>PLATFORM ADMIN</span>
              </div>
              <h1 className="font-display uppercase text-ink tracking-normal leading-[0.95] text-3xl sm:text-4xl md:text-5xl">
                USAGE
              </h1>
              <p className="text-xs sm:text-sm text-muted mt-2 font-body font-normal">
                Aggregate throughput counters, AI model invocations, and ingestion jobs per firm.
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={fetchUsage}
              disabled={loading}
            >
              Refresh Telemetry
            </Button>
          </div>

          {/* Privacy Guarantee Banner */}
          <div className="p-4 rounded-[20px] bg-sand/40 border border-line flex items-center gap-3 text-xs text-muted">
            <ShieldCheck className="w-4 h-4 text-teal shrink-0" />
            <span className="font-body">
              <strong className="font-semibold text-ink uppercase tracking-wider font-mono mr-1">
                Zero Client Data Policy:
              </strong>
              Platform analytics calculate aggregate usage counts only. Client names, PANs, contact details, and holding records are never accessed or retained here.
            </span>
          </div>

          {/* Aggregate Telemetry Counts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Total API Calls"
              value={totals.apiCalls.toLocaleString()}
              subtitle="Gateway transactions processed"
              icon={<Activity className="w-4 h-4 text-teal" />}
              tint="cerulean-pale"
            />
            <StatCard
              title="AI Invocations"
              value={totals.aiCalls.toLocaleString()}
              subtitle="LLM analysis & agent runs"
              icon={<Cpu className="w-4 h-4 text-poppy" />}
              tint="peach"
            />
            <StatCard
              title="Folio & CSV Imports"
              value={totals.imports.toLocaleString()}
              subtitle="RTA statements ingested"
              icon={<UploadCloud className="w-4 h-4 text-tangerine" />}
              tint="yellow"
            />
            <StatCard
              title="Active Advisors"
              value={totals.activeAdvisors.toLocaleString()}
              subtitle="Distinct advisor seats provisioned"
              icon={<Users className="w-4 h-4 text-sage" />}
              tint="sage-pale"
            />
          </div>

          {/* Usage Chart Section */}
          <div className="rounded-[24px] border border-line bg-paper p-6 shadow-card space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-line pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center text-muted shrink-0">
                  <BarChart3 className="w-4 h-4 text-ink" />
                </div>
                <div>
                  <h2 className="font-display uppercase text-lg text-ink leading-tight">
                    FIRM TELEMETRY BREAKDOWN
                  </h2>
                  <p className="text-xs text-muted">
                    Volume comparison across registered organizations.
                  </p>
                </div>
              </div>
              <Badge variant="cerulean" size="sm">
                [ COUNTS ONLY ]
              </Badge>
            </div>

            <div className="h-72 w-full pt-2">
              <UsageChart data={usageData} />
            </div>
          </div>

          {/* Per-Firm Usage Table */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display uppercase text-xl text-ink leading-tight">
                ACTIVITY BY FIRM
              </h2>

              <div className="relative max-w-xs w-full">
                <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Filter by firm name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-paper border border-line rounded-full text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-body"
                />
              </div>
            </div>

            {loading ? (
              <TableSkeleton rows={5} cols={5} />
            ) : filteredUsage.length === 0 ? (
              <EmptyState
                title="No firm activity found"
                description={
                  searchQuery
                    ? "No firms match the search filter."
                    : "No firm telemetry data has been accumulated yet."
                }
              />
            ) : (
              <div className="w-full flex flex-col gap-3">
                {/* Desktop View */}
                <div className="hidden md:block overflow-x-auto rounded-[24px] border border-line bg-paper shadow-card">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-line bg-sand/30">
                        <th className="py-3.5 px-5 text-xs font-semibold tracking-[0.1em] uppercase text-muted">
                          Firm
                        </th>
                        <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                          Active Advisors
                        </th>
                        <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                          API Calls
                        </th>
                        <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                          AI Calls
                        </th>
                        <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                          Imports
                        </th>
                        <th className="py-3.5 px-5 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                          Total Volume
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {filteredUsage.map((firm) => {
                        const totalOps =
                          firm.api_calls + firm.ai_calls + firm.imports;
                        return (
                          <tr
                            key={firm.firm_id}
                            className="transition-colors duration-150 hover:bg-sand/30"
                          >
                            <td className="py-4 px-5">
                              <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-full bg-sand border border-line flex items-center justify-center shrink-0 text-muted">
                                  <Building2 className="w-3.5 h-3.5 text-ink" />
                                </div>
                                <span className="font-semibold text-sm text-ink font-body">
                                  {firm.firm_name}
                                </span>
                              </div>
                            </td>

                            <td className="py-4 px-4 text-right font-mono text-sm text-ink tabular-nums">
                              {firm.active_users}
                            </td>

                            <td className="py-4 px-4 text-right font-mono text-sm text-ink tabular-nums">
                              {firm.api_calls.toLocaleString()}
                            </td>

                            <td className="py-4 px-4 text-right font-mono text-sm text-ink tabular-nums">
                              {firm.ai_calls.toLocaleString()}
                            </td>

                            <td className="py-4 px-4 text-right font-mono text-sm text-ink tabular-nums">
                              {firm.imports.toLocaleString()}
                            </td>

                            <td className="py-4 px-5 text-right font-mono text-sm font-semibold text-ink tabular-nums">
                              <span className="px-2 py-0.5 rounded-full bg-sand/60 border border-line">
                                {totalOps.toLocaleString()}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile View */}
                <div className="md:hidden space-y-3">
                  {filteredUsage.map((firm) => {
                    const totalOps =
                      firm.api_calls + firm.ai_calls + firm.imports;
                    return (
                      <div
                        key={firm.firm_id}
                        className="p-5 rounded-[24px] bg-paper border border-line shadow-card space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-sand border border-line flex items-center justify-center shrink-0 text-muted">
                              <Building2 className="w-3.5 h-3.5 text-ink" />
                            </div>
                            <span className="font-semibold text-sm text-ink">
                              {firm.firm_name}
                            </span>
                          </div>
                          <Badge variant="cerulean" size="sm">
                            {totalOps} OPS
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-line font-mono">
                          <div className="flex justify-between p-2 rounded-xl bg-sand/30">
                            <span className="text-muted">Advisors:</span>
                            <span className="font-semibold text-ink">
                              {firm.active_users}
                            </span>
                          </div>
                          <div className="flex justify-between p-2 rounded-xl bg-sand/30">
                            <span className="text-muted">API Calls:</span>
                            <span className="font-semibold text-ink">
                              {firm.api_calls}
                            </span>
                          </div>
                          <div className="flex justify-between p-2 rounded-xl bg-sand/30">
                            <span className="text-muted">AI Calls:</span>
                            <span className="font-semibold text-ink">
                              {firm.ai_calls}
                            </span>
                          </div>
                          <div className="flex justify-between p-2 rounded-xl bg-sand/30">
                            <span className="text-muted">Imports:</span>
                            <span className="font-semibold text-ink">
                              {firm.imports}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
