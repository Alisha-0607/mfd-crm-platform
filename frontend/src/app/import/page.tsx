"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  UploadCloud,
  FileCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Database,
  Cpu,
  Layers,
  FileText,
} from "lucide-react";

interface AuditorRunResult {
  run_id?: string;
  status: "completed" | "partial" | "failed";
  rows_read: number;
  rows_applied: number;
  rows_queued: number;
  duplicates_skipped: number;
  ai_calls: number;
  duration_seconds: number;
  commission_totals: {
    upfront: number;
    trail: number;
    clawback: number;
    net: number;
  };
}

export default function ImportPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const [result, setResult] = useState<AuditorRunResult | null>(null);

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
  };

  const handleStartIngestion = async () => {
    if (!selectedFile) return;

    setLoading(true);
    setActiveStep(2); // Step 2: Ingesting & LLM Column Mapping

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
      toastError(err.message || "Failed to process RTA feed");
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(val || 0);
  };

  const steps = [
    { number: 1, label: "Select Statement" },
    { number: 2, label: "Column Mapping" },
    { number: 3, label: "Client Matching (≥92%)" },
    { number: 4, label: "Ledger Applied" },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* Header */}
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight">
              Ingest RTA Transaction Feeds
            </h2>
            <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
              Autonomous AgentAuditor maps schema headers, matches investor folios, audits commission rules, and routes ambiguities to the review queue.
            </p>
          </div>

          {/* Stepper while waiting / processing */}
          <div className="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-xs">
            {steps.map((st, i) => (
              <React.Fragment key={st.number}>
                <div className="flex items-center gap-2">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                      activeStep > st.number
                        ? "bg-success text-white"
                        : activeStep === st.number
                        ? "bg-plum text-cream animate-pulse shadow-xs"
                        : "bg-cream-light text-mauve dark:bg-plum/30 dark:text-rose/60"
                    }`}
                  >
                    {activeStep > st.number ? "✓" : st.number}
                  </div>
                  <span
                    className={`text-xs hidden sm:inline font-medium ${
                      activeStep >= st.number
                        ? "text-ink dark:text-cream font-semibold"
                        : "text-mauve/60 dark:text-rose/50"
                    }`}
                  >
                    {st.label}
                  </span>
                </div>
                {i < steps.length - 1 && (
                  <div
                    className={`flex-1 h-0.5 mx-2 rounded-full transition-all ${
                      activeStep > i + 1 ? "bg-success" : "bg-plum/10 dark:bg-rose/10"
                    }`}
                  />
                )}
              </React.Fragment>
            ))}
          </div>

          {/* Drag & Drop Zone */}
          {!result && (
            <Card className="p-8 sm:p-12 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-card">
              <div
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-[24px] p-8 sm:p-12 text-center transition-all ${
                  dragActive
                    ? "border-plum bg-cream/40 scale-[1.01]"
                    : "border-plum/20 hover:border-plum/40 bg-cream-light/30 dark:bg-plum/10"
                }`}
              >
                <div className="w-16 h-16 rounded-full bg-cream/80 dark:bg-plum/40 text-plum dark:text-rose mx-auto flex items-center justify-center mb-4 shadow-xs">
                  <UploadCloud className="w-8 h-8" />
                </div>

                <h3 className="text-base font-bold text-ink dark:text-cream mb-1">
                  Drag & Drop CAMS / KFintech Statement
                </h3>
                <p className="text-xs text-mauve dark:text-rose/80 mb-5 max-w-sm mx-auto">
                  Supports .csv, .txt, .xlsx, and .dbf raw transaction or commission statement feeds.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <label className="cursor-pointer inline-flex items-center justify-center px-5 py-2.5 rounded-full text-xs font-semibold bg-plum text-cream hover:bg-plum-hover transition-colors shadow-xs">
                    <span>Browse Local Files</span>
                    <input
                      type="file"
                      accept=".csv,.txt,.xlsx,.dbf"
                      onChange={(e) => e.target.files?.[0] && validateAndSetFile(e.target.files[0])}
                      className="hidden"
                    />
                  </label>
                  {selectedFile && (
                    <span className="text-xs font-mono font-semibold text-ink dark:text-cream px-3 py-1 bg-white dark:bg-indigo rounded-full border border-plum/10">
                      {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </span>
                  )}
                </div>
              </div>

              {selectedFile && (
                <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-plum/10 dark:border-rose/10">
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
          {result && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Status Header */}
              <Card className="p-6 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-soft">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-3 rounded-full ${
                        result.status === "completed"
                          ? "bg-success-light text-success dark:bg-success/20 dark:text-success-dark"
                          : "bg-warning-light text-warning"
                      }`}
                    >
                      {result.status === "completed" ? (
                        <CheckCircle2 className="w-6 h-6" />
                      ) : (
                        <AlertTriangle className="w-6 h-6" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-bold text-ink dark:text-cream capitalize">
                          Ingestion {result.status}
                        </h3>
                        <Badge
                          variant={result.status === "completed" ? "success" : "warning"}
                        >
                          {result.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-mauve dark:text-rose/80 mt-0.5">
                        Completed in {result.duration_seconds?.toFixed(2)}s • {result.ai_calls} AI inference calls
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
                        setActiveStep(1);
                      }}
                    >
                      Upload Another
                    </Button>
                    {result.rows_queued > 0 && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => router.push("/review")}
                        icon={<ArrowRight className="w-4 h-4" />}
                        iconPosition="right"
                      >
                        Review Ambiguities ({result.rows_queued})
                      </Button>
                    )}
                  </div>
                </div>
              </Card>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <Card className="p-4 bg-white dark:bg-indigo-surface text-center">
                  <span className="text-[11px] font-semibold uppercase text-mauve dark:text-rose">
                    Rows Read
                  </span>
                  <div className="text-2xl font-bold text-ink dark:text-cream mt-1 tabular-nums">
                    {result.rows_read}
                  </div>
                </Card>

                <Card className="p-4 bg-white dark:bg-indigo-surface text-center border-success/30">
                  <span className="text-[11px] font-semibold uppercase text-success font-bold">
                    Applied to Ledger
                  </span>
                  <div className="text-2xl font-bold text-success mt-1 tabular-nums">
                    {result.rows_applied}
                  </div>
                </Card>

                <Card className="p-4 bg-white dark:bg-indigo-surface text-center border-warning/30">
                  <span className="text-[11px] font-semibold uppercase text-warning font-bold">
                    Queued for Review
                  </span>
                  <div className="text-2xl font-bold text-warning mt-1 tabular-nums">
                    {result.rows_queued}
                  </div>
                </Card>

                <Card className="p-4 bg-white dark:bg-indigo-surface text-center">
                  <span className="text-[11px] font-semibold uppercase text-mauve dark:text-rose">
                    Duplicates Skipped
                  </span>
                  <div className="text-2xl font-bold text-ink dark:text-cream mt-1 tabular-nums">
                    {result.duplicates_skipped}
                  </div>
                </Card>
              </div>

              {/* Commission Accruals Card */}
              {result.commission_totals && (
                <Card className="p-6 bg-gradient-to-br from-cream-light via-white to-rose/10 dark:from-indigo-surface dark:via-indigo-card dark:to-plum/20 border border-plum/15">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-3">
                    Calculated Commission Accruals
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <span className="text-mauve dark:text-rose/70">Upfront</span>
                      <div className="text-base font-bold text-ink dark:text-cream mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.upfront || 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-mauve dark:text-rose/70">Trail</span>
                      <div className="text-base font-bold text-ink dark:text-cream mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.trail || 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-mauve dark:text-rose/70">Clawback</span>
                      <div className="text-base font-bold text-danger mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.clawback || 0)}
                      </div>
                    </div>
                    <div>
                      <span className="text-mauve dark:text-rose/70">Net Credited</span>
                      <div className="text-base font-extrabold text-success mt-0.5 tabular-nums">
                        {formatCurrency(result.commission_totals.net || 0)}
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
