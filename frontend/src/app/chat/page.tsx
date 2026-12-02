"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Avatar } from "@/components/ui/Avatar";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { api } from "@/lib/api";
import {
  ClientProfile,
  ClientListResponse,
  ChatHandoffItem,
  MutualFundHolding,
} from "@/types";

interface PortfolioSummaryResponse {
  client_id: string;
  total_portfolio_value: number;
  holdings_count: number;
  holdings: MutualFundHolding[];
}

export default function StaffChatPage() {
  const [activeTab, setActiveTab] = useState<"conversations" | "handoffs">(
    "conversations"
  );
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [selectedClient, setSelectedClient] = useState<ClientProfile | null>(null);
  const [handoffs, setHandoffs] = useState<ChatHandoffItem[]>([]);
  const [clientHoldings, setClientHoldings] = useState<MutualFundHolding[]>([]);
  const [portfolioTotal, setPortfolioTotal] = useState<number>(0);

  useEffect(() => {
    Promise.all([
      api
        .get<ClientListResponse>("/v1/clients?limit=50")
        .catch(() => ({ items: [] as ClientProfile[] })),
      api
        .get<ChatHandoffItem[]>("/v1/chat/handoffs")
        .catch(() => [] as ChatHandoffItem[]),
    ]).then(([clientsRes, handoffsRes]) => {
      const items = (clientsRes as ClientListResponse)?.items || [];
      setClients(items);
      if (items.length > 0) {
        setSelectedClient(items[0]);
      }
      setHandoffs((handoffsRes as ChatHandoffItem[]) || []);
    });
  }, []);

  const loadHoldings = useCallback(async (clientId: string) => {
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
      // Fallback to direct holdings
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
  }, []);

  useEffect(() => {
    if (!selectedClient) return;
    loadHoldings(selectedClient.client_id);
  }, [selectedClient, loadHoldings]);

  const handleSelectHandoff = (handoff: ChatHandoffItem) => {
    if (!handoff.client_id) return;
    const match = clients.find((c) => c.client_id === handoff.client_id);
    if (match) {
      setSelectedClient(match);
      setActiveTab("conversations");
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="sage" className="space-y-4 max-w-6xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            badge="[ CLIENT · MESSAGING ]"
            title={
              <>
                ASSISTANT <span className="font-script text-poppy lowercase">chat</span>
              </>
            }
            subtitle="In-app Qwen-backed AI assistant for client portfolio queries, statement parsing, confirmation cards, and advisor handoffs."
            className="py-2 sm:py-3"
          />

          {/* 3-Column Chat Layout: Client List (left), Conversation (middle), Client Summary (right) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[calc(100vh-230px)] min-h-[540px]">
            {/* Left Column: Chats & Handoffs Tabs (3 cols) */}
            <GlassCard className="md:col-span-3 flex flex-col overflow-hidden p-0">
              <div className="p-3 border-b border-line flex items-center justify-between">
                <SegmentedTabs
                  size="sm"
                  tabs={[
                    { id: "conversations", label: "Chats" },
                    { id: "handoffs", label: "Handoffs", count: handoffs.length },
                  ]}
                  activeTab={activeTab}
                  onChange={(t) => setActiveTab(t as "conversations" | "handoffs")}
                />
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {activeTab === "conversations" &&
                  (clients.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted font-normal">
                      No clients found.
                    </div>
                  ) : (
                    clients.map((c) => {
                      const isSelected = selectedClient?.client_id === c.client_id;
                      return (
                        <button
                          key={c.client_id}
                          type="button"
                          onClick={() => setSelectedClient(c)}
                          className={`w-full flex items-center gap-3 p-2.5 rounded-[16px] text-left transition-all ${
                            isSelected
                              ? "bg-poppy text-white font-medium shadow-xs"
                              : "hover:bg-sand/40 text-ink font-normal"
                          }`}
                        >
                          <Avatar name={c.full_name} size="sm" />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {c.full_name}
                            </div>
                            <div
                              className={`text-[11px] truncate ${
                                isSelected ? "text-white/80" : "text-muted"
                              }`}
                            >
                              {c.mobile_number || c.email || "Investor"}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  ))}

                {activeTab === "handoffs" &&
                  (handoffs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-muted font-normal">
                      No pending advisor handoffs.
                    </div>
                  ) : (
                    handoffs.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => handleSelectHandoff(h)}
                        className="w-full text-left p-3 rounded-[16px] bg-yellow text-ink border border-line text-xs space-y-1 hover:opacity-90 transition-opacity"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-ink">
                            {h.client_name || "Human Needed"}
                          </span>
                          <span className="text-[10px] tabular-nums font-normal opacity-80">
                            {new Date(h.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="font-normal line-clamp-2">"{h.text}"</p>
                      </button>
                    ))
                  ))}
              </div>
            </GlassCard>

            {/* Middle Column: ChatPanel Conversation (6 cols) */}
            <div className="md:col-span-6 h-full min-h-0">
              <ChatPanel
                mode="staff"
                clientId={selectedClient?.client_id}
                clientName={selectedClient?.full_name}
                title={selectedClient ? selectedClient.full_name : "AgentAssistant"}
                subtitle="In-app AI assistant • Portfolio lookups, CRM notes & order confirmations"
                onMessageSent={() =>
                  selectedClient && loadHoldings(selectedClient.client_id)
                }
                className="h-full min-h-0 w-full"
              />
            </div>

            {/* Right Column: Client Summary & Holdings (3 cols) */}
            <GlassCard className="md:col-span-3 p-4 flex flex-col justify-between overflow-y-auto">
              {selectedClient ? (
                <div className="space-y-4">
                  <div className="text-center pb-3 border-b border-line">
                    <Avatar
                      name={selectedClient.full_name}
                      size="lg"
                      className="mx-auto mb-2"
                    />
                    <h3 className="text-sm font-body font-semibold text-ink">
                      {selectedClient.full_name}
                    </h3>
                    <p className="text-xs text-muted font-normal">
                      {selectedClient.mobile_number ||
                        selectedClient.email ||
                        "No contact info"}
                    </p>
                  </div>

                  <div className="space-y-2 text-xs font-normal">
                    <div className="flex justify-between py-1 border-b border-line">
                      <span className="text-muted">KYC Status</span>
                      <span className="font-semibold text-ink">
                        {selectedClient.kyc_status}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-line">
                      <span className="text-muted">Risk Level</span>
                      <span className="font-semibold text-ink">
                        {selectedClient.risk_profile}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-line">
                      <span className="text-muted">Total Value</span>
                      <span className="font-semibold text-success tabular-nums">
                        ₹
                        {portfolioTotal.toLocaleString("en-IN", {
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                        Holdings ({clientHoldings.length})
                      </h4>
                    </div>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {clientHoldings.length === 0 ? (
                        <p className="text-[11px] text-muted font-normal">
                          No holdings found.
                        </p>
                      ) : (
                        clientHoldings.map((h) => (
                          <div
                            key={h.holding_id}
                            className="p-2.5 rounded-[14px] bg-sand/40 border border-line text-[11px] space-y-0.5"
                          >
                            <div className="font-medium text-ink truncate">
                              {h.scheme_name}
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-muted font-normal">
                              <span>
                                {Number(h.total_units).toFixed(2)} units • ₹
                                {Number(h.current_nav).toFixed(2)} NAV
                              </span>
                              <span className="font-semibold text-ink tabular-nums">
                                ₹
                                {(
                                  Number(h.total_units) * Number(h.current_nav)
                                ).toLocaleString("en-IN", {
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
                <div className="text-center p-6 text-xs text-muted font-normal">
                  Select a client to view summary.
                </div>
              )}

              <div className="pt-3 border-t border-line text-[10px] text-muted text-center font-normal">
                High-value thresholds protected by AgentOrchestrator authorization.
              </div>
            </GlassCard>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
