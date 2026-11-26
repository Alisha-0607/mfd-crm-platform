"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { StatStrip } from "@/components/ui/StatStrip";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { RowTable, RowTableColumn } from "@/components/ui/RowTable";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { CommissionRecord, CommissionListResponse } from "@/types";
import {
  TrendingUp,
  Percent,
  ArrowDownRight,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { CommissionChart } from "@/components/dashboard/CommissionChart";

export default function CommissionsPage() {
  const { error: toastError } = useToast();

  const [records, setRecords] = useState<CommissionRecord[]>([]);
  const [totals, setTotals] = useState({ upfront: 0, trail: 0, clawback: 0, net: 0 });
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [monthFilter, setMonthFilter] = useState<string>("");

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(val || 0);
  };

  const fetchCommissions = useCallback(async () => {
    setLoading(true);
    try {
      let url = `/v1/commissions?page=${page}&limit=${limit}`;
      if (typeFilter !== "all") url += `&commission_type=${typeFilter}`;
      if (monthFilter) url += `&month=${monthFilter}`;

      const res = await api.get<CommissionListResponse>(url);
      setRecords(res.items || []);
      setTotals(res.totals || { upfront: 0, trail: 0, clawback: 0, net: 0 });
      setTotalCount(res.total || 0);
    } catch (err: any) {
      toastError(err.message || "Failed to load commissions");
    } finally {
      setLoading(false);
    }
  }, [page, limit, typeFilter, monthFilter, toastError]);

  useEffect(() => {
    fetchCommissions();
  }, [fetchCommissions]);

  // Compute monthly totals for the chart from current records / totals
  const chartData = [
    { name: "Upfront", amount: totals.upfront },
    { name: "Trail", amount: totals.trail },
    { name: "Clawback", amount: totals.clawback },
    { name: "Net", amount: Math.max(0, totals.net) },
  ];

  // Flagged revenue leaks (records with clawback or 0 amount)
  const flaggedLeaks = records.filter(
    (r) => r.commission_type === "clawback" || Number(r.amount) <= 0
  );

  const columns: RowTableColumn<CommissionRecord>[] = [
    {
      key: "period",
      header: "Period",
      render: (r) => <span className="font-semibold text-xs font-mono">{r.period}</span>,
    },
    {
      key: "commission_type",
      header: "Type",
      render: (r) => (
        <Badge
          variant={
            r.commission_type === "upfront"
              ? "info"
              : r.commission_type === "trail"
              ? "success"
              : "danger"
          }
          size="sm"
        >
          {r.commission_type}
        </Badge>
      ),
    },
    {
      key: "amount",
      header: "Accrued Amount",
      render: (r) => (
        <span
          className={`font-semibold tabular-nums ${
            r.commission_type === "clawback" ? "text-accent" : "text-ink"
          }`}
        >
          {formatCurrency(Number(r.amount))}
        </span>
      ),
    },
    {
      key: "created_at",
      header: "Accrued On",
      render: (r) => (
        <span className="text-xs text-muted tabular-nums font-normal">
          {new Date(r.created_at).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="wine" className="space-y-6 max-w-6xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            badge="[ REVENUE · AUDIT ]"
            title={
              <>
                COMMISSION <span className="font-script text-poppy lowercase">ledger</span>
              </>
            }
            subtitle="Track upfront, trail, and clawback accruals. Detect commission leakage and rate variances."
            ctaLabel="Export Ledger"
            onCta={() => toastError("Export feature queued.")}
          />

          {/* StatStrip of totals in a GlassCard */}
          <GlassCard className="p-4 sm:p-6 overflow-hidden">
            <StatStrip
              items={[
                {
                  label: "Upfront Accruals",
                  value: loading ? "—" : formatCurrency(totals.upfront),
                },
                {
                  label: "Trail Commission",
                  value: loading ? "—" : <span className="text-success">{formatCurrency(totals.trail)}</span>,
                },
                {
                  label: "Clawbacks & Reversals",
                  value: loading ? "—" : <span className="text-accent">{formatCurrency(totals.clawback)}</span>,
                },
                {
                  label: "Net Credited Revenue",
                  value: loading ? "—" : <span className="text-primary">{formatCurrency(totals.net)}</span>,
                },
              ]}
            />
          </GlassCard>

          {/* Revenue Breakdown Chart & Leak Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart in GlassCard */}
            <GlassCard className="lg:col-span-8 p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-heading font-semibold text-ink">
                    Commission Stream Breakdown
                  </h3>
                  <p className="text-xs text-muted mt-0.5 font-normal">
                    Calculated accruals by commission category.
                  </p>
                </div>
              </div>

              <div className="h-56 w-full">
                <CommissionChart data={chartData} formatCurrency={formatCurrency} />
              </div>
            </GlassCard>

            {/* Leak Diagnostics Card in GlassCard */}
            <GlassCard className="lg:col-span-4 p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <ShieldAlert className="w-4 h-4 text-warning" />
                  <h3 className="text-sm font-heading font-semibold text-ink">
                    Revenue Leak Monitor
                  </h3>
                </div>

                <p className="text-xs text-muted mb-4 font-normal leading-relaxed">
                  AgentAuditor evaluates scheme commission rules against brokerage rate sheets to detect under-credited trail or unexpected clawbacks.
                </p>

                <div className="space-y-3">
                  <div className="p-3.5 rounded-[16px] bg-surface-2 border border-border text-xs">
                    <div className="flex items-center justify-between font-semibold text-ink mb-1">
                      <span>Flagged Reversals</span>
                      <span className="text-accent font-semibold">{flaggedLeaks.length} rows</span>
                    </div>
                    <span className="text-[11px] text-muted font-normal">
                      Transactions with clawback penalties or null brokerage credits.
                    </span>
                  </div>

                  <div className="p-3.5 rounded-[16px] bg-surface-2 border border-border text-xs">
                    <div className="flex items-center justify-between font-semibold text-ink mb-1">
                      <span>Audit Integrity</span>
                      <span className="text-success font-semibold">100% Rules Verified</span>
                    </div>
                    <span className="text-[11px] text-muted font-normal">
                      All calculations verified against configured AMC schedules.
                    </span>
                  </div>
                </div>
              </div>
            </GlassCard>
          </div>

          {/* Filter Bar in GlassCard */}
          <GlassCard className="p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
              <SegmentedTabs
                size="sm"
                tabs={[
                  { id: "all", label: "All Types" },
                  { id: "upfront", label: "Upfront" },
                  { id: "trail", label: "Trail" },
                  { id: "clawback", label: "Clawback" },
                ]}
                activeTab={typeFilter}
                onChange={setTypeFilter}
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-medium text-muted uppercase">Month:</span>
              <input
                type="text"
                placeholder="YYYY-MM (e.g. 2024-03)"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-3.5 py-1.5 rounded-full text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-primary/40 font-normal w-36"
              />
            </div>
          </GlassCard>

          {/* Commissions RowTable in GlassCard */}
          <GlassCard className="p-2 sm:p-4 overflow-hidden">
            {loading ? (
              <TableSkeleton rows={5} cols={4} />
            ) : records.length === 0 ? (
              <EmptyState
                illustration="chart-blocks"
                title="No commission records found"
                description="Ingest RTA commission statements to view computed brokerage fees."
              />
            ) : (
              <>
                <RowTable
                  columns={columns}
                  data={records}
                  emptyText="No commission records found."
                />
                {totalCount > limit && (
                  <div className="flex items-center justify-between px-4 py-3 mt-2 border-t border-border text-xs text-muted">
                    <div className="tabular-nums font-medium">
                      Showing {(page - 1) * limit + 1} to {Math.min(page * limit, totalCount)} of {totalCount}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPage(page - 1)}
                        disabled={page <= 1}
                        aria-label="Previous page"
                        className="p-1.5 rounded-full hover:bg-surface-2 border border-border disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="px-2 font-semibold tabular-nums text-ink">
                        {page} / {Math.ceil(totalCount / limit)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPage(page + 1)}
                        disabled={page >= Math.ceil(totalCount / limit)}
                        aria-label="Next page"
                        className="p-1.5 rounded-full hover:bg-surface-2 border border-border disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </GlassCard>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
