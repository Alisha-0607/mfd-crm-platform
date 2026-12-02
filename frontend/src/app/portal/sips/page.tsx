"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  Calendar,
  RefreshCw,
  Repeat,
  CheckCircle2,
  Clock,
  ArrowRight,
} from "lucide-react";
import { api } from "@/lib/api";
import { PortalSipsResponse, PortalSipItem } from "@/types/portal";
import { formatRupees, formatPortalDate } from "@/lib/portalUtils";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";

export default function PortalSipsPage() {
  const [sips, setSips] = useState<PortalSipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSips = () => {
    setLoading(true);
    setError(null);
    api
      .get<PortalSipsResponse>("/v1/portal/sips")
      .then((data) => {
        setSips(data.items || []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load SIP details");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadSips();
  }, []);

  const totalMonthlyCommitment = useMemo(() => {
    return sips
      .filter((s) => (s.status || "").toLowerCase() === "active")
      .reduce((sum, s) => sum + Number(s.amount || 0), 0);
  }, [sips]);

  const activeCount = useMemo(() => {
    return sips.filter((s) => (s.status || "").toLowerCase() === "active").length;
  }, [sips]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* ── Page Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Systematic Plans
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            SIP Registrations
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Active and recurring monthly investment plans in your portfolio.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSips}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-paper hover:bg-sand/40 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Skeleton className="h-24 rounded-[20px]" />
            <Skeleton className="h-24 rounded-[20px]" />
          </div>
          <Skeleton className="h-64 rounded-[24px]" />
        </div>
      ) : error ? (
        <EmptyState
          title="Could not load SIP registrations"
          description="We had trouble retrieving your active SIPs. Please refresh to try again."
          actionLabel="Try Again"
          onAction={loadSips}
        />
      ) : sips.length === 0 ? (
        <EmptyState
          title="No active SIPs found"
          description="You do not have any recurring systematic investment plans active right now. To set up a new regular investment, contact your advisor."
        />
      ) : (
        <>
          {/* ── Summary Stats ────────────────────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-widest text-muted">
                  Total Monthly Inflow
                </span>
                <p className="font-display text-2xl sm:text-3xl text-ink mt-1">
                  {formatRupees(totalMonthlyCommitment)}
                </p>
              </div>
              <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-tangerine">
                <Repeat className="w-5 h-5" />
              </div>
            </div>

            <div className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-widest text-muted">
                  Active Mandates
                </span>
                <p className="font-display text-2xl sm:text-3xl text-ink mt-1">
                  {activeCount} of {sips.length} Active
                </p>
              </div>
              <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-sage">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* ── SIP Cards List ───────────────────────────────────────── */}
          <div className="space-y-3">
            {sips.map((sip, idx) => {
              const isActive = (sip.status || "").toLowerCase() === "active";
              return (
                <div
                  key={idx}
                  className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={isActive ? "success" : "pending"} size="sm">
                        {isActive ? "Active" : sip.status || "Paused"}
                      </Badge>
                      <span className="font-mono text-[10px] text-muted uppercase tracking-wider px-2 py-0.5 rounded-full bg-sand border border-line">
                        {sip.frequency || "Monthly"}
                      </span>
                    </div>

                    <h3 className="font-body font-semibold text-base text-ink">
                      {sip.scheme_name || "Systematic Investment Plan"}
                    </h3>

                    <div className="flex items-center gap-4 text-xs text-muted font-body flex-wrap">
                      {sip.sip_day && (
                        <span>Debit day: <strong className="text-ink font-mono">{sip.sip_day}th of month</strong></span>
                      )}
                      {sip.next_execution_date && (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-muted" />
                            Next execution: <strong className="text-ink font-mono">{formatPortalDate(sip.next_execution_date)}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-left md:text-right pt-3 md:pt-0 border-t md:border-t-0 border-line shrink-0">
                    <span className="text-[10px] font-mono uppercase tracking-widest text-muted block">
                      Installment Amount
                    </span>
                    <span className="font-display text-xl sm:text-2xl text-ink font-normal">
                      {formatRupees(sip.amount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
