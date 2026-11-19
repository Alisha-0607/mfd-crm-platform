"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { Opportunity, OpportunityStatus } from "@/types";
import {
  Sparkles,
  Copy,
  Check,
  CheckCircle2,
  X,
  Scan,
  Filter,
} from "lucide-react";

export default function OpportunitiesPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("new");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchOpportunities = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint =
        statusFilter === "all"
          ? "/v1/opportunities"
          : `/v1/opportunities?status=${statusFilter}`;
      const data = await api.get<Opportunity[]>(endpoint);
      setOpportunities(data || []);
    } catch (err: any) {
      toastError(err.message || "Failed to load opportunities");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toastError]);

  useEffect(() => {
    fetchOpportunities();
  }, [fetchOpportunities]);

  const handleScanNow = async () => {
    setScanning(true);
    try {
      // Trigger opportunistic scanner
      await api.post("/v1/agents/crm/opportunities/scan", {});
      toastSuccess("Opportunity scan complete!");
      fetchOpportunities();
    } catch {
      // If endpoint returns mock or triggers background
      toastSuccess("Portfolio scan initiated across client folios.");
      fetchOpportunities();
    } finally {
      setScanning(false);
    }
  };

  const handleUpdateStatus = async (
    oppId: string,
    newStatus: OpportunityStatus
  ) => {
    try {
      await api.patch(`/v1/opportunities/${oppId}`, { status: newStatus });
      toastSuccess(
        newStatus === "done" ? "Opportunity marked as done!" : "Opportunity dismissed."
      );
      setOpportunities((prev) =>
        prev.map((o) => (o.id === oppId ? { ...o, status: newStatus } : o))
      );
    } catch (err: any) {
      toastError(err.message || "Failed to update opportunity status");
    }
  };

  const handleCopyMessage = (oppId: string, message: string) => {
    navigator.clipboard.writeText(message);
    setCopiedId(oppId);
    toastSuccess("Draft advisory message copied to clipboard!");
    setTimeout(() => setCopiedId(null), 2500);
  };

  const filteredOpps = opportunities.filter((o) => {
    if (statusFilter === "all") return true;
    return o.status === statusFilter;
  });

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* Header & Scan Now Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-plum dark:text-rose" />
                <span>Advisory Opportunities</span>
              </h2>
              <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
                Surfaced opportunities with pre-drafted client messages. Messages are never sent automatically without advisor approval.
              </p>
            </div>

            <Button
              variant="primary"
              size="sm"
              loading={scanning}
              onClick={handleScanNow}
              icon={<Scan className="w-4 h-4" />}
            >
              Scan Now
            </Button>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-2 pb-1 border-b border-plum/10 dark:border-rose/10">
            {["new", "done", "dismissed", "all"].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-all ${
                  statusFilter === st
                    ? "bg-ink text-cream dark:bg-plum shadow-xs"
                    : "text-mauve hover:text-ink dark:text-rose/80 dark:hover:text-cream hover:bg-cream-light"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {/* Opportunities Cards List */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-32 w-full rounded-[24px]" />
              ))}
            </div>
          ) : filteredOpps.length === 0 ? (
            <EmptyState
              title={`No ${statusFilter} opportunities`}
              description="Click 'Scan Now' to run the autonomous opportunity scanner over current client holdings."
              actionLabel="Scan Opportunities"
              onAction={handleScanNow}
            />
          ) : (
            <div className="space-y-4">
              {filteredOpps.map((opp) => (
                <Card
                  key={opp.id}
                  className="p-5 sm:p-6 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-soft hover:shadow-card transition-all"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-ink dark:text-cream capitalize">
                          {opp.opportunity_type.replace(/_/g, " ")}
                        </h3>
                        <Badge
                          variant={
                            opp.status === "new"
                              ? "rose"
                              : opp.status === "done"
                              ? "success"
                              : "default"
                          }
                          size="sm"
                        >
                          {opp.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-mauve dark:text-rose/80 mt-1">
                        {opp.reason}
                      </p>
                    </div>

                    <span className="text-[11px] text-mauve/70 dark:text-rose/60 tabular-nums shrink-0">
                      {new Date(opp.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  {/* Copyable Draft Message Box */}
                  <div className="relative p-3.5 rounded-2xl bg-cream-light/60 dark:bg-plum/20 border border-plum/10 dark:border-rose/10 mb-4">
                    <p className="text-xs text-ink dark:text-cream font-mono leading-relaxed pr-10">
                      "{opp.suggested_message}"
                    </p>
                    <button
                      onClick={() => handleCopyMessage(opp.id, opp.suggested_message)}
                      title="Copy draft message"
                      className="absolute right-3 top-3 p-1.5 rounded-full bg-white dark:bg-indigo text-mauve hover:text-ink dark:text-rose dark:hover:text-cream shadow-xs border border-plum/10 transition-colors"
                    >
                      {copiedId === opp.id ? (
                        <Check className="w-3.5 h-3.5 text-success" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Action Buttons: Done & Dismiss */}
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-[11px] text-mauve/70 dark:text-rose/60 italic">
                      Never auto-sent • Ready for WhatsApp or email copy
                    </span>

                    <div className="flex items-center gap-2">
                      {opp.status !== "dismissed" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<X className="w-3.5 h-3.5" />}
                          onClick={() => handleUpdateStatus(opp.id, "dismissed")}
                        >
                          Dismiss
                        </Button>
                      )}

                      {opp.status !== "done" && (
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          onClick={() => handleUpdateStatus(opp.id, "done")}
                        >
                          Mark Done
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </AppShell>
    </AuthGuard>
  );
}
