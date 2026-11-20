"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { RocketIllustration } from "@/components/ui/Illustrations";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  FileCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Database,
  XCircle,
} from "lucide-react";

interface AuditorRunResult {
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
      toastSuccess("RTA Feed ingested and audited successfully!");
    } catch (err: any) {
      clearInterval(stepInterval);
      const msg = err.message || "Failed to process RTA feed";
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
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* Header */}
          <PageHeader
            title="Ingest RTA Transaction Feeds"
            subtitle="Autonomous AgentAuditor maps schema headers, matches investor folios, audits commission rules, and routes ambiguities to the review queue."
          />

          {/* Stepper */}
          <div className="flex items-center justify-between p-4 rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
            {steps.map((st, i) => (
              <React.Fragment key={st.number}>
                <div className="flex items-center gap-2">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-[1.5px] border-border transition-all ${
                      activeStep > st.number
                        ? "bg-lime text-[#111111]"
                        : activeStep === st.number
                        ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111]"
                        : "bg-surface text-muted"
                    }`}
                  >
                    {activeStep > st.number ? "✓" : st.number}
                  </div>
                  <span
                    className={`text-xs hidden sm:inline font-bold ${
                      activeStep >= st.number
                        ? "text-ink dark:text-ink"
                        : "text-muted"
                    }`}
                  >
                    {st.label}
                  </span>
                </div>
                {i < steps.length - 1 && (
                  <div
                    className={`flex-1 h-0.5 mx-2 rounded-full transition-all ${
                      activeStep > i + 1 ? "bg-lime" : "bg-black/10 dark:bg-white/10"
                    }`}
                  />
                )}
              </React.Fragment>
            ))}
          </div>

          {/* Error State */}
          {errorMessage && !result && (
            <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-danger/60 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-full bg-danger/10 text-danger border-[1.5px] border-danger">
                  <XCircle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-heading font-bold text-ink">
                    Ingestion Failed
                  </h3>
                  <p className="text-xs text-danger mt-0.5 font-medium" role="alert">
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
                    setActiveStep(1);
                  }}
                >
                  Try Again
                </Button>
              </div>
            </Card>
          )}

          {/* Drag & Drop Zone with rocket illustration */}
          {!result && !errorMessage && (
            <Card className="p-8 sm:p-12 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
              <div
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-[20px] p-8 sm:p-12 text-center transition-all ${
                  dragActive
                    ? "border-purple bg-purple-light/30 scale-[1.01]"
                    : "border-border/40 hover:border-border bg-black/[0.02] dark:bg-white/[0.02]"
                }`}
              >
                <div className="flex justify-center mb-4">
                  <RocketIllustration size={72} />
                </div>

                <h3 className="text-base font-heading font-bold text-ink dark:text-ink mb-1">
                  Drag & Drop CAMS / KFintech Statement
                </h3>
                <p className="text-xs text-muted mb-5 max-w-sm mx-auto font-medium">
                  Supports .csv, .txt, .xlsx, and .dbf raw transaction or commission statement feeds.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <label className="cursor-pointer inline-flex items-center justify-center px-5 py-2.5 rounded-full text-xs font-bold bg-[#111111] text-white hover:bg-black/85 dark:bg-[#F2F2F2] dark:text-[#111111] border-[1.5px] border-transparent shadow-xs transition-all">
                    <span>Browse Local Files</span>
                    <input
                      type="file"
                      accept=".csv,.txt,.xlsx,.dbf"
                      onChange={(e) => e.target.files?.[0] && validateAndSetFile(e.target.files[0])}
                      className="hidden"
                    />
                  </label>
                  {selectedFile && (
                    <span className="text-xs font-mono font-bold text-ink px-3 py-1 bg-surface rounded-full border-[1.5px] border-border">
                      {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </span>
                  )}
                </div>
              </div>

              {selectedFile && (
                <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t-[1.5px] border-border dark:border-border-card">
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
                  >
                    Execute AgentAuditor
                  </Button>
                </div>
              )}
            </Card>
          )}

          {/* Result Cards Display */}
          {result && statusCfg && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Status Header */}
              <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-3 rounded-full border-[1.5px] border-border ${
                        displayStatus === "completed"
                          ? "bg-[var(--chip-success-bg)] text-success"
                          : displayStatus === "failed"
                          ? "bg-[var(--chip-danger-bg)] text-danger"
                          : "bg-[var(--chip-warning-bg)] text-warning"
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
                        <h3 className="text-lg font-heading font-bold text-ink capitalize">
                          Ingestion {statusCfg.label}
                        </h3>
                        <Badge variant={statusCfg.variant}>
                          {statusCfg.label}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted mt-0.5 font-medium">
                        Completed in {(result.duration_seconds ?? 0).toFixed(2)}s • {displayNum(result.ai_calls)} AI inference calls
                        {result.time_budget_hit && (
                          <span className="text-warning font-bold"> • Time budget exceeded</span>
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
                  <div className="mt-4 p-3 rounded-[14px] bg-[var(--chip-yellow-bg)] border-[1.5px] border-border text-xs text-ink flex items-center gap-2 font-medium">
                    <Database className="w-4 h-4 shrink-0" />
                    <span>
                      <strong>All rows were already imported.</strong> Every row in the uploaded file is a duplicate — no new transactions were applied.
                    </span>
                  </div>
                )}
              </Card>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <Card className="p-4 bg-surface dark:bg-surface text-center">
                  <span className="text-[11px] font-bold uppercase text-muted">
                    Rows Read
                  </span>
                  <div className="text-2xl font-heading font-bold text-ink mt-1 tabular-nums" data-testid="rows-read">
                    {displayNum(result.rows_read)}
                  </div>
                </Card>

                <Card className="p-4 bg-surface dark:bg-surface text-center">
                  <span className="text-[11px] font-bold uppercase text-success">
                    Applied to Ledger
                  </span>
                  <div className="text-2xl font-heading font-bold text-success mt-1 tabular-nums" data-testid="auto-applied">
                    {displayNum(result.auto_applied)}
                  </div>
                </Card>

                <Card className="p-4 bg-surface dark:bg-surface text-center">
                  <span className="text-[11px] font-bold uppercase text-warning">
                    Queued for Review
                  </span>
                  <div className="text-2xl font-heading font-bold text-warning mt-1 tabular-nums" data-testid="queued">
                    {displayNum(result.queued)}
                  </div>
                </Card>

                <Card className="p-4 bg-surface dark:bg-surface text-center">
                  <span className="text-[11px] font-bold uppercase text-muted">
                    Duplicates Skipped
                  </span>
                  <div className="text-2xl font-heading font-bold text-ink mt-1 tabular-nums" data-testid="duplicates-skipped">
                    {displayNum(result.duplicates_skipped)}
                  </div>
                </Card>
              </div>

              {/* Duplicates Breakdown & Failed Rows */}
              {(result.duplicates_skipped > 0 || result.rows_failed > 0) && (
                <Card className="p-4 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
                    Detailed Breakdown
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <span className="text-muted font-medium">Duplicates in File</span>
                      <div className="text-base font-heading font-bold text-ink mt-0.5 tabular-nums" data-testid="duplicates-in-file">
                        {displayNum(result.duplicates_in_file)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">Already in System</span>
                      <div className="text-base font-heading font-bold text-ink mt-0.5 tabular-nums" data-testid="duplicates-existing">
                        {displayNum(result.duplicates_existing)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">Rows Failed</span>
                      <div className="text-base font-heading font-bold text-danger mt-0.5 tabular-nums" data-testid="rows-failed">
                        {displayNum(result.rows_failed)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">AI Unavailable Rows</span>
                      <div className="text-base font-heading font-bold text-ink mt-0.5 tabular-nums" data-testid="ai-unavailable">
                        {displayNum(result.ai_unavailable_rows)}
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {/* Commission Accruals Card */}
              {result.commission_totals && (
                <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
                    Calculated Commission Accruals
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <span className="text-muted font-medium">Upfront</span>
                      <div className="text-base font-heading font-bold text-ink mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.upfront ?? 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">Trail</span>
                      <div className="text-base font-heading font-bold text-ink mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.trail ?? 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">Clawback</span>
                      <div className="text-base font-heading font-bold text-danger mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.clawback ?? 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted font-medium">Net Credited</span>
                      <div className="text-base font-heading font-bold text-success mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.net ?? 0)}
                      </div>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>
      </AppShell>
    </AuthGuard>
  );
}
