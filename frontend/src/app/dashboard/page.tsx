"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { Button } from "@/components/ui/Button";
import { GlossyOrb } from "@/components/ui/GlossyOrb";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { DashboardSummary } from "@/types";
import {
  Users,
  CheckSquare,
  Sparkles,
  Percent,
  UploadCloud,
  Search,
  MessageSquare,
  ArrowRight,
  TrendingUp,
  Activity,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

export default function DashboardPage() {
  const router = useRouter();
  const { error: toastError } = useToast();

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    api
      .get<DashboardSummary>("/v1/dashboard/summary")
      .then((res) => {
        if (isMounted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          toastError(err.message || "Failed to load dashboard metrics");
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [toastError]);

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6">
          {/* Greeting */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight">
                {getGreeting()}, Advisor
              </h2>
              <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
                Here is your portfolio health, autonomous agent operations, and pending reviews.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                icon={<UploadCloud className="w-4 h-4" />}
                onClick={() => router.push("/import")}
              >
                Import Feed
              </Button>
            </div>
          </div>

          {/* Bento Grid */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Header Hero Card (AUM + 6m chart + glossy orb) */}
            <Card
              variant="elevated"
              className="md:col-span-8 p-6 sm:p-7 bg-gradient-to-br from-cream-light via-white to-rose/10 dark:from-indigo-surface dark:via-indigo-card dark:to-plum/20 relative overflow-hidden flex flex-col justify-between"
            >
              <div className="flex items-start justify-between relative z-10">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-mauve dark:text-rose">
                    Total Assets Under Management
                  </span>
                  <div className="text-3xl sm:text-4xl font-extrabold text-ink dark:text-cream tracking-tight mt-1.5 tabular-nums">
                    {loading ? (
                      <Skeleton className="h-10 w-48 rounded-lg" />
                    ) : (
                      formatCurrency(data?.total_assets_under_management || 0)
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-2 text-xs text-mauve dark:text-rose/80">
                    <span className="inline-flex items-center gap-1 text-success font-semibold">
                      <TrendingUp className="w-3.5 h-3.5" /> +4.2%
                    </span>
                    <span>vs last calendar month</span>
                  </div>
                </div>

                <div className="hidden sm:block shrink-0">
                  <GlossyOrb size={110} />
                </div>
              </div>

              {/* 6-Month Assets Trend Area Chart */}
              <div className="h-36 w-full mt-6 -mb-2 relative z-10">
                {loading ? (
                  <Skeleton className="h-full w-full rounded-xl" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={data?.assets_series_6m || []}
                      margin={{ top: 5, right: 10, left: -20, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="aumGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#522B5B" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#DFB6B2" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="month"
                        stroke="#854F6C"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis hide />
                      <Tooltip
                        formatter={(val: any) => [formatCurrency(Number(val)), "AUM"]}
                        contentStyle={{
                          backgroundColor: "#190019",
                          borderColor: "rgba(223, 182, 178, 0.2)",
                          borderRadius: "12px",
                          color: "#FBE4D8",
                          fontSize: "11px",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="aum"
                        stroke="#522B5B"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#aumGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            {/* Quick Actions Bento Card */}
            <Card className="md:col-span-4 p-6 flex flex-col justify-between bg-white dark:bg-indigo-surface">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-4">
                  Quick Actions
                </h3>
                <div className="space-y-2.5">
                  <button
                    onClick={() => router.push("/import")}
                    className="w-full flex items-center justify-between p-3 rounded-2xl bg-cream-light/60 hover:bg-cream dark:bg-plum/20 dark:hover:bg-plum/40 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-plum/10 text-plum dark:bg-rose/20 dark:text-rose">
                        <UploadCloud className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-ink dark:text-cream">
                          Import CAMS/KFintech Feed
                        </div>
                        <div className="text-[10px] text-mauve dark:text-rose/70">
                          Parse CSV or XLSX statement
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-mauve" />
                  </button>

                  <button
                    onClick={() => router.push("/search")}
                    className="w-full flex items-center justify-between p-3 rounded-2xl bg-cream-light/60 hover:bg-cream dark:bg-plum/20 dark:hover:bg-plum/40 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-mauve/10 text-mauve dark:bg-rose/20 dark:text-rose">
                        <Search className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-ink dark:text-cream">
                          Search Client Notes
                        </div>
                        <div className="text-[10px] text-mauve dark:text-rose/70">
                          Semantic query across WhatsApp & Voice
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-mauve" />
                  </button>

                  <button
                    onClick={() => router.push("/whatsapp")}
                    className="w-full flex items-center justify-between p-3 rounded-2xl bg-cream-light/60 hover:bg-cream dark:bg-plum/20 dark:hover:bg-plum/40 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-indigo/10 text-indigo dark:bg-rose/20 dark:text-rose">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-ink dark:text-cream">
                          WhatsApp Assistant Simulator
                        </div>
                        <div className="text-[10px] text-mauve dark:text-rose/70">
                          Simulate client purchase instructions
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-mauve" />
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-plum/10 dark:border-rose/10 flex items-center justify-between text-[11px] text-mauve dark:text-rose/70">
                <span>Autonomous Agents Status</span>
                <span className="inline-flex items-center gap-1 text-success font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" /> All 5 Active
                </span>
              </div>
            </Card>

            {/* 4 KPI StatCards */}
            <div className="md:col-span-3">
              <StatCard
                title="Active Clients"
                value={loading ? "—" : data?.client_count || 0}
                subtitle="Managed investor accounts"
                icon={<Users className="w-4 h-4" />}
                tint="cream"
                onClick={() => router.push("/clients")}
              />
            </div>

            <div className="md:col-span-3">
              <StatCard
                title="Pending Reviews"
                value={loading ? "—" : data?.pending_reviews || 0}
                subtitle="Confidence score < 92%"
                icon={<CheckSquare className="w-4 h-4" />}
                tint="plum"
                trend={
                  (data?.pending_reviews || 0) > 0
                    ? { value: "Action Required", isPositive: false }
                    : { value: "Queue Clear", isPositive: true }
                }
                onClick={() => router.push("/review")}
              />
            </div>

            <div className="md:col-span-3">
              <StatCard
                title="New Opportunities"
                value={loading ? "—" : data?.new_opportunities || 0}
                subtitle="Rebalancing & fresh capital leads"
                icon={<Sparkles className="w-4 h-4" />}
                tint="rose"
                onClick={() => router.push("/opportunities")}
              />
            </div>

            <div className="md:col-span-3">
              <StatCard
                title="Commissions (MTD)"
                value={loading ? "—" : formatCurrency(data?.commission_this_month || 0)}
                subtitle="Upfront + Trail earned"
                icon={<Percent className="w-4 h-4" />}
                tint="mauve"
                onClick={() => router.push("/commissions")}
              />
            </div>

            {/* Bottom Row: Latest Agent Runs Feed & Opportunities Preview */}
            <Card className="md:col-span-7 p-6 bg-white dark:bg-indigo-surface">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-plum dark:text-rose" />
                  <h3 className="text-sm font-bold text-ink dark:text-cream">
                    Latest Autonomous Agent Activity
                  </h3>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => router.push("/agent-activity")}
                >
                  View All Runs →
                </Button>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className="h-12 w-full rounded-xl" />
                  ))}
                </div>
              ) : !data?.last_10_agent_runs || data.last_10_agent_runs.length === 0 ? (
                <div className="p-8 text-center text-xs text-mauve dark:text-rose/80">
                  No recent agent executions recorded. Run an ingestion or search to view audit logs.
                </div>
              ) : (
                <div className="divide-y divide-plum/5 dark:divide-rose/5">
                  {data.last_10_agent_runs.slice(0, 5).map((run) => (
                    <div
                      key={run.id}
                      className="py-3 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-2 rounded-full ${
                            run.status === "completed"
                              ? "bg-success-light text-success dark:bg-success/20 dark:text-success-dark"
                              : run.status === "running"
                              ? "bg-warning-light text-warning dark:bg-warning/20 dark:text-warning-dark"
                              : "bg-danger-light text-danger dark:bg-danger/20 dark:text-danger-dark"
                          }`}
                        >
                          {run.status === "completed" ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div>
                          <div className="font-semibold text-ink dark:text-cream capitalize">
                            {run.agent_name} Agent
                          </div>
                          <div className="text-[11px] text-mauve dark:text-rose/70">
                            {run.started_at ? new Date(run.started_at).toLocaleString() : "Just now"}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full font-medium text-[11px] capitalize ${
                          run.status === "completed"
                            ? "bg-success-light text-success dark:bg-success/20 dark:text-success-dark"
                            : "bg-warning-light text-warning"
                        }`}
                      >
                        {run.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Opportunities Compact Preview */}
            <Card className="md:col-span-5 p-6 bg-white dark:bg-indigo-surface flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-plum dark:text-rose" />
                    <h3 className="text-sm font-bold text-ink dark:text-cream">
                      Priority Advisory Opportunities
                    </h3>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => router.push("/opportunities")}
                  >
                    Scan Now →
                  </Button>
                </div>

                <p className="text-xs text-mauve dark:text-rose/80 mb-4">
                  Autonomous scanner identifies SIP restarts, milestone rebalancing, and tax harvesting opportunities.
                </p>

                <div className="space-y-2.5">
                  <div className="p-3 rounded-2xl bg-cream-light/60 dark:bg-plum/20 border border-plum/10 dark:border-rose/10">
                    <div className="flex items-center justify-between text-xs font-semibold text-ink dark:text-cream mb-1">
                      <span>NFO Fresh Deployment</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose/25 text-ink font-bold">
                        High Potential
                      </span>
                    </div>
                    <p className="text-[11px] text-mauve dark:text-rose/80">
                      3 clients have liquid balances eligible for active multi-asset allocation funds.
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-cream-light/60 dark:bg-plum/20 border border-plum/10 dark:border-rose/10">
                    <div className="flex items-center justify-between text-xs font-semibold text-ink dark:text-cream mb-1">
                      <span>ELSS Tax Saving</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cream text-ink font-bold">
                        Tax Harvest
                      </span>
                    </div>
                    <p className="text-[11px] text-mauve dark:text-rose/80">
                      Clients nearing section 80C threshold without scheduled quarterly deductions.
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-plum/10 dark:border-rose/10 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => router.push("/opportunities")}
                >
                  Review All Leads ({data?.new_opportunities || 0})
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
