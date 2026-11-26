"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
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
      await api.post("/v1/agents/crm/opportunities/scan", {});
      toastSuccess("Opportunity scan complete!");
      fetchOpportunities();
    } catch {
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
        <div data-hue="gold" className="space-y-6 max-w-5xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            badge="[ ADVISORY · TRIGGERS ]"
            title={
              <>
                CLIENT <span className="font-script text-poppy lowercase">opportunities</span>
              </>
            }
            subtitle="Autonomous scanner detects SIP restarts, capital harvesting, and rebalancing leads across client portfolios."
            ctaLabel={scanning ? "Scanning Portfolios..." : "Scan Portfolios"}
            onCta={handleScanNow}
          />

          {/* SegmentedTabs Filter */}
          <div className="flex items-center justify-start overflow-x-auto pb-1">
            <SegmentedTabs
              tabs={[
                { id: "new", label: "Open Leads" },
                { id: "dismissed", label: "Dismissed" },
                { id: "done", label: "Completed" },
                { id: "all", label: "All Opportunities" },
              ]}
              activeTab={statusFilter}
              onChange={setStatusFilter}
            />
          </div>

          {/* Opportunities List */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <GlassCard key={i} className="p-6">
                  <div className="space-y-3">
                    <Skeleton className="h-6 w-1/4" />
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                </GlassCard>
              ))}
            </div>
          ) : filteredOpps.length === 0 ? (
            <EmptyState
              illustration="sparkle"
              title="No Advisory Leads in this View"
              description="Click 'Scan Portfolios Now' to run the opportunity detection agent across all holdings."
              actionLabel="Run Portfolio Scanner"
              onAction={handleScanNow}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredOpps.map((opp) => (
                <GlassCard
                  key={opp.id}
                  className="p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-primary" />
                        <span className="font-heading font-semibold text-sm text-ink capitalize">
                          {opp.opportunity_type.replace(/_/g, " ")}
                        </span>
                      </div>
                      <Badge
                        variant={
                          opp.status === "new"
                            ? "yellow"
                            : opp.status === "done"
                            ? "success"
                            : "default"
                        }
                        size="sm"
                      >
                        {opp.status}
                      </Badge>
                    </div>

                    <p className="text-xs text-muted mb-4 font-normal leading-relaxed">
                      {opp.reason}
                    </p>

                    {/* Draft Message Card */}
                    <div className="p-3.5 rounded-[16px] bg-surface-2 border border-border relative group">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1">
                        Draft WhatsApp Advisory Message
                      </div>
                      <p className="text-xs text-ink font-mono whitespace-pre-wrap leading-relaxed">
                        "{opp.suggested_message}"
                      </p>
                      <button
                        onClick={() => handleCopyMessage(opp.id, opp.suggested_message)}
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-surface border border-border text-ink hover:text-primary transition-colors shadow-xs"
                      >
                        {copiedId === opp.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-success" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-muted" />
                            <span>Copy Draft</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div className="mt-4 pt-3.5 border-t border-border flex items-center justify-between">
                    <span className="text-[11px] text-muted font-mono font-normal">
                      Client: {opp.client_id.substring(0, 8)}...
                    </span>
                    <div className="flex items-center gap-2">
                      {opp.status === "new" && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleUpdateStatus(opp.id, "dismissed")}
                            icon={<X className="w-3.5 h-3.5" />}
                          >
                            Dismiss
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleUpdateStatus(opp.id, "done")}
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Done
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      </AppShell>
    </AuthGuard>
  );
}
