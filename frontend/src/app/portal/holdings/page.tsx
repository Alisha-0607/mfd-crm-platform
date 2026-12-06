"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  PieChart,
  Search,
  RefreshCw,
  TrendingUp,
  Layers,
  ArrowUpRight,
} from "lucide-react";
import { api } from "@/lib/api";
import { PortalHoldingsResponse, PortalHoldingItem } from "@/types/portal";
import { formatRupees, formatPortalDate } from "@/lib/portalUtils";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";

export default function PortalHoldingsPage() {
  const [holdings, setHoldings] = useState<PortalHoldingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const loadHoldings = () => {
    setLoading(true);
    setError(null);
    api
      .get<PortalHoldingsResponse>("/v1/portal/holdings")
      .then((data) => {
        setHoldings(data.items || []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load holdings");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadHoldings();
  }, []);

  const totalValue = useMemo(() => {
    return holdings.reduce((sum, h) => {
      const units = Number(h.total_units || 0);
      const nav = Number(h.current_nav || 0);
      return sum + units * nav;
    }, 0);
  }, [holdings]);

  const latestNavAsOf = useMemo(() => {
    const timestamps = holdings
      .map((h) => h.valuation_timestamp)
      .filter((t): t is string => Boolean(t && t.trim()));
    if (timestamps.length === 0) return null;
    timestamps.sort();
    return formatPortalDate(timestamps[timestamps.length - 1]);
  }, [holdings]);

  const filteredHoldings = useMemo(() => {
    if (!searchQuery.trim()) return holdings;
    const query = searchQuery.toLowerCase();
    return holdings.filter(
      (h) =>
        (h.scheme_name || "").toLowerCase().includes(query) ||
        (h.amc_code || "").toLowerCase().includes(query) ||
        (h.folio_number || "").toLowerCase().includes(query)
    );
  }, [holdings, searchQuery]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* ── Page Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Holdings
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            Mutual Fund Holdings
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Detailed breakdown of schemes, folios, units, and latest valuations.
          </p>
        </div>

        <button
          type="button"
          onClick={loadHoldings}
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
          title="Could not load holdings"
          description="We encountered an issue fetching your holdings data. Please try again."
          actionLabel="Try Again"
          onAction={loadHoldings}
        />
      ) : holdings.length === 0 ? (
        <EmptyState
          title="No holdings found"
          description="You do not currently have any mutual fund units on record. As investments are completed, they will appear here automatically."
        />
      ) : (
        <>
          {/* ── Summary Stats ────────────────────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-widest text-muted">
                  Total Valuation
                </span>
                <p className="font-display text-2xl sm:text-3xl text-ink mt-1">
                  {formatRupees(totalValue)}
                </p>
                {latestNavAsOf && (
                  <span className="text-[11px] font-mono text-muted mt-1 block">
                    NAV as of {latestNavAsOf}
                  </span>
                )}
              </div>
              <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-teal">
                <TrendingUp className="w-5 h-5" />
              </div>
            </div>

            <div className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-widest text-muted">
                  Active Folios
                </span>
                <p className="font-display text-2xl sm:text-3xl text-ink mt-1">
                  {holdings.length} {holdings.length === 1 ? "Scheme" : "Schemes"}
                </p>
              </div>
              <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-cerulean-deep">
                <Layers className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* ── Search & Filter ──────────────────────────────────────── */}
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by scheme name, fund house, or folio..."
              className="w-full pl-10 pr-4 py-2.5 rounded-full border border-line bg-paper text-ink text-xs placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy transition-all shadow-xs"
            />
          </div>

          {/* ── Holdings Cards / List ────────────────────────────────── */}
          {filteredHoldings.length === 0 ? (
            <div className="py-12 text-center">
              <EmptyState
                title="No matching holdings"
                description={`No mutual fund scheme matches "${searchQuery}". Clear your search query to see all investments.`}
                actionLabel="Clear Search"
                onAction={() => setSearchQuery("")}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {filteredHoldings.map((h, idx) => {
                const units = Number(h.total_units || 0);
                const nav = Number(h.current_nav || 0);
                const currentValue = units * nav;

                return (
                  <div
                    key={idx}
                    className="p-5 rounded-[20px] bg-paper border border-line shadow-card hover:border-ink/20 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {h.amc_code && (
                          <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-sand text-ink border border-line">
                            {h.amc_code}
                          </span>
                        )}
                        {h.folio_number && (
                          <span className="font-mono text-[10px] text-muted">
                            Folio: {h.folio_number}
                          </span>
                        )}
                      </div>
                      <h3 className="font-body font-semibold text-base text-ink truncate">
                        {h.scheme_name || "Mutual Fund Scheme"}
                      </h3>
                      <div className="flex items-center gap-4 text-xs text-muted font-body flex-wrap">
                        <span>Units: <strong className="text-ink font-mono">{units.toFixed(3)}</strong></span>
                        <span>•</span>
                        <span>NAV: <strong className="text-ink font-mono">{formatRupees(nav)}</strong></span>
                        {h.valuation_timestamp && (
                          <>
                            <span>•</span>
                            <span>NAV as of {formatPortalDate(h.valuation_timestamp)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-left md:text-right pt-3 md:pt-0 border-t md:border-t-0 border-line shrink-0">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-muted block">
                        Current Value
                      </span>
                      <span className="font-display text-xl sm:text-2xl text-ink font-normal">
                        {formatRupees(currentValue)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
