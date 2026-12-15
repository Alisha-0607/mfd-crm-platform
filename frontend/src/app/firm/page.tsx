"use client";

import React, { useEffect, useState } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { GlassCard } from "@/components/ui/GlassCard";
import { StatStrip } from "@/components/ui/StatStrip";
import { RowTable, RowTableColumn } from "@/components/ui/RowTable";
import { Badge } from "@/components/ui/Badge";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { useProfile } from "@/hooks/useProfile";
import { api, formatErrorDetail } from "@/lib/api";
import { FirmAdvisorOverview, FirmOverviewResponse } from "@/types";
import { Building2, ShieldAlert } from "lucide-react";

const FIRM_ROLES = new Set(["firm_admin", "ops", "compliance"]);

function formatCurrency(val: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function getRoleBadgeVariant(role: string) {
  const norm = role.toLowerCase();
  if (norm === "firm_admin") return "info" as const;
  if (norm === "ops") return "success" as const;
  if (norm === "compliance") return "warning" as const;
  return "default" as const;
}

export default function FirmPage() {
  const { error: toastError } = useToast();
  const { profile, loading: profileLoading } = useProfile();

  const [data, setData] = useState<FirmOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const rawRole = (profile?.role || "").toLowerCase();
  const hasFirmAccess = FIRM_ROLES.has(rawRole);

  useEffect(() => {
    if (profileLoading) return;
    if (!hasFirmAccess) {
      setForbidden(true);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setForbidden(false);

    api
      .get<FirmOverviewResponse>("/v1/firm/overview")
      .then((res) => {
        if (!isMounted) return;
        setData(res);
        setLoading(false);
      })
      .catch((err: any) => {
        if (!isMounted) return;
        if (err?.status === 403) {
          setForbidden(true);
        } else {
          toastError(formatErrorDetail(err, "Failed to load firm overview"));
        }
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [profileLoading, hasFirmAccess, toastError]);

  const columns: RowTableColumn<FirmAdvisorOverview>[] = [
    {
      key: "name",
      header: "Advisor",
      render: (row) => (
        <span className="font-semibold text-ink">{row.name || "Unnamed Advisor"}</span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (row) => (
        <Badge variant={getRoleBadgeVariant(row.role)} size="sm">
          {row.role}
        </Badge>
      ),
    },
    {
      key: "client_count",
      header: "Clients",
      render: (row) => (
        <span className="font-mono tabular-nums text-ink">{row.client_count}</span>
      ),
    },
    {
      key: "total_aum",
      header: "Total AUM",
      render: (row) => (
        <span className="font-semibold tabular-nums text-ink">
          {formatCurrency(row.total_aum)}
        </span>
      ),
    },
    {
      key: "commission_this_month",
      header: "Commission (This Month)",
      render: (row) => (
        <span className="font-semibold tabular-nums text-ink">
          {formatCurrency(row.commission_this_month)}
        </span>
      ),
    },
  ];

  const totals = data?.totals ?? {
    advisor_count: 0,
    client_count: 0,
    total_aum: 0,
    commission_this_month: 0,
  };

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="cerulean" className="space-y-6 max-w-6xl mx-auto">
          <HeroHeader
            compact
            align="left"
            badge="Firm Overview"
            title={
              data?.firm_name ? (
                <>
                  {data.firm_name}{" "}
                  <span className="font-script text-poppy lowercase">overview</span>
                </>
              ) : (
                <>
                  FIRM <span className="font-script text-poppy lowercase">overview</span>
                </>
              )
            }
            subtitle="Read-only firm-wide summary of advisors, client coverage, assets under management, and monthly commissions."
          />

          {forbidden ? (
            <EmptyState
              icon={<ShieldAlert className="w-6 h-6 text-wine" />}
              title="Access restricted"
              description="Firm overview is available only to firm_admin, ops, and compliance roles."
            />
          ) : (
            <>
              <GlassCard className="p-4 sm:p-6 overflow-hidden">
                <StatStrip
                  items={[
                    {
                      label: "Advisors",
                      value: loading ? "—" : totals.advisor_count,
                    },
                    {
                      label: "Total Clients",
                      value: loading ? "—" : totals.client_count,
                    },
                    {
                      label: "Total AUM",
                      value: loading ? "—" : formatCurrency(totals.total_aum),
                    },
                    {
                      label: "Commission (This Month)",
                      value: loading
                        ? "—"
                        : formatCurrency(totals.commission_this_month),
                    },
                  ]}
                />
              </GlassCard>

              <GlassCard className="p-4 sm:p-6">
                {loading ? (
                  <TableSkeleton rows={5} cols={5} />
                ) : !data || data.advisors.length === 0 ? (
                  <EmptyState
                    icon={<Building2 className="w-6 h-6 text-muted" />}
                    title="No advisors in firm"
                    description="No accessible advisors were found for this firm."
                  />
                ) : (
                  <RowTable columns={columns} data={data.advisors} />
                )}
              </GlassCard>
            </>
          )}
        </div>
      </AppShell>
    </AuthGuard>
  );
}
