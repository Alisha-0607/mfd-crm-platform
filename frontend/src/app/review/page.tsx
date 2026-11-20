"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfidenceBar } from "@/components/ui/ConfidenceBar";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { ReviewQueueItem, ClientProfile, ClientListResponse } from "@/types";
import {
  Check,
  X,
  FileCode,
  UserCheck,
  Info,
} from "lucide-react";

export default function ReviewQueuePage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [loading, setLoading] = useState(true);

  // Drawer state for inspecting raw record
  const [inspectItem, setInspectItem] = useState<ReviewQueueItem | null>(null);

  // Client picker state for resolving items where suggested_client_id is missing
  const [selectedClients, setSelectedClients] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [queueData, clientsData] = await Promise.all([
        api.get<ReviewQueueItem[]>("/v1/review-queue"),
        api.get<ClientListResponse>("/v1/clients?limit=100").catch(() => ({ items: [] })),
      ]);
      setItems(queueData || []);
      setClients(clientsData?.items || []);
    } catch (err: any) {
      toastError(err.message || "Failed to load review queue");
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  const handleResolve = async (
    item: ReviewQueueItem,
    action: "approve" | "reject"
  ) => {
    const chosenClientId =
      selectedClients[item.id] || item.suggested_client_id;

    if (action === "approve" && !chosenClientId) {
      toastError("Please pick or confirm a client to approve this transaction.");
      return;
    }

    setResolvingId(item.id);
    try {
      await api.post(`/v1/review-queue/${item.id}/resolve`, {
        action,
        client_id: action === "approve" ? chosenClientId : undefined,
      });

      toastSuccess(
        action === "approve"
          ? "Transaction approved and applied to holdings!"
          : "Item rejected and discarded."
      );

      // Remove from list
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      if (inspectItem?.id === item.id) {
        setInspectItem(null);
      }
    } catch (err: any) {
      toastError(err.message || "Failed to resolve review item");
    } finally {
      setResolvingId(null);
    }
  };

  const getClientName = (clientId?: string) => {
    if (!clientId) return null;
    const found = clients.find((c) => c.client_id === clientId);
    return found ? found.full_name : `Client (${clientId.substring(0, 6)}...)`;
  };

  const formatCurrency = (val?: number) => {
    if (val === undefined || val === null) return "—";
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6">
          {/* Header */}
          <PageHeader
            title="Review Queue & Human-in-the-Loop"
            subtitle="Resolve low-confidence matches, ambiguous client attributions, and outlier transaction events."
            action={
              items.length > 0 && (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-lime text-[#111111] border-[1.5px] border-border">
                  {items.length} Pending Actions
                </span>
              )
            }
          />

          {/* Loading Skeleton */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Card key={i} className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                  <div className="space-y-3">
                    <Skeleton className="h-6 w-1/3" />
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                </Card>
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              illustration="clipboard"
              title="Review Queue is Clear"
              description="No low-confidence records require advisor approval. Ingest an RTA feed to process new transactions."
              actionLabel="Import New Feed"
              onAction={() => window.location.assign("/import")}
            />
          ) : (
            <div className="space-y-4">
              {items.map((item) => {
                const suggestedName = getClientName(item.suggested_client_id);
                const isResolving = resolvingId === item.id;

                return (
                  <Card
                    key={item.id}
                    className="p-5 sm:p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card transition-all"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      {/* Left: Summary Info */}
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="purple" size="sm">
                            {item.source_table}
                          </Badge>
                          <span className="text-xs font-heading font-bold text-ink">
                            ID: {item.id.substring(0, 8)}...
                          </span>
                          <span className="text-[11px] text-muted font-medium">
                            Flagged: {new Date(item.created_at).toLocaleString()}
                          </span>
                        </div>

                        {/* Reason / Ambiguity description */}
                        <div className="flex items-start gap-2 text-xs text-ink font-medium">
                          <Info className="w-4 h-4 text-purple shrink-0 mt-0.5" />
                          <span>
                            {item.reason || "Low matching confidence requiring human-in-the-loop review."}
                          </span>
                        </div>

                        {/* Raw Record Metadata Preview */}
                        <div className="flex flex-wrap items-center gap-4 text-xs text-muted pt-1 font-medium">
                          {item.payload?.scheme_name && (
                            <span>
                              Scheme: <strong className="text-ink">{item.payload.scheme_name}</strong>
                            </span>
                          )}
                          {item.payload?.folio_number && (
                            <span>
                              Folio: <strong className="font-mono text-ink">{item.payload.folio_number}</strong>
                            </span>
                          )}
                          {item.payload?.amount && (
                            <span>
                              Amount: <strong className="text-ink">{formatCurrency(item.payload.amount)}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle: Confidence Bar */}
                      <div className="w-full md:w-56 space-y-1.5 p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-muted uppercase">Confidence</span>
                          <span className="font-bold text-ink">{item.confidence}%</span>
                        </div>
                        <ConfidenceBar
                          confidence={item.confidence}
                          threshold={92}
                          showLabel={false}
                        />
                        <span className="text-[10px] text-muted block text-right font-medium">
                          Threshold: 92%
                        </span>
                      </div>
                    </div>

                    {/* Attribution & Actions Footer */}
                    <div className="mt-4 pt-4 border-t-[1.5px] border-border/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      {/* Suggested Client attribution picker */}
                      <div className="flex items-center gap-2 text-xs">
                        <UserCheck className="w-4 h-4 text-muted" />
                        <span className="font-bold text-muted">Attributed Client:</span>
                        {suggestedName ? (
                          <span className="font-bold text-ink px-2.5 py-0.5 rounded-full bg-black/5 dark:bg-white/10 border-[1.5px] border-border/30">
                            {suggestedName}
                          </span>
                        ) : (
                          <select
                            value={selectedClients[item.id] || ""}
                            onChange={(e) =>
                              setSelectedClients((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="text-xs px-3 py-1 rounded-full bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-medium cursor-pointer"
                          >
                            <option value="">-- Choose Client Profile --</option>
                            {clients.map((c) => (
                              <option key={c.client_id} value={c.client_id}>
                                {c.full_name} ({c.email || c.mobile_number || c.client_id.substring(0, 6)})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<FileCode className="w-3.5 h-3.5" />}
                          onClick={() => setInspectItem(item)}
                        >
                          Raw Record
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          loading={isResolving}
                          onClick={() => handleResolve(item, "reject")}
                          icon={<X className="w-3.5 h-3.5" />}
                        >
                          Reject
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          loading={isResolving}
                          onClick={() => handleResolve(item, "approve")}
                          icon={<Check className="w-3.5 h-3.5" />}
                        >
                          Approve & Post
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Inspect Raw Record Drawer */}
        <Drawer
          open={!!inspectItem}
          onClose={() => setInspectItem(null)}
          title="Raw Ingestion Record & Trace"
          description="Payload received from RTA feed parser and AgentAuditor match trace."
          width="lg"
        >
          {inspectItem && (
            <div className="space-y-4 text-xs">
              <div>
                <h4 className="font-bold text-ink uppercase tracking-wider text-[11px] mb-1">
                  Ambiguity Diagnostic
                </h4>
                <div className="p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-ink font-medium">
                  {inspectItem.reason}
                </div>
              </div>

              <div>
                <h4 className="font-bold text-ink uppercase tracking-wider text-[11px] mb-1">
                  Confidence Score: {inspectItem.confidence}%
                </h4>
                <ConfidenceBar confidence={inspectItem.confidence} threshold={92} />
              </div>

              <div>
                <h4 className="font-bold text-ink uppercase tracking-wider text-[11px] mb-1">
                  Full Ingestion Payload (JSON)
                </h4>
                <pre className="p-4 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-ink overflow-x-auto font-mono text-[11px] leading-relaxed">
                  {JSON.stringify(inspectItem.payload || {}, null, 2)}
                </pre>
              </div>

              <div className="pt-4 border-t-[1.5px] border-border/10 flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleResolve(inspectItem, "reject")}
                >
                  Reject Item
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleResolve(inspectItem, "approve")}
                >
                  Approve Item
                </Button>
              </div>
            </div>
          )}
        </Drawer>
      </AppShell>
    </AuthGuard>
  );
}
