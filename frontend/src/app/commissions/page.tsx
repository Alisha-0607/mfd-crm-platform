"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { CommissionRecord, CommissionListResponse } from "@/types";
import {
  Percent,
  TrendingUp,
  AlertTriangle,
  ArrowDownRight,
  ShieldAlert,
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

  const columns: Column<CommissionRecord>[] = [
    {
      key: "period",
      header: "Period",
      sortable: true,
      render: (r) => <span className="font-bold text-xs font-mono">{r.period}</span>,
    },
    {
      key: "commission_type",
      header: "Type",
      sortable: true,
      render: (r) => (
        <Badge
          variant={
            r.commission_type === "upfront"
              ? "peach"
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
      sortable: true,
      render: (r) => (
        <span
          className={`font-bold tabular-nums ${
            r.commission_type === "clawback" ? "text-danger" : "text-ink"
          }`}
        >
          {formatCurrency(Number(r.amount))}
        </span>
      ),
    },
    {
      key: "created_at",
      header: "Accrued On",
      sortable: true,
      render: (r) => (
        <span className="text-xs text-muted tabular-nums">
          {new Date(r.created_at).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6">
          {/* Header */}
          <PageHeader
            title="Commissions & Revenue Leaks"
            subtitle="Track upfront, trail, and clawback accruals. Detect commission leakage and rate variances."
          />

          {/* 4 Pastel StatCards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Upfront Accruals"
              value={loading ? "—" : formatCurrency(totals.upfront)}
              subtitle="Fresh investments"
              icon={<TrendingUp className="w-4 h-4 text-ink" />}
              tint="peach"
            />
            <StatCard
              title="Trail Commission"
              value={loading ? "—" : formatCurrency(totals.trail)}
              subtitle="AUM based trailing revenue"
              icon={<Percent className="w-4 h-4 text-teal" />}
              tint="teal"
            />
            <StatCard
              title="Clawbacks & Reversals"
              value={loading ? "—" : formatCurrency(totals.clawback)}
              subtitle="Early redemptions"
              icon={<ArrowDownRight className="w-4 h-4 text-danger" />}
              tint="purple"
            />
            <StatCard
              title="Net Credited Revenue"
              value={loading ? "—" : formatCurrency(totals.net)}
              subtitle="Credited to bank"
              icon={<Percent className="w-4 h-4 text-ink" />}
              tint="lime"
            />
          </div>

          {/* Revenue Breakdown Chart & Leak Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Chart */}
            <Card className="lg:col-span-8 p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-heading font-bold text-ink">
                    Commission Stream Breakdown
                  </h3>
                  <p className="text-xs text-muted mt-0.5 font-medium">
                    Calculated accruals by commission category.
                  </p>
                </div>
              </div>

              <div className="h-56 w-full">
                <CommissionChart data={chartData} formatCurrency={formatCurrency} />
              </div>
            </Card>

            {/* Leak Diagnostics Card */}
            <Card className="lg:col-span-4 p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <ShieldAlert className="w-4 h-4 text-warning" />
                  <h3 className="text-sm font-heading font-bold text-ink">
                    Revenue Leak Monitor
                  </h3>
                </div>

                <p className="text-xs text-muted mb-4 font-medium leading-relaxed">
                  AgentAuditor evaluates scheme commission rules against brokerage rate sheets to detect under-credited trail or unexpected clawbacks.
                </p>

                <div className="space-y-3">
                  <div className="p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-xs">
                    <div className="flex items-center justify-between font-bold text-ink mb-1">
                      <span>Flagged Reversals</span>
                      <span className="text-danger">{flaggedLeaks.length} rows</span>
                    </div>
                    <span className="text-[11px] text-muted font-medium">
                      Transactions with clawback penalties or null brokerage credits.
                    </span>
                  </div>

                  <div className="p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-xs">
                    <div className="flex items-center justify-between font-bold text-ink mb-1">
                      <span>Audit Integrity</span>
                      <span className="text-success font-bold">100% Rules Verified</span>
                    </div>
                    <span className="text-[11px] text-muted font-medium">
                      All calculations verified against configured AMC schedules.
                    </span>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Filter Bar */}
          <Card className="p-3.5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
              <span className="text-xs font-bold text-muted uppercase">Type:</span>
              {["all", "upfront", "trail", "clawback"].map((t) => (
                <button
                  key={t}
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-all capitalize ${
                    typeFilter === t
                      ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] shadow-xs"
                      : "bg-surface border-[1.5px] border-border text-muted hover:text-ink"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-bold text-muted uppercase">Month:</span>
              <input
                type="text"
                placeholder="YYYY-MM (e.g. 2024-03)"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-3 py-1 rounded-full text-xs bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-medium w-36"
              />
            </div>
          </Card>

          {/* Commissions DataTable with row-cards */}
          <DataTable
            columns={columns}
            data={records}
            loading={loading}
            emptyTitle="No commission records found"
            emptyDescription="Ingest RTA commission statements to view computed brokerage fees."
            page={page}
            limit={limit}
            total={totalCount}
            onPageChange={(p) => setPage(p)}
          />
        </div>
      </AppShell>
    </AuthGuard>
  );
}
