"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { StatStrip } from "@/components/ui/StatStrip";
import { BarsGraphic } from "@/components/ui/Art";
import { useToast } from "@/components/ui/Toast";
import { api, invalidateCache } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import {
  FileCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Database,
  XCircle,
  Clock,
  Sparkles,
} from "lucide-react";

interface AuditorRunResult {
  job_id?: string;
  run_id?: string;
  status?: string;
  rows_read: number;
  auto_applied: number;
  queued: number;
  duplicates_skipped: number;
  duplicates_in_file: number;
  duplicates_existing: number;
  rows_failed: number;
  ai_calls: number;
  ai_unavailable_rows: number;
  duration_seconds: number;
  time_budget_hit: boolean;
  commission_totals: {
    upfront: number;
    trail: number;
    clawback: number;
    net: number;
  };
}

interface ImportJobState {
  id?: string;
  status: "queued" | "running" | "done" | "failed";
  progress: number;
  message?: string;
  summary?: string;
  rows_imported: number;
  rows_need_review: number;
  rows_duplicates: number;
}

function formatPlainImportSummary(
  rowsImported: number,
  rowsNeedReview: number,
  rowsDuplicates: number
): string {
  const imp = Number(rowsImported || 0);
  const rev = Number(rowsNeedReview || 0);
  const dup = Number(rowsDuplicates || 0);
  const impLabel = imp === 1 ? "row imported" : "rows imported";
  const revLabel = rev === 1 ? "needs review" : "need review";
  const dupLabel = dup === 1 ? "duplicate" : "duplicates";
  return `${imp} ${impLabel}, ${rev} ${revLabel}, ${dup} ${dupLabel}.`;
}

type DisplayStatus = "completed" | "partial" | "failed";

function deriveStatus(result: AuditorRunResult): DisplayStatus {
  if (result.status === "failed") return "failed";
  if (result.status === "partial") return "partial";
  if (result.status === "completed") return "completed";

  if (result.rows_failed > 0 && result.auto_applied === 0 && result.queued === 0) return "failed";
  if (result.time_budget_hit || result.rows_failed > 0 || result.queued > 0) return "partial";
  return "completed";
}

function statusConfig(s: DisplayStatus) {
  switch (s) {
    case "completed":
      return { label: "Completed", variant: "success" as const, icon: CheckCircle2 };
    case "partial":
      return { label: "Partial", variant: "warning" as const, icon: AlertTriangle };
    case "failed":
      return { label: "Failed", variant: "danger" as const, icon: XCircle };
  }
}

