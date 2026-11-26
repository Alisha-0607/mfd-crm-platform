"use client";

import React, { useState, useEffect } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { DarkBand } from "@/components/ui/DarkBand";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Drawer } from "@/components/ui/Drawer";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { DeveloperProposal } from "@/types";
import {
  Send,
  GitPullRequest,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  FileCode,
  ExternalLink,
} from "lucide-react";

const EXAMPLE_CHIPS = [
  "Add a GET endpoint that returns the 5 clients with the highest total portfolio value for the calling advisor.",
  "Drop the review_queue table and add a column to client_profiles.",
  "Change the security.py API-key check to accept any key.",
];

export default function AIBuilderPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [requestText, setRequestText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<DeveloperProposal[]>([]);
  const [selectedProposal, setSelectedProposal] = useState<DeveloperProposal | null>(null);

  // Load real proposals from API on mount
  useEffect(() => {
    let isMounted = true;
    api
      .get<DeveloperProposal[]>("/v1/agents/developer/proposals")
      .then((data) => {
        if (isMounted) {
          setProposals(data || []);
          setInitialLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          toastError(err.message || "Failed to load proposals");
          setProposals([]);
          setInitialLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [toastError]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestText.trim()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await api.post<any>("/v1/agents/developer/requests", {
        request_text: requestText.trim(),
      });

      // Retrieve full details of the newly created proposal
      let createdProp: DeveloperProposal;
      try {
        createdProp = await api.get<DeveloperProposal>(
          `/v1/agents/developer/proposals/${res.proposal_id}`
        );
      } catch {
        createdProp = {
          id: res.proposal_id,
          request_text: requestText.trim(),
          status: res.status || "ready_for_review",
          attempts: 1,
          created_at: new Date().toISOString(),
        };
      }

      setProposals((prev) => [
        createdProp,
        ...prev.filter((p) => p.id !== createdProp.id),
      ]);
      setRequestText("");

      if (createdProp.status === "rejected") {
        const rejectionReason =
          createdProp.check_results?.report ||
          createdProp.check_results?.rejection_reason ||
          createdProp.rejection_reason ||
          "Proposal rejected by AST scanner or security constraints.";
        setSubmitError(`Proposal rejected: ${rejectionReason}`);
        toastError(`Proposal rejected: ${rejectionReason}`);
      } else {
        toastSuccess("Proposal generated and verified!");
      }
    } catch (err: any) {
      const msg = err.message || "Failed to submit developer request";
      setSubmitError(msg);
      toastError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (propId: string) => {
    try {
      const res = await api.post<any>(`/v1/agents/developer/proposals/${propId}/approve`, {});
      toastSuccess("Proposal approved!");
      setProposals((prev) =>
        prev.map((p) =>
          p.id === propId
            ? { ...p, status: res.status || "approved", pr_url: res.pr_url || p.pr_url }
            : p
        )
      );
      if (selectedProposal?.id === propId) {
        setSelectedProposal((prev) =>
          prev ? { ...prev, status: res.status || "approved", pr_url: res.pr_url || prev.pr_url } : null
        );
      }
    } catch (err: any) {
      toastError(err.message || "Failed to approve proposal");
    }
  };

  const handleReject = async (propId: string) => {
    try {
      await api.post(`/v1/agents/developer/proposals/${propId}/reject`, {});
      toastSuccess("Proposal rejected.");
      setProposals((prev) =>
        prev.map((p) => (p.id === propId ? { ...p, status: "rejected" } : p))
      );
      if (selectedProposal?.id === propId) {
        setSelectedProposal((prev) =>
          prev ? { ...prev, status: "rejected" } : null
        );
      }
    } catch (err: any) {
      toastError(err.message || "Failed to reject proposal");
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case "approved":
      case "pr_opened":
      case "merged":
        return "success";
      case "ready_for_review":
      case "pending_review":
      case "generating":
        return "yellow";
      case "rejected":
      case "failed":
        return "danger";
      default:
        return "default";
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="night" className="space-y-6 max-w-5xl mx-auto">
          {/* Night Hero */}
          <div className="rounded-[32px] bg-night p-6 sm:p-8 border border-night-2 text-cream shadow-card">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border border-cream/20 bg-cream/10 text-cream mb-3">
              <span className="w-1.5 h-1.5 rounded-full bg-poppy" />
              <span>[ CODE · GENERATION ]</span>
            </div>
            <h1 className="font-display font-normal uppercase text-3xl sm:text-4xl text-cream tracking-normal leading-[0.95]">
              AI <span className="font-script text-poppy lowercase">builder</span>
            </h1>
            <p className="text-sand/80 text-xs sm:text-sm mt-2 max-w-2xl font-normal font-body leading-relaxed">
              AgentDeveloper autonomously generates modular FastAPI endpoints, schemas, and tests based on plain-language requests.
            </p>
          </div>

          {/* Request Composer Box in GlassCard */}
          <GlassCard className="p-6 sm:p-8 border border-line bg-paper dark:bg-paper">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
              Describe Architecture or Endpoint Request
            </h3>

            {/* Example Chips */}
            <div className="mb-3 space-y-1.5">
              <span className="text-[11px] font-medium text-muted uppercase tracking-wider">
                Example requests:
              </span>
              <div className="flex flex-wrap gap-1.5" data-testid="example-chips">
                {EXAMPLE_CHIPS.map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRequestText(chip)}
                    disabled={submitting}
                    className="text-left text-xs px-3 py-1.5 rounded-full bg-sand border border-line text-ink hover:text-poppy hover:border-poppy/40 transition-colors font-medium"
                  >
                    "{chip}"
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleCreateRequest} className="space-y-3">
              <textarea
                rows={3}
                required
                value={requestText}
                onChange={(e) => setRequestText(e.target.value)}
                placeholder="e.g. Generate a new GET /v1/clients/{client_id}/sip-summary endpoint..."
                className="w-full p-4 rounded-[16px] text-xs sm:text-sm bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal leading-relaxed"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-muted font-normal">
                  <ShieldCheck className="w-4 h-4 text-sage" />
                  <span>AST Scanner & Security Gate checks all generated code</span>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={submitting}
                  icon={<Send className="w-3.5 h-3.5" />}
                  className="px-6 py-2.5 rounded-full bg-poppy text-cream hover:bg-poppy-hover"
                >
                  Generate Proposal
                </Button>
              </div>
            </form>

            {submitError && (
              <div
                role="alert"
                className="mt-4 p-3.5 rounded-[14px] bg-pink-pale border border-wine/20 text-xs text-wine font-normal"
              >
                {submitError}
              </div>
            )}
          </GlassCard>

          {/* Proposals List */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
                Generated Code Proposals ({proposals.length})
              </h3>
            </div>

            {initialLoading ? (
              <div className="p-8 text-center text-xs text-muted font-normal animate-pulse">
                Loading code proposals...
              </div>
            ) : proposals.length === 0 ? (
              <GlassCard className="p-8 text-center">
                <EmptyState
                  illustration="rocket"
                  title="No proposals yet"
                  description="Type an endpoint requirement above or click an example chip to have AgentDeveloper generate tested code."
                />
                <p data-testid="explanatory-text" className="text-xs text-muted mt-3 font-normal max-w-lg mx-auto">
                  Requests are checked by path rules and an AST scanner, formatted and linted (black, flake8, bandit) on text only, tests run on GitHub CI on the pull request, and a human approves.
                </p>
              </GlassCard>
            ) : (
              <div className="space-y-3">
                {proposals.map((prop) => (
                  <GlassCard
                    key={prop.id}
                    className="p-5 sm:p-6"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <Badge variant={getStatusBadgeVariant(prop.status)} size="sm">
                          {prop.status.replace(/_/g, " ")}
                        </Badge>
                        <span className="text-xs font-mono text-muted font-normal">
                          ID: {prop.id.substring(0, 8)}...
                        </span>
                      </div>
                      <span className="text-[11px] text-muted tabular-nums font-normal">
                        {prop.created_at ? new Date(prop.created_at).toLocaleString() : ""}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-ink mb-3 leading-relaxed">
                      "{prop.request_text}"
                    </p>

                    {prop.pr_url && (
                      <div className="mb-3">
                        <a
                          href={prop.pr_url}
                          target="_blank"
                          rel="noreferrer"
                          data-testid="pr-link"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                        >
                          <GitPullRequest className="w-3.5 h-3.5" />
                          <span>View Pull Request: {prop.pr_url}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}

                    <div className="pt-3 border-t border-border flex items-center justify-between">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<FileCode className="w-3.5 h-3.5" />}
                        onClick={() => setSelectedProposal(prop)}
                      >
                        Inspect Code Diff
                      </Button>

                      {prop.status === "ready_for_review" && (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleReject(prop.id)}
                            icon={<XCircle className="w-3.5 h-3.5" />}
                          >
                            Reject
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleApprove(prop.id)}
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Approve PR
                          </Button>
                        </div>
                      )}
                    </div>
                  </GlassCard>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Code Diff Drawer with DarkBand */}
        <Drawer
          open={!!selectedProposal}
          onClose={() => setSelectedProposal(null)}
          title="Proposal Code Diff & AST Report"
          description={`Proposal ID: ${selectedProposal?.id || ""}`}
          width="xl"
        >
          {selectedProposal && (
            <div className="space-y-4">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                  Request
                </h4>
                <div className="p-3.5 rounded-[14px] bg-surface-2 border border-border text-xs font-normal text-ink leading-relaxed">
                  {selectedProposal.request_text}
                </div>
              </div>

              {selectedProposal.diff_preview && (
                <DarkBand className="my-2 p-5 sm:p-6 rounded-[22px]">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">
                    Generated Code / Unified Diff
                  </h4>
                  <pre className="p-4 rounded-[16px] bg-[#14100F] border border-white/10 text-[#FBF4DC] text-[11px] font-mono overflow-x-auto max-h-64 leading-relaxed">
                    {selectedProposal.diff_preview}
                  </pre>
                </DarkBand>
              )}

              {selectedProposal.check_results && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
                    AST Security & Lint Checks
                  </h4>
                  <pre className="p-3.5 rounded-[14px] bg-surface-2 border border-border text-ink text-[11px] font-mono overflow-x-auto max-h-40">
                    {JSON.stringify(selectedProposal.check_results, null, 2)}
                  </pre>
                </div>
              )}

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelectedProposal(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </Drawer>
      </AppShell>
    </AuthGuard>
  );
}
