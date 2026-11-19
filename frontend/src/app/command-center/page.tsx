"use client";

import React, { useState, useRef, useEffect } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { PendingAction } from "@/types";
import {
  Terminal,
  Send,
  Upload,
  Sparkles,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  Layers,
  AlertCircle,
  Paperclip,
} from "lucide-react";

interface StepTrace {
  step: string;
  agent?: string;
  output?: string;
  timestamp?: string;
}

interface Message {
  id: string;
  sender: "user" | "orchestrator";
  text: string;
  timestamp: string;
  traces?: StepTrace[];
  pendingAction?: PendingAction | null;
}

const QUICK_PROMPTS = [
  "Scan all clients for tax-loss harvesting and SIP restarts",
  "Summarize portfolio performance for top 5 clients",
  "Audit commission leaks and flagged clawbacks this month",
  "Check pending review queue items and suggest matches",
];

export default function CommandCenterPage() {
  const { error: toastError, success: toastSuccess } = useToast();
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "initial",
      sender: "orchestrator",
      text: "AgentOrchestrator ready. You can instruct me in natural language to run multi-agent workflows, audit statements, draft client communications, or analyze portfolio risk.",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [openTraces, setOpenTraces] = useState<Record<string, boolean>>({});

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSendMessage = async (textToSend?: string) => {
    const prompt = textToSend || inputText;
    if (!prompt.trim() && !file) return;

    const userMsg: Message = {
      id: Math.random().toString(36).substring(2, 9),
      sender: "user",
      text: prompt.trim() + (file ? ` [Attached: ${file.name}]` : ""),
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    const attachedFile = file;
    setFile(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("prompt", prompt.trim());
      if (attachedFile) {
        formData.append("file", attachedFile);
      }

      const res = await api.post<any>("/v1/agents/orchestrator/run", formData);

      const botMsg: Message = {
        id: Math.random().toString(36).substring(2, 9),
        sender: "orchestrator",
        text: res.response || res.answer || "Workflow execution finished.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        traces: res.step_traces || res.steps || [],
        pendingAction: res.pending_action || null,
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      toastError(err.message || "Failed to execute orchestrator action");
      setMessages((prev) => [
        ...prev,
        {
          id: Math.random().toString(36).substring(2, 9),
          sender: "orchestrator",
          text: `Error executing workflow: ${err.message || "Agent execution failed"}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAction = async (actionId: string, confirmed: boolean) => {
    try {
      await api.post(`/v1/agents/orchestrator/confirm/${actionId}`, {
        confirmed,
      });

      toastSuccess(
        confirmed ? "Action authorized and executed!" : "Action cancelled."
      );

      // Update message pendingAction state
      setMessages((prev) =>
        prev.map((msg) =>
          msg.pendingAction?.id === actionId
            ? {
                ...msg,
                pendingAction: {
                  ...msg.pendingAction,
                  status: confirmed ? "confirmed" : "cancelled",
                },
              }
            : msg
        )
      );
    } catch (err: any) {
      toastError(err.message || "Failed to confirm action");
    }
  };

  const toggleTrace = (id: string) => {
    setOpenTraces((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="flex flex-col h-[calc(100vh-135px)] max-w-5xl mx-auto space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between pb-2 border-b border-plum/10 dark:border-rose/10">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-full bg-plum/10 text-plum dark:bg-rose/20 dark:text-rose">
                <Terminal className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-ink dark:text-cream">
                  Agent Command Center
                </h2>
                <p className="text-xs text-mauve dark:text-rose/80">
                  Autonomous orchestrator routing cross-functional agent pipelines with confirmation safeguards.
                </p>
              </div>
            </div>
            <Badge variant="rose" size="sm">
              Safeguards Active
            </Badge>
          </div>

          {/* Quick Prompt Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
            <span className="text-[11px] font-semibold text-mauve dark:text-rose/70 shrink-0">
              Quick prompts:
            </span>
            {QUICK_PROMPTS.map((q, idx) => (
              <button
                key={idx}
                disabled={loading}
                onClick={() => handleSendMessage(q)}
                className="text-xs whitespace-nowrap px-3 py-1.5 rounded-full bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/20 text-ink dark:text-cream hover:bg-cream dark:hover:bg-plum/30 transition-colors shadow-xs"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Chat Messages Log */}
          <Card className="flex-1 p-4 sm:p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-y-auto space-y-4 shadow-soft">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col max-w-[85%] ${
                  msg.sender === "user" ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div
                  className={`p-4 rounded-[20px] text-xs leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-ink text-cream dark:bg-plum rounded-br-xs"
                      : "bg-cream-light/70 dark:bg-plum/20 text-ink dark:text-cream border border-plum/10 dark:border-rose/15 rounded-bl-xs"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.text}</div>

                  {/* Expandable Step Traces */}
                  {msg.traces && msg.traces.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-plum/10 dark:border-rose/10">
                      <button
                        onClick={() => toggleTrace(msg.id)}
                        className="flex items-center gap-1.5 text-[11px] font-bold text-mauve hover:text-ink dark:text-rose dark:hover:text-cream"
                      >
                        {openTraces[msg.id] ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>{msg.traces.length} Execution Steps</span>
                      </button>

                      {openTraces[msg.id] && (
                        <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-plum/20">
                          {msg.traces.map((trace, i) => (
                            <div key={i} className="text-[10px] text-mauve dark:text-rose/80 font-mono">
                              <span className="font-bold text-plum dark:text-rose">
                                [{trace.agent || `Step ${i + 1}`}]
                              </span>{" "}
                              {trace.step || trace.output}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Confirmation Card for Pending Action */}
                  {msg.pendingAction && (
                    <div className="mt-3 p-3 rounded-2xl bg-white dark:bg-indigo border-2 border-plum/30 dark:border-rose/30 shadow-md">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5 font-bold text-ink dark:text-cream">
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

                      <p className="text-[11px] text-mauve dark:text-rose/80 mb-3">
                        Action:{" "}
                        <span className="font-semibold text-ink dark:text-cream">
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
                  )}
                </div>

                <span className="text-[10px] text-mauve/60 dark:text-rose/60 mt-1 px-1">
                  {msg.timestamp}
                </span>
              </div>
            ))}

            {loading && (
              <div className="mr-auto flex items-center gap-2 p-3 rounded-2xl bg-cream-light/50 dark:bg-plum/20 text-xs text-mauve dark:text-rose animate-pulse">
                <Sparkles className="w-4 h-4 animate-spin text-plum dark:text-rose" />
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
            className="flex items-center gap-2 p-2 rounded-full bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/20 shadow-card"
          >
            <label className="p-2 text-mauve hover:text-ink dark:text-rose/80 dark:hover:text-cream cursor-pointer rounded-full hover:bg-cream-light dark:hover:bg-plum/30 transition-colors">
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>

            {file && (
              <span className="text-[11px] font-mono font-semibold px-2.5 py-1 bg-cream dark:bg-plum rounded-full max-w-[140px] truncate text-ink dark:text-cream">
                {file.name}
              </span>
            )}

            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Give AgentOrchestrator an instruction or question..."
              className="flex-1 bg-transparent border-0 text-xs sm:text-sm text-ink dark:text-cream placeholder-mauve/50 focus:outline-none px-2"
            />

            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={loading}
              disabled={!inputText.trim() && !file}
              icon={<Send className="w-3.5 h-3.5" />}
            >
              Run
            </Button>
          </form>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