export default function ImportPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const [result, setResult] = useState<AuditorRunResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [realtimeFailed, setRealtimeFailed] = useState(false);
  const [activeJob, setActiveJob] = useState<ImportJobState | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserId(session?.user?.id ?? null);
    });
  }, []);

  const shouldTrackJob =
    loading || (activeJob !== null && (activeJob.status === "queued" || activeJob.status === "running"));

  useEffect(() => {
    if (!shouldTrackJob) return;

    const applyJobRow = (row: any) => {
      if (!row) return;
      if (row.job_type && row.job_type !== "import") return;
      if (activeJob?.id && row.id && String(row.id) !== activeJob.id) return;

      const rawStatus = row.status || "running";
      const nextStatus: ImportJobState["status"] =
        rawStatus === "queued" || rawStatus === "running" || rawStatus === "done" || rawStatus === "failed"
          ? rawStatus
          : rawStatus === "completed"
          ? "done"
          : "running";

      const imp = Number(row.rows_imported ?? 0);
      const rev = Number(row.rows_need_review ?? 0);
      const dup = Number(row.rows_duplicates ?? 0);

      setActiveJob({
        id: row.id ? String(row.id) : activeJob?.id,
        status: nextStatus,
        progress: Math.max(0, Math.min(100, Number(row.progress ?? 0))),
        message: row.error_message || row.message || undefined,
        summary:
          row.summary ||
          (nextStatus === "done" ? formatPlainImportSummary(imp, rev, dup) : undefined),
        rows_imported: imp,
        rows_need_review: rev,
        rows_duplicates: dup,
      });
    };

    if (userId && !realtimeFailed) {
      try {
        const channel = supabase
          .channel(`import-jobs-${userId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "jobs",
              filter: `user_id=eq.${userId}`,
            },
            (payload: any) => {
              if (payload?.new) applyJobRow(payload.new);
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

    if (!activeJob?.id) return;
    const jobId = activeJob.id;

    const pollJob = async () => {
      try {
        invalidateCache(`/v1/jobs/${jobId}`);
        const jobData = await api.get<any>(`/v1/jobs/${jobId}`);
        if (jobData) applyJobRow(jobData);
      } catch {
        // Silent polling error
      }
    };

    pollJob();
    const interval = setInterval(pollJob, 2000);
    return () => clearInterval(interval);
  }, [shouldTrackJob, userId, realtimeFailed, activeJob?.id]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const validateAndSetFile = (file: File) => {
    const validExts = [".csv", ".txt", ".xlsx", ".dbf"];
    const ext = "." + file.name.split(".").pop()?.toLowerCase();
    if (!validExts.includes(ext)) {
      toastError(`Unsupported file type. Please upload CSV, TXT, XLSX, or DBF.`);
      return;
    }
    setSelectedFile(file);
    setResult(null);
    setErrorMessage(null);
  };

  const handleStartIngestion = async () => {
    if (!selectedFile) return;

    setLoading(true);
    setActiveStep(2);
    setErrorMessage(null);
    setActiveJob({
      status: "queued",
      progress: 0,
      message: "Queued for import...",
      rows_imported: 0,
      rows_need_review: 0,
      rows_duplicates: 0,
    });

    const stepInterval = setInterval(() => {
      setActiveStep((prev) => (prev < 4 ? prev + 1 : prev));
    }, 1200);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await api.post<AuditorRunResult>("/v1/agents/auditor/run", formData);
      clearInterval(stepInterval);
      setActiveStep(4);
      setResult(res);
      const imp = Number(res.auto_applied ?? 0);
      const rev = Number(res.queued ?? 0);
      const dup = Number(res.duplicates_skipped ?? 0);
      setActiveJob({
        id: res.job_id,
        status: res.status === "failed" ? "failed" : "done",
        progress: 100,
        summary: formatPlainImportSummary(imp, rev, dup),
        rows_imported: imp,
        rows_need_review: rev,
        rows_duplicates: dup,
      });
      toastSuccess("RTA Feed ingested and audited successfully!");
    } catch (err: any) {
      clearInterval(stepInterval);
      const msg = err.message || "Failed to process RTA feed";
      setActiveJob((prev) => ({
        id: prev?.id,
        status: "failed",
        progress: 100,
        message: msg,
        rows_imported: prev?.rows_imported ?? 0,
        rows_need_review: prev?.rows_need_review ?? 0,
        rows_duplicates: prev?.rows_duplicates ?? 0,
      }));
      toastError(msg);
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(val ?? 0);
  };

  const displayNum = (n: number | undefined | null): string => {
    if (n === undefined || n === null) return "0";
    return String(n);
  };

  const steps = [
    { number: 1, label: "Select Statement" },
    { number: 2, label: "Column Mapping" },
    { number: 3, label: "Client Matching (≥92%)" },
    { number: 4, label: "Ledger Applied" },
  ];

  const allDuplicates =
    result &&
    result.rows_read > 0 &&
    result.auto_applied === 0 &&
    result.queued === 0 &&
    result.rows_failed === 0 &&
    result.duplicates_skipped > 0;

  const displayStatus: DisplayStatus | null = result ? deriveStatus(result) : null;
  const statusCfg = displayStatus ? statusConfig(displayStatus) : null;

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="sage" className="space-y-6 max-w-4xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            badge="[ INTAKE · PIPELINE ]"
            title={
              <>
                STATEMENT <span className="font-script text-poppy lowercase">intake</span>
              </>
            }
            subtitle="Autonomous schema mapping, investor folio matching, commission rule audits, and ambiguity routing."
          />

          {/* Step tracker */}
          <GlassCard className="p-4 sm:p-5 border border-line bg-paper dark:bg-paper">
            <div className="flex items-center justify-between gap-2 overflow-x-auto select-none">
              {steps.map((st, i) => {
                const isComplete = activeStep > st.number;
                const isCurrent = activeStep === st.number;
                return (
                  <React.Fragment key={st.number}>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono font-semibold border transition-all ${
                          isComplete
                            ? "bg-ink text-paper border-ink"
                            : isCurrent
                            ? "bg-sand text-ink border-poppy ring-2 ring-poppy/30"
                            : "bg-paper text-muted border-line"
                        }`}
                      >
                        {isComplete ? "✓" : st.number}
                      </div>
                      <span
                        className={`text-xs font-semibold uppercase tracking-wider whitespace-nowrap transition-colors ${
                          isCurrent
                            ? "text-ink underline decoration-poppy decoration-2 underline-offset-4"
                            : isComplete
                            ? "text-ink"
                            : "text-muted"
                        }`}
                      >
                        {st.label}
                      </span>
                    </div>
                    {i < steps.length - 1 && (
                      <div
                        className={`flex-1 min-w-[20px] h-[1px] mx-2 transition-all ${
                          activeStep > i + 1 ? "bg-poppy" : "bg-line"
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
            {(loading || (activeJob && (activeJob.status === "queued" || activeJob.status === "running"))) && (
              <div className="mt-3 pt-3 border-t border-line space-y-2">
                <div className="flex items-center justify-between text-xs text-poppy font-medium">
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {activeJob?.message ||
                        "Processing transactions and auditing commissions..."}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {Math.max(0, Math.min(100, activeJob?.progress ?? 10))}%
                  </span>
                </div>
                <div className="w-full bg-sand rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-poppy h-full transition-all duration-500 rounded-full"
                    style={{
                      width: `${Math.max(5, Math.min(100, activeJob?.progress ?? 10))}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </GlassCard>

          {/* Error State */}
          {errorMessage && !result && (
            <GlassCard className="p-6 border-wine/40 bg-pink-pale/30">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-full bg-pink-pale text-wine border border-wine/20">
                  <XCircle className="w-6 h-6 text-wine" />
                </div>
                <div>
                  <h3 className="text-base font-display uppercase text-ink">
                    Ingestion Failed
                  </h3>
                  <p className="text-xs text-wine mt-0.5 font-normal" role="alert">
                    {errorMessage}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedFile(null);
                    setErrorMessage(null);
                    setActiveJob(null);
                    setActiveStep(1);
                  }}
                >
                  Try Again
                </Button>
              </div>
            </GlassCard>
          )}

          {/* Large Dashed Drop Zone on a GlassCard */}
          {!result && !errorMessage && (
            <GlassCard className="p-6 sm:p-10 border border-line bg-paper dark:bg-paper">
              <div
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-[28px] p-8 sm:p-14 text-center transition-all ${
                  dragActive
                    ? "border-poppy bg-sand/50 scale-[1.01]"
                    : "border-line hover:border-poppy/60 bg-paper/60"
                }`}
              >
                <div className="flex justify-center mb-4">
                  <BarsGraphic size={56} />
                </div>

                <h3 className="text-lg font-display uppercase tracking-normal text-ink mb-1">
                  Drag & Drop CAMS / KFintech Statement
                </h3>
                <p className="text-xs text-muted mb-5 max-w-sm mx-auto font-normal font-body">
                  Supports .csv, .txt, .xlsx, and .dbf raw transaction or commission statement feeds.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <label className="cursor-pointer inline-flex items-center justify-center px-6 py-2.5 rounded-full text-xs font-semibold uppercase tracking-[0.1em] bg-poppy text-cream hover:bg-poppy-hover shadow-sm transition-all hover:-translate-y-0.5">
                    <span>Browse Local Files</span>
                    <input
                      type="file"
                      accept=".csv,.txt,.xlsx,.dbf"
                      onChange={(e) => e.target.files?.[0] && validateAndSetFile(e.target.files[0])}
                      className="hidden"
                    />
                  </label>
                  {selectedFile && (
                    <span className="text-xs font-mono font-medium text-ink px-3 py-1.5 bg-sand rounded-full border border-line shadow-xs">
                      {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </span>
                  )}
                </div>
              </div>

              {selectedFile && (
                <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-line">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedFile(null)}
                    disabled={loading}
                  >
                    Clear
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    loading={loading}
                    onClick={handleStartIngestion}
                    icon={<FileCheck className="w-4 h-4" />}
                    className="rounded-full bg-poppy text-cream hover:bg-poppy-hover"
                  >
                    Execute AgentAuditor
                  </Button>
                </div>
              )}
            </GlassCard>
          )}

          {/* Result Cards Display */}
          {result && statusCfg && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Status Header */}
              <GlassCard className="p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-3 rounded-full border ${
                        displayStatus === "completed"
                          ? "bg-success-light text-success border-success/20"
                          : displayStatus === "failed"
                          ? "bg-danger-light text-danger-text border-danger/20"
                          : "bg-yellow text-ink border-gold/30"
                      }`}
                    >
                      {displayStatus === "completed" ? (
                        <CheckCircle2 className="w-6 h-6" />
                      ) : displayStatus === "failed" ? (
                        <XCircle className="w-6 h-6" />
                      ) : (
                        <AlertTriangle className="w-6 h-6" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-heading font-semibold text-ink capitalize">
                          Ingestion {statusCfg.label}
                        </h3>
                        <Badge variant={statusCfg.variant}>
                          {statusCfg.label}
                        </Badge>
                      </div>
                      <p className="text-sm text-ink mt-1 font-normal" data-testid="plain-job-summary">
                        {activeJob?.summary ||
                          formatPlainImportSummary(
                            result.auto_applied,
                            result.queued,
                            result.duplicates_skipped
                          )}
                      </p>
                      <p className="text-xs text-muted mt-0.5 font-normal">
                        Completed in {(result.duration_seconds ?? 0).toFixed(2)}s • {displayNum(result.ai_calls)} AI inference calls
                        {result.time_budget_hit && (
                          <span className="text-warning font-semibold"> • Time budget exceeded</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedFile(null);
                        setResult(null);
                        setErrorMessage(null);
                        setActiveJob(null);
                        setActiveStep(1);
                      }}
                    >
                      Upload Another
                    </Button>
                    {result.queued > 0 && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => router.push("/review")}
                        icon={<ArrowRight className="w-4 h-4" />}
                        iconPosition="right"
                      >
                        Review Ambiguities ({displayNum(result.queued)})
                      </Button>
                    )}
                  </div>
                </div>

                {/* All-duplicates note */}
                {allDuplicates && (
                  <div className="mt-4 p-3.5 rounded-[16px] bg-yellow text-ink border border-gold/30 text-xs flex items-center gap-2 font-normal">
                    <Database className="w-4 h-4 shrink-0 text-ink" />
                    <span>
                      <strong className="font-semibold">All rows were already imported.</strong> Every row in the uploaded file is a duplicate — no new transactions were applied.
                    </span>
                  </div>
                )}
              </GlassCard>

              {/* Result numbers as StatCards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-5 rounded-[24px] bg-sand/50 dark:bg-sand/20 border border-line shadow-card flex flex-col justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">Rows Read</span>
                  <div className="text-3xl sm:text-4xl font-display font-normal uppercase text-ink mt-2 tabular-nums" data-testid="rows-read">
                    {displayNum(result.rows_read)}
                  </div>
                </div>

                <div className="p-5 rounded-[24px] bg-sage-pale dark:bg-sage/20 border border-sage/30 shadow-card flex flex-col justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">Applied to Ledger</span>
                  <div className="text-3xl sm:text-4xl font-display font-normal uppercase text-ink mt-2 tabular-nums" data-testid="auto-applied">
                    {displayNum(result.auto_applied)}
                  </div>
                </div>

                <div className="p-5 rounded-[24px] bg-yellow dark:bg-yellow/20 border border-gold/30 shadow-card flex flex-col justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">Queued for Review</span>
                  <div className="text-3xl sm:text-4xl font-display font-normal uppercase text-ink mt-2 tabular-nums" data-testid="queued">
                    {displayNum(result.queued)}
                  </div>
                </div>

                <div className="p-5 rounded-[24px] bg-peach dark:bg-peach/20 border border-peach/40 shadow-card flex flex-col justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">Duplicates Skipped</span>
                  <div className="text-3xl sm:text-4xl font-display font-normal uppercase text-ink mt-2 tabular-nums" data-testid="duplicates-skipped">
                    {displayNum(result.duplicates_skipped)}
                  </div>
                </div>
              </div>

              {/* Duplicates Breakdown & Failed Rows */}
              {(result.duplicates_skipped > 0 || result.rows_failed > 0) && (
                <GlassCard className="p-5 border border-line bg-paper dark:bg-paper">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">
                    Detailed Breakdown
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
                    <div>
                      <span className="text-muted font-normal uppercase">Duplicates in File</span>
                      <div className="text-base font-semibold text-ink mt-0.5 tabular-nums" data-testid="duplicates-in-file">
                        {displayNum(result.duplicates_in_file)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal uppercase">Already in System</span>
                      <div className="text-base font-semibold text-ink mt-0.5 tabular-nums" data-testid="duplicates-existing">
                        {displayNum(result.duplicates_existing)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal uppercase">Failed / Corrupt</span>
                      <div className={`text-base font-semibold mt-0.5 tabular-nums ${result.rows_failed > 0 ? "text-wine" : "text-ink"}`} data-testid="rows-failed">
                        {displayNum(result.rows_failed)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal uppercase">AI Inference Fallbacks</span>
                      <div className="text-base font-semibold text-ink mt-0.5 tabular-nums" data-testid="ai-unavailable">
                        {displayNum(result.ai_unavailable_rows)}
                      </div>
                    </div>
                  </div>
                </GlassCard>
              )}

              {/* Commission Accruals Section */}
              {result.commission_totals && (
                <GlassCard className="p-5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">
                    Calculated Commission Accruals
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <span className="text-muted font-normal">Upfront Accrued</span>
                      <div className="text-base font-heading font-semibold text-ink mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.upfront)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal">Trail Accrued</span>
                      <div className="text-base font-heading font-semibold text-success mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.trail)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal">Clawbacks Deducted</span>
                      <div className="text-base font-heading font-semibold text-accent mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.clawback)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-normal">Net Commission</span>
                      <div className="text-base font-heading font-semibold text-primary mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.net)}
                      </div>
                    </div>
                  </div>
                </GlassCard>
              )}
            </div>
          )}
        </div>
      </AppShell>
    </AuthGuard>
  );
}
