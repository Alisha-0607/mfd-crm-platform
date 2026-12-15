"use client";

import React, { useState, useEffect, useRef } from "react";
import clsx from "clsx";
import {
  Send,
  Paperclip,
  Sparkles,
  Bot,
  User,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  Shield,
  Loader2,
  RefreshCw,
  X,
  FileCheck,
} from "lucide-react";
import { api, invalidateCache } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { ChatHistoryMessage } from "@/types";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";

export interface ConfirmationCardData {
  action_id: string;
  action_type: string;
  title: string;
  description?: string;
  details: Record<string, any>;
  message: string;
  status: "awaiting_confirmation" | "confirmed" | "cancelled";
}

export interface JobProgressData {
  job_id: string;
  status: "queued" | "running" | "done" | "completed" | "failed";
  progress: number;
  file_name?: string;
  message?: string;
  summary?: string;
  rows_imported?: number;
  rows_need_review?: number;
  rows_duplicates?: number;
}

export interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  imageBase64?: string;
  caption?: string;
  confirmationCard?: ConfirmationCardData;
  job?: JobProgressData;
  retryText?: string;
}

export interface ChatPanelProps {
  mode: "staff" | "client";
  clientId?: string;
  clientName?: string;
  title?: string;
  subtitle?: string;
  initialPrompts?: string[];
  onMessageSent?: () => void;
  className?: string;
}

/**
 * Strips raw database UUIDs and raw JSON blobs from text to ensure clean natural language.
 */
function sanitizeDisplayText(text: string): string {
  if (!text) return "";
  let cleaned = text.replace(
    /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
    ""
  );
  cleaned = cleaned.replace(/\{"action_id":[\s\S]*?\}/g, "");
  cleaned = cleaned.replace(/\s{2,}/g, " ").replace(/\(\s*\)/g, "");
  return cleaned.trim();
}

/**
 * Formats a key name into a friendly, human-readable label without IDs.
 */
