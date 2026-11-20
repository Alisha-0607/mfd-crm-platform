"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "@/components/ui/PageHeader";
import { FloatingCard } from "@/components/ui/FloatingCard";
import { PromoBanner } from "@/components/ui/PromoBanner";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  CoinStackIllustration,
  RocketIllustration,
  ClipboardIllustration,
  SparkleIllustration,
  CalendarIllustration,
} from "@/components/ui/Illustrations";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { DashboardSummary } from "@/types";
import {
  Users,
  CheckSquare,
  Sparkles,
  Percent,
  UploadCloud,
  ArrowRight,
  Activity,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { AumChart } from "@/components/dashboard/AumChart";

export default function DashboardPage() {
  const router = useRouter();
  const { error: toastError } = useToast();

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState("Advisor");

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user && isMounted) {
        setUserName(
          (user.user_metadata?.full_name as string) ||
            user.email?.split("@")[0] ||
            "Advisor"
        );
      }
    });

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
    if (hour < 12) return "Good Morning";
    if (hour < 17) return "Good Afternoon";
    return "Good Evening";
  };

  const latestRun = data?.last_10_agent_runs?.[0];
  const pendingReviews = data?.pending_reviews ?? 0;

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6">
          {/* PageHeader "Good Morning, <name>!" */}
          <PageHeader
            title={`${getGreeting()}, ${userName}!`}
            subtitle="Here is your portfolio health, autonomous agent operations, and pending reviews."
            action={
              <Button
                variant="primary"
                size="sm"
                icon={<UploadCloud className="w-4 h-4" />}
                onClick={() => router.push("/import")}
              >
                Import Feed
              </Button>
            }
          />

          {/* 4 StatCards in different pastels */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Active Clients"
              value={loading ? "—" : data?.client_count || 0}
              subtitle="Managed investor accounts"
              icon={<Users className="w-4 h-4" />}
              tint="yellow"
              onClick={() => router.push("/clients")}
            />
            <StatCard
              title="Pending Reviews"
              value={loading ? "—" : pendingReviews}
              subtitle="Requires advisor intervention"
              icon={<CheckSquare className="w-4 h-4" />}
              tint="purple"
              trend={
                pendingReviews > 0
                  ? { value: "Action Required", isPositive: false }
                  : { value: "Queue Clear", isPositive: true }
              }
              onClick={() => router.push("/review")}
            />
            <StatCard
              title="New Opportunities"
              value={loading ? "—" : data?.new_opportunities || 0}
              subtitle="Rebalancing & capital leads"
              icon={<Sparkles className="w-4 h-4" />}
              tint="peach"
              onClick={() => router.push("/opportunities")}
            />
            <StatCard
              title="Commissions (MTD)"
              value={loading ? "—" : formatCurrency(data?.commission_this_month || 0)}
              subtitle="Upfront + Trail earned"
              icon={<Percent className="w-4 h-4" />}
              tint="teal"
              onClick={() => router.push("/commissions")}
            />
          </div>

          {/* Two Columns Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column (7 cols): Continue where you left off + Assets Chart */}
            <div className="lg:col-span-7 space-y-6">
              {/* "Continue where you left off" card */}
              <Card className="p-6 bg-surface dark:bg-surface relative overflow-hidden flex flex-col justify-between">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                      Continue Where You Left Off
                    </span>
                    <h3 className="text-lg font-heading font-bold text-ink mt-1">
                      {pendingReviews > 0
                        ? `${pendingReviews} pending transactions in review queue`
                        : latestRun
                        ? `Agent ${latestRun.agent_name} run completed`
                        : "No pending tasks at this moment"}
                    </h3>
                    <p className="text-xs text-muted mt-1 font-medium">
                      {pendingReviews > 0
                        ? "Review client orders before dispatching to execution partner."
                        : "All human-in-the-loop review queues are currently cleared."}
                    </p>

                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between text-xs text-muted font-bold">
                        <span>Workflow Completion</span>
                        <span>{pendingReviews > 0 ? "65%" : "100%"}</span>
                      </div>
                      <ProgressBar value={pendingReviews > 0 ? 65 : 100} />
                    </div>

                    <div className="mt-5">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => router.push(pendingReviews > 0 ? "/review" : "/import")}
                      >
                        {pendingReviews > 0 ? "Resume Review" : "Start New Ingestion"}
                      </Button>
                    </div>
                  </div>

                  <div className="shrink-0 -mr-2 -mt-2">
                    <CoinStackIllustration size={72} />
                  </div>
                </div>
              </Card>

              {/* Restyled Assets Chart Card (Orb removed) */}
              <Card className="p-6 bg-surface dark:bg-surface relative overflow-hidden">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-muted">
                      Total Assets Under Management
                    </span>
                    <div className="text-3xl sm:text-4xl font-heading font-bold text-ink tracking-tight mt-1.5 tabular-nums">
                      {loading ? (
                        <Skeleton className="h-10 w-48 rounded-lg" />
                      ) : (
                        formatCurrency(data?.total_assets_under_management || 0)
                      )}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-lime text-[#111111] border-[1.5px] border-border">
                    Active Portfolios
                  </span>
                </div>

                <div className="h-44 w-full mt-6 -mb-2">
                  {loading ? (
                    <Skeleton className="h-full w-full rounded-xl" />
                  ) : (
                    <AumChart
                      data={data?.assets_series_6m || []}
                      formatCurrency={formatCurrency}
                    />
                  )}
                </div>
              </Card>
            </div>

            {/* Right Column (5 cols): One FloatingCard "Latest agent activity" + PromoBanner */}
            <div className="lg:col-span-5 space-y-6">
              {/* FloatingCard: Overlaps a card edge, rotated -2deg, soft shadow, max one per page */}
              <FloatingCard className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-purple" />
                    <h3 className="text-sm font-heading font-bold text-ink">
                      Latest Agent Activity
                    </h3>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs"
                    onClick={() => router.push("/agent-activity")}
                  >
                    View All →
                  </Button>
                </div>

                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-11 w-full rounded-xl" />
                    ))}
                  </div>
                ) : !data?.last_10_agent_runs || data.last_10_agent_runs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted font-medium">
                    No recent agent executions recorded.
                  </div>
                ) : (
                  <div className="divide-y divide-border/10">
                    {data.last_10_agent_runs.slice(0, 4).map((run) => (
                      <div
                        key={run.id}
                        className="py-2.5 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`p-1.5 rounded-full border-[1.5px] border-border ${
                              run.status === "completed"
                                ? "bg-[var(--chip-success-bg)] text-success"
                                : run.status === "running"
                                ? "bg-[var(--chip-warning-bg)] text-warning"
                                : "bg-[var(--chip-danger-bg)] text-danger"
                            }`}
                          >
                            {run.status === "completed" ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-ink capitalize">
                              {run.agent_name} Agent
                            </div>
                            <div className="text-[10px] text-muted font-medium">
                              {run.started_at
                                ? new Date(run.started_at).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "Just now"}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-[12px] font-bold text-[10px] capitalize border-[1.5px] border-border ${
                            run.status === "completed"
                              ? "bg-[var(--chip-success-bg)] text-success"
                              : "bg-[var(--chip-warning-bg)] text-warning"
                          }`}
                        >
                          {run.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </FloatingCard>

              {/* Purple PromoBanner linking to /search */}
              <PromoBanner
                title="Search client communications"
                description="Use natural language to search across investor notes, transcripts, and WhatsApp chats."
                actionLabel="Open Search"
                actionHref="/search"
              />
            </div>
          </div>

          {/* Below: 2x2 shortcut cards with a curved lime shape and one illustration (Import, Review, Opportunities, WhatsApp) */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
              Quick Workflows
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Shortcut 1: Import */}
              <Card
                onClick={() => router.push("/import")}
                className="p-5 relative overflow-hidden cursor-pointer flex items-center justify-between group"
              >
                {/* Curved lime shape background */}
                <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-lime/60 dark:bg-lime/30 -z-0 pointer-events-none group-hover:scale-110 transition-transform" />

                <div className="relative z-10">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Data Intake
                  </span>
                  <h4 className="text-base font-heading font-bold text-ink mt-0.5">
                    Import RTA Statements
                  </h4>
                  <p className="text-xs text-muted font-medium mt-1 max-w-xs">
                    Parse CAMS & KFintech feeds via autonomous Ingestion agent.
                  </p>
                </div>

                <div className="relative z-10 shrink-0">
                  <RocketIllustration size={56} />
                </div>
              </Card>

              {/* Shortcut 2: Review */}
              <Card
                onClick={() => router.push("/review")}
                className="p-5 relative overflow-hidden cursor-pointer flex items-center justify-between group"
              >
                <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-lime/60 dark:bg-lime/30 -z-0 pointer-events-none group-hover:scale-110 transition-transform" />

                <div className="relative z-10">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Human-in-the-Loop
                  </span>
                  <h4 className="text-base font-heading font-bold text-ink mt-0.5">
                    Review Queue
                  </h4>
                  <p className="text-xs text-muted font-medium mt-1 max-w-xs">
                    {pendingReviews} low-confidence transactions waiting for your sign-off.
                  </p>
                </div>

                <div className="relative z-10 shrink-0">
                  <ClipboardIllustration size={56} />
                </div>
              </Card>

              {/* Shortcut 3: Opportunities */}
              <Card
                onClick={() => router.push("/opportunities")}
                className="p-5 relative overflow-hidden cursor-pointer flex items-center justify-between group"
              >
                <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-lime/60 dark:bg-lime/30 -z-0 pointer-events-none group-hover:scale-110 transition-transform" />

                <div className="relative z-10">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Advisory Growth
                  </span>
                  <h4 className="text-base font-heading font-bold text-ink mt-0.5">
                    Client Opportunities
                  </h4>
                  <p className="text-xs text-muted font-medium mt-1 max-w-xs">
                    Explore automated SIP restarts, folio rebalancing, and fresh leads.
                  </p>
                </div>

                <div className="relative z-10 shrink-0">
                  <SparkleIllustration size={56} />
                </div>
              </Card>

              {/* Shortcut 4: WhatsApp */}
              <Card
                onClick={() => router.push("/whatsapp")}
                className="p-5 relative overflow-hidden cursor-pointer flex items-center justify-between group"
              >
                <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-lime/60 dark:bg-lime/30 -z-0 pointer-events-none group-hover:scale-110 transition-transform" />

                <div className="relative z-10">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Client Interaction
                  </span>
                  <h4 className="text-base font-heading font-bold text-ink mt-0.5">
                    WhatsApp Assistant
                  </h4>
                  <p className="text-xs text-muted font-medium mt-1 max-w-xs">
                    Test client simulated WhatsApp order placement and confirmation.
                  </p>
                </div>

                <div className="relative z-10 shrink-0">
                  <CalendarIllustration size={56} />
                </div>
              </Card>
            </div>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
