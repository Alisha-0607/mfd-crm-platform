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
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  WhatsAppMessage,
  ClientProfile,
  ClientListResponse,
  MutualFundHolding,
} from "@/types";
import {
  MessageSquare,
  Send,
  Phone,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Info,
  Clock,
  ShieldAlert,
} from "lucide-react";

export default function WhatsAppPage() {
  const { error: toastError, success: toastSuccess } = useToast();
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<"conversations" | "handoffs">("conversations");
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [selectedClient, setSelectedClient] = useState<ClientProfile | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [handoffs, setHandoffs] = useState<WhatsAppMessage[]>([]);
  const [clientHoldings, setClientHoldings] = useState<MutualFundHolding[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Load clients and handoffs on mount
  useEffect(() => {
    api
      .get<ClientListResponse>("/v1/clients?limit=50")
      .then((res) => {
        const items = res.items || [];
        setClients(items);
        if (items.length > 0) {
          setSelectedClient(items[0]);
        }
      })
      .catch(() => {});

    api
      .get<WhatsAppMessage[]>("/v1/whatsapp/handoffs")
      .then((res) => setHandoffs(res || []))
      .catch(() => {});
  }, []);

  // When selectedClient changes, fetch messages & holdings
  useEffect(() => {
    if (!selectedClient) return;
    setLoadingMessages(true);

    Promise.all([
      api
        .get<WhatsAppMessage[]>(`/v1/whatsapp/conversations/${selectedClient.client_id}/messages`)
        .catch(() => []),
      api
        .get<MutualFundHolding[]>(`/v1/holdings?client_id=${selectedClient.client_id}`)
        .catch(() => []),
    ]).then(([msgs, holds]) => {
      setMessages(msgs || []);
      setClientHoldings(holds || []);
      setLoadingMessages(false);
    });
  }, [selectedClient]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim() || !selectedClient) return;

    const userText = inputMessage.trim();
    setInputMessage("");

    // Optimistically append client inbound message
    const tempUserMsg: WhatsAppMessage = {
      id: "temp-" + Date.now(),
      direction: "in",
      msg_type: "text",
      body_text: userText,
      created_at: new Date().toISOString(),
      status: "received",
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setSimulating(true);

    try {
      const res = await api.post<any>("/v1/agents/whatsapp/simulate", {
        client_id: selectedClient.client_id,
        message: userText,
      });

      // Reload messages thread
      const updated = await api.get<WhatsAppMessage[]>(
        `/v1/whatsapp/conversations/${selectedClient.client_id}/messages`
      );
      setMessages(updated || []);
      toastSuccess("Simulator processed message.");
    } catch (err: any) {
      toastError(err.message || "Failed to process simulation");
    } finally {
      setSimulating(false);
    }
  };

  const handleSimulatedConfirm = async (actionId: string, confirmed: boolean) => {
    try {
      await api.post(`/v1/agents/orchestrator/confirm/${actionId}`, {
        confirmed,
      });
      toastSuccess(confirmed ? "Purchase confirmed & placed!" : "Action cancelled.");
      if (selectedClient) {
        const updated = await api.get<WhatsAppMessage[]>(
          `/v1/whatsapp/conversations/${selectedClient.client_id}/messages`
        );
        setMessages(updated || []);
      }
    } catch (err: any) {
      toastError(err.message || "Failed to confirm simulated order");
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-3">
          {/* Top Simulator Mode Banner Note */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-cream-light/70 dark:bg-plum/20 border border-plum/10 dark:border-rose/15 text-xs text-mauve dark:text-rose">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-plum dark:text-rose shrink-0" />
              <span>
                <strong>Simulator mode:</strong> live WhatsApp delivery requires a verified Meta business account.
              </span>
            </div>
            <SimulatedBadge />
          </div>

          {/* 3-Column WhatsApp Layout */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[calc(100vh-210px)] min-h-[500px]">
            {/* Left Column: Conversations & Handoffs Tab (3 cols) */}
            <Card className="md:col-span-3 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col overflow-hidden">
              <div className="p-3 border-b border-plum/10 dark:border-rose/10 flex items-center justify-between">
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

              <div className="flex-1 overflow-y-auto divide-y divide-plum/5 dark:divide-rose/5 p-2 space-y-1">
                {activeTab === "conversations" && (
                  clients.map((c) => {
                    const isSelected = selectedClient?.client_id === c.client_id;
                    return (
                      <button
                        key={c.client_id}
                        onClick={() => setSelectedClient(c)}
                        className={`w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition-all ${
                          isSelected
                            ? "bg-cream dark:bg-plum text-ink dark:text-cream font-semibold shadow-xs"
                            : "hover:bg-cream-light dark:hover:bg-plum/20 text-ink dark:text-cream"
                        }`}
                      >
                        <Avatar name={c.full_name} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold truncate">
                            {c.full_name}
                          </div>
                          <div className="text-[10px] text-mauve dark:text-rose/70 truncate">
                            {c.mobile_number || "Investor"}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}

                {activeTab === "handoffs" && (
                  handoffs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-mauve dark:text-rose/70">
                      No pending advisor handoffs.
                    </div>
                  ) : (
                    handoffs.map((h) => (
                      <div
                        key={h.id}
                        className="p-3 rounded-2xl bg-warning-light/40 dark:bg-warning/10 border border-warning/20 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-warning-dark">Human Needed</span>
                          <span className="text-[10px] tabular-nums">
                            {new Date(h.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-ink dark:text-cream line-clamp-2">
                          "{h.body_text}"
                        </p>
                      </div>
                    ))
                  )
                )}
              </div>
            </Card>

            {/* Center Column: WhatsApp Chat Thread (6 cols) */}
            <Card className="md:col-span-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between overflow-hidden shadow-soft">
              {/* Chat Thread Header */}
              <div className="p-3.5 border-b border-plum/10 dark:border-rose/10 flex items-center justify-between bg-cream-light/40 dark:bg-indigo/30">
                <div className="flex items-center gap-3">
                  <Avatar name={selectedClient?.full_name || "Client"} size="sm" />
                  <div>
                    <h3 className="text-xs font-bold text-ink dark:text-cream">
                      {selectedClient?.full_name || "Select Client"}
                    </h3>
                    <span className="text-[10px] text-mauve dark:text-rose/70">
                      WhatsApp Verified • Autonomous Assistant Active
                    </span>
                  </div>
                </div>
                <SimulatedBadge size="sm" />
              </div>

              {/* Messages Thread Container */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-cream-page/30 dark:bg-ink/30">
                {loadingMessages ? (
                  <div className="p-6 text-center text-xs text-mauve dark:text-rose animate-pulse">
                    Loading conversation messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-mauve dark:text-rose/80">
                    No messages in this simulator thread yet. Send a mock client message below (e.g. "Buy ₹50,000 in HDFC Top 100").
                  </div>
                ) : (
                  messages.map((m) => {
                    const isClient = m.direction === "in";
                    const isOrder = m.intent === "purchase" || (m.body_text && m.body_text.toLowerCase().includes("buy"));

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col max-w-[80%] ${
                          isClient ? "mr-auto" : "ml-auto"
                        }`}
                      >
                        <div
                          className={`p-3 rounded-2xl text-xs relative ${
                            isClient
                              ? "bg-white dark:bg-indigo-card text-ink dark:text-cream border border-plum/10 shadow-xs rounded-bl-xs"
                              : "bg-ink text-cream dark:bg-plum rounded-br-xs shadow-xs"
                          }`}
                        >
                          {isOrder && (
                            <div className="mb-1.5 flex items-center gap-1.5">
                              <SimulatedBadge size="sm" />
                              <span className="text-[10px] font-bold uppercase tracking-wider text-mauve dark:text-rose">
                                Order Instruction
                              </span>
                            </div>
                          )}

                          <div className="whitespace-pre-wrap leading-relaxed">
                            {m.body_text}
                          </div>

                          {/* Interactive Confirmation Buttons for Order simulator */}
                          {isOrder && !isClient && (
                            <div className="mt-2.5 pt-2 border-t border-cream/20 flex items-center gap-2">
                              <button
                                onClick={() => handleSimulatedConfirm(m.id, true)}
                                className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-success text-white hover:bg-success/90 transition-colors flex items-center gap-1"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Confirm
                              </button>
                              <button
                                onClick={() => handleSimulatedConfirm(m.id, false)}
                                className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-danger text-white hover:bg-danger/90 transition-colors flex items-center gap-1"
                              >
                                <XCircle className="w-3 h-3" /> Cancel
                              </button>
                            </div>
                          )}

                          <div className="text-[9px] opacity-60 text-right mt-1 tabular-nums">
                            {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {simulating && (
                  <div className="mr-auto text-xs p-2.5 rounded-2xl bg-cream-light/60 dark:bg-plum/30 text-mauve dark:text-rose animate-pulse">
                    AgentWhatsApp generating reply...
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              {/* Message Composer */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 border-t border-plum/10 dark:border-rose/10 flex items-center gap-2 bg-white dark:bg-indigo-surface"
              >
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder="Simulate client WhatsApp message... (e.g. 'Invest ₹25,000 in Parag Parikh Flexi Cap')"
                  className="flex-1 px-4 py-2 rounded-full text-xs bg-cream-light/60 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none"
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
            <Card className="md:col-span-3 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 p-4 flex flex-col justify-between overflow-y-auto">
              {selectedClient ? (
                <div className="space-y-4">
                  <div className="text-center pb-3 border-b border-plum/10 dark:border-rose/10">
                    <Avatar name={selectedClient.full_name} size="lg" className="mx-auto mb-2" />
                    <h3 className="text-sm font-bold text-ink dark:text-cream">
                      {selectedClient.full_name}
                    </h3>
                    <p className="text-[11px] text-mauve dark:text-rose/70">
                      {selectedClient.mobile_number || "No mobile"}
                    </p>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-plum/5">
                      <span className="text-mauve dark:text-rose/80">KYC Status</span>
                      <span className="font-semibold text-ink dark:text-cream">
                        {selectedClient.kyc_status}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-plum/5">
                      <span className="text-mauve dark:text-rose/80">Risk Level</span>
                      <span className="font-semibold text-ink dark:text-cream">
                        {selectedClient.risk_profile}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-mauve dark:text-rose mb-2">
                      Holdings ({clientHoldings.length})
                    </h4>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {clientHoldings.length === 0 ? (
                        <p className="text-[11px] text-mauve/70">No holdings found.</p>
                      ) : (
                        clientHoldings.map((h) => (
                          <div
                            key={h.holding_id}
                            className="p-2 rounded-xl bg-cream-light/40 dark:bg-plum/20 text-[11px] space-y-0.5"
                          >
                            <div className="font-semibold text-ink dark:text-cream truncate">
                              {h.scheme_name}
                            </div>
                            <div className="text-[10px] text-mauve dark:text-rose/70">
                              {Number(h.total_units).toFixed(2)} units • ₹{Number(h.current_nav).toFixed(2)} NAV
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center p-6 text-xs text-mauve">
                  Select a client to view details.
                </div>
              )}

              <div className="pt-3 border-t border-plum/10 text-[10px] text-mauve/70 text-center">
                High-value thresholds protected by AgentOrchestrator authorization.
              </div>
            </Card>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
