"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ConfidenceBar } from "@/components/ui/ConfidenceBar";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { ReviewQueueItem, ClientProfile, ClientListResponse } from "@/types";
import {
  CheckSquare,
  AlertTriangle,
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

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-5xl mx-auto">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight flex items-center gap-2">
                <CheckSquare className="w-5 h-5 text-plum dark:text-rose" />
                <span>Human-in-the-Loop Review Queue</span>
              </h2>
              <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
                Transactions or client matches with confidence below 92% benchmark requiring human authorization.
              </p>
            </div>
            <div className="text-xs font-semibold px-3 py-1.5 rounded-full bg-cream-light dark:bg-plum/30 text-ink dark:text-cream border border-plum/10 tabular-nums self-start sm:self-auto">
              {items.length} Pending Actions
            </div>
          </div>

          {/* List of Review Items */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-28 w-full rounded-[24px]" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="w-8 h-8 text-success" />}
              title="Review Queue is Clear"
              description="No ambiguous transactions or client matches currently require manual intervention."
            />
          ) : (
            <div className="space-y-4">
              {items.map((item) => {
                const suggestedName = getClientName(item.suggested_client_id);
                const currentChosen =
                  selectedClients[item.id] || item.suggested_client_id || "";

                return (
                  <Card
                    key={item.id}
                    className="p-5 sm:p-6 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-soft hover:shadow-card transition-all"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      {/* Left: Reason and Confidence Bar */}
                      <div className="space-y-2 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-ink dark:text-cream">
                            {item.reason}
                          </span>
                          <Badge variant="warning" size="sm">
                            {item.source_table}
                          </Badge>
                        </div>

                        <div className="max-w-xs">
                          <ConfidenceBar
                            confidence={item.confidence}
                            threshold={92}
                          />
                        </div>

                        {/* Suggested client / Client picker */}
                        <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-mauve dark:text-rose/80">
                            Suggested Match:
                          </span>
                          {suggestedName ? (
                            <span className="font-semibold text-ink dark:text-cream bg-cream-light dark:bg-plum/40 px-2 py-0.5 rounded-full border border-plum/10">
                              {suggestedName}
                            </span>
                          ) : (
                            <span className="text-danger font-medium">
                              None automatically matched
                            </span>
                          )}

                          {/* Client override / picker */}
                          <select
                            value={currentChosen}
                            onChange={(e) =>
                              setSelectedClients((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="px-2.5 py-1 rounded-full text-xs bg-cream-light dark:bg-plum/30 border border-plum/15 text-ink dark:text-cream focus:outline-none"
                          >
                            <option value="">Select Investor Profile...</option>
                            {clients.map((c) => (
                              <option key={c.client_id} value={c.client_id}>
                                {c.full_name} ({c.mobile_number || "No mobile"})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Right: Inspect Raw & Action Buttons */}
                      <div className="flex items-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-plum/10">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<FileCode className="w-3.5 h-3.5" />}
                          onClick={() => setInspectItem(item)}
                        >
                          Raw Row
                        </Button>

                        <Button
                          variant="danger"
                          size="sm"
                          icon={<X className="w-3.5 h-3.5" />}
                          loading={resolvingId === item.id}
                          onClick={() => handleResolve(item, "reject")}
                        >
                          Reject
                        </Button>

                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Check className="w-3.5 h-3.5" />}
                          loading={resolvingId === item.id}
                          onClick={() => handleResolve(item, "approve")}
                        >
                          Approve
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Drawer: Inspect Raw Row */}
        <Drawer
          open={!!inspectItem}
          onClose={() => setInspectItem(null)}
          title="Inspect Raw Ingested Record"
          description={`Record ID: ${inspectItem?.source_id || inspectItem?.id}`}
          width="lg"
        >
          {inspectItem && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-cream-light/60 dark:bg-plum/20 text-xs space-y-1">
                <div>
                  <span className="font-semibold text-mauve">Reason:</span>{" "}
                  <span className="text-ink dark:text-cream">{inspectItem.reason}</span>
                </div>
                <div>
                  <span className="font-semibold text-mauve">Confidence:</span>{" "}
                  <span className="text-ink dark:text-cream font-bold">
                    {inspectItem.confidence}%
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-mauve">Source Table:</span>{" "}
                  <span className="text-ink dark:text-cream font-mono">
                    {inspectItem.source_table}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-2">
                  Payload JSON
                </h4>
                <pre className="p-4 rounded-2xl bg-ink text-cream text-xs font-mono overflow-x-auto max-h-96">
                  {JSON.stringify(inspectItem.payload || inspectItem, null, 2)}
                </pre>
              </div>

              <div className="pt-4 flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setInspectItem(null)}
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </Drawer>
      </AppShell>
    </AuthGuard>
  );
}
