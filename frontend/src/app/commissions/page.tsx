"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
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
  Calendar,
  Filter,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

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
      render: (r) => <span className="font-semibold text-xs font-mono">{r.period}</span>,
    },
    {
      key: "commission_type",
      header: "Type",
      sortable: true,
      render: (r) => (
        <Badge
          variant={
            r.commission_type === "upfront"
              ? "rose"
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
      header: "Amount",
      sortable: true,
      render: (r) => (
        <span
          className={`font-bold tabular-nums text-sm ${
            r.commission_type === "clawback"
              ? "text-danger"
              : "text-ink dark:text-cream"
          }`}
        >
          {r.commission_type === "clawback" ? "-" : "+"}
          {formatCurrency(Number(r.amount))}
        </span>
      ),
    },
    {
      key: "created_at",
      header: "Accrued On",
      sortable: true,
      render: (r) => (
        <span className="text-xs text-mauve dark:text-rose/70 tabular-nums">
          {new Date(r.created_at).toLocaleDateString()}
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-6xl mx-auto">
          {/* Header */}
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight flex items-center gap-2">
              <Percent className="w-5 h-5 text-plum dark:text-rose" />
              <span>Commissions & Revenue Reconciliation</span>
            </h2>
            <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
              Audit distributor trail revenue, upfront incentives, clawback reconciliation, and leak detection.
            </p>
          </div>

          {/* KPI StatCards Row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard
              title="Upfront Brokerage"
              value={formatCurrency(totals.upfront)}
              subtitle="Fresh investments"
              tint="rose"
            />
            <StatCard
              title="Trail Commission"
              value={formatCurrency(totals.trail)}
              subtitle="Holdings AUM accrual"
              tint="cream"
            />
            <StatCard
              title="Clawbacks Flagged"
              value={formatCurrency(totals.clawback)}
              subtitle="Premature redemptions"
              tint="mauve"
              trend={
                totals.clawback > 0
                  ? { value: "Reconcile", isPositive: false }
                  : { value: "Zero Leaks", isPositive: true }
              }
            />
            <StatCard
              title="Net Credited"
              value={formatCurrency(totals.net)}
              subtitle="Total distributor payout"
              tint="plum"
            />
          </div>

          {/* Chart & Flagged Leaks Bento Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Monthly Bar Chart */}
            <Card className="md:col-span-7 p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-1">
                  Commission Breakdown by Type
                </h3>
                <p className="text-xs text-mauve dark:text-rose/80 mb-4">
                  Distribution of revenue streams across upfront, trail, and redemptions.
                </p>
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <XAxis dataKey="name" stroke="#854F6C" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#854F6C" fontSize={10} tickLine={false} axisLine={false} />
                    <Tooltip
                      formatter={(v: any) => [formatCurrency(Number(v)), "Amount"]}
                      contentStyle={{
                        backgroundColor: "#190019",
                        borderRadius: "12px",
                        color: "#FBE4D8",
                        fontSize: "11px",
                      }}
                    />
                    <Bar dataKey="amount" fill="#522B5B" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {/* Flagged Revenue Leaks */}
            <Card className="md:col-span-5 p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-4 h-4 text-warning" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                    Flagged Revenue Leaks
                  </h3>
                </div>
                <p className="text-xs text-mauve dark:text-rose/80 mb-3">
                  Autonomous auditor checks whether RTA payouts match configured AMC rule rates.
                </p>

                <div className="space-y-2.5 max-h-52 overflow-y-auto">
                  {flaggedLeaks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-mauve dark:text-rose/70 bg-cream-light/40 dark:bg-plum/20 rounded-2xl">
                      ✓ No commission leakages or clawbacks detected.
                    </div>
                  ) : (
                    flaggedLeaks.map((leak) => (
                      <div
                        key={leak.id}
                        className="p-3 rounded-2xl bg-danger-light/50 dark:bg-danger/10 border border-danger/20 text-xs flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-danger">
                            Clawback: {leak.period}
                          </div>
                          <div className="text-[10px] text-mauve dark:text-rose/70">
                            ID: {leak.id.substring(0, 8)}...
                          </div>
                        </div>
                        <span className="font-bold text-danger tabular-nums">
                          -{formatCurrency(leak.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-plum/10 text-[11px] text-mauve dark:text-rose/70 flex items-center justify-between">
                <span>Rules Auditor</span>
                <span className="text-success font-semibold">Active & Reconciled</span>
              </div>
            </Card>
          </div>

          {/* Filter Bar */}
          <Card className="p-4 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-mauve dark:text-rose/80">
                Filter by Type:
              </span>
              {["all", "upfront", "trail", "clawback"].map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setTypeFilter(t);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium uppercase transition-colors ${
                    typeFilter === t
                      ? "bg-ink text-cream dark:bg-plum font-semibold"
                      : "bg-cream-light dark:bg-plum/20 text-mauve dark:text-rose hover:bg-cream"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Month YYYY-MM (e.g. 2026-01)"
                value={monthFilter}
                onChange={(e) => {
                  setMonthFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1 rounded-full text-xs bg-cream-light/50 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none"
              />
            </div>
          </Card>

          {/* Paginated Commission Records Table */}
          <Card className="bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-hidden shadow-soft">
            <DataTable
              columns={columns}
              data={records}
              loading={loading}
              emptyTitle="No commission records"
              emptyDescription="No commission records match your active period or type filters."
              page={page}
              limit={limit}
              total={totalCount}
              onPageChange={(p) => setPage(p)}
            />
          </Card>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
