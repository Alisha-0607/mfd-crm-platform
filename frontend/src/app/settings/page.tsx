"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { useTheme } from "@/components/layout/ThemeContext";
import { api } from "@/lib/api";
import { UserProfile, CommissionRule } from "@/types";
import {
  User,
  Sun,
  Moon,
  Percent,
  Edit2,
} from "lucide-react";

export default function SettingsPage() {
  const { theme, toggleTheme } = useTheme();
  const { error: toastError, success: toastSuccess } = useToast();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [loading, setLoading] = useState(true);

  // Edit rule modal
  const [editRule, setEditRule] = useState<CommissionRule | null>(null);
  const [upfrontPct, setUpfrontPct] = useState<number>(0);
  const [trailPct, setTrailPct] = useState<number>(0);
  const [clawbackDays, setClawbackDays] = useState<number>(365);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [savingRule, setSavingRule] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [profData, rulesData] = await Promise.all([
        api.get<UserProfile>("/v1/me"),
        api.get<CommissionRule[]>("/v1/commission-rules"),
      ]);
      setProfile(profData);
      setRules(rulesData || []);
    } catch (err: any) {
      toastError(err.message || "Failed to load settings data");
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openEditModal = (rule: CommissionRule) => {
    setEditRule(rule);
    setUpfrontPct(Number(rule.upfront_pct) || 0);
    setTrailPct(Number(rule.trail_pct_annual) || 0);
    setClawbackDays(Number(rule.clawback_window_days) || 365);
    setIsActive(rule.is_active);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRule) return;

    setSavingRule(true);
    try {
      const updated = await api.put<CommissionRule>(
        `/v1/commission-rules/${editRule.id}`,
        {
          upfront_pct: upfrontPct,
          trail_pct_annual: trailPct,
          clawback_window_days: clawbackDays,
          is_active: isActive,
        }
      );

      toastSuccess(`Commission rule for ${editRule.amc_code} updated!`);
      setRules((prev) =>
        prev.map((r) => (r.id === editRule.id ? updated : r))
      );
      setEditRule(null);
    } catch (err: any) {
      toastError(err.message || "Failed to update commission rule");
    } finally {
      setSavingRule(false);
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-5xl mx-auto">
          {/* Header */}
          <PageHeader
            title="Workspace Settings & Compliance Rules"
            subtitle="Manage your advisor profile, interface appearance, and distributor commission schedules by AMC."
          />

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Left Column: Profile & Theme (5 cols) */}
            <div className="md:col-span-5 space-y-5">
              {/* Profile Card */}
              <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
                <div className="flex items-center gap-2 mb-4">
                  <User className="w-4 h-4 text-purple" />
                  <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-muted">
                    Advisor Profile
                  </h3>
                </div>

                {loading || !profile ? (
                  <div className="space-y-3">
                    <div className="w-16 h-16 rounded-full bg-black/10 animate-pulse" />
                    <div className="h-4 w-40 bg-black/10 rounded animate-pulse" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-3.5">
                      <Avatar name={profile.full_name} size="lg" />
                      <div>
                        <h4 className="font-heading font-bold text-sm text-ink">
                          {profile.full_name}
                        </h4>
                        <p className="text-xs text-muted font-medium">
                          {profile.email}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t-[1.5px] border-border/10 space-y-2 text-xs font-medium">
                      <div className="flex justify-between py-1">
                        <span className="text-muted">Distributor Role</span>
                        <Badge variant="purple" size="sm">
                          {profile.role}
                        </Badge>
                      </div>
                      <div className="flex justify-between py-1">
                        <span className="text-muted">Advisor ID</span>
                        <span className="font-mono text-[11px] text-ink font-bold">
                          {profile.id.substring(0, 13)}...
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              {/* Theme Preferences Card */}
              <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
                <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-muted mb-3">
                  Theme & Display Appearance
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => theme !== "light" && toggleTheme()}
                    className={`p-3.5 rounded-[16px] border-[1.5px] text-center transition-all ${
                      theme === "light"
                        ? "border-border bg-page font-bold text-ink shadow-xs"
                        : "border-border/20 hover:border-border text-muted"
                    }`}
                  >
                    <Sun className="w-5 h-5 mx-auto mb-1.5 text-warning" />
                    <span className="text-xs">Light Lavender</span>
                  </button>

                  <button
                    onClick={() => theme !== "dark" && toggleTheme()}
                    className={`p-3.5 rounded-[16px] border-[1.5px] text-center transition-all ${
                      theme === "dark"
                        ? "border-border bg-black/40 font-bold text-white shadow-xs"
                        : "border-border/20 hover:border-border text-muted"
                    }`}
                  >
                    <Moon className="w-5 h-5 mx-auto mb-1.5 text-purple" />
                    <span className="text-xs">Dark Neutral</span>
                  </button>
                </div>
              </Card>
            </div>

            {/* Right Column: Commission Rules Editor (7 cols) */}
            <div className="md:col-span-7">
              <Card className="p-6 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Percent className="w-4 h-4 text-purple" />
                    <h3 className="text-xs font-heading font-bold uppercase tracking-wider text-muted">
                      AMC Commission Rules Editor
                    </h3>
                  </div>
                  <Badge variant="default" size="sm">
                    {rules.length} Rules Active
                  </Badge>
                </div>

                <p className="text-xs text-muted mb-4 font-medium leading-relaxed">
                  Define upfront brokerage percentage, annual trail accrual rate, and clawback windows used by AgentAuditor during statement reconciliation.
                </p>

                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 bg-black/5 rounded-[14px] animate-pulse" />
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="p-3.5 rounded-[14px] bg-black/[0.02] dark:bg-white/[0.02] border-[1.5px] border-border/20 flex items-center justify-between hover:border-border transition-colors"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-heading font-bold text-sm text-ink">
                              {rule.amc_code}
                            </span>
                            <Badge variant={rule.is_active ? "success" : "default"} size="sm">
                              {rule.is_active ? "Active" : "Inactive"}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-muted mt-1 font-medium">
                            <span>Upfront: {(Number(rule.upfront_pct) * 100).toFixed(2)}%</span>
                            <span>•</span>
                            <span>Trail: {(Number(rule.trail_pct_annual) * 100).toFixed(2)}% p.a.</span>
                            <span>•</span>
                            <span>Clawback: {rule.clawback_window_days}d</span>
                          </div>
                        </div>

                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Edit2 className="w-3.5 h-3.5" />}
                          onClick={() => openEditModal(rule)}
                        >
                          Edit
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>

        {/* Edit Rule Modal */}
        <Dialog
          open={!!editRule}
          onClose={() => setEditRule(null)}
          title={`Edit Commission Schedule: ${editRule?.amc_code}`}
          description="Updates apply immediately to all upcoming statement audits for this Asset Management Company."
          maxWidth="sm"
        >
          {editRule && (
            <form onSubmit={handleSaveRule} className="space-y-4 mt-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Upfront Commission Rate (Decimal, e.g. 0.0075 for 0.75%)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={upfrontPct}
                  onChange={(e) => setUpfrontPct(parseFloat(e.target.value) || 0)}
                  className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border text-ink font-mono font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Annual Trail Rate (Decimal, e.g. 0.0065 for 0.65%)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={trailPct}
                  onChange={(e) => setTrailPct(parseFloat(e.target.value) || 0)}
                  className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border text-ink font-mono font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">
                  Clawback Window (Days)
                </label>
                <input
                  type="number"
                  required
                  value={clawbackDays}
                  onChange={(e) => setClawbackDays(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border text-ink font-mono font-medium focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-[1.5px] border-border text-purple focus:ring-purple h-4 w-4"
                />
                <label htmlFor="isActive" className="text-xs font-bold text-ink">
                  Rule Active for Reconciliation
                </label>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditRule(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={savingRule}
                >
                  Save Schedule
                </Button>
              </div>
            </form>
          )}
        </Dialog>
      </AppShell>
    </AuthGuard>
  );
}
