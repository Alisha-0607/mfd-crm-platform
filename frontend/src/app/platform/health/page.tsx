"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { PlatformHealthResponse } from "@/types";
import {
  Database,
  Server,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Cpu,
  ShieldCheck,
  Clock,
  Activity,
  Zap,
} from "lucide-react";

export default function PlatformHealthPage() {
  const { error: toastError } = useToast();

  const [health, setHealth] = useState<PlatformHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const fetchHealth = useCallback(() => {
    setLoading(true);
    api
      .get<PlatformHealthResponse>("/v1/platform/health")
      .then((res) => {
        setHealth(res);
        setLastChecked(new Date());
        setLoading(false);
      })
      .catch((err) => {
        setLoading(false);
        toastError(err instanceof Error ? err.message : "Failed to load health metrics");
      });
  }, [toastError]);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  const isDbOk = health?.database === "ok";
  const isCacheOk = health?.cache === "ok";
  const isCacheUnavailable = health?.cache === "unavailable";
  const errors24h = health?.errors_last_24h ?? 0;
  const isErrorsZero = errors24h === 0;

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="cerulean" className="space-y-8">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-6">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border bg-sand text-ink border-line mb-3 select-none">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-poppy" />
                <span>PLATFORM ADMIN</span>
              </div>
              <h1 className="font-display uppercase text-ink tracking-normal leading-[0.95] text-3xl sm:text-4xl md:text-5xl">
                HEALTH
              </h1>
              <p className="text-xs sm:text-sm text-muted mt-2 font-body font-normal">
                Subsystem operational statuses, database connectivity, and agent telemetry.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {lastChecked && (
                <span className="text-[11px] font-mono text-muted tabular-nums">
                  Checked: {lastChecked.toLocaleTimeString()}
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />}
                onClick={fetchHealth}
                disabled={loading}
              >
                Refresh
              </Button>
            </div>
          </div>

          {/* Privacy Notice */}
          <div className="p-4 rounded-[20px] bg-sand/40 border border-line flex items-center gap-3 text-xs text-muted">
            <ShieldCheck className="w-4 h-4 text-teal shrink-0" />
            <span className="font-body">
              <strong className="font-semibold text-ink uppercase tracking-wider font-mono mr-1">
                Zero Client Data Policy:
              </strong>
              Platform health metrics reflect service status codes, execution timestamps, and error counts only. Client data and query parameters are never logged or returned.
            </span>
          </div>

          {/* Primary Subsystem Status Cards (Green / Red) */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display uppercase text-xl text-ink leading-tight">
                CORE SUBSYSTEMS
              </h2>
              <span className="font-mono text-xs text-muted uppercase tracking-wider">
                Status Check
              </span>
            </div>

            {loading && !health ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Skeleton className="h-44 w-full rounded-[24px]" />
                <Skeleton className="h-44 w-full rounded-[24px]" />
                <Skeleton className="h-44 w-full rounded-[24px]" />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. Database Status Card */}
                <Card
                  className={`p-6 rounded-[24px] border shadow-card transition-all flex flex-col justify-between ${
                    isDbOk
                      ? "bg-sage-pale/60 border-sage/40 dark:bg-sage/15 dark:border-sage/30"
                      : "bg-wine/15 border-wine/40 dark:bg-wine/25 dark:border-wine/40"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-8 h-8 rounded-full border flex items-center justify-center ${
                            isDbOk
                              ? "bg-sage-pale text-ink border-sage/40"
                              : "bg-wine/20 text-wine border-wine/40"
                          }`}
                        >
                          <Database className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold tracking-[0.1em] uppercase text-ink font-body">
                          Database
                        </span>
                      </div>
                      <Badge variant={isDbOk ? "success" : "danger"} size="sm">
                        {isDbOk ? "[ ONLINE ]" : "[ OFFLINE ]"}
                      </Badge>
                    </div>

                    <div className="my-2">
                      <div className="text-2xl font-display uppercase tracking-normal text-ink">
                        {isDbOk ? "OPERATIONAL" : "DEGRADED"}
                      </div>
                      <p className="text-xs text-muted mt-1 font-body">
                        {isDbOk
                          ? "PostgreSQL database ping succeeded with healthy response latency."
                          : "Database connection failed or timed out during health check."}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-line/60 flex items-center gap-2 text-xs font-mono">
                    <span
                      className={`w-2 h-2 rounded-full inline-block ${
                        isDbOk ? "bg-sage animate-pulse" : "bg-wine"
                      }`}
                    />
                    <span className="text-muted">Target: Supabase Postgres</span>
                  </div>
                </Card>

                {/* 2. Cache / Redis Status Card */}
                <Card
                  className={`p-6 rounded-[24px] border shadow-card transition-all flex flex-col justify-between ${
                    isCacheOk
                      ? "bg-sage-pale/60 border-sage/40 dark:bg-sage/15 dark:border-sage/30"
                      : isCacheUnavailable
                      ? "bg-yellow/70 border-gold/40 dark:bg-yellow/20 dark:border-gold/30"
                      : "bg-wine/15 border-wine/40 dark:bg-wine/25 dark:border-wine/40"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-8 h-8 rounded-full border flex items-center justify-center ${
                            isCacheOk
                              ? "bg-sage-pale text-ink border-sage/40"
                              : isCacheUnavailable
                              ? "bg-yellow text-ink border-gold/40"
                              : "bg-wine/20 text-wine border-wine/40"
                          }`}
                        >
                          <Server className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold tracking-[0.1em] uppercase text-ink font-body">
                          Memory Cache
                        </span>
                      </div>
                      <Badge
                        variant={
                          isCacheOk
                            ? "success"
                            : isCacheUnavailable
                            ? "warning"
                            : "danger"
                        }
                        size="sm"
                      >
                        {isCacheOk
                          ? "[ ONLINE ]"
                          : isCacheUnavailable
                          ? "[ BYPASSED ]"
                          : "[ ERROR ]"}
                      </Badge>
                    </div>

                    <div className="my-2">
                      <div className="text-2xl font-display uppercase tracking-normal text-ink">
                        {isCacheOk
                          ? "OPERATIONAL"
                          : isCacheUnavailable
                          ? "UNAVAILABLE"
                          : "FAILED"}
                      </div>
                      <p className="text-xs text-muted mt-1 font-body">
                        {isCacheOk
                          ? "Redis key-value cache layer active and servicing queries."
                          : isCacheUnavailable
                          ? "Redis unavailable; application falling back to direct database queries."
                          : "Redis connection threw an error during health verification."}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-line/60 flex items-center gap-2 text-xs font-mono">
                    <span
                      className={`w-2 h-2 rounded-full inline-block ${
                        isCacheOk
                          ? "bg-sage animate-pulse"
                          : isCacheUnavailable
                          ? "bg-gold"
                          : "bg-wine"
                      }`}
                    />
                    <span className="text-muted">Target: Redis Cluster</span>
                  </div>
                </Card>

                {/* 3. 24h Error Rate Card */}
                <Card
                  className={`p-6 rounded-[24px] border shadow-card transition-all flex flex-col justify-between ${
                    isErrorsZero
                      ? "bg-sage-pale/60 border-sage/40 dark:bg-sage/15 dark:border-sage/30"
                      : "bg-wine/15 border-wine/40 dark:bg-wine/25 dark:border-wine/40"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-8 h-8 rounded-full border flex items-center justify-center ${
                            isErrorsZero
                              ? "bg-sage-pale text-ink border-sage/40"
                              : "bg-wine/20 text-wine border-wine/40"
                          }`}
                        >
                          <AlertTriangle className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold tracking-[0.1em] uppercase text-ink font-body">
                          24h Failures
                        </span>
                      </div>
                      <Badge
                        variant={isErrorsZero ? "success" : "danger"}
                        size="sm"
                      >
                        {isErrorsZero ? "[ CLEAN ]" : `[ ${errors24h} ERRORS ]`}
                      </Badge>
                    </div>

                    <div className="my-2">
                      <div className="text-3xl sm:text-4xl font-display uppercase tracking-normal text-ink tabular-nums leading-none">
                        {errors24h}
                      </div>
                      <p className="text-xs text-muted mt-2 font-body">
                        {isErrorsZero
                          ? "Zero agent execution failures recorded over the last 24 hours."
                          : `${errors24h} failed agent runs recorded in the past 24 hours.`}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-line/60 flex items-center gap-2 text-xs font-mono">
                    <span
                      className={`w-2 h-2 rounded-full inline-block ${
                        isErrorsZero ? "bg-sage" : "bg-wine animate-pulse"
                      }`}
                    />
                    <span className="text-muted">Window: Last 24 Hours</span>
                  </div>
                </Card>
              </div>
            )}
          </div>

          {/* Agent Status Cards Grid */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display uppercase text-xl text-ink leading-tight">
                  AGENT RUNTIME STATUS
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Most recent execution telemetry per agent engine.
                </p>
              </div>
              <Badge variant="cerulean" size="sm">
                [ {health?.agent_last_runs?.length || 0} AGENTS ]
              </Badge>
            </div>

            {loading && !health ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <Skeleton className="h-36 w-full rounded-[24px]" />
                <Skeleton className="h-36 w-full rounded-[24px]" />
                <Skeleton className="h-36 w-full rounded-[24px]" />
              </div>
            ) : !health?.agent_last_runs || health.agent_last_runs.length === 0 ? (
              <div className="p-8 rounded-[24px] bg-paper border border-line text-center text-muted font-mono text-xs uppercase tracking-wider">
                No recent agent executions recorded
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {health.agent_last_runs.map((agent) => {
                  const isCompleted = agent.last_status === "completed";
                  const isFailed = agent.last_status === "failed";
                  const isRunning = agent.last_status === "running";

                  return (
                    <Card
                      key={agent.agent_name}
                      className={`p-5 rounded-[24px] border shadow-card transition-all flex flex-col justify-between ${
                        isCompleted
                          ? "bg-paper border-line hover:border-sage/50"
                          : isFailed
                          ? "bg-wine/10 border-wine/30"
                          : isRunning
                          ? "bg-yellow/30 border-gold/40"
                          : "bg-paper border-line"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${
                              isCompleted
                                ? "bg-sage-pale/60 text-ink border-sage/40"
                                : isFailed
                                ? "bg-wine/20 text-wine border-wine/40"
                                : "bg-sand text-ink border-line"
                            }`}
                          >
                            <Cpu className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="font-semibold text-sm text-ink capitalize font-body leading-tight">
                              {agent.agent_name.replace(/_/g, " ")}
                            </h3>
                            <span className="font-mono text-[10px] text-muted uppercase tracking-wider">
                              Agent Engine
                            </span>
                          </div>
                        </div>

                        <Badge
                          variant={
                            isCompleted
                              ? "success"
                              : isFailed
                              ? "danger"
                              : isRunning
                              ? "pending"
                              : "default"
                          }
                          size="sm"
                        >
                          {agent.last_status
                            ? `[ ${agent.last_status.toUpperCase()} ]`
                            : "[ IDLE ]"}
                        </Badge>
                      </div>

                      <div className="pt-3 border-t border-line/60 flex items-center justify-between text-xs font-mono text-muted">
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-muted" />
                          Last Run:
                        </span>
                        <span className="tabular-nums font-medium text-ink">
                          {agent.last_run_at
                            ? new Date(agent.last_run_at).toLocaleString("en-US", {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "Never"}
                        </span>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
