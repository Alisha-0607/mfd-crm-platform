"use client";

import React, { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { GradientPanel } from "@/components/ui/GradientPanel";
import { Button } from "@/components/ui/Button";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { Badge, KYCBadge, RiskBadge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { RingGraphic } from "@/components/ui/Art";
import { useToast } from "@/components/ui/Toast";
import { api, formatErrorDetail, invalidateCache } from "@/lib/api";
import {
  ClientProfile,
  MutualFundHolding,
  Transaction,
  InteractionVector,
  Opportunity,
  ChatHistoryMessage,
} from "@/types";
import {
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Mail,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";
// Chart order: accent, cerulean-deep, tangerine, sage, pink
const ALLOCATION_COLORS = [
  "#1F7A87", // teal accent for /clients
  "#5F86B5", // cerulean-deep
  "#F28C28", // tangerine
  "#8FA05A", // sage
  "#F29CC0", // pink
  "#E8B923", // gold
];

function ClientDetailContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const clientId = searchParams?.get("id");
  const { error: toastError, success: toastSuccess } = useToast();

  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [client, setClient] = useState<ClientProfile | null>(null);
  const [holdings, setHoldings] = useState<MutualFundHolding[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [interactions, setInteractions] = useState<InteractionVector[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatHistoryMessage[]>([]);

  // Add conversation modal state
  const [convModalOpen, setConvModalOpen] = useState(false);
  const [convText, setConvText] = useState("");
  const [convAudioFile, setConvAudioFile] = useState<File | null>(null);
  const [convChannel, setConvChannel] = useState<"VoiceCall" | "InAppChat" | "Email">("VoiceCall");
  const [submittingConv, setSubmittingConv] = useState(false);

  // Portal access card & temp password dialog state
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [tempPasswordDialogOpen, setTempPasswordDialogOpen] = useState(false);
  const [copiedTempPassword, setCopiedTempPassword] = useState(false);

  // Delete client dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingClient, setDeletingClient] = useState(false);

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val || 0);
  };

  const fetchClientData = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    try {
      const [c, h, tx, inter, opp, chat] = await Promise.all([
        api.get<ClientProfile>(`/v1/clients/${clientId}`),
        api.get<MutualFundHolding[]>(`/v1/holdings?client_id=${clientId}`).catch(() => []),
        api.get<{ items: Transaction[] }>(`/v1/clients/${clientId}/transactions?limit=50`).catch(() => ({ items: [] })),
        api.get<InteractionVector[]>(`/v1/interactions?client_id=${clientId}`).catch(() => []),
        api.get<Opportunity[]>(`/v1/opportunities?client_id=${clientId}`).catch(() => []),
        api.get<ChatHistoryMessage[]>(`/v1/chat/conversations/${clientId}/messages`).catch(() => []),
      ]);

      setClient(c);
      setHoldings(h || []);
      setTransactions(tx?.items || []);
      setInteractions(inter || []);
      setOpportunities(opp || []);
      setChatMessages(chat || []);
    } catch (err: any) {
      toastError(err.message || "Failed to load client details");
    } finally {
      setLoading(false);
    }
  }, [clientId, toastError]);

  useEffect(() => {
    fetchClientData();
  }, [fetchClientData]);

  const handleAddConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId) return;
    if (!convText && !convAudioFile) {
      toastError("Please enter conversation notes or select an audio recording.");
      return;
    }

    setSubmittingConv(true);
    try {
      const formData = new FormData();
      formData.append("client_id", clientId);
      formData.append("channel_source", convChannel);
      if (convText) formData.append("text_content", convText);
      if (convAudioFile) formData.append("audio_file", convAudioFile);

      await api.post("/v1/agents/crm/run", formData);
      toastSuccess("Conversation logged & analyzed by AgentCRM!");
      setConvText("");
      setConvAudioFile(null);
      setConvModalOpen(false);
      fetchClientData();
    } catch (err: any) {
      toastError(err.message || "Failed to process conversation");
    } finally {
      setSubmittingConv(false);
    }
  };

  const handlePortalAccess = async () => {
    if (!client || portalLoading) return;
    setPortalError(null);
    setPortalLoading(true);
    try {
      const res = await api.post<{ status: string; temp_password?: string }>(
        `/v1/clients/${client.client_id}/portal-access`,
        { mode: "temp_password" }
      );
      invalidateCache("/v1/clients");
      setClient((prev) =>
        prev
          ? {
              ...prev,
              portal_status: prev.portal_status === "active" ? "active" : "invited",
            }
          : prev
      );
      if (res.temp_password) {
        setTempPassword(res.temp_password);
        setCopiedTempPassword(false);
        setTempPasswordDialogOpen(true);
      }
      fetchClientData();
    } catch (err: unknown) {
      const msg = formatErrorDetail(err, "Failed to update portal access");
      setPortalError(msg);
      toastError(msg);
    } finally {
      setPortalLoading(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!client || deletingClient) return;
    setDeletingClient(true);
    try {
      await api.delete(`/v1/clients/${client.client_id}`);
      invalidateCache("/v1/clients");
      toastSuccess(`${client.full_name} deleted.`);
      setDeleteDialogOpen(false);
      router.replace("/clients");
    } catch (err: unknown) {
      toastError(formatErrorDetail(err, "Failed to delete client"));
    } finally {
      setDeletingClient(false);
    }
  };

  const handleCopyTempPassword = async () => {
    if (!tempPassword) return;
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopiedTempPassword(true);
      toastSuccess("Temporary password copied.");
    } catch {
      toastError("Unable to copy to clipboard.");
    }
  };

  const handleCloseTempPasswordDialog = () => {
    setTempPasswordDialogOpen(false);
    setTempPassword(null);
    setCopiedTempPassword(false);
  };

  const portalStatus = client?.portal_status ?? "not_invited";
  const portalStatusLabel =
    portalStatus === "active"
      ? "Active"
      : portalStatus === "invited"
      ? "Password not changed"
      : "No access";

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

  // Compute total portfolio valuation
  const totalValuation = holdings.reduce(
    (sum, h) => sum + Number(h.total_units || 0) * Number(h.current_nav || 0),
    0
  );

  const latestNavAsOf = React.useMemo(() => {
    const timestamps = holdings
      .map((h) => h.valuation_timestamp)
      .filter((t): t is string => Boolean(t && t.trim()));
    if (timestamps.length === 0) return null;
    timestamps.sort();
    return formatNavDate(timestamps[timestamps.length - 1]);
  }, [holdings]);

  // Group holdings by AMC for allocation donut chart
  const allocationData = React.useMemo(() => {
    const amcMap: Record<string, number> = {};
    for (const h of holdings) {
      const val = Number(h.total_units || 0) * Number(h.current_nav || 0);
      amcMap[h.amc_code] = (amcMap[h.amc_code] || 0) + val;
    }
    return Object.entries(amcMap).map(([name, value]) => ({
      name,
      value: Math.round(value),
    }));
  }, [holdings]);

  if (!clientId) {
    return (
      <EmptyState
        illustration="magnifier"
        title="No Client Selected"
        description="Please select an investor profile from the clients directory."
        actionLabel="Go to Clients"
        onAction={() => router.push("/clients")}
      />
    );
  }

  const holdingsColumns: Column<MutualFundHolding>[] = [
    { key: "scheme_name", header: "Scheme Name", sortable: true },
    { key: "folio_number", header: "Folio No.", sortable: true },
    { key: "amc_code", header: "AMC" },
    {
      key: "total_units",
      header: "Units",
      render: (h) => (
        <span className="tabular-nums font-mono font-medium">{Number(h.total_units).toFixed(3)}</span>
      ),
    },
    {
      key: "current_nav",
      header: "NAV",
      render: (h) => {
        const navDate = formatNavDate(h.valuation_timestamp);
        return (
          <div>
            <span className="tabular-nums font-medium block">
              ₹{Number(h.current_nav).toFixed(2)}
            </span>
            {navDate && (
              <span className="text-[10px] text-muted block">
                NAV as of {navDate}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "valuation",
      header: "Current Value",
      sortable: true,
      render: (h) => (
        <span className="font-semibold tabular-nums text-ink">
          {formatCurrency(Number(h.total_units) * Number(h.current_nav))}
        </span>
      ),
    },
  ];

  const txColumns: Column<Transaction>[] = [
    {
      key: "txn_date",
      header: "Date",
      sortable: true,
      render: (t) => (
        <span className="tabular-nums text-xs font-normal">
          {t.txn_date ? new Date(t.txn_date).toLocaleDateString() : "—"}
        </span>
      ),
    },
    { key: "isin", header: "ISIN / Folio", render: (t) => `${t.isin} (${t.folio_number})` },
    {
      key: "txn_type",
      header: "Type",
      render: (t) => (
        <Badge variant="info" size="sm">
          {t.txn_type}
        </Badge>
      ),
    },
    {
      key: "units",
      header: "Units",
      render: (t) => <span className="tabular-nums font-mono font-medium">{Number(t.units).toFixed(3)}</span>,
    },
    {
      key: "amount",
      header: "Amount",
      sortable: true,
      render: (t) => <span className="font-semibold tabular-nums text-ink">{formatCurrency(t.amount)}</span>,
    },
  ];

  const tabsList = [
    { id: "overview", label: "Overview" },
    { id: "holdings", label: "Holdings", count: holdings.length },
    { id: "transactions", label: "Transactions", count: transactions.length },
    { id: "conversations", label: "Conversations", count: interactions.length },
    { id: "opportunities", label: "Opportunities", count: opportunities.length },
    { id: "chat", label: "Chat assistant", count: chatMessages.length },
  ];

  return (
    <div data-hue="teal" className="space-y-6">
      {/* Compact HeroHeader */}
      <HeroHeader
        compact
        align="left"
        title={
          <>
            INVESTOR <span className="font-script text-poppy lowercase">portfolio</span>
          </>
        }
        subtitle="Comprehensive folio holdings, AMFI allocations, and relationship memory."
        ghostLabel="Back to Directory"
        ghostHref="/clients"
      />

      {/* Header Info strip in the accent colour (Teal) */}
      <div className="p-6 sm:p-8 bg-teal text-cream rounded-[28px] sm:rounded-[32px] shadow-card">
        {loading || !client ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-60 bg-cream/20" />
            <Skeleton className="h-4 w-96 bg-cream/10" />
          </div>
        ) : (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <Avatar name={client.full_name} size="lg" className="ring-2 ring-cream/30" />
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl sm:text-3xl font-display uppercase text-cream tracking-normal">
                    {client.full_name}
                  </h1>
                  <KYCBadge status={client.kyc_status} />
                  <RiskBadge risk={client.risk_profile} />
                </div>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-cream/80 font-normal">
                  {client.email && (
                    <span className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-cream/70" />
                      {client.email}
                    </span>
                  )}
                  {client.mobile_number && (
                    <span className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-cream/70" />
                      {client.mobile_number}
                    </span>
                  )}
                  <span className="text-[11px] font-mono text-cream/70">
                    ID: {client.client_id.substring(0, 8)}...
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-3">
                  <span className="inline-flex items-center gap-1.5 text-xs text-cream/90 bg-cream/15 px-3 py-1 rounded-full">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        portalStatus === "active"
                          ? "bg-emerald-300"
                          : portalStatus === "invited"
                          ? "bg-amber-300"
                          : "bg-cream/50"
                      }`}
                    />
                    Portal status: <strong className="font-semibold">{portalStatusLabel}</strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="!bg-wine/90 !text-cream !border-wine hover:!bg-wine"
                    onClick={() => setDeleteDialogOpen(true)}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                  >
                    Delete client
                  </Button>
                </div>
              </div>
            </div>

            <div className="text-left md:text-right border-t md:border-t-0 pt-4 md:pt-0 border-cream/15 flex flex-col md:items-end">
              <span className="text-[11px] font-mono uppercase tracking-wider text-cream/70">
                Consolidated Portfolio Value
              </span>
              <span className="text-3xl sm:text-4xl font-display uppercase text-cream tabular-nums mt-0.5">
                {formatCurrency(totalValuation)}
              </span>
              <span className="text-xs text-cream/75 mt-0.5 font-normal">
                {holdings.length} Active Scheme Holdings
              </span>
              {latestNavAsOf && (
                <span className="text-[11px] font-mono text-cream/75 mt-1">
                  NAV as of {latestNavAsOf}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Pill Tabs with SegmentedTabs */}
      <div className="flex items-center justify-start overflow-x-auto pb-1">
        <SegmentedTabs
          tabs={tabsList}
          activeTab={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {/* Main Grid: Content Tabs + Right Panel AI Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols): Tab Content */}
        <div className="lg:col-span-8 space-y-5">
          {/* OVERVIEW TAB */}
          {activeTab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Allocation Donut Card in guide chart colors */}
                <GlassCard className="p-5 flex flex-col justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                    AMC Asset Allocation
                  </h4>
                  {allocationData.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted font-normal">
                      No holding valuations available.
                    </div>
                  ) : (
                    <div className="h-48 w-full flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={allocationData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={72}
                            paddingAngle={3}
                          >
                            {allocationData.map((entry, index) => (
                              <Cell
                                key={`cell-${index}`}
                                fill={ALLOCATION_COLORS[index % ALLOCATION_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(v: any) => formatCurrency(Number(v))}
                            contentStyle={{
                              backgroundColor: "rgba(255, 255, 255, 0.95)",
                              borderColor: "rgba(35, 24, 21, 0.12)",
                              borderWidth: "1px",
                              borderRadius: "16px",
                              boxShadow: "0 12px 32px rgba(35, 24, 21, 0.08)",
                              color: "var(--ink)",
                              fontSize: "12px",
                              fontWeight: "600",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-line text-[11px]">
                    {allocationData.slice(0, 4).map((item, idx) => (
                      <span key={item.name} className="flex items-center gap-1.5 text-muted font-medium">
                        <span
                          className="w-2 h-2 rounded-full border border-line"
                          style={{ backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length] }}
                        />
                        {item.name}: {formatCurrency(item.value)}
                      </span>
                    ))}
                  </div>
                </GlassCard>

                {/* Portfolio Snapshot Summary Card */}
                <GlassCard className="p-5 flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">
                      Advisory Parameters
                    </h4>
                    <div className="space-y-3 text-xs">
                      <div className="flex justify-between py-1.5 border-b border-line">
                        <span className="text-muted font-normal">Risk Horizon</span>
                        <span className="font-semibold text-ink">
                          {client?.risk_profile}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-line">
                        <span className="text-muted font-normal">KYC Status</span>
                        <span className="font-semibold text-ink">
                          {client?.kyc_status}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-line">
                        <span className="text-muted font-normal">Logged Conversations</span>
                        <span className="font-semibold text-ink tabular-nums">
                          {interactions.length} interactions
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-line">
                        <span className="text-muted font-normal">Surfaced Opportunities</span>
                        <span className="font-semibold text-ink tabular-nums">
                          {opportunities.length} leads
                        </span>
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full mt-4"
                    onClick={() => setActiveTab("conversations")}
                  >
                    View Communication Timeline
                  </Button>
                </GlassCard>
              </div>

              {/* Latest Holdings Preview */}
              <GlassCard className="p-4 sm:p-5">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Current Holdings Snapshot
                  </h4>
                  <Button variant="ghost" size="sm" onClick={() => setActiveTab("holdings")}>
                    View All →
                  </Button>
                </div>
                <DataTable
                  columns={holdingsColumns}
                  data={holdings.slice(0, 5)}
                  loading={loading}
                  emptyTitle="No holdings found"
                  emptyDescription="No mutual fund holdings recorded for this client folio."
                />
              </GlassCard>
            </div>
          )}

          {/* HOLDINGS TAB */}
          {activeTab === "holdings" && (
            <GlassCard className="p-4 sm:p-5">
              <DataTable
                columns={holdingsColumns}
                data={holdings}
                loading={loading}
                emptyTitle="No Mutual Fund Holdings"
                emptyDescription="Ingest RTA statement to populate client holdings."
              />
            </GlassCard>
          )}

          {/* TRANSACTIONS TAB */}
          {activeTab === "transactions" && (
            <GlassCard className="p-4 sm:p-5">
              <DataTable
                columns={txColumns}
                data={transactions}
                loading={loading}
                emptyTitle="No Transaction Records"
                emptyDescription="No transactions found for this investor profile."
              />
            </GlassCard>
          )}

          {/* CONVERSATIONS TAB */}
          {activeTab === "conversations" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-body font-semibold font-semibold text-ink">
                  Client Communication Timeline
                </h3>
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setConvModalOpen(true)}
                >
                  Add Conversation
                </Button>
              </div>

              {interactions.length === 0 ? (
                <EmptyState
                  illustration="clipboard"
                  title="No logged conversations"
                  description="Log meetings, phone call notes, or audio files to generate semantic memory."
                  actionLabel="Add Conversation"
                  onAction={() => setConvModalOpen(true)}
                />
              ) : (
                <div className="space-y-3">
                  {interactions.map((inter) => (
                    <GlassCard
                      key={inter.interaction_id}
                      className="p-4 sm:p-5"
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="info" size="sm">
                            {inter.channel_source}
                          </Badge>
                          {inter.interaction_sentiment && (
                            <Badge
                              variant={
                                inter.interaction_sentiment === "Positive"
                                  ? "success"
                                  : inter.interaction_sentiment === "Negative"
                                  ? "danger"
                                  : "default"
                              }
                              size="sm"
                            >
                              {inter.interaction_sentiment}
                            </Badge>
                          )}
                        </div>
                        <span className="text-[11px] text-muted tabular-nums font-normal">
                          {new Date(inter.logged_timestamp).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap font-normal">
                        {inter.raw_content_text}
                      </p>
                      {inter.summary_json?.topics && (
                        <div className="flex flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-line">
                          {inter.summary_json.topics.map((t, idx) => (
                            <span
                              key={idx}
                              className="text-[11px] px-2.5 py-0.5 rounded-full bg-sand/40 text-ink font-medium border border-line"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </GlassCard>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* OPPORTUNITIES TAB */}
          {activeTab === "opportunities" && (
            <div className="space-y-3">
              {opportunities.length === 0 ? (
                <EmptyState
                  illustration="sparkle"
                  title="No active opportunities"
                  description="AgentCRM has not flagged any immediate rebalancing or tax harvest actions."
                />
              ) : (
                opportunities.map((opp) => (
                  <GlassCard
                    key={opp.id}
                    className="p-5"
                  >
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="font-body font-semibold font-semibold text-ink capitalize">
                        {opp.opportunity_type}
                      </span>
                      <Badge variant="yellow" size="sm">{opp.status}</Badge>
                    </div>
                    <p className="text-xs text-muted mb-3 font-normal leading-relaxed">
                      {opp.reason}
                    </p>
                    <div className="p-3.5 rounded-[14px] bg-sand/40 border border-line text-xs text-ink font-mono">
                      "{opp.suggested_message}"
                    </div>
                  </GlassCard>
                ))
              )}
            </div>
          )}

          {/* CHAT ASSISTANT TAB */}
          {activeTab === "chat" && (
            <div className="space-y-3">
              {chatMessages.length === 0 ? (
                <EmptyState
                  illustration="calendar"
                  title="No chat history"
                  description="Start a conversation with this client in the Chat assistant."
                  actionLabel="Open Chat assistant"
                  onAction={() => router.push("/chat")}
                />
              ) : (
                <GlassCard className="p-4 space-y-2.5 max-h-96 overflow-y-auto">
                  {chatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col max-w-[80%] p-3.5 text-xs ${
                        msg.role === "user"
                          ? "ml-auto bg-poppy text-white rounded-[20px] rounded-br-xs font-normal shadow-xs"
                          : "mr-auto bg-sand/40 text-ink border border-line rounded-[20px] rounded-bl-xs font-normal"
                      }`}
                    >
                      <span>{msg.text}</span>
                      <span className="text-[10px] opacity-70 self-end mt-1 tabular-nums">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </GlassCard>
              )}
            </div>
          )}
        </div>

        {/* Right Column (4 cols): Client Portal Access & AI Memory */}
        <div className="lg:col-span-4 space-y-4">
          <GlassCard className="p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-muted" />
                <h3 className="text-xs font-body font-semibold uppercase tracking-wider text-muted">
                  Client portal access
                </h3>
              </div>
              <Badge
                variant={
                  portalStatus === "active"
                    ? "success"
                    : portalStatus === "invited"
                    ? "pending"
                    : "default"
                }
                size="sm"
              >
                {portalStatusLabel}
              </Badge>
            </div>

            {!client?.email ? (
              <p className="text-xs text-muted mb-3">
                Add an email address to enable portal access.
              </p>
            ) : (
              <p className="text-xs text-muted mb-3">
                Generate a one-time temporary password for {client.email}.
              </p>
            )}

            {portalError && (
              <p className="text-xs text-wine mb-3 font-medium">{portalError}</p>
            )}

            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-full justify-center"
                disabled={!client?.email || portalLoading}
                loading={portalLoading}
                onClick={handlePortalAccess}
                icon={<KeyRound className="w-3.5 h-3.5" />}
              >
                Create / reset temporary password
              </Button>
            </div>
          </GlassCard>

          <GlassCard className="p-5">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-muted" />
              <h3 className="text-xs font-body font-semibold font-semibold uppercase tracking-wider text-muted">
                Autonomous AI Memory
              </h3>
            </div>

            <p className="text-xs text-ink leading-relaxed mb-4 font-normal">
              {interactions.length > 0 && interactions[0].summary_json?.summary
                ? interactions[0].summary_json.summary
                : `Investor holds ${holdings.length} active positions totaling ${formatCurrency(
                    totalValuation
                  )}. Risk profile is rated ${client?.risk_profile}. Last interaction verified on ${
                    client?.updated_at
                      ? new Date(client.updated_at).toLocaleDateString()
                      : "record creation"
                  }.`}
            </p>

            <div className="space-y-2.5 pt-3 border-t border-line text-xs font-normal">
              <div className="flex items-center justify-between text-muted">
                <span>Vector Dimension</span>
                <span className="font-mono font-semibold text-ink">1536 (Ada-002)</span>
              </div>
              <div className="flex items-center justify-between text-muted">
                <span>Similarity Search</span>
                <span className="text-success font-semibold">Indexed</span>
              </div>
            </div>
          </GlassCard>
        </div>
      </div>

      {/* Delete Client Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => !deletingClient && setDeleteDialogOpen(false)}
        title="Delete Client"
        description="This action permanently deletes the client profile and all associated records."
        maxWidth="sm"
      >
        <div className="space-y-4 mt-2">
          <p className="text-sm text-ink">
            Are you sure you want to delete{" "}
            <span className="font-semibold">{client?.full_name}</span>? This cannot be undone.
          </p>
          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-line">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deletingClient}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={deletingClient}
              onClick={handleDeleteClient}
              className="!bg-wine hover:!bg-wine/90 !text-cream"
              icon={<Trash2 className="w-3.5 h-3.5" />}
            >
              Delete client
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Temporary Password One-Time Dialog */}
      <Dialog
        open={tempPasswordDialogOpen}
        onClose={handleCloseTempPasswordDialog}
        title="Temporary Portal Password"
        maxWidth="sm"
      >
        <div className="space-y-4 mt-2">
          <p className="text-xs text-muted">
            Shown once. The client must change it at first sign in.
          </p>
          <div className="flex items-center justify-between gap-2 p-3 rounded-[14px] bg-sand/50 border border-line">
            <span className="font-mono text-sm font-semibold text-ink select-all break-all">
              {tempPassword || ""}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCopyTempPassword}
              icon={copiedTempPassword ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            >
              {copiedTempPassword ? "Copied" : "Copy"}
            </Button>
          </div>
          <div className="pt-3 flex items-center justify-end border-t border-line">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleCloseTempPasswordDialog}
            >
              Done
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Add Conversation Dialog */}
      <Dialog
        open={convModalOpen}
        onClose={() => setConvModalOpen(false)}
        title="Log Client Conversation"
        description="Records speech or notes, extracts entities, and generates 1536-dim semantic embeddings via AgentCRM."
      >
        <form onSubmit={handleAddConversation} className="space-y-4 mt-3">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Communication Channel
            </label>
            <select
              value={convChannel}
              onChange={(e) => setConvChannel(e.target.value as any)}
              className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-normal cursor-pointer"
            >
              <option value="VoiceCall">Phone Call / Voice Note</option>
              <option value="InAppChat">Chat assistant</option>
              <option value="Email">Email Communication</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Notes / Text Transcription
            </label>
            <textarea
              rows={4}
              value={convText}
              onChange={(e) => setConvText(e.target.value)}
              placeholder="e.g. Discussed deploying ₹2,00,000 bonus into flexi-cap funds. Client expressed interest in long-term capital compounding."
              className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Optional Voice File (.mp3, .ogg, .wav, .m4a)
            </label>
            <input
              type="file"
              accept=".mp3,.ogg,.wav,.m4a"
              onChange={(e) => setConvAudioFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-4 file:rounded-full file:border file:border-line file:text-xs file:font-semibold file:bg-paper file:text-ink hover:file:bg-sand/40 cursor-pointer font-normal"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-line">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConvModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={submittingConv}
              icon={<Send className="w-3.5 h-3.5" />}
            >
              Process with AgentCRM
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export default function ClientDetailPage() {
  return (
    <AuthGuard>
      <AppShell>
        <Suspense
          fallback={
            <div className="p-8 text-center text-xs text-muted animate-pulse font-normal">
              Loading client details...
            </div>
          }
        >
          <ClientDetailContent />
        </Suspense>
      </AppShell>
    </AuthGuard>
  );
}
