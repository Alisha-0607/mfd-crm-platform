"use client";

import React, { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge, KYCBadge, RiskBadge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  ClientProfile,
  MutualFundHolding,
  Transaction,
  InteractionVector,
  Opportunity,
  WhatsAppMessage,
} from "@/types";
import {
  ArrowLeft,
  Mail,
  Phone,
  Plus,
  Send,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";

const ALLOCATION_COLORS = [
  "#7B5CFA",
  "#2DD4BF",
  "#D7F23C",
  "#FFE9A8",
  "#FFD9C7",
  "#111111",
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
  const [waMessages, setWaMessages] = useState<WhatsAppMessage[]>([]);

  // Add conversation modal state
  const [convModalOpen, setConvModalOpen] = useState(false);
  const [convText, setConvText] = useState("");
  const [convAudioFile, setConvAudioFile] = useState<File | null>(null);
  const [convChannel, setConvChannel] = useState<"VoiceCall" | "WhatsApp" | "Email">("VoiceCall");
  const [submittingConv, setSubmittingConv] = useState(false);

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
      const [c, h, tx, inter, opp, wa] = await Promise.all([
        api.get<ClientProfile>(`/v1/clients/${clientId}`),
        api.get<MutualFundHolding[]>(`/v1/holdings?client_id=${clientId}`).catch(() => []),
        api.get<{ items: Transaction[] }>(`/v1/clients/${clientId}/transactions?limit=50`).catch(() => ({ items: [] })),
        api.get<InteractionVector[]>(`/v1/interactions?client_id=${clientId}`).catch(() => []),
        api.get<Opportunity[]>(`/v1/opportunities?client_id=${clientId}`).catch(() => []),
        api.get<WhatsAppMessage[]>(`/v1/whatsapp/conversations/${clientId}/messages`).catch(() => []),
      ]);

      setClient(c);
      setHoldings(h || []);
      setTransactions(tx?.items || []);
      setInteractions(inter || []);
      setOpportunities(opp || []);
      setWaMessages(wa || []);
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

  // Compute total portfolio valuation
  const totalValuation = holdings.reduce(
    (sum, h) => sum + Number(h.total_units || 0) * Number(h.current_nav || 0),
    0
  );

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
      render: (h) => (
        <span className="tabular-nums font-medium">₹{Number(h.current_nav).toFixed(2)}</span>
      ),
    },
    {
      key: "valuation",
      header: "Current Value",
      sortable: true,
      render: (h) => (
        <span className="font-bold tabular-nums">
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
        <span className="tabular-nums text-xs font-medium">
          {t.txn_date ? new Date(t.txn_date).toLocaleDateString() : "—"}
        </span>
      ),
    },
    { key: "isin", header: "ISIN / Folio", render: (t) => `${t.isin} (${t.folio_number})` },
    {
      key: "txn_type",
      header: "Type",
      render: (t) => (
        <Badge variant="purple" size="sm">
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
      render: (t) => <span className="font-bold tabular-nums">{formatCurrency(t.amount)}</span>,
    },
  ];

  const tabsList = [
    { id: "overview", label: "Overview" },
    { id: "holdings", label: "Holdings", count: holdings.length },
    { id: "transactions", label: "Transactions", count: transactions.length },
    { id: "conversations", label: "Conversations", count: interactions.length },
    { id: "opportunities", label: "Opportunities", count: opportunities.length },
    { id: "whatsapp", label: "WhatsApp", count: waMessages.length },
  ];

  return (
    <div className="space-y-6">
      {/* Back button & PageHeader */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => router.push("/clients")}
          className="p-2 rounded-full border-[1.5px] border-border dark:border-border-card text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          title="Back to Clients"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <PageHeader
          title={client?.full_name || "Client Details"}
          subtitle="Consolidated portfolio holdings, transactions, and communication memory."
          className="mb-0"
        />
      </div>

      {/* Header Info Bento Card */}
      <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
        {loading || !client ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-60" />
            <Skeleton className="h-4 w-96" />
          </div>
        ) : (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Avatar name={client.full_name} size="lg" />
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-xl sm:text-2xl font-heading font-bold text-ink">
                    {client.full_name}
                  </h2>
                  <KYCBadge status={client.kyc_status} />
                  <RiskBadge risk={client.risk_profile} />
                </div>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-muted font-medium">
                  {client.email && (
                    <span className="flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-muted" />
                      {client.email}
                    </span>
                  )}
                  {client.mobile_number && (
                    <span className="flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-muted" />
                      {client.mobile_number}
                    </span>
                  )}
                  <span className="text-[11px] text-muted">
                    Client ID: {client.client_id.substring(0, 8)}...
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right border-t md:border-t-0 pt-3 md:pt-0 border-border/10 flex flex-col md:items-end">
              <span className="text-xs uppercase font-bold text-muted">
                Consolidated Portfolio Value
              </span>
              <span className="text-2xl sm:text-3xl font-heading font-bold text-ink tabular-nums mt-0.5">
                {formatCurrency(totalValuation)}
              </span>
              <span className="text-[11px] text-muted mt-0.5 font-medium">
                {holdings.length} Active Scheme Holdings
              </span>
            </div>
          </div>
        )}
      </Card>

      {/* Pill Tabs */}
      <div className="flex items-center justify-between overflow-x-auto pb-1">
        <Tabs tabs={tabsList} activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {/* Main Grid: Content Tabs + Right Panel AI Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols): Tab Content */}
        <div className="lg:col-span-8 space-y-5">
          {/* OVERVIEW TAB */}
          {activeTab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Allocation Donut Card */}
                <Card className="p-5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">
                    AMC Asset Allocation
                  </h4>
                  {allocationData.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted font-medium">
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
                            innerRadius={45}
                            outerRadius={70}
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
                              backgroundColor: "#FFFFFF",
                              borderColor: "#111111",
                              borderWidth: "1.5px",
                              borderRadius: "14px",
                              color: "#111111",
                              fontSize: "11px",
                              fontWeight: "bold",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2 border-t-[1.5px] border-border dark:border-border-card text-[11px]">
                    {allocationData.slice(0, 4).map((item, idx) => (
                      <span key={item.name} className="flex items-center gap-1 text-muted font-bold">
                        <span
                          className="w-2 h-2 rounded-full border border-border"
                          style={{ backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length] }}
                        />
                        {item.name}: {formatCurrency(item.value)}
                      </span>
                    ))}
                  </div>
                </Card>

                {/* Portfolio Snapshot Summary Card */}
                <Card className="p-5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
                      Advisory Parameters
                    </h4>
                    <div className="space-y-3 text-xs">
                      <div className="flex justify-between py-1.5 border-b-[1.5px] border-border/10">
                        <span className="text-muted font-medium">Risk Horizon</span>
                        <span className="font-bold text-ink">
                          {client?.risk_profile}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b-[1.5px] border-border/10">
                        <span className="text-muted font-medium">KYC Status</span>
                        <span className="font-bold text-ink">
                          {client?.kyc_status}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b-[1.5px] border-border/10">
                        <span className="text-muted font-medium">Logged Conversations</span>
                        <span className="font-bold text-ink tabular-nums">
                          {interactions.length} interactions
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b-[1.5px] border-border/10">
                        <span className="text-muted font-medium">Surfaced Opportunities</span>
                        <span className="font-bold text-ink tabular-nums">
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
                </Card>
              </div>

              {/* Latest Holdings Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted">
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
              </div>
            </div>
          )}

          {/* HOLDINGS TAB */}
          {activeTab === "holdings" && (
            <DataTable
              columns={holdingsColumns}
              data={holdings}
              loading={loading}
              emptyTitle="No Mutual Fund Holdings"
              emptyDescription="Ingest RTA statement to populate client holdings."
            />
          )}

          {/* TRANSACTIONS TAB */}
          {activeTab === "transactions" && (
            <DataTable
              columns={txColumns}
              data={transactions}
              loading={loading}
              emptyTitle="No Transaction Records"
              emptyDescription="No transactions found for this investor profile."
            />
          )}

          {/* CONVERSATIONS TAB */}
          {activeTab === "conversations" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-heading font-bold text-ink">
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
                    <Card
                      key={inter.interaction_id}
                      className="p-4 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs"
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="purple" size="sm">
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
                        <span className="text-[11px] text-muted tabular-nums font-medium">
                          {new Date(inter.logged_timestamp).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap font-medium">
                        {inter.raw_content_text}
                      </p>
                      {inter.summary_json?.topics && (
                        <div className="flex flex-wrap gap-1 mt-2.5 pt-2 border-t-[1.5px] border-border/10">
                          {inter.summary_json.topics.map((t, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-2.5 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-ink font-bold border-[1.5px] border-border/30"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </Card>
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
                  <Card
                    key={opp.id}
                    className="p-4 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-heading font-bold text-ink capitalize">
                        {opp.opportunity_type}
                      </span>
                      <Badge variant="cream" size="sm">{opp.status}</Badge>
                    </div>
                    <p className="text-xs text-muted mb-3 font-medium">
                      {opp.reason}
                    </p>
                    <div className="p-3 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-xs text-ink font-mono">
                      "{opp.suggested_message}"
                    </div>
                  </Card>
                ))
              )}
            </div>
          )}

          {/* WHATSAPP TAB */}
          {activeTab === "whatsapp" && (
            <div className="space-y-3">
              {waMessages.length === 0 ? (
                <EmptyState
                  illustration="calendar"
                  title="No WhatsApp history"
                  description="Test WhatsApp flows for this client in the WhatsApp Assistant Simulator."
                  actionLabel="Open Simulator"
                  onAction={() => router.push("/whatsapp")}
                />
              ) : (
                <div className="space-y-2.5 p-4 rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card max-h-96 overflow-y-auto">
                  {waMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col max-w-[80%] p-3 text-xs ${
                        msg.direction === "out"
                          ? "ml-auto bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] rounded-[18px] rounded-br-xs font-medium"
                          : "mr-auto bg-surface text-ink border-[1.5px] border-border dark:border-border-card rounded-[18px] rounded-bl-xs shadow-xs font-medium"
                      }`}
                    >
                      <span>{msg.body_text}</span>
                      <span className="text-[10px] opacity-60 self-end mt-1 tabular-nums">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column (4 cols): AI Summary & Client Memory */}
        <div className="lg:col-span-4 space-y-4">
          <Card className="p-5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-purple" />
              <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-muted">
                Autonomous AI Memory
              </h3>
            </div>

            <p className="text-xs text-ink leading-relaxed mb-4 font-medium">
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

            <div className="space-y-2 pt-3 border-t-[1.5px] border-border/10 text-xs font-medium">
              <div className="flex items-center justify-between text-muted">
                <span>Vector Dimension</span>
                <span className="font-mono font-bold text-ink">1536 (Ada-002)</span>
              </div>
              <div className="flex items-center justify-between text-muted">
                <span>Similarity Search</span>
                <span className="text-success font-bold">Indexed</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Add Conversation Dialog */}
      <Dialog
        open={convModalOpen}
        onClose={() => setConvModalOpen(false)}
        title="Log Client Conversation"
        description="Records speech or notes, extracts entities, and generates 1536-dim semantic embeddings via AgentCRM."
      >
        <form onSubmit={handleAddConversation} className="space-y-4 mt-3">
          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              Communication Channel
            </label>
            <select
              value={convChannel}
              onChange={(e) => setConvChannel(e.target.value as any)}
              className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-medium cursor-pointer"
            >
              <option value="VoiceCall">Phone Call / Voice Note</option>
              <option value="WhatsApp">WhatsApp Message Exchange</option>
              <option value="Email">Email Communication</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              Notes / Text Transcription
            </label>
            <textarea
              rows={4}
              value={convText}
              onChange={(e) => setConvText(e.target.value)}
              placeholder="e.g. Discussed deploying ₹2,00,000 bonus into flexi-cap funds. Client expressed interest in long-term capital compounding."
              className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none font-medium"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              Optional Voice File (.mp3, .ogg, .wav, .m4a)
            </label>
            <input
              type="file"
              accept=".mp3,.ogg,.wav,.m4a"
              onChange={(e) => setConvAudioFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-muted file:mr-3 file:py-1.5 file:px-4 file:rounded-full file:border-[1.5px] file:border-border file:text-xs file:font-bold file:bg-[#111111] file:text-white hover:file:bg-black/85 cursor-pointer font-medium"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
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
            <div className="p-8 text-center text-xs text-muted animate-pulse font-medium">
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
