"use client";

import React, { useEffect, useState } from "react";
import {
  FileText,
  Send,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  PortalRequestsResponse,
  PortalServiceRequestItem,
} from "@/types/portal";
import {
  formatPortalDateTime,
  humanizeRequestType,
  humanizeStatus,
  humanizePriority,
} from "@/lib/portalUtils";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";

const REQUEST_CATEGORIES = [
  { value: "statement", label: "Account Statement Request" },
  { value: "kyc_update", label: "KYC & Personal Details Update" },
  { value: "bank_change", label: "Bank Account / Mandate Change" },
  { value: "redemption_query", label: "Redemption / Withdrawal Query" },
  { value: "nominee_update", label: "Nominee Update Request" },
  { value: "portfolio_review", label: "Portfolio Review Consultation" },
  { value: "general", label: "General Service Inquiry" },
];

export default function PortalRequestsPage() {
  const [requests, setRequests] = useState<PortalServiceRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [requestType, setRequestType] = useState("statement");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { success: toastSuccess, error: toastError } = useToast();

  const loadRequests = () => {
    setLoading(true);
    setError(null);
    api
      .get<PortalRequestsResponse>("/v1/portal/requests")
      .then((data) => {
        setRequests(data.items || []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load service requests");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadRequests();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      toastError("Please provide a brief description for your request.");
      return;
    }

    setSubmitting(true);
    try {
      await api.post<PortalServiceRequestItem>("/v1/portal/requests", {
        request_type: requestType,
        priority,
        description: description.trim(),
      });
      toastSuccess("Your service request has been submitted to your advisor.");
      setDescription("");
      setRequestType("statement");
      setPriority("medium");
      loadRequests();
    } catch (err) {
      toastError(
        err instanceof Error
          ? err.message
          : "Failed to submit request. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* ── Page Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Support & Service
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            Service Requests
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Submit requests to your advisor and track ongoing inquiries.
          </p>
        </div>

        <button
          type="button"
          onClick={loadRequests}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-paper hover:bg-sand/40 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* ── Section 1: Request Form ──────────────────────────────────── */}
      <div className="p-6 sm:p-8 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card space-y-5">
        <div>
          <h2 className="font-display text-xl uppercase tracking-wider text-ink">
            Raise a Service Request
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Select the request category and explain what assistance you need.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category Select */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-ink block">
                Request Category
              </label>
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-[16px] border border-line bg-sand/40 text-ink text-xs focus:outline-none focus:ring-2 focus:ring-poppy transition-all cursor-pointer"
              >
                {REQUEST_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Priority Select */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-ink block">
                Urgency Level
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as "low" | "medium" | "high")}
                className="w-full px-3.5 py-2.5 rounded-[16px] border border-line bg-sand/40 text-ink text-xs focus:outline-none focus:ring-2 focus:ring-poppy transition-all cursor-pointer"
              >
                <option value="low">Normal Priority (within 3 business days)</option>
                <option value="medium">Standard Priority (within 24 hours)</option>
                <option value="high">Urgent Attention (same day assistance)</option>
              </select>
            </div>
          </div>

          {/* Description Textarea */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-ink block">
              Details & Instructions
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide context or details about your request (e.g. folio number, statement period, or specific query)..."
              className="w-full p-3.5 rounded-[16px] border border-line bg-sand/40 text-ink text-xs placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy transition-all resize-y font-body"
            />
          </div>

          {/* Submit Button */}
          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-poppy hover:bg-poppy-hover text-poppy-text text-xs font-semibold uppercase tracking-wider shadow-card transition-all disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? "Submitting..." : "Submit Request"}</span>
            </button>
          </div>
        </form>
      </div>

      {/* ── Section 2: Status List ───────────────────────────────────── */}
      <div className="space-y-4">
        <div>
          <h2 className="font-display text-xl uppercase tracking-wider text-ink">
            Your Previous Requests
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Track status updates and resolution notes from your advisory team.
          </p>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 rounded-[20px]" />
            <Skeleton className="h-28 rounded-[20px]" />
          </div>
        ) : error ? (
          <EmptyState
            title="Could not load requests"
            description="We had trouble fetching your service requests. Please refresh to try again."
            actionLabel="Try Again"
            onAction={loadRequests}
          />
        ) : requests.length === 0 ? (
          <EmptyState
            title="No service requests yet"
            description="You haven't submitted any requests yet. Use the form above whenever you need account statements, portfolio reviews, or updates."
          />
        ) : (
          <div className="space-y-3">
            {requests.map((req, idx) => {
              const statusInfo = humanizeStatus(req.status);
              const priorityInfo = humanizePriority(req.priority);

              return (
                <div
                  key={idx}
                  className="p-5 rounded-[20px] bg-paper border border-line shadow-card space-y-2 hover:border-ink/20 transition-all"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-body font-semibold text-sm text-ink">
                        {humanizeRequestType(req.request_type)}
                      </span>
                      <Badge variant={statusInfo.variant} size="sm">
                        {statusInfo.label}
                      </Badge>
                      <Badge variant={priorityInfo.variant} size="sm">
                        {priorityInfo.label}
                      </Badge>
                    </div>

                    <span className="text-[11px] font-mono text-muted flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatPortalDateTime(req.created_at)}
                    </span>
                  </div>

                  <p className="text-xs text-muted font-body leading-relaxed bg-sand/30 p-3 rounded-[12px] border border-line/60">
                    {req.description}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
