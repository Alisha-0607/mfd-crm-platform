"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Badge";
import { StatCard } from "@/components/ui/StatCard";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { FirmItem, FirmListResponse } from "@/types";
import {
  Building2,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Shield,
  Layers,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";

const PLAN_OPTIONS = ["Starter", "Growth", "Pro", "Enterprise"];

export default function PlatformFirmsPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [firms, setFirms] = useState<FirmItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");

  // Modal State for Add Firm
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newFirmName, setNewFirmName] = useState("");
  const [newFirmPlan, setNewFirmPlan] = useState("Starter");
  const [newFirmActive, setNewFirmActive] = useState(true);

  // Toggling state per firm id
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchFirms = useCallback(() => {
    setLoading(true);
    api
      .get<FirmListResponse>(`/v1/platform/firms?page=${page}&limit=${limit}`)
      .then((res) => {
        setFirms(res.items || []);
        setTotal(res.total || 0);
        setLoading(false);
      })
      .catch((err) => {
        setLoading(false);
        toastError(err instanceof Error ? err.message : "Failed to load firms");
      });
  }, [page, limit, toastError]);

  useEffect(() => {
    fetchFirms();
  }, [fetchFirms]);

  // Create Firm Handler
  const handleCreateFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFirmName.trim()) {
      toastError("Firm name is required");
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.post<FirmItem>("/v1/platform/firms", {
        name: newFirmName.trim(),
        plan: newFirmPlan,
        is_active: newFirmActive,
      });

      toastSuccess(`Firm "${created.name}" created`);
      setAddModalOpen(false);
      setNewFirmName("");
      setNewFirmPlan("Starter");
      setNewFirmActive(true);
      fetchFirms();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Failed to create firm");
    } finally {
      setSubmitting(false);
    }
  };

  // Toggle Active State
  const handleToggleActive = async (firm: FirmItem) => {
    const nextActive = !firm.is_active;
    setTogglingId(firm.id);

    // Optimistic UI update
    setFirms((prev) =>
      prev.map((f) => (f.id === firm.id ? { ...f, is_active: nextActive } : f))
    );

    try {
      await api.patch<FirmItem>(`/v1/platform/firms/${firm.id}`, {
        is_active: nextActive,
      });
      toastSuccess(
        `Firm "${firm.name}" ${nextActive ? "activated" : "deactivated"}`
      );
    } catch (err) {
      // Revert optimistic update
      setFirms((prev) =>
        prev.map((f) => (f.id === firm.id ? { ...f, is_active: !nextActive } : f))
      );
      toastError(err instanceof Error ? err.message : "Failed to update firm status");
    } finally {
      setTogglingId(null);
    }
  };

  // Filtered firms
  const filteredFirms = useMemo(() => {
    return firms.filter((firm) => {
      const matchesSearch =
        searchQuery === "" ||
        firm.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (firm.plan && firm.plan.toLowerCase().includes(searchQuery.toLowerCase()));

      if (!matchesSearch) return false;

      if (statusFilter === "ACTIVE") return firm.is_active;
      if (statusFilter === "INACTIVE") return !firm.is_active;
      return true;
    });
  }, [firms, searchQuery, statusFilter]);

  // Aggregate stats (counts only, no client data)
  const activeCount = useMemo(() => firms.filter((f) => f.is_active).length, [firms]);
  const inactiveCount = useMemo(() => firms.filter((f) => !f.is_active).length, [firms]);

  const totalPages = Math.ceil(total / limit) || 1;

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="cerulean" className="space-y-8">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-6">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border bg-sand text-ink border-line mb-3 select-none">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-poppy" />
                <span>PLATFORM ADMIN</span>
              </div>
              <h1 className="font-display uppercase text-ink tracking-normal leading-[0.95] text-3xl sm:text-4xl md:text-5xl">
                FIRMS
              </h1>
              <p className="text-xs sm:text-sm text-muted mt-2 font-body font-normal">
                Manage registered distributor firms, provisioned plans, and active access status.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={fetchFirms}
                disabled={loading}
              >
                Refresh
              </Button>
              <Button
                variant="primary"
                size="md"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => setAddModalOpen(true)}
              >
                Add Firm
              </Button>
            </div>
          </div>

          {/* Aggregate Telemetry Counts (Counts only, zero client data) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              title="Total Registered Firms"
              value={total}
              subtitle="All onboarded organizations"
              icon={<Building2 className="w-4 h-4" />}
              tint="surface"
            />
            <StatCard
              title="Active Workspaces"
              value={activeCount}
              subtitle="Enabled and serving advisors"
              icon={<CheckCircle2 className="w-4 h-4 text-sage" />}
              tint="sage-pale"
            />
            <StatCard
              title="Inactive / Paused"
              value={inactiveCount}
              subtitle="Deactivated or suspended"
              icon={<XCircle className="w-4 h-4 text-wine" />}
              tint="peach"
            />
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2 bg-paper rounded-[24px] border border-line shadow-card">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search firm by name or plan..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-sand/40 border border-line rounded-full text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy transition-all font-body"
              />
            </div>

            {/* Status Segmented Filter */}
            <div className="flex items-center gap-1 p-1 bg-sand/40 rounded-full border border-line text-xs font-mono select-none">
              {(["ALL", "ACTIVE", "INACTIVE"] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold tracking-wider transition-all ${
                    statusFilter === filter
                      ? "bg-ink text-sand shadow-xs"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>

          {/* Firms Table */}
          {loading ? (
            <TableSkeleton rows={6} cols={5} />
          ) : filteredFirms.length === 0 ? (
            <EmptyState
              title="No firms found"
              description={
                searchQuery
                  ? "No firms match the search query. Try clearing filters."
                  : "No advisory firms have been created yet. Click 'Add Firm' to register one."
              }
            />
          ) : (
            <div className="w-full flex flex-col gap-3">
              {/* Desktop View */}
              <div className="hidden md:block overflow-x-auto rounded-[24px] border border-line bg-paper shadow-card">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-sand/30">
                      <th className="py-3.5 px-5 text-xs font-semibold tracking-[0.1em] uppercase text-muted">
                        Firm Name
                      </th>
                      <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted">
                        Plan
                      </th>
                      <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted">
                        Created Date
                      </th>
                      <th className="py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted">
                        Status
                      </th>
                      <th className="py-3.5 px-5 text-xs font-semibold tracking-[0.1em] uppercase text-muted text-right">
                        Active Toggle
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredFirms.map((firm) => (
                      <tr
                        key={firm.id}
                        className="transition-colors duration-150 hover:bg-sand/30"
                      >
                        {/* Name */}
                        <td className="py-4 px-5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center shrink-0 text-muted">
                              <Building2 className="w-4 h-4 text-ink" />
                            </div>
                            <div>
                              <p className="font-semibold text-sm text-ink leading-tight font-body">
                                {firm.name}
                              </p>
                              <p className="font-mono text-[11px] text-muted tracking-tight mt-0.5">
                                ID: {firm.id.slice(0, 8)}…
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Plan */}
                        <td className="py-4 px-4">
                          <Badge
                            variant={
                              firm.plan === "Enterprise"
                                ? "teal"
                                : firm.plan === "Pro"
                                ? "info"
                                : firm.plan === "Growth"
                                ? "yellow"
                                : "default"
                            }
                            size="sm"
                          >
                            [ {firm.plan?.toUpperCase() || "STANDARD"} ]
                          </Badge>
                        </td>

                        {/* Created Date */}
                        <td className="py-4 px-4 font-mono text-xs text-muted tabular-nums">
                          {firm.created_at
                            ? new Date(firm.created_at).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })
                            : "—"}
                        </td>

                        {/* Status */}
                        <td className="py-4 px-4">
                          <Badge
                            variant={firm.is_active ? "success" : "danger"}
                            size="sm"
                          >
                            {firm.is_active ? "[ ACTIVE ]" : "[ INACTIVE ]"}
                          </Badge>
                        </td>

                        {/* Active Toggle */}
                        <td className="py-4 px-5 text-right">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={firm.is_active}
                            disabled={togglingId === firm.id}
                            onClick={() => handleToggleActive(firm)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-poppy focus:ring-offset-1 disabled:opacity-50 ${
                              firm.is_active ? "bg-sage" : "bg-muted/40"
                            }`}
                            title={firm.is_active ? "Deactivate firm" : "Activate firm"}
                          >
                            <span className="sr-only">Toggle active status</span>
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-paper shadow-card ring-0 transition duration-200 ease-in-out ${
                                firm.is_active ? "translate-x-5" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile View: Stacked Cards */}
              <div className="md:hidden space-y-3">
                {filteredFirms.map((firm) => (
                  <div
                    key={firm.id}
                    className="p-5 rounded-[24px] bg-paper border border-line shadow-card space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-sand border border-line flex items-center justify-center shrink-0 text-muted">
                          <Building2 className="w-4 h-4 text-ink" />
                        </div>
                        <div>
                          <p className="font-semibold text-sm text-ink">{firm.name}</p>
                          <p className="font-mono text-[10px] text-muted">
                            {firm.id.slice(0, 8)}…
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant={firm.is_active ? "success" : "danger"}
                        size="sm"
                      >
                        {firm.is_active ? "[ ACTIVE ]" : "[ INACTIVE ]"}
                      </Badge>
                    </div>

                    <div className="pt-2 border-t border-line flex items-center justify-between text-xs">
                      <div>
                        <span className="text-muted uppercase text-[11px] font-mono mr-2">
                          Plan:
                        </span>
                        <Badge variant="info" size="sm">
                          {firm.plan || "Standard"}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-muted">
                          {firm.is_active ? "Active" : "Paused"}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={firm.is_active}
                          disabled={togglingId === firm.id}
                          onClick={() => handleToggleActive(firm)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-poppy ${
                            firm.is_active ? "bg-sage" : "bg-muted/40"
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-paper shadow-card transition duration-200 ease-in-out ${
                              firm.is_active ? "translate-x-5" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 rounded-full bg-paper border border-line text-xs text-muted shadow-card mt-2">
                  <span className="font-mono tabular-nums">
                    Total {total} firms recorded
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1}
                      className="p-1.5 rounded-full border border-line hover:bg-sand/40 disabled:opacity-40 transition-colors"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono font-semibold text-ink">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                      className="p-1.5 rounded-full border border-line hover:bg-sand/40 disabled:opacity-40 transition-colors"
                      aria-label="Next page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Add Firm Dialog */}
          <Dialog
            open={addModalOpen}
            onClose={() => setAddModalOpen(false)}
            title="REGISTER NEW FIRM"
            description="Provision an advisory firm organization and assign its subscription plan."
            maxWidth="md"
          >
            <form onSubmit={handleCreateFirm} className="space-y-5 pt-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.1em] text-muted mb-1.5">
                  Firm Legal or Brand Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apex Wealth Advisory LLP"
                  value={newFirmName}
                  onChange={(e) => setNewFirmName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-full border border-line bg-sand/30 text-ink text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-body"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-[0.1em] text-muted mb-1.5">
                  Subscription Plan
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PLAN_OPTIONS.map((plan) => (
                    <button
                      key={plan}
                      type="button"
                      onClick={() => setNewFirmPlan(plan)}
                      className={`px-3 py-2 rounded-full text-xs font-mono font-medium border text-center transition-all ${
                        newFirmPlan === plan
                          ? "bg-ink text-sand border-ink shadow-xs"
                          : "bg-sand/30 text-ink border-line hover:bg-sand/60"
                      }`}
                    >
                      {plan}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-[18px] bg-sand/30 border border-line">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink font-body">
                    Initial Activation
                  </p>
                  <p className="text-[11px] text-muted font-normal">
                    Workspace is active and can authenticate advisors immediately.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={newFirmActive}
                  onClick={() => setNewFirmActive(!newFirmActive)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-poppy ${
                    newFirmActive ? "bg-sage" : "bg-muted/40"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-paper shadow-card transition duration-200 ease-in-out ${
                      newFirmActive ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div className="pt-3 border-t border-line flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAddModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submitting}
                >
                  Create Firm
                </Button>
              </div>
            </form>
          </Dialog>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
