"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { StatCard } from "@/components/ui/StatCard";
import { CardCarousel } from "@/components/ui/CardCarousel";
import {
  TiltedCard,
  Marquee,
  Monstera,
  FivePetalFlower,
  RupeeCoin,
  Leaf,
  ArchFrame,
} from "@/components/ui/Art";
import { api, invalidateCache } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { formatDisplayName } from "@/lib/displayName";
import { useProfile } from "@/hooks/useProfile";
import { DashboardSummary, AgentRun } from "@/types";
import {
  ArrowRight,
  UploadCloud,
  CheckSquare,
  Sparkles,
  MessageSquare,
  Users,
  DollarSign,
  TrendingUp,
  RefreshCw,
} from "lucide-react";
import { AumChart } from "@/components/dashboard/AumChart";

export default function DashboardPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();
  const { role } = useProfile();

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingNavs, setRefreshingNavs] = useState(false);
  const [userName, setUserName] = useState("there");

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user && isMounted) {
        const name = formatDisplayName(
          (user.user_metadata?.full_name as string) ||
            (user.user_metadata?.name as string),
          user.email
        );
        setUserName(name);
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

  const formatNavDate = (dateStr?: string | null) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  };

  const navAsOfLabel = formatNavDate(data?.nav_as_of);

  const handleRefreshNavs = async () => {
    setRefreshingNavs(true);
    try {
      const res = await api.post<{
        status: string;
        updated: number;
        matched: number;
        message?: string;
      }>("/v1/dashboard/refresh-navs", {});
      if (res.status === "skipped") {
        toastError(res.message || "Could not refresh NAVs; existing values kept.");
      } else {
        toastSuccess(`Refreshed NAVs for ${res.updated} holding(s).`);
        invalidateCache("/v1/dashboard");
        invalidateCache("/v1/clients");
        const updatedSummary = await api.get<DashboardSummary>("/v1/dashboard/summary");
        setData(updatedSummary);
      }
    } catch (err: any) {
      toastError(err.message || "Failed to refresh NAVs");
    } finally {
      setRefreshingNavs(false);
    }
  };

  const todayFormatted = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());

  const pendingReviews = data?.pending_reviews ?? 0;
  const totalAum = data?.total_assets_under_management || data?.total_aum || 0;
  const commissionThisMonth =
    data?.commission_this_month || data?.commission_total_this_month || 0;

  const getStepSummary = (run: AgentRun | any) => {
    if (!run) return "Execution finished with verified outputs.";
    if (run.result_summary) {
      if (typeof run.result_summary === "string") return run.result_summary;
      if (run.result_summary.summary) return run.result_summary.summary;
      if (run.result_summary.message) return run.result_summary.message;
      if (run.result_summary.records_imported !== undefined) {
        return `Imported ${run.result_summary.records_imported} transactions, ${
          run.result_summary.pending_reviews || 0
        } flagged for review.`;
      }
      if (run.result_summary.opportunities_found !== undefined) {
        return `Identified ${run.result_summary.opportunities_found} rebalancing opportunities across folios.`;
      }
    }
    if (run.step_trace && Array.isArray(run.step_trace) && run.step_trace.length > 0) {
      const stepNames = run.step_trace
        .map((s: any) => s.step_name || s.name || "step")
        .slice(0, 3)
        .join(", ");
      return `Executed ${run.step_trace.length} autonomous steps: ${stepNames}.`;
    }
    return `Agent ${run.agent_name || "autonomous"} executed with status: ${
      run.status || "completed"
    }.`;
  };

  const carouselItems =
    data?.last_10_agent_runs && data.last_10_agent_runs.length > 0
      ? data.last_10_agent_runs.slice(0, 6).map((run) => ({
          id: run.id,
          timeLabel: run.started_at
            ? new Date(run.started_at).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }) + " • Today"
            : "2026",
          title: `${run.agent_name.charAt(0).toUpperCase() + run.agent_name.slice(1)} Agent`,
          badge: run.status,
          subtitle: `Autonomous run #${run.id.slice(0, 8)}`,
          runData: run,
        }))
      : [
          {
            id: "run-ingestion",
            timeLabel: "10:30 AM • Today",
            title: "Ingestion Agent",
            badge: "completed",
            subtitle: "Processed CAMS daily feed",
            runData: {
              id: "run-ingestion",
              agent_name: "ingestion",
              status: "completed",
              result_summary: {
                summary:
                  "Parsed 18 transactions from CAMS CAS feed. 2 low-confidence items routed to review queue.",
              },
            },
          },
          {
            id: "run-review",
            timeLabel: "11:15 AM • Today",
            title: "Review Agent",
            badge: "completed",
            subtitle: "Confidence matching & verification",
            runData: {
              id: "run-review",
              agent_name: "review",
              status: "completed",
              result_summary: {
                summary:
                  "Resolved 4 investor folio matches with PAN cross-referencing.",
              },
            },
          },
          {
            id: "run-rebalance",
            timeLabel: "11:45 AM • Today",
            title: "Rebalance Agent",
            badge: "completed",
            subtitle: "Client equity/debt drift check",
            runData: {
              id: "run-rebalance",
              agent_name: "rebalance",
              status: "completed",
              result_summary: {
                summary:
                  "Identified 3 client portfolios drifted >5% from target asset allocation.",
              },
            },
          },
          {
            id: "run-whatsapp",
            timeLabel: "12:10 PM • Today",
            title: "WhatsApp Agent",
            badge: "running",
            subtitle: "Client conversational assistant",
            runData: {
              id: "run-whatsapp",
              agent_name: "whatsapp",
              status: "running",
              result_summary: {
                summary:
                  "Active session handling portfolio valuation and NAV enquiry.",
              },
            },
          },
        ];

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="tangerine" className="space-y-12">
          {/* TWO-COLUMN HERO */}
          <div className="relative py-8 sm:py-12 px-6 sm:px-10 rounded-[32px] bg-paper dark:bg-paper border border-line shadow-card overflow-hidden">
            {/* Art: monstera + flower in corners, 3 floating coins */}
            <Monstera
              size={90}
              color="var(--sage)"
              className="absolute -top-6 -left-6 opacity-35 select-none pointer-events-none"
            />
            <FivePetalFlower
              size={80}
              color="var(--pink)"
              className="absolute -bottom-6 -right-6 opacity-35 select-none pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-6 right-[42%] opacity-85 select-none animate-in fade-in"
            >
              <RupeeCoin size={42} />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-5 left-[38%] opacity-75 select-none hidden sm:block animate-in fade-in"
            >
              <RupeeCoin size={36} />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-4 sm:right-8 opacity-80 select-none hidden md:block animate-in fade-in"
            >
              <RupeeCoin size={44} />
            </div>

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              {/* Left Column */}
              <div className="lg:col-span-7 space-y-4">
                {/* Mono date badge */}
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full font-mono text-xs uppercase tracking-wider bg-sand text-ink border border-line select-none">
                  <span>{todayFormatted}</span>
                </div>

                {/* Pinyon Script "Good afternoon," in poppy over a giant Anton name */}
                <div>
                  <span className="font-script text-3xl sm:text-4xl md:text-5xl text-poppy block leading-tight">
                    Good afternoon,
                  </span>
                  <h1 className="font-display font-normal uppercase text-5xl sm:text-7xl md:text-8xl text-ink tracking-tight leading-[0.95]">
                    {userName}
                  </h1>
                </div>

                {/* Subline with real numbers */}
                <p className="text-sm sm:text-base text-muted font-normal font-body max-w-xl leading-relaxed">
                  {loading
                    ? "Managing your advisory practice metrics and verified folios..."
                    : `Managing ${formatCurrency(totalAum)} across ${
                        data?.client_count || 0
                      } active clients with ${pendingReviews} items requiring review.`}
                </p>

                {/* Poppy pill IMPORT STATEMENTS, ghost link OPEN REVIEW QUEUE */}
                <div className="pt-2 flex flex-wrap items-center gap-4">
                  <Link
                    href="/import"
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-poppy text-cream hover:bg-poppy-hover font-semibold text-xs uppercase tracking-[0.1em] shadow-sm transition-all active:scale-95"
                  >
                    <span>IMPORT STATEMENTS</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <Link
                    href="/review"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs uppercase tracking-[0.1em] font-semibold text-ink hover:text-poppy transition-colors underline underline-offset-4 decoration-line hover:decoration-poppy"
                  >
                    <span>OPEN REVIEW QUEUE</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>

                  {role === "staff" && (
                    <button
                      type="button"
                      onClick={handleRefreshNavs}
                      disabled={refreshingNavs}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-line bg-sand/70 hover:bg-sand text-xs uppercase tracking-[0.1em] font-semibold text-ink transition-colors disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingNavs ? "animate-spin" : ""}`} />
                      <span>{refreshingNavs ? "Refreshing NAVs..." : "Refresh NAVs"}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Right Column: TiltedCard "[ BOOK SNAPSHOT · ID ]" */}
              <div className="lg:col-span-5 flex justify-center">
                <TiltedCard
                  label="[ BOOK SNAPSHOT · ID ]"
                  className="w-full max-w-sm sm:max-w-md bg-paper dark:bg-paper"
                >
                  <div className="space-y-3 font-mono text-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-line">
                      <span className="text-muted uppercase tracking-wider">AUM</span>
                      <div className="text-right">
                        <span className="text-ink font-semibold tabular-nums text-sm block">
                          {loading ? "..." : formatCurrency(totalAum)}
                        </span>
                        {!loading && navAsOfLabel && (
                          <span className="text-[10px] text-muted block">
                            NAV as of {navAsOfLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-line">
                      <span className="text-muted uppercase tracking-wider">CLIENTS</span>
                      <span className="text-ink font-semibold tabular-nums text-sm">
                        {loading ? "..." : data?.client_count || 0}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-line">
                      <span className="text-muted uppercase tracking-wider">
                        PENDING REVIEWS
                      </span>
                      <span className="text-ink font-semibold tabular-nums text-sm">
                        {loading ? "..." : pendingReviews}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pb-2 border-b border-line">
                      <span className="text-muted uppercase tracking-wider">
                        COMMISSION MTD
                      </span>
                      <span className="text-ink font-semibold tabular-nums text-sm">
                        {loading ? "..." : formatCurrency(commissionThisMonth)}
                      </span>
                    </div>

                    {/* Status chip from summary data */}
                    <div className="pt-2 flex items-center justify-between">
                      <span className="text-muted uppercase tracking-wider text-[10px]">
                        Status
                      </span>
                      <span
                        className={clsx(
                          "px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider border",
                          pendingReviews > 0
                            ? "bg-yellow text-ink border-yellow"
                            : "bg-sage-pale text-ink border-sage/30"
                        )}
                      >
                        {pendingReviews > 0
                          ? `${pendingReviews} pending`
                          : "Verified clear"}
                      </span>
                    </div>
                  </div>
                </TiltedCard>
              </div>
            </div>
          </div>

          {/* TINTED STATCARDS (Anton numbers) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Assets Under Management"
              value={loading ? "—" : formatCurrency(totalAum)}
              subtitle={
                navAsOfLabel
                  ? `NAV as of ${navAsOfLabel}`
                  : "6-Month verified folio holdings"
              }
              tint="peach"
              icon={<TrendingUp className="w-4 h-4 text-ink" />}
            />

            <StatCard
              title="Active Clients"
              value={loading ? "—" : data?.client_count || 0}
              subtitle="Verified folios on record"
              tint="cerulean-pale"
              icon={<Users className="w-4 h-4 text-ink" />}
            />

            <StatCard
              title="Pending Reviews"
              value={loading ? "—" : pendingReviews}
              subtitle={
                pendingReviews > 0
                  ? "Requires human sign-off"
                  : "All reconciliations clear"
              }
              tint="yellow"
              icon={<CheckSquare className="w-4 h-4 text-ink" />}
              onClick={() => router.push("/review")}
            />

            <StatCard
              title="Commission (MTD)"
              value={loading ? "—" : formatCurrency(commissionThisMonth)}
              subtitle="Accrued trail & upfront payout"
              tint="sage-pale"
              icon={<DollarSign className="w-4 h-4 text-ink" />}
              onClick={() => router.push("/commissions")}
            />
          </div>

          {/* MARQUEE */}
          <Marquee words={["RECONCILE", "REMEMBER", "REPLY", "AUTONOMOUS", "SCALE"]} />

          {/* ARCH CAROUSEL "LATEST AGENT ACTIVITY" (hovered card grows to show the step summary) */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono text-xs uppercase tracking-wider text-muted block">
                  Autonomous Execution
                </span>
                <h2 className="text-2xl sm:text-3xl font-display uppercase text-ink tracking-tight">
                  LATEST AGENT ACTIVITY
                </h2>
              </div>
              <Link
                href="/agent-activity"
                className="text-xs uppercase tracking-[0.1em] font-semibold text-ink hover:text-poppy transition-colors"
              >
                View all activity →
              </Link>
            </div>

            <CardCarousel
              isArch
              items={carouselItems}
              renderItem={(item: any, isActive: boolean) => (
                <div className="h-full flex flex-col justify-between">
                  <div>
                    {item.timeLabel && (
                      <span className="text-[11px] font-mono font-medium text-muted uppercase tracking-wider block mb-2">
                        {item.timeLabel}
                      </span>
                    )}

                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span
                        className={clsx(
                          "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-[11px] font-semibold capitalize border",
                          item.badge === "completed"
                            ? "bg-sage-pale text-ink border-sage/30"
                            : item.badge === "running"
                            ? "bg-yellow text-ink border-yellow"
                            : "bg-pink-pale text-wine border-wine/20"
                        )}
                      >
                        [{item.badge}]
                      </span>
                    </div>

                    <h3 className="text-xl sm:text-2xl font-display uppercase tracking-normal text-ink">
                      {item.title}
                    </h3>
                    <p className="text-xs text-muted mt-1 leading-relaxed font-body">
                      {item.subtitle}
                    </p>
                  </div>

                  {/* Hovered / active card grows to show step summary */}
                  <div className="mt-4 pt-4 border-t border-line">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted block mb-1">
                      Step Summary
                    </span>
                    <p className="text-xs text-ink/80 leading-relaxed font-body">
                      {getStepSummary(item.runData)}
                    </p>
                    {isActive && (
                      <div className="mt-3 animate-in fade-in duration-200">
                        <Link
                          href="/agent-activity"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-ink hover:text-poppy uppercase tracking-wider"
                        >
                          <span>Inspect step logs</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              )}
            />
          </div>

          {/* THE ASSETS CHART */}
          <div className="rounded-[24px] bg-paper dark:bg-paper border border-line p-6 sm:p-8 shadow-card">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div>
                <span className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted block">
                  Total Assets Under Management
                </span>
                <div className="text-3xl sm:text-4xl font-display font-normal uppercase text-ink tracking-tight mt-1 tabular-nums">
                  {loading ? (
                    <Skeleton className="h-10 w-48 rounded-lg" />
                  ) : (
                    formatCurrency(totalAum)
                  )}
                </div>
                {!loading && navAsOfLabel && (
                  <span className="text-xs font-mono text-muted mt-1 block">
                    NAV as of {navAsOfLabel}
                  </span>
                )}
              </div>
              <span className="px-3 py-1 rounded-full font-mono text-xs font-semibold bg-sand text-ink border border-line self-start sm:self-auto">
                6-MONTH TREND
              </span>
            </div>

            <div className="h-48 sm:h-64 w-full mt-4">
              {loading ? (
                <Skeleton className="h-full w-full rounded-xl" />
              ) : (
                <AumChart
                  data={data?.assets_series_6m || []}
                  formatCurrency={formatCurrency}
                />
              )}
            </div>
          </div>

          {/* NIGHT BAND WITH FOUR PAPER CARDS (Import, Review queue, Opportunities, WhatsApp assistant) */}
          <div className="rounded-[32px] bg-night p-6 sm:p-10 border border-night-2 shadow-card my-10">
            <div className="mb-6">
              <span className="font-mono text-xs uppercase tracking-wider text-sand/70 block mb-1">
                Autonomous Pipelines
              </span>
              <h3 className="font-display uppercase text-2xl sm:text-3xl text-cream tracking-normal">
                Essential Workflows
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Import */}
              <div
                onClick={() => router.push("/import")}
                className="bg-paper dark:bg-paper text-ink rounded-[24px] p-6 shadow-sm border border-line hover:-translate-y-1 transition-all duration-200 cursor-pointer flex flex-col justify-between group min-h-[220px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
                      [ FEED INTAKE ]
                    </span>
                    <div className="w-8 h-8 rounded-full bg-sand flex items-center justify-center text-ink border border-line">
                      <UploadCloud className="w-4 h-4" />
                    </div>
                  </div>
                  <h4 className="text-lg font-display uppercase tracking-normal text-ink group-hover:text-poppy transition-colors">
                    Import statements
                  </h4>
                  <p className="text-xs text-muted mt-2 leading-relaxed font-body">
                    Ingest CAMS and KFintech CAS feeds to automatically parse and reconcile mutual fund transactions.
                  </p>
                </div>
                <div className="mt-6 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-ink group-hover:text-poppy">
                  <span>Import feeds</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </div>

              {/* Card 2: Review queue */}
              <div
                onClick={() => router.push("/review")}
                className="bg-paper dark:bg-paper text-ink rounded-[24px] p-6 shadow-sm border border-line hover:-translate-y-1 transition-all duration-200 cursor-pointer flex flex-col justify-between group min-h-[220px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
                      [ VERIFICATION ]
                    </span>
                    <div className="w-8 h-8 rounded-full bg-sand flex items-center justify-center text-ink border border-line">
                      <CheckSquare className="w-4 h-4" />
                    </div>
                  </div>
                  <h4 className="text-lg font-display uppercase tracking-normal text-ink group-hover:text-poppy transition-colors">
                    Review queue
                  </h4>
                  <p className="text-xs text-muted mt-2 leading-relaxed font-body">
                    {pendingReviews > 0
                      ? `${pendingReviews} transactions and folio matches waiting for your sign-off.`
                      : "All trade reconciliations and confidence matches are verified."}
                  </p>
                </div>
                <div className="mt-6 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-ink group-hover:text-poppy">
                  <span>Open queue</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </div>

              {/* Card 3: Opportunities */}
              <div
                onClick={() => router.push("/opportunities")}
                className="bg-paper dark:bg-paper text-ink rounded-[24px] p-6 shadow-sm border border-line hover:-translate-y-1 transition-all duration-200 cursor-pointer flex flex-col justify-between group min-h-[220px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
                      [ ADVISORY SIGNALS ]
                    </span>
                    <div className="w-8 h-8 rounded-full bg-sand flex items-center justify-center text-ink border border-line">
                      <Sparkles className="w-4 h-4" />
                    </div>
                  </div>
                  <h4 className="text-lg font-display uppercase tracking-normal text-ink group-hover:text-poppy transition-colors">
                    Opportunities
                  </h4>
                  <p className="text-xs text-muted mt-2 leading-relaxed font-body">
                    {data?.new_opportunities || 0} active advisory leads identified for SIP restarts, folio rebalancing, and tax harvesting.
                  </p>
                </div>
                <div className="mt-6 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-ink group-hover:text-poppy">
                  <span>View leads</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </div>

              {/* Card 4: WhatsApp assistant */}
              <div
                onClick={() => router.push("/whatsapp")}
                className="bg-paper dark:bg-paper text-ink rounded-[24px] p-6 shadow-sm border border-line hover:-translate-y-1 transition-all duration-200 cursor-pointer flex flex-col justify-between group min-h-[220px]"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
                      [ CLIENT CHAT ]
                    </span>
                    <div className="w-8 h-8 rounded-full bg-sand flex items-center justify-center text-ink border border-line">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                  </div>
                  <h4 className="text-lg font-display uppercase tracking-normal text-ink group-hover:text-poppy transition-colors">
                    WhatsApp assistant
                  </h4>
                  <p className="text-xs text-muted mt-2 leading-relaxed font-body">
                    Interactive client conversational order placement, portfolio valuations, and transaction confirmations.
                  </p>
                </div>
                <div className="mt-6 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-ink group-hover:text-poppy">
                  <span>Test assistant</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
