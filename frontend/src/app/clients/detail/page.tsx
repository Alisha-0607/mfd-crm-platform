"use client";

import React, { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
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
  FileText,
  PieChart as PieIcon,
  Plus,
  Send,
  Sparkles,
  MessageSquare,
  Mic,
  Calendar,
  DollarSign,
  TrendingUp,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";

const ALLOCATION_COLORS = [
  "#522B5B",
  "#854F6C",
  "#2B124C",
  "#DFB6B2",
  "#190019",
  "#B45309",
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
        <span className="tabular-nums font-mono">{Number(h.total_units).toFixed(3)}</span>
      ),
    },
    {
      key: "current_nav",
      header: "NAV",
      render: (h) => (
        <span className="tabular-nums">₹{Number(h.current_nav).toFixed(2)}</span>
      ),
    },
    {
      key: "valuation",
      header: "Current Value",
      sortable: true,
      render: (h) => (
        <span className="font-semibold tabular-nums">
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
        <span className="tabular-nums text-xs">
          {t.txn_date ? new Date(t.txn_date).toLocaleDateString() : "—"}
        </span>
      ),
    },
    { key: "isin", header: "ISIN / Folio", render: (t) => `${t.isin} (${t.folio_number})` },
    {
      key: "txn_type",
      header: "Type",
      render: (t) => (
        <span className="font-medium text-xs px-2 py-0.5 rounded-full bg-cream-light dark:bg-plum/30">
          {t.txn_type}
        </span>
      ),
    },
    {
      key: "units",
      header: "Units",
      render: (t) => <span className="tabular-nums font-mono">{Number(t.units).toFixed(3)}</span>,
    },
    {
      key: "amount",
      header: "Amount",
      sortable: true,
      render: (t) => <span className="font-semibold tabular-nums">{formatCurrency(t.amount)}</span>,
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
      {/* Back button & Client Header Card */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => router.push("/clients")}
          className="p-2 rounded-full text-mauve hover:text-ink hover:bg-cream-light dark:text-rose dark:hover:text-cream transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="text-xs text-mauve dark:text-rose/80 font-medium">
          Clients / Investor Folio
        </span>
      </div>

      {/* Header Info Bento Card */}
      <Card className="p-6 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-soft">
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
                  <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream">
                    {client.full_name}
                  </h2>
                  <KYCBadge status={client.kyc_status} />
                  <RiskBadge risk={client.risk_profile} />
                </div>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-mauve dark:text-rose/80">
                  {client.email && (
                    <span className="flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-mauve/60" />
                      {client.email}
                    </span>
                  )}
                  {client.mobile_number && (
                    <span className="flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-mauve/60" />
                      {client.mobile_number}
                    </span>
                  )}
                  <span className="text-[11px] text-mauve/60 dark:text-rose/60">
                    Client ID: {client.client_id.substring(0, 8)}...
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right border-t md:border-t-0 pt-3 md:pt-0 border-plum/10 flex flex-col md:items-end">
              <span className="text-xs uppercase font-semibold text-mauve dark:text-rose">
                Consolidated Portfolio Value
              </span>
              <span className="text-2xl sm:text-3xl font-extrabold text-ink dark:text-cream tabular-nums mt-0.5">
                {formatCurrency(totalValuation)}
              </span>
              <span className="text-[11px] text-mauve/80 dark:text-rose/70 mt-0.5">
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
                <Card className="p-5 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-2">
                    AMC Asset Allocation
                  </h4>
                  {allocationData.length === 0 ? (
                    <div className="p-8 text-center text-xs text-mauve">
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
                              backgroundColor: "#190019",
                              borderRadius: "12px",
                              color: "#FBE4D8",
                              fontSize: "11px",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-plum/10 dark:border-rose/10 text-[11px]">
                    {allocationData.slice(0, 4).map((item, idx) => (
                      <span key={item.name} className="flex items-center gap-1 text-mauve dark:text-rose">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length] }}
                        />
                        {item.name}: {formatCurrency(item.value)}
                      </span>
                    ))}
                  </div>
                </Card>

                {/* Portfolio Snapshot Summary Card */}
                <Card className="p-5 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-3">
                      Advisory Parameters
                    </h4>
                    <div className="space-y-3 text-xs">
                      <div className="flex justify-between py-1.5 border-b border-plum/5">
                        <span className="text-mauve dark:text-rose/80">Risk Horizon</span>
                        <span className="font-semibold text-ink dark:text-cream">
                          {client?.risk_profile}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-plum/5">
                        <span className="text-mauve dark:text-rose/80">KYC Status</span>
                        <span className="font-semibold text-ink dark:text-cream">
                          {client?.kyc_status}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-plum/5">
                        <span className="text-mauve dark:text-rose/80">Logged Conversations</span>
                        <span className="font-semibold text-ink dark:text-cream tabular-nums">
                          {interactions.length} interactions
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-plum/5">
                        <span className="text-mauve dark:text-rose/80">Surfaced Opportunities</span>
                        <span className="font-semibold text-ink dark:text-cream tabular-nums">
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
              <Card className="bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-hidden shadow-soft">
                <div className="p-4 border-b border-plum/10 dark:border-rose/10 flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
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
              </Card>
            </div>
          )}

          {/* HOLDINGS TAB */}
          {activeTab === "holdings" && (
            <Card className="bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-hidden shadow-soft">
              <DataTable
                columns={holdingsColumns}
                data={holdings}
                loading={loading}
                emptyTitle="No Mutual Fund Holdings"
                emptyDescription="Ingest RTA statement to populate client holdings."
              />
            </Card>
          )}

          {/* TRANSACTIONS TAB */}
          {activeTab === "transactions" && (
            <Card className="bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-hidden shadow-soft">
              <DataTable
                columns={txColumns}
                data={transactions}
                loading={loading}
                emptyTitle="No Transaction Records"
                emptyDescription="No transactions found for this investor profile."
              />
            </Card>
          )}

          {/* CONVERSATIONS TAB */}
          {activeTab === "conversations" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink dark:text-cream">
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
                      className="p-4 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-xs"
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="rose" size="sm">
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
                        <span className="text-[11px] text-mauve dark:text-rose/70 tabular-nums">
                          {new Date(inter.logged_timestamp).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs text-ink dark:text-cream leading-relaxed whitespace-pre-wrap">
                        {inter.raw_content_text}
                      </p>
                      {inter.summary_json?.topics && (
                        <div className="flex flex-wrap gap-1 mt-2.5 pt-2 border-t border-plum/5 dark:border-rose/5">
                          {inter.summary_json.topics.map((t, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-2 py-0.5 rounded-full bg-cream/70 dark:bg-plum/30 text-ink dark:text-cream font-medium"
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
                  title="No active opportunities"
                  description="AgentCRM has not flagged any immediate rebalancing or tax harvest actions."
                />
              ) : (
                opportunities.map((opp) => (
                  <Card
                    key={opp.id}
                    className="p-4 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-bold text-ink dark:text-cream capitalize">
                        {opp.opportunity_type}
                      </span>
                      <Badge variant="cream" size="sm">{opp.status}</Badge>
                    </div>
                    <p className="text-xs text-mauve dark:text-rose/80 mb-3">
                      {opp.reason}
                    </p>
                    <div className="p-3 rounded-xl bg-cream-light/60 dark:bg-plum/20 text-xs text-ink dark:text-cream font-mono">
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
                  title="No WhatsApp history"
                  description="Test WhatsApp flows for this client in the WhatsApp Assistant Simulator."
                  actionLabel="Open Simulator"
                  onAction={() => router.push("/whatsapp")}
                />
              ) : (
                <div className="space-y-2 p-4 rounded-2xl bg-cream-light/30 dark:bg-plum/10 max-h-96 overflow-y-auto">
                  {waMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col max-w-[80%] rounded-2xl p-3 text-xs ${
                        msg.direction === "out"
                          ? "ml-auto bg-ink text-cream dark:bg-plum dark:text-cream rounded-br-xs"
                          : "mr-auto bg-white text-ink dark:bg-indigo-surface dark:text-cream border border-plum/10 rounded-bl-xs shadow-xs"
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
          <Card className="p-5 bg-gradient-to-br from-cream-light via-white to-rose/15 dark:from-indigo-surface dark:via-indigo-card dark:to-plum/30 border border-plum/15 dark:border-rose/20 shadow-soft">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-plum dark:text-rose" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                Autonomous AI Memory
              </h3>
            </div>

            <p className="text-xs text-ink dark:text-cream leading-relaxed mb-4">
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

            <div className="space-y-2 pt-3 border-t border-plum/10 dark:border-rose/10 text-xs">
              <div className="flex items-center justify-between text-mauve dark:text-rose/80">
                <span>Vector Dimension</span>
                <span className="font-mono font-bold">1536 (Ada-002)</span>
              </div>
              <div className="flex items-center justify-between text-mauve dark:text-rose/80">
                <span>Similarity Search</span>
                <span className="text-success font-semibold">Indexed</span>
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
            <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
              Communication Channel
            </label>
            <select
              value={convChannel}
              onChange={(e) => setConvChannel(e.target.value as any)}
              className="w-full px-4 py-2 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream focus:outline-none"
            >
              <option value="VoiceCall">Phone Call / Voice Note</option>
              <option value="WhatsApp">WhatsApp Message Exchange</option>
              <option value="Email">Email Communication</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
              Notes / Text Transcription
            </label>
            <textarea
              rows={4}
              value={convText}
              onChange={(e) => setConvText(e.target.value)}
              placeholder="e.g. Discussed deploying ₹2,00,000 bonus into flexi-cap funds. Client expressed interest in long-term capital compounding."
              className="w-full px-4 py-2.5 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
              Optional Voice File (.mp3, .ogg, .wav, .m4a)
            </label>
            <input
              type="file"
              accept=".mp3,.ogg,.wav,.m4a"
              onChange={(e) => setConvAudioFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-mauve dark:text-rose/80 file:mr-3 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-plum file:text-cream hover:file:bg-plum-hover cursor-pointer"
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
            <div className="p-8 text-center text-xs text-mauve dark:text-rose animate-pulse">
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
