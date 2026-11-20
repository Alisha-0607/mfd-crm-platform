"use client";

import React, { useState, useEffect, useRef } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { SimulatedBadge } from "@/components/ui/SimulatedBadge";
import { Tabs } from "@/components/ui/Tabs";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  WhatsAppMessage,
  WhatsAppSimulateResponse,
  ClientProfile,
  ClientListResponse,
  MutualFundHolding,
} from "@/types";
import {
  Send,
  CheckCircle2,
  XCircle,
  Info,
  AlertCircle,
} from "lucide-react";

interface PortfolioSummaryResponse {
  client_id: string;
  total_portfolio_value: number;
  holdings_count: number;
  holdings: MutualFundHolding[];
}

export default function WhatsAppPage() {
  const { error: toastError, success: toastSuccess } = useToast();
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<"conversations" | "handoffs">("conversations");
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [selectedClient, setSelectedClient] = useState<ClientProfile | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [handoffs, setHandoffs] = useState<WhatsAppMessage[]>([]);
  const [clientHoldings, setClientHoldings] = useState<MutualFundHolding[]>([]);
  const [portfolioTotal, setPortfolioTotal] = useState<number>(0);
  const [inputMessage, setInputMessage] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Load clients and handoffs on mount (parallelised)
  useEffect(() => {
    Promise.all([
      api.get<ClientListResponse>("/v1/clients?limit=50").catch(() => ({ items: [] as typeof clients })),
      api.get<WhatsAppMessage[]>("/v1/whatsapp/handoffs").catch(() => [] as WhatsAppMessage[]),
    ]).then(([clientsRes, handoffsRes]) => {
      const items = (clientsRes as ClientListResponse)?.items || [];
      setClients(items);
      if (items.length > 0) {
        setSelectedClient(items[0]);
      }
      setHandoffs((handoffsRes as WhatsAppMessage[]) || []);
    });
  }, []);

  const loadHoldings = async (clientId: string) => {
    try {
      const summary = await api.get<PortfolioSummaryResponse>(
        `/v1/clients/${clientId}/portfolio-summary`
      );
      if (summary && Array.isArray(summary.holdings)) {
        setClientHoldings(summary.holdings);
        setPortfolioTotal(Number(summary.total_portfolio_value) || 0);
        return;
      }
    } catch {
      // Fallback
    }

    try {
      const holds = await api.get<MutualFundHolding[]>(
        `/v1/clients/${clientId}/holdings`
      );
      const list = holds || [];
      setClientHoldings(list);
      const total = list.reduce(
        (acc, h) => acc + (Number(h.total_units) * Number(h.current_nav) || 0),
        0
      );
      setPortfolioTotal(total);
    } catch {
      setClientHoldings([]);
      setPortfolioTotal(0);
    }
  };

  useEffect(() => {
    if (!selectedClient) return;

    setLoadingMessages(true);
    setInlineError(null);

    Promise.all([
      api.get<WhatsAppMessage[]>(
        `/v1/whatsapp/conversations/${selectedClient.client_id}/messages`
      ),
      loadHoldings(selectedClient.client_id),
    ])
      .then(([msgs]) => {
        setMessages(msgs || []);
      })
      .catch((err) => {
        toastError(err.message || "Failed to load client WhatsApp messages");
      })
      .finally(() => {
        setLoadingMessages(false);
      });
  }, [selectedClient, toastError]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, simulating]);

  const sendMessage = async (
    text: string,
    messageType: "text" | "interactive" = "text",
    buttonId?: string
  ) => {
    if (!selectedClient) return;

    const optMsgId = Math.random().toString(36).substring(2, 9);
    const optimisticMsg: WhatsAppMessage = {
      id: optMsgId,
      client_id: selectedClient.client_id,
      direction: "in",
      msg_type: messageType,
      status: "sent",
      body_text: text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setSimulating(true);
    setInlineError(null);

    try {
      const res = await api.post<WhatsAppSimulateResponse>("/v1/whatsapp/simulate", {
        client_id: selectedClient.client_id,
        message: text,
        message_type: messageType,
        button_id: buttonId,
      });

      const simulatedReplies: WhatsAppMessage[] = Array.isArray(res.replies) && res.replies.length > 0
        ? res.replies.map((m, idx) => ({
            id: `sim-reply-${Date.now()}-${idx}`,
            client_id: selectedClient.client_id,
            direction: "out" as const,
            msg_type: m.type || (m.image_base64 ? "image" : "text"),
            status: "delivered",
            body_text: m.body_text || m.caption || m.text || "",
            image_base64: m.image_base64,
            caption: m.caption,
            buttons: m.buttons,
            intent: res.intent,
            created_at: new Date().toISOString(),
          }))
        : res.response_text
        ? [{
            id: `sim-reply-${Date.now()}`,
            client_id: selectedClient.client_id,
            direction: "out" as const,
            msg_type: "text",
            status: "delivered",
            body_text: res.response_text,
            intent: res.intent,
            created_at: new Date().toISOString(),
          }]
        : [];

      const latest = await api
        .get<WhatsAppMessage[]>(
          `/v1/whatsapp/conversations/${selectedClient.client_id}/messages`
        )
        .catch(() => null);

      if (latest && latest.length > 0) {
        const merged = [...latest];
        if (Array.isArray(res.replies)) {
          for (const sim of res.replies) {
            const match = merged.find(
              (m) =>
                m.direction === "out" &&
                (m.body_text === sim.body_text || m.body_text === sim.caption || m.body_text === sim.text)
            );
            if (match) {
              if (sim.image_base64) match.image_base64 = sim.image_base64;
              if (sim.caption) match.caption = sim.caption;
              if (sim.buttons) match.buttons = sim.buttons;
            }
          }
        }

        const replyText = res.response_text || simulatedReplies[0]?.body_text;
        const existsInDb = replyText && merged.some((m) => m.body_text === replyText);
        if (!existsInDb && simulatedReplies.length > 0) {
          setMessages([...merged, ...simulatedReplies]);
        } else {
          setMessages(merged);
        }
      } else {
        setMessages((prev) => [...prev, ...simulatedReplies]);
      }

      toastSuccess("Simulator processed message.");
      loadHoldings(selectedClient.client_id);
    } catch (err: any) {
      const httpStatus = err.status ? `HTTP ${err.status}` : "HTTP 500";
      const errMsg = err.message || "Failed to process simulation";
      const fullError = `${httpStatus}: ${errMsg}`;
      toastError(fullError);
      setInlineError(fullError);
    } finally {
      setSimulating(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim() || !selectedClient) return;
    const text = inputMessage.trim();
    setInputMessage("");
    await sendMessage(text, "text");
  };

  const handleButtonClick = async (btnText: string, btnId: string) => {
    await sendMessage(btnText, "interactive", btnId);
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-4">
          <PageHeader
            title="WhatsApp Assistant & Simulator"
            subtitle="Simulate client WhatsApp interactions, test autonomous transaction intents, and review human advisor handoffs."
          />

          {/* Top Simulator Mode Banner Note */}
          <div className="flex items-center justify-between p-3.5 rounded-[16px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card text-xs text-muted font-medium">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-purple shrink-0" />
              <span>
                <strong>Simulator mode:</strong> live WhatsApp delivery requires a verified Meta business account.
              </span>
            </div>
            <SimulatedBadge />
          </div>

          {/* 3-Column WhatsApp Layout */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[calc(100vh-250px)] min-h-[520px]">
            {/* Left Column: Conversations & Handoffs Tab (3 cols) */}
            <Card className="md:col-span-3 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col overflow-hidden">
              <div className="p-3 border-b-[1.5px] border-border dark:border-border-card flex items-center justify-between">
                <Tabs
                  tabs={[
                    { id: "conversations", label: "Chats" },
                    { id: "handoffs", label: "Handoffs", count: handoffs.length },
                  ]}
                  activeTab={activeTab}
                  onChange={(t) => setActiveTab(t as any)}
                  size="sm"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {activeTab === "conversations" && (
                  clients.map((c) => {
                    const isSelected = selectedClient?.client_id === c.client_id;
                    return (
                      <button
                        key={c.client_id}
                        onClick={() => setSelectedClient(c)}
                        className={`w-full flex items-center gap-3 p-2.5 rounded-[14px] text-left transition-all ${
                          isSelected
                            ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] font-bold shadow-xs"
                            : "hover:bg-black/5 dark:hover:bg-white/5 text-ink"
                        }`}
                      >
                        <Avatar name={c.full_name} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold truncate">
                            {c.full_name}
                          </div>
                          <div className={`text-[10px] truncate ${isSelected ? "text-white/70 dark:text-black/70" : "text-muted"}`}>
                            {c.mobile_number || "Investor"}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}

                {activeTab === "handoffs" && (
                  handoffs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted font-medium">
                      No pending advisor handoffs.
                    </div>
                  ) : (
                    handoffs.map((h) => (
                      <div
                        key={h.id}
                        className="p-3 rounded-[14px] bg-[var(--chip-warning-bg)] border-[1.5px] border-border text-xs space-y-1 text-ink"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-warning">Human Needed</span>
                          <span className="text-[10px] tabular-nums font-medium text-muted">
                            {new Date(h.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="font-medium line-clamp-2">
                          "{h.body_text}"
                        </p>
                      </div>
                    ))
                  )
                )}
              </div>
            </Card>

            {/* Center Column: WhatsApp Chat Thread (6 cols) */}
            <Card className="md:col-span-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col justify-between overflow-hidden shadow-xs">
              {/* Chat Thread Header */}
              <div className="p-3.5 border-b-[1.5px] border-border dark:border-border-card flex items-center justify-between bg-black/[0.02] dark:bg-white/[0.02]">
                <div className="flex items-center gap-3">
                  <Avatar name={selectedClient?.full_name || "Client"} size="sm" />
                  <div>
                    <h3 className="text-xs font-bold text-ink">
                      {selectedClient?.full_name || "Select Client"}
                    </h3>
                    <span className="text-[10px] text-muted font-medium">
                      WhatsApp Verified • Autonomous Assistant Active
                    </span>
                  </div>
                </div>
                <SimulatedBadge size="sm" />
              </div>

              {/* Messages Thread Container */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-black/[0.01] dark:bg-white/[0.01]">
                {loadingMessages ? (
                  <div className="p-6 text-center text-xs text-muted animate-pulse font-medium">
                    Loading conversation messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-muted font-medium">
                    No messages in this simulator thread yet. Send a mock client message below (e.g. "Buy ₹50,000 in HDFC Top 100").
                  </div>
                ) : (
                  messages.map((m) => {
                    const isClient = m.direction === "in";
                    const isOrder =
                      m.intent === "purchase" ||
                      (m.body_text &&
                        (m.body_text.toLowerCase().includes("buy") ||
                          m.body_text.toLowerCase().includes("purchase") ||
                          m.body_text.toLowerCase().includes("order")));

                    const hasCustomButtons = m.buttons && m.buttons.length > 0;
                    const showOrderButtons = !isClient && (hasCustomButtons || isOrder);

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col max-w-[85%] ${
                          isClient ? "ml-auto" : "mr-auto"
                        }`}
                      >
                        {/* Chat bubbles: user = black with white text, assistant = white outlined */}
                        <div
                          className={`p-3.5 text-xs relative ${
                            isClient
                              ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] rounded-[18px] rounded-br-xs font-medium"
                              : "bg-surface text-ink border-[1.5px] border-border dark:border-border-card rounded-[18px] rounded-bl-xs shadow-xs font-medium"
                          }`}
                        >
                          {/* Confirmation card with lime header strip */}
                          {isOrder && (
                            <div className="mb-2 rounded-[14px] border-[1.5px] border-border overflow-hidden bg-surface text-ink">
                              <div className="h-1.5 w-full bg-lime" />
                              <div className="p-2.5 flex items-center gap-1.5 bg-[var(--chip-yellow-bg)]">
                                <SimulatedBadge size="sm" />
                                <span className="text-[10px] font-bold uppercase tracking-wider text-ink">
                                  Order Instruction Confirmation
                                </span>
                              </div>
                            </div>
                          )}

                          {m.body_text && (
                            <div className="whitespace-pre-wrap leading-relaxed">
                              {m.body_text}
                            </div>
                          )}

                          {/* Chart image if present */}
                          {m.image_base64 && (
                            <div className="my-2">
                              <img
                                src={`data:image/png;base64,${m.image_base64}`}
                                alt={m.caption || "Chart"}
                                className="rounded-[14px] max-w-full border-[1.5px] border-border shadow-xs"
                              />
                              {m.caption && (
                                <p className="text-[11px] opacity-80 italic mt-1 font-medium">
                                  {m.caption}
                                </p>
                              )}
                            </div>
                          )}

                          {/* Interactive Confirm / Cancel buttons */}
                          {showOrderButtons && (
                            <div className="mt-2.5 pt-2 border-t-[1.5px] border-border/15 flex flex-wrap items-center gap-2">
                              {hasCustomButtons ? (
                                m.buttons!.map((btn) => (
                                  <button
                                    key={btn.id}
                                    type="button"
                                    onClick={() => handleButtonClick(btn.title || btn.id, btn.id)}
                                    className={`px-3 py-1 rounded-full text-[10px] font-bold border-[1.5px] border-border transition-colors flex items-center gap-1 ${
                                      btn.id.toLowerCase().includes("cancel")
                                        ? "bg-danger text-white hover:bg-danger/90"
                                        : "bg-lime text-[#111111] hover:bg-lime/90"
                                    }`}
                                  >
                                    {btn.id.toLowerCase().includes("cancel") ? (
                                      <XCircle className="w-3 h-3" />
                                    ) : (
                                      <CheckCircle2 className="w-3 h-3" />
                                    )}
                                    {btn.title || btn.id}
                                  </button>
                                ))
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleButtonClick("Confirm", "confirm")}
                                    className="px-3 py-1 rounded-full text-[10px] font-bold bg-lime text-[#111111] border-[1.5px] border-border hover:bg-lime/90 transition-colors flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" /> Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleButtonClick("Cancel", "cancel")}
                                    className="px-3 py-1 rounded-full text-[10px] font-bold bg-danger text-white border-[1.5px] border-border hover:bg-danger/90 transition-colors flex items-center gap-1"
                                  >
                                    <XCircle className="w-3 h-3" /> Cancel
                                  </button>
                                </>
                              )}
                            </div>
                          )}

                          <div className={`text-[9px] text-right mt-1 tabular-nums font-mono ${isClient ? "opacity-70 text-white" : "text-muted"}`}>
                            {new Date(m.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {/* Typing indicator */}
                {simulating && (
                  <div
                    data-testid="typing-indicator"
                    className="flex items-center gap-2 p-3 rounded-[18px] bg-surface border-[1.5px] border-border shadow-xs mr-auto max-w-[80%] text-xs text-muted font-medium animate-pulse"
                  >
                    <div className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-purple animate-bounce [animation-delay:0.2s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-purple animate-bounce [animation-delay:0.4s]" />
                    </div>
                    <span>AgentWhatsApp is typing...</span>
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              {/* Inline Error Display */}
              {inlineError && (
                <div
                  role="alert"
                  className="mx-3 mb-2 p-2.5 rounded-[12px] bg-[var(--chip-danger-bg)] border-[1.5px] border-border text-xs text-danger flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span className="font-bold">{inlineError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInlineError(null)}
                    className="text-[10px] font-bold underline hover:opacity-80"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Message Composer */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 border-t-[1.5px] border-border dark:border-border-card flex items-center gap-2 bg-surface"
              >
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder="Simulate client WhatsApp message... (e.g. 'Invest ₹25,000 in Parag Parikh Flexi Cap')"
                  className="flex-1 px-4 py-2 rounded-full text-xs bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none font-medium"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={simulating}
                  disabled={!inputMessage.trim()}
                  icon={<Send className="w-3.5 h-3.5" />}
                >
                  Send
                </Button>
              </form>
            </Card>

            {/* Right Column: Client Details & Portfolio Holdings (3 cols) */}
            <Card className="md:col-span-3 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card p-4 flex flex-col justify-between overflow-y-auto">
              {selectedClient ? (
                <div className="space-y-4">
                  <div className="text-center pb-3 border-b-[1.5px] border-border/10">
                    <Avatar name={selectedClient.full_name} size="lg" className="mx-auto mb-2" />
                    <h3 className="text-sm font-heading font-bold text-ink">
                      {selectedClient.full_name}
                    </h3>
                    <p className="text-[11px] text-muted font-medium">
                      {selectedClient.mobile_number || "No mobile"}
                    </p>
                  </div>

                  <div className="space-y-2 text-xs font-medium">
                    <div className="flex justify-between py-1 border-b-[1.5px] border-border/10">
                      <span className="text-muted">KYC Status</span>
                      <span className="font-bold text-ink">
                        {selectedClient.kyc_status}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b-[1.5px] border-border/10">
                      <span className="text-muted">Risk Level</span>
                      <span className="font-bold text-ink">
                        {selectedClient.risk_profile}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b-[1.5px] border-border/10">
                      <span className="text-muted">Total Value</span>
                      <span className="font-bold text-success tabular-nums">
                        ₹{portfolioTotal.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted">
                        Holdings ({clientHoldings.length})
                      </h4>
                      <SimulatedBadge size="sm" />
                    </div>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {clientHoldings.length === 0 ? (
                        <p className="text-[11px] text-muted font-medium">No holdings found.</p>
                      ) : (
                        clientHoldings.map((h) => (
                          <div
                            key={h.holding_id}
                            className="p-2 rounded-[12px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-[11px] space-y-0.5"
                          >
                            <div className="font-bold text-ink truncate">
                              {h.scheme_name}
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-muted font-medium">
                              <span>
                                {Number(h.total_units).toFixed(2)} units • ₹{Number(h.current_nav).toFixed(2)} NAV
                              </span>
                              <span className="font-bold text-ink">
                                ₹{(Number(h.total_units) * Number(h.current_nav)).toLocaleString("en-IN", {
                                  maximumFractionDigits: 0,
                                })}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center p-6 text-xs text-muted font-medium">
                  Select a client to view details.
                </div>
              )}

              <div className="pt-3 border-t-[1.5px] border-border/10 text-[10px] text-muted text-center font-medium">
                High-value thresholds protected by AgentOrchestrator authorization.
              </div>
            </Card>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
