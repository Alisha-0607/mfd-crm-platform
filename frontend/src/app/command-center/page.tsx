"use client";

import React, { useState, useRef, useEffect } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { PendingAction } from "@/types";
import {
  Send,
  Sparkles,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Paperclip,
  Users,
} from "lucide-react";

interface StepTrace {
  step: number | string;
  tool?: string;
  input_summary?: string;
  outcome?: string;
  duration_ms?: number;
  agent?: string;
  output?: string;
  timestamp?: string;
}

interface ToolResultData {
  tool: string;
  status: string;
  result: any;
}

interface Message {
  id: string;
  sender: "user" | "orchestrator";
  text: string;
  timestamp: string;
  traces?: StepTrace[];
  toolResults?: ToolResultData[];
  pendingAction?: PendingAction | null;
}

const QUICK_PROMPTS = [
  "List my clients",
  "Show pending review items",
  "Find clients worried about taxes",
  "Scan for opportunities",
  "Show the portfolio of Aarav Demo Sharma",
];

/** Component to render structured tool results (clients, review items, opportunities, matches, holdings) */
function ToolResultsRenderer({ results }: { results: ToolResultData[] }) {
  if (!results || results.length === 0) return null;

  return (
    <div className="mt-3 space-y-3" data-testid="tool-results-container">
      {results.map((tr, idx) => {
        const res = tr.result || {};

        // 1. Clients List/Table
        if (Array.isArray(res.clients) && res.clients.length > 0) {
          return (
            <div key={idx} className="rounded-[14px] border-[1.5px] border-border dark:border-border-card overflow-hidden bg-surface" data-testid="clients-table">
              <div className="px-3 py-2 bg-black/5 dark:bg-white/5 font-bold text-[11px] flex items-center gap-1.5 text-ink">
                <Users className="w-3.5 h-3.5 text-purple" />
                <span>Clients ({res.clients.length})</span>
              </div>
              <div className="overflow-x-auto max-h-48">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b-[1.5px] border-border/10 text-muted">
                    <tr>
                      <th className="px-3 py-1.5 font-bold uppercase">Name</th>
                      <th className="px-3 py-1.5 font-bold uppercase">Email / Mobile</th>
                      <th className="px-3 py-1.5 font-bold uppercase">Risk Profile</th>
                      <th className="px-3 py-1.5 font-bold uppercase">KYC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/10">
                    {res.clients.map((c: any, i: number) => (
                      <tr key={i} className="hover:bg-black/5">
                        <td className="px-3 py-1.5 font-bold">{c.full_name}</td>
                        <td className="px-3 py-1.5 text-muted">{c.email || c.mobile_number || "—"}</td>
                        <td className="px-3 py-1.5">{c.risk_profile || "Unassigned"}</td>
                        <td className="px-3 py-1.5">
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border-[1.5px] border-border ${c.kyc_status === "Verified" ? "bg-[var(--chip-success-bg)] text-success" : "bg-[var(--chip-warning-bg)] text-warning"}`}>
                            {c.kyc_status || "Pending"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        // 2. Review Items List
        if (Array.isArray(res.items) && res.items.length > 0) {
          return (
            <div key={idx} className="rounded-[14px] border-[1.5px] border-border dark:border-border-card overflow-hidden bg-surface" data-testid="review-items-table">
              <div className="px-3 py-2 bg-black/5 dark:bg-white/5 font-bold text-[11px] flex items-center gap-1.5 text-ink">
                <span>Pending Review Queue ({res.items.length})</span>
              </div>
              <div className="p-2 space-y-1.5 max-h-48 overflow-y-auto">
                {res.items.map((item: any, i: number) => (
                  <div key={i} className="p-2 rounded-[10px] border-[1.5px] border-border/20 text-[11px] flex items-center justify-between">
                    <div>
                      <span className="font-bold">{item.entity_type}</span>
                      <p className="text-[10px] text-muted">{item.ambiguity_reason || "Low confidence"}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-lime text-[#111111] border-[1.5px] border-border font-bold text-[10px]">
                      {item.confidence}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}

export default function CommandCenterPage() {
  const { error: toastError, success: toastSuccess } = useToast();
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [openTraces, setOpenTraces] = useState<Record<string, boolean>>({});

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "orchestrator",
      text: "Hello! I am AgentOrchestrator. I can coordinate client searches, execute pipeline actions, manage review approvals, and monitor portfolio health. Ask me anything or trigger a quick prompt below.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const toggleTrace = (msgId: string) => {
    setOpenTraces((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleSendMessage = async (overridePrompt?: string) => {
    const textToSend = overridePrompt || input;
    if (!textToSend.trim() && !file) return;

    const userMsgId = Math.random().toString(36).substring(2, 9);
    const userMsg: Message = {
      id: userMsgId,
      sender: "user",
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("query", textToSend);
      if (file) formData.append("file", file);

      const res = await api.post<any>("/v1/agents/orchestrator/command", formData);

      const orchMsg: Message = {
        id: Math.random().toString(36).substring(2, 9),
        sender: "orchestrator",
        text: res.message || res.answer || "Command processed.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        traces: res.step_traces || res.traces,
        toolResults: res.tool_results,
        pendingAction: res.pending_action,
      };

      setMessages((prev) => [...prev, orchMsg]);
      setFile(null);
    } catch (err: any) {
      toastError(err.message || "Failed to execute orchestrator command");
      const errorMsg: Message = {
        id: Math.random().toString(36).substring(2, 9),
        sender: "orchestrator",
        text: `Error executing command: ${err.message || "Unknown error"}`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAction = async (actionId: string, confirmed: boolean) => {
    try {
      await api.post(`/v1/agents/orchestrator/actions/${actionId}/confirm`, {
        confirmed,
      });
      toastSuccess(confirmed ? "Action confirmed & executed!" : "Action cancelled.");
      setMessages((prev) =>
        prev.map((m) =>
          m.pendingAction?.id === actionId
            ? {
                ...m,
                pendingAction: {
                  ...m.pendingAction,
                  status: confirmed ? "confirmed" : "cancelled",
                },
              }
            : m
        )
      );
    } catch (err: any) {
      toastError(err.message || "Failed to resolve pending action");
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-4 max-w-5xl mx-auto flex flex-col h-[calc(100vh-170px)] min-h-[550px]">
          <PageHeader
            title="Command Center (Orchestrator)"
            subtitle="Autonomous multi-agent execution pipeline. Route intents, supervise sub-agents, and review confirmation barriers."
            className="mb-0"
          />

          {/* Quick Prompt Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
            <span className="text-[11px] font-bold text-muted shrink-0 uppercase tracking-wider">
              Quick prompts:
            </span>
            {QUICK_PROMPTS.map((q, idx) => (
              <button
                key={idx}
                disabled={loading}
                onClick={() => handleSendMessage(q)}
                className="text-xs whitespace-nowrap px-3.5 py-1.5 rounded-full bg-surface border-[1.5px] border-border dark:border-border-card text-ink hover:border-purple transition-all shadow-xs font-medium"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Chat Messages Log */}
          <Card className="flex-1 p-4 sm:p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card overflow-y-auto space-y-4 shadow-xs">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col max-w-[85%] ${
                  msg.sender === "user" ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                {/* Chat bubbles: user = black with white text, assistant = white outlined */}
                <div
                  className={`p-4 text-xs leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] rounded-[18px] rounded-br-xs font-medium"
                      : "bg-surface text-ink border-[1.5px] border-border dark:border-border-card rounded-[18px] rounded-bl-xs shadow-xs font-medium"
                  }`}
                >
                  <div className="whitespace-pre-wrap font-sans" data-testid="message-text">
                    {msg.text}
                  </div>

                  {/* Render Tool Results (Tables/Lists) */}
                  {msg.toolResults && msg.toolResults.length > 0 && (
                    <ToolResultsRenderer results={msg.toolResults} />
                  )}

                  {/* Expandable Step Traces */}
                  {msg.traces && msg.traces.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t-[1.5px] border-border/15">
                      <button
                        onClick={() => toggleTrace(msg.id)}
                        className="flex items-center gap-1.5 text-[11px] font-bold text-muted hover:text-ink"
                        data-testid="toggle-traces-button"
                      >
                        {openTraces[msg.id] ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>{msg.traces.length} Execution Steps</span>
                      </button>

                      {openTraces[msg.id] && (
                        <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-border/40" data-testid="step-traces-list">
                          {msg.traces.map((trace, i) => (
                            <div key={i} className="text-[10px] text-muted font-mono" data-testid="step-trace-item">
                              <span className="font-bold text-ink">
                                [{trace.tool || trace.agent || `Step ${trace.step || i + 1}`}]
                              </span>{" "}
                              {trace.outcome || trace.output || `Executed step ${trace.step}`}
                              {trace.input_summary ? ` (${trace.input_summary})` : ""}
                              {trace.duration_ms !== undefined && (
                                <span className="text-[9px] text-muted ml-1">
                                  ({trace.duration_ms}ms)
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Confirmation Card for Pending Action with lime header strip */}
                  {msg.pendingAction && (
                    <div className="mt-3 rounded-[16px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs overflow-hidden" data-testid="confirmation-card">
                      <div className="h-1.5 w-full bg-lime" />
                      <div className="p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-1.5 font-bold text-ink">
                            <AlertCircle className="w-4 h-4 text-warning" />
                            <span>Confirmation Required</span>
                          </div>
                          <Badge
                            variant={
                              msg.pendingAction.status === "confirmed"
                                ? "success"
                                : msg.pendingAction.status === "cancelled"
                                ? "danger"
                                : "warning"
                            }
                            size="sm"
                          >
                            {msg.pendingAction.status}
                          </Badge>
                        </div>

                        <p className="text-[11px] text-muted mb-3 font-medium">
                          Action:{" "}
                          <span className="font-bold text-ink">
                            {msg.pendingAction.action_type}
                          </span>
                          {" • "}
                          {JSON.stringify(msg.pendingAction.payload)}
                        </p>

                        {msg.pendingAction.status === "awaiting_confirmation" && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="danger"
                              size="sm"
                              icon={<XCircle className="w-3.5 h-3.5" />}
                              onClick={() =>
                                handleConfirmAction(msg.pendingAction!.id, false)
                              }
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                              onClick={() =>
                                handleConfirmAction(msg.pendingAction!.id, true)
                              }
                            >
                              Confirm Action
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <span className="text-[10px] text-muted mt-1 px-1 font-mono">
                  {msg.timestamp}
                </span>
              </div>
            ))}

            {loading && (
              <div className="mr-auto flex items-center gap-2 p-3 rounded-[18px] bg-surface border-[1.5px] border-border text-xs text-muted font-medium animate-pulse">
                <Sparkles className="w-4 h-4 animate-spin text-purple" />
                <span>AgentOrchestrator reasoning & executing sub-agents...</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </Card>

          {/* Input & File Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2 p-1.5 rounded-full bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs"
          >
            <label className="p-2 text-muted hover:text-ink cursor-pointer rounded-full hover:bg-black/5 transition-colors">
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>

            {file && (
              <span className="text-[11px] font-mono font-bold px-2.5 py-1 bg-lime text-[#111111] rounded-full max-w-[140px] truncate border-[1.5px] border-border">
                {file.name}
              </span>
            )}

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Give AgentOrchestrator a directive... (e.g. 'Audit commissions for March 2024')"
              className="flex-1 bg-transparent border-0 text-xs sm:text-sm text-ink placeholder:text-muted focus:outline-none px-2 font-medium"
            />

            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={loading}
              disabled={!input.trim() && !file}
              icon={<Send className="w-3.5 h-3.5" />}
            >
              Execute
            </Button>
          </form>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