function formatFieldLabel(key: string): string {
  if (key.toLowerCase().endsWith("_id") || key.toLowerCase() === "id") return "";
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Formats detail values cleanly: currency, dates, percentages, or strings.
 */
function formatFieldValue(val: any): string {
  if (val === null || val === undefined) return "-";
  if (typeof val === "number") {
    return val > 100 ? `₹${val.toLocaleString("en-IN")}` : val.toString();
  }
  if (typeof val === "boolean") return val ? "Yes" : "No";
  if (typeof val === "object") {
    return Array.isArray(val) ? val.join(", ") : JSON.stringify(val);
  }
  return String(val);
}

/**
 * Formats a plain-language job result (rows imported, need review, duplicates) with no IDs or JSON.
 */
function formatJobPlainSummary(job: JobProgressData): string {
  if (job.summary) {
    return sanitizeDisplayText(job.summary);
  }
  const imp = job.rows_imported ?? 0;
  const rev = job.rows_need_review ?? 0;
  const dup = job.rows_duplicates ?? 0;
  if (
    job.rows_imported !== undefined ||
    job.rows_need_review !== undefined ||
    job.rows_duplicates !== undefined
  ) {
    return `${imp} ${imp === 1 ? "row imported" : "rows imported"}, ${rev} ${rev === 1 ? "needs review" : "need review"}, ${dup} ${dup === 1 ? "duplicate" : "duplicates"}.`;
  }
  if (job.message) {
    return sanitizeDisplayText(job.message);
  }
  return "Processing completed.";
}

function formatTime(isoOrDate?: string | Date): string {
  const dt = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
}

/**
 * Safely renders inline **bold** markdown segments without HTML injection.
 */
function renderFormattedText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  mode,
  clientId,
  clientName,
  title,
  subtitle,
  initialPrompts,
  onMessageSent,
  className,
}) => {
  const { error: toastError, success: toastSuccess, info: toastInfo } = useToast();

  const defaultTitle =
    mode === "client" ? "AgentAssistant" : clientName || "AgentAssistant";
  const defaultSubtitle =
    mode === "client"
      ? "Ask questions about your portfolio, upcoming SIPs, capital gains, or submit requests"
      : "Portfolio queries, client lookups, commission summaries, and CRM notes";

  const defaultPrompts =
    mode === "client"
      ? [
          "What is my current mutual fund portfolio value?",
          "When is my next SIP deduction scheduled?",
          "Show my indicative capital gains summary",
          "I want to request my annual account statement",
        ]
      : clientName
      ? [
          `Show portfolio for ${clientName}`,
          `What are the capital gains for ${clientName}?`,
          `Log interaction note for ${clientName} regarding portfolio review`,
          "What is my commission summary this quarter?",
        ]
      : [
          "Show portfolio for Aarav Demo Sharma",
          "Search clients named Sharma",
          "What is my commission summary this quarter?",
          "Check latest import status",
          "Log interaction note for Aarav Demo Sharma regarding SIP increase",
        ];

  const starterPrompts = initialPrompts || defaultPrompts;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedFileId, setUploadedFileId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [realtimeFailed, setRealtimeFailed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null);
    });
  }, []);

  const buildWelcomeMessage = (): ChatMessage => {
    const welcomeTime = formatTime(new Date());
    const greetingText =
      mode === "client"
        ? "Hello! I am AgentAssistant, your in-app Wealth Assistant. You can ask me about your mutual fund valuation, upcoming SIP deductions, capital gains, or place orders and service requests. How can I assist you today?"
        : clientName
        ? `Hello! I am AgentAssistant. You are viewing ${clientName}. Ask me to inspect their portfolio, review capital gains, log CRM interaction notes, or check commissions and feed imports.`
        : "Hello! I am AgentAssistant. You can ask me to look up client portfolios, search contacts, review commissions, check feed imports, or log CRM interaction notes.";

    return {
      id: `msg-init-${clientId || mode}`,
      sender: "assistant",
      text: greetingText,
      timestamp: welcomeTime,
    };
  };

  // Load conversation history when mode or selected client changes
  useEffect(() => {
    let isMounted = true;

    const loadHistory = async () => {
      if (mode === "staff" && !clientId) {
        setMessages([buildWelcomeMessage()]);
        return;
      }

      setLoadingHistory(true);
      try {
        const endpoint =
          mode === "staff" && clientId
            ? `/v1/chat/conversations/${clientId}/messages`
            : "/v1/chat/history";
        const rows = await api.get<ChatHistoryMessage[]>(endpoint).catch(() => []);
        if (!isMounted) return;

        if (Array.isArray(rows) && rows.length > 0) {
          setMessages(
            rows.map((r) => ({
              id: r.id,
              sender: r.role === "user" ? "user" : "assistant",
              text: sanitizeDisplayText(r.text),
              timestamp: formatTime(r.created_at),
            }))
          );
        } else {
          setMessages([buildWelcomeMessage()]);
        }
      } finally {
        if (isMounted) setLoadingHistory(false);
      }
    };

    loadHistory();
    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, clientId]);

  // Scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Subscribe to caller's own jobs via Supabase Realtime; fall back to 2s polling if Realtime fails
  const activeJobIdsKey = messages
    .filter((m) => m.job && (m.job.status === "queued" || m.job.status === "running") && m.job.job_id)
    .map((m) => m.job!.job_id)
    .join(",");

  useEffect(() => {
    if (!activeJobIdsKey) return;
    const activeIds = new Set(activeJobIdsKey.split(",").filter(Boolean));
    if (activeIds.size === 0) return;

    const applyJobUpdate = (row: any) => {
      const rowId = String(row?.id || row?.job_id || "");
      if (!rowId || !activeIds.has(rowId)) return;

      const rawStatus = row.status || "running";
      const nextStatus: JobProgressData["status"] =
        rawStatus === "queued" || rawStatus === "running" || rawStatus === "done" || rawStatus === "failed"
          ? rawStatus
          : rawStatus === "completed"
          ? "done"
          : "running";
      const nextProgress = Math.max(0, Math.min(100, Number(row.progress ?? 0)));
      const imp = Number(row.rows_imported ?? 0);
      const rev = Number(row.rows_need_review ?? 0);
      const dup = Number(row.rows_duplicates ?? 0);
      const plainSummary =
        row.summary ||
        (nextStatus === "done"
          ? `${imp} ${imp === 1 ? "row imported" : "rows imported"}, ${rev} ${rev === 1 ? "needs review" : "need review"}, ${dup} ${dup === 1 ? "duplicate" : "duplicates"}.`
          : undefined);

      setMessages((prev) =>
        prev.map((m) =>
          m.job && m.job.job_id === rowId
            ? {
                ...m,
                job: {
                  ...m.job,
                  status: nextStatus,
                  progress: nextProgress,
                  message: sanitizeDisplayText(row.error_message || row.message || m.job.message || ""),
                  summary: plainSummary ? sanitizeDisplayText(plainSummary) : m.job.summary,
                  rows_imported: row.rows_imported !== undefined ? imp : m.job.rows_imported,
                  rows_need_review: row.rows_need_review !== undefined ? rev : m.job.rows_need_review,
                  rows_duplicates: row.rows_duplicates !== undefined ? dup : m.job.rows_duplicates,
                },
              }
            : m
        )
      );
    };

    if (userId && !realtimeFailed) {
      try {
        const channel = supabase
          .channel(`chat-jobs-${userId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "jobs",
              filter: `user_id=eq.${userId}`,
            },
            (payload: any) => {
              if (payload?.new) applyJobUpdate(payload.new);
            }
          )
          .subscribe((status: string) => {
            if (
              status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT" ||
              status === "CLOSED"
            ) {
              setRealtimeFailed(true);
            }
          });

        return () => {
          supabase.removeChannel(channel);
        };
      } catch {
        setRealtimeFailed(true);
      }
    }

    const pollJobs = async () => {
      for (const jobId of activeIds) {
        try {
          invalidateCache(`/v1/jobs/${jobId}`);
          const jobData = await api.get<any>(`/v1/jobs/${jobId}`);
          if (jobData) applyJobUpdate(jobData);
        } catch {
          // Silent polling error
        }
      }
    };

    pollJobs();
    const interval = setInterval(pollJobs, 2000);
    return () => clearInterval(interval);
  }, [activeJobIdsKey, userId, realtimeFailed]);

  // File selection & upload
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post<{ file_id: string; file_name: string }>(
        "/v1/chat/upload",
        formData
      );
      if (res?.file_id) {
        setUploadedFileId(res.file_id);
        toastSuccess(`Attached '${file.name}'`);
      }
    } catch (err: any) {
      toastError(err?.message || "Failed to attach file");
      setSelectedFile(null);
      setUploadedFileId(null);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeSelectedFile = () => {
    setSelectedFile(null);
    setUploadedFileId(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Send message
  const handleSendMessage = async (textOverride?: string) => {
    const text = (textOverride || inputText).trim();
    if ((!text && !uploadedFileId) || loading) return;

    const currentTime = formatTime(new Date());
    const userDisplayText = selectedFile
      ? `${text || "Please process the attached file."} [Attached: ${selectedFile.name}]`
      : text;

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      sender: "user",
      text: userDisplayText,
      timestamp: currentTime,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    const fileIdToSend = uploadedFileId;
    setSelectedFile(null);
    setUploadedFileId(null);
    setLoading(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);

    try {
      const res = await api.post<{
        reply: string;
        role: string;
        confirmation_card?: ConfirmationCardData;
        job?: JobProgressData;
        image_base64?: string;
      }>(
        "/v1/chat",
        {
          message: text || "Uploaded file for processing",
          file_id: fileIdToSend || undefined,
          client_id: clientId || undefined,
        },
        { signal: controller.signal }
      );

      const replyTime = formatTime(new Date());
      const cleanReply = sanitizeDisplayText(res.reply || "Request processed.");

      const assistantMsg: ChatMessage = {
        id: `asst-${Date.now()}`,
        sender: "assistant",
        text: cleanReply,
        timestamp: replyTime,
        imageBase64: res.image_base64 || undefined,
        caption: res.image_base64 ? "Portfolio Asset Allocation" : undefined,
        confirmationCard: res.confirmation_card,
        job: res.job,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      if (onMessageSent) onMessageSent();
    } catch (err: any) {
      const replyTime = formatTime(new Date());
      const isTimeout = err?.name === "AbortError";
      const errMsg = isTimeout
        ? "The request took too long and timed out. Please try again."
        : "I encountered an error processing your request. Please try again in a moment.";
      toastError(isTimeout ? "Request timed out. Please retry." : err?.message || "Error processing request");

      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: "assistant",
          text: errMsg,
          timestamp: replyTime,
          retryText: text || undefined,
        },
      ]);
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  // Confirmation Card Actions
  const handleConfirmAction = async (msgId: string, actionId: string) => {
    try {
      const res = await api.post<{ status: string; message: string }>(
        `/v1/chat/confirm/${actionId}`
      );
      toastSuccess(res?.message || "Action confirmed successfully!");

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === msgId && m.confirmationCard) {
            return {
              ...m,
              confirmationCard: {
                ...m.confirmationCard,
                status: "confirmed",
                message: res?.message || "Action successfully confirmed and recorded.",
              },
            };
          }
          return m;
        })
      );
      if (onMessageSent) onMessageSent();
    } catch (err: any) {
      toastError(err?.message || "Failed to confirm action");
    }
  };

  const handleCancelAction = async (msgId: string, actionId: string) => {
    try {
      await api.post(`/v1/chat/cancel/${actionId}`);
      toastInfo("Action was cancelled");

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === msgId && m.confirmationCard) {
            return {
              ...m,
              confirmationCard: {
                ...m.confirmationCard,
                status: "cancelled",
                message: "This action was cancelled.",
              },
            };
          }
          return m;
        })
      );
    } catch (err: any) {
      toastError(err?.message || "Failed to cancel action");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div
      className={clsx(
        "flex flex-col animate-in fade-in duration-200",
        className || "h-[calc(100vh-160px)] min-h-[550px] max-w-[1000px] mx-auto"
      )}
    >
      {/* ── Chat Header ──────────────────────────────────────────────── */}
      <div className="px-5 py-4 rounded-t-[24px] bg-paper border border-b-0 border-line shadow-xs flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-teal relative shrink-0">
            <Sparkles className="w-5 h-5" />
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-sage border-2 border-paper" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-ink uppercase tracking-wider truncate">
                {title || defaultTitle}
              </h2>
              <Badge variant="teal" size="sm">
                Active
              </Badge>
            </div>
            <p className="text-xs text-muted font-body mt-0.5 truncate">
              {subtitle || defaultSubtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setMessages([
              {
                id: `reset-${Date.now()}`,
                sender: "assistant",
                text: "Chat cleared. What can I help you with?",
                timestamp: formatTime(new Date()),
              },
            ]);
            setSelectedFile(null);
            setUploadedFileId(null);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-sand/30 hover:bg-sand/70 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors shrink-0"
          title="Clear Conversation"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Reset</span>
        </button>
      </div>

      {/* ── Message Area ─────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-sand/20 border-x border-line space-y-4 min-h-0">
        {loadingHistory ? (
          <div className="p-6 text-center text-xs text-muted animate-pulse font-body">
            Loading conversation history...
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={clsx(
                "flex gap-3 max-w-[85%] sm:max-w-[78%]",
                msg.sender === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
              )}
            >
              {/* Avatar */}
              <div
                className={clsx(
                  "w-8 h-8 rounded-full flex items-center justify-center shrink-0 border border-line text-xs font-semibold",
                  msg.sender === "user" ? "bg-sand text-ink" : "bg-paper text-teal"
                )}
              >
                {msg.sender === "user" ? (
                  <User className="w-4 h-4" />
                ) : (
                  <Bot className="w-4 h-4" />
                )}
              </div>

              {/* Bubble */}
              <div className="space-y-2 min-w-0">
                <div
                  className={clsx(
                    "p-3.5 rounded-[18px] text-sm leading-relaxed shadow-xs whitespace-pre-wrap font-body",
                    msg.sender === "user"
                      ? "bg-paper border border-line text-ink rounded-tr-xs"
                      : "bg-paper border border-line text-ink rounded-tl-xs"
                  )}
                >
                  {renderFormattedText(msg.text)}

                  {msg.retryText && (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSendMessage(msg.retryText)}
                        disabled={loading}
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry</span>
                      </Button>
                    </div>
                  )}

                  {msg.imageBase64 && (
                    <div className="my-2">
                      <img
                        src={`data:image/png;base64,${msg.imageBase64}`}
                        alt={msg.caption || "Portfolio Chart"}
                        className="rounded-[14px] max-w-full border border-line shadow-xs"
                      />
                      {msg.caption && (
                        <p className="text-[11px] opacity-80 italic mt-1 font-normal">
                          {msg.caption}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Confirmation Card */}
                {msg.confirmationCard && (
                  <div className="rounded-[16px] border border-gold/40 bg-paper p-4 shadow-sm space-y-3 max-w-[420px]">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <div className="flex items-center gap-2 text-ink">
                        <Shield className="w-4 h-4 text-tangerine" />
                        <span className="font-semibold text-xs uppercase tracking-wider">
                          {msg.confirmationCard.title}
                        </span>
                      </div>
                      {msg.confirmationCard.status === "awaiting_confirmation" ? (
                        <Badge variant="warning" size="sm">
                          Confirmation Required
                        </Badge>
                      ) : msg.confirmationCard.status === "confirmed" ? (
                        <Badge variant="success" size="sm">
                          Confirmed
                        </Badge>
                      ) : (
                        <Badge variant="danger" size="sm">
                          Cancelled
                        </Badge>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs text-ink/90 bg-sand/30 p-2.5 rounded-[10px]">
                      {Object.entries(msg.confirmationCard.details).map(([k, v]) => {
                        const label = formatFieldLabel(k);
                        if (!label) return null;
                        return (
                          <div key={k} className="flex justify-between gap-2">
                            <span className="font-mono text-muted uppercase text-[10px]">
                              {label}:
                            </span>
                            <span className="font-semibold text-right max-w-[240px] truncate">
                              {formatFieldValue(v)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-xs text-muted font-body">
                      {msg.confirmationCard.message}
                    </p>

                    {msg.confirmationCard.status === "awaiting_confirmation" && (
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            handleConfirmAction(msg.id, msg.confirmationCard!.action_id)
                          }
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            handleCancelAction(msg.id, msg.confirmationCard!.action_id)
                          }
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* Background Import Job Progress */}
                {msg.job && (
                  <div className="rounded-[16px] border border-cerulean/40 bg-paper p-4 shadow-sm space-y-2.5 max-w-[420px]">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <div className="flex items-center gap-2 text-ink">
                        <FileCheck className="w-4 h-4 text-teal" />
                        <span className="font-semibold text-xs uppercase tracking-wider">
                          {msg.job.file_name || "Feed Import"}
                        </span>
                      </div>
                      {msg.job.status === "queued" ? (
                        <Badge variant="cerulean" size="sm">
                          Queued
                        </Badge>
                      ) : msg.job.status === "running" ? (
                        <Badge variant="cerulean" size="sm">
                          Processing
                        </Badge>
                      ) : msg.job.status === "done" || msg.job.status === "completed" ? (
                        <Badge variant="success" size="sm">
                          Done
                        </Badge>
                      ) : (
                        <Badge variant="danger" size="sm">
                          Failed
                        </Badge>
                      )}
                    </div>

                    {msg.job.status === "queued" || msg.job.status === "running" ? (
                      <div className="space-y-1.5">
                        <div className="w-full bg-sand rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-teal h-full transition-all duration-500 rounded-full"
                            style={{ width: `${Math.max(5, Math.min(100, msg.job.progress))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted">
                          <span className="flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin text-teal" />
                            {sanitizeDisplayText(
                              msg.job.message ||
                                (msg.job.status === "queued"
                                  ? "Queued for processing..."
                                  : "Processing in background...")
                            )}
                          </span>
                          <span className="font-mono tabular-nums">
                            {Math.max(0, Math.min(100, msg.job.progress))}%
                          </span>
                        </div>
                      </div>
                    ) : msg.job.status === "done" || msg.job.status === "completed" ? (
                      <div className="space-y-2">
                        <div className="w-full bg-sand rounded-full h-2 overflow-hidden">
                          <div className="bg-sage h-full rounded-full w-full" />
                        </div>
                        <div className="p-2.5 bg-sand/30 rounded-[10px] text-xs font-body text-ink">
                          {formatJobPlainSummary(msg.job)}
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 bg-pink-pale/40 rounded-[10px] text-xs font-body text-wine">
                        {sanitizeDisplayText(
                          msg.job.message || "Processing failed. Please check the file and try again."
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Timestamp */}
                <div
                  className={clsx(
                    "flex items-center gap-1 text-[10px] text-muted font-mono",
                    msg.sender === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <Clock className="w-3 h-3" />
                  <span>{msg.timestamp}</span>
                </div>
              </div>
            </div>
          ))
        )}

        {/* Typing indicator */}
        {loading && (
          <div
            data-testid="typing-indicator"
            className="flex gap-3 max-w-[80%] items-center mr-auto"
          >
            <div className="w-8 h-8 rounded-full bg-paper border border-line text-teal flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="p-3.5 rounded-[18px] bg-paper border border-line text-xs text-muted flex items-center gap-2 shadow-xs">
              <span className="inline-block w-2 h-2 rounded-full bg-teal animate-bounce" />
              <span
                className="inline-block w-2 h-2 rounded-full bg-teal animate-bounce"
                style={{ animationDelay: "150ms" }}
              />
              <span
                className="inline-block w-2 h-2 rounded-full bg-teal animate-bounce"
                style={{ animationDelay: "300ms" }}
              />
              <span className="ml-1 font-body">AgentAssistant is typing...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* ── Quick Prompts ────────────────────────────────────────────── */}
      <div className="px-4 py-2.5 bg-paper border-x border-line flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
        <span className="font-mono text-[10px] text-muted uppercase tracking-wider shrink-0">
          Suggestions:
        </span>
        {starterPrompts.map((prompt, i) => (
          <button
            key={i}
            type="button"
            onClick={() => handleSendMessage(prompt)}
            disabled={loading}
            className="text-xs bg-sand/40 hover:bg-sand border border-line rounded-full px-3 py-1 text-ink shrink-0 transition-colors disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* ── Input Bar & Attachment ───────────────────────────────────── */}
      <div className="p-4 bg-paper rounded-b-[24px] border border-t-0 border-line shadow-xs space-y-2 shrink-0">
        {selectedFile && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-full bg-sand/60 border border-line text-xs text-ink max-w-fit">
            <div className="flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-teal" />
              <span className="font-semibold max-w-[200px] sm:max-w-[300px] truncate">
                {selectedFile.name}
              </span>
              {isUploading ? (
                <span className="text-[10px] font-mono text-muted">(Uploading...)</span>
              ) : (
                <span className="text-[10px] font-mono text-sage font-bold">Attached</span>
              )}
            </div>
            <button
              type="button"
              onClick={removeSelectedFile}
              className="ml-2 text-muted hover:text-poppy"
              title="Remove Attachment"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
            accept=".csv,.txt,.xlsx,.dbf,.pdf,.png,.jpg,.jpeg,.webp"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading || isUploading}
            className="p-2.5 rounded-full border border-line bg-sand/30 hover:bg-sand/70 text-muted hover:text-ink transition-colors disabled:opacity-50"
            title="Attach CAS statement, image, or RTA feed"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
            placeholder={
              mode === "client"
                ? "Ask about your portfolio, upcoming SIPs, capital gains, or submit a request..."
                : "Message AgentAssistant... (e.g. 'Show portfolio summary' or 'Log CRM note')"
            }
            className="flex-1 bg-sand/30 border border-line rounded-full px-4 py-2.5 text-sm text-ink placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-poppy/30 font-body"
          />

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => handleSendMessage()}
            disabled={loading || isUploading || (!inputText.trim() && !uploadedFileId)}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
