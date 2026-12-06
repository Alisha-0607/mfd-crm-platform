"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Calendar,
  Shield,
  PieChart,
  MessageSquare,
  FileText,
  ArrowRight,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { PortalSummary, PortalProfileData } from "@/types/portal";
import { formatRupees, formatPortalDate } from "@/lib/portalUtils";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { AllocationChart } from "@/components/portal/AllocationChart";

export default function PortalHomePage() {
  const [summary, setSummary] = useState<PortalSummary | null>(null);
  const [profile, setProfile] = useState<PortalProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.get<PortalSummary>("/v1/portal/summary"),
      api.get<PortalProfileData>("/v1/portal/me").catch(() => null),
    ])
      .then(([summaryData, profileData]) => {
        setSummary(summaryData);
        if (profileData) setProfile(profileData);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load portfolio summary");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadData();
  }, []);

  const clientFirstName = profile?.full_name ? profile.full_name.split(" ")[0] : "there";

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* ── Greeting Hero ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Overview
            </span>
            <span className="text-xs font-script text-poppy">Welcome back</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            Hello, {clientFirstName}
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Here is the current snapshot of your mutual fund investments and schedules.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-paper hover:bg-sand/40 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-32 rounded-[24px]" />
            <Skeleton className="h-32 rounded-[24px]" />
            <Skeleton className="h-32 rounded-[24px]" />
          </div>
          <Skeleton className="h-72 rounded-[24px]" />
        </div>
      ) : error ? (
        <EmptyState
          title="Unable to load portfolio"
          description="We had trouble retrieving your portfolio details. Please check your network connection and try again."
          actionLabel="Try Again"
          onAction={loadData}
        />
      ) : (
        <>
          {/* ── Metric Cards ───────────────────────────────────────────── */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Net Worth */}
            <div className="p-6 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card flex flex-col justify-between relative overflow-hidden group">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-widest text-muted">
                  Total Portfolio Value
                </span>
                <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center text-teal">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-4">
                <div className="font-display text-3xl sm:text-4xl text-ink tracking-tight">
                  {formatRupees(summary?.net_worth ?? 0)}
                </div>
                <p className="text-xs text-muted mt-1">
                  {summary?.nav_as_of
                    ? `NAV as of ${formatPortalDate(summary.nav_as_of)}`
                    : "Current valuation across all mutual fund holdings"}
                </p>
              </div>
            </div>

            {/* Next SIP Date */}
            <div className="p-6 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-widest text-muted">
                  Next SIP Execution
                </span>
                <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center text-tangerine">
                  <Calendar className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-4">
                <div className="font-display text-2xl sm:text-3xl text-ink tracking-wide">
                  {summary?.next_sip_date
                    ? formatPortalDate(summary.next_sip_date)
                    : "No Upcoming SIP"}
                </div>
                <p className="text-xs text-muted mt-1">
                  {summary?.next_sip_date
                    ? "Scheduled automatic monthly deduction"
                    : "You do not have any upcoming SIP scheduled"}
                </p>
              </div>
            </div>

            {/* Next Premium Date */}
            <div className="p-6 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-widest text-muted">
                  Next Insurance Premium
                </span>
                <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center text-cerulean-deep">
                  <Shield className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-4">
                <div className="font-display text-2xl sm:text-3xl text-ink tracking-wide">
                  {summary?.next_premium_date
                    ? formatPortalDate(summary.next_premium_date)
                    : "No Premiums Due"}
                </div>
                <p className="text-xs text-muted mt-1">
                  {summary?.next_premium_date
                    ? "Upcoming policy renewal date"
                    : "All active policies are currently up to date"}
                </p>
              </div>
            </div>
          </div>

          {/* ── Allocation Chart & Breakdown ────────────────────────────── */}
          <div className="p-6 sm:p-8 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-line">
              <div>
                <h2 className="font-display text-xl uppercase tracking-wider text-ink">
                  Portfolio Allocation
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Breakdown by fund schemes in your portfolio
                </p>
              </div>
              <Link
                href="/portal/holdings"
                className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal hover:underline self-start sm:self-auto"
              >
                <span>View Full Holdings</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {summary?.allocation && summary.allocation.length > 0 ? (
              <AllocationChart data={summary.allocation} />
            ) : (
              <div className="py-8 text-center">
                <EmptyState
                  title="No investments yet"
                  description="As you start mutual fund investments, your portfolio distribution across equity, debt, and hybrid schemes will appear here."
                />
              </div>
            )}
          </div>

          {/* ── Quick Action Shortcuts ─────────────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <Link
              href="/portal/sips"
              className="p-5 rounded-[20px] bg-sand/30 hover:bg-sand/60 border border-line transition-all flex items-center justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-paper border border-line flex items-center justify-center text-ink group-hover:scale-105 transition-transform">
                  <Calendar className="w-5 h-5 text-tangerine" />
                </div>
                <div>
                  <h3 className="font-display text-sm uppercase tracking-wider text-ink">
                    SIP Mandates
                  </h3>
                  <p className="text-xs text-muted">Review recurring investment plans</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-muted group-hover:text-ink group-hover:translate-x-1 transition-all" />
            </Link>

            <Link
              href="/portal/requests"
              className="p-5 rounded-[20px] bg-sand/30 hover:bg-sand/60 border border-line transition-all flex items-center justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-paper border border-line flex items-center justify-center text-ink group-hover:scale-105 transition-transform">
                  <FileText className="w-5 h-5 text-poppy" />
                </div>
                <div>
                  <h3 className="font-display text-sm uppercase tracking-wider text-ink">
                    Service Requests
                  </h3>
                  <p className="text-xs text-muted">Statements, bank updates & help</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-muted group-hover:text-ink group-hover:translate-x-1 transition-all" />
            </Link>

            <Link
              href="/portal/chat"
              className="p-5 rounded-[20px] bg-sand/30 hover:bg-sand/60 border border-line transition-all flex items-center justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-paper border border-line flex items-center justify-center text-ink group-hover:scale-105 transition-transform">
                  <MessageSquare className="w-5 h-5 text-teal" />
                </div>
                <div>
                  <h3 className="font-display text-sm uppercase tracking-wider text-ink">
                    Ask Assistant
                  </h3>
                  <p className="text-xs text-muted">Instant answers to portfolio questions</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-muted group-hover:text-ink group-hover:translate-x-1 transition-all" />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
