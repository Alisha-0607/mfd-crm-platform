"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useTheme } from "@/components/layout/ThemeContext";
import { api } from "@/lib/api";
import { UserProfile, CommissionRule } from "@/types";
import {
  Settings,
  User,
  Sun,
  Moon,
  Percent,
  Edit2,
  Check,
  ShieldCheck,
  Building,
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
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight flex items-center gap-2">
              <Settings className="w-5 h-5 text-plum dark:text-rose" />
              <span>Workspace Settings & Compliance Rules</span>
            </h2>
            <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
              Manage your advisor profile, interface appearance, and distributor commission schedules by AMC.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Left Column: Profile & Theme (5 cols) */}
            <div className="md:col-span-5 space-y-5">
              {/* Profile Card */}
              <Card className="p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-soft">
                <div className="flex items-center gap-2 mb-4">
                  <User className="w-4 h-4 text-plum dark:text-rose" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                    Advisor Profile
                  </h3>
                </div>

                {loading || !profile ? (
                  <div className="space-y-3">
                    <div className="w-16 h-16 rounded-full bg-plum/10 animate-pulse" />
                    <div className="h-4 w-40 bg-plum/10 rounded animate-pulse" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-3.5">
                      <Avatar name={profile.full_name} size="lg" />
                      <div>
                        <h4 className="font-bold text-sm text-ink dark:text-cream">
                          {profile.full_name}
                        </h4>
                        <p className="text-xs text-mauve dark:text-rose/70">
                          {profile.email}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-plum/5 space-y-2 text-xs">
                      <div className="flex justify-between py-1">
                        <span className="text-mauve dark:text-rose/80">Distributor Role</span>
                        <Badge variant="rose" size="sm">
                          {profile.role}
                        </Badge>
                      </div>
                      <div className="flex justify-between py-1">
                        <span className="text-mauve dark:text-rose/80">Advisor ID</span>
                        <span className="font-mono text-[11px] text-ink dark:text-cream">
                          {profile.id.substring(0, 13)}...
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              {/* Theme Preferences Card */}
              <Card className="p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-soft">
                <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose mb-3">
                  Theme & Display Appearance
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => theme !== "light" && toggleTheme()}
                    className={`p-3.5 rounded-2xl border text-center transition-all ${
                      theme === "light"
                        ? "border-plum bg-cream-light font-bold text-ink shadow-xs"
                        : "border-plum/10 hover:border-plum/30 text-mauve"
                    }`}
                  >
                    <Sun className="w-5 h-5 mx-auto mb-1.5 text-warning-dark" />
                    <span className="text-xs">Light Cream</span>
                  </button>

                  <button
                    onClick={() => theme !== "dark" && toggleTheme()}
                    className={`p-3.5 rounded-2xl border text-center transition-all ${
                      theme === "dark"
                        ? "border-rose bg-indigo-card font-bold text-cream shadow-xs"
                        : "border-plum/10 hover:border-plum/30 text-mauve"
                    }`}
                  >
                    <Moon className="w-5 h-5 mx-auto mb-1.5 text-rose" />
                    <span className="text-xs">Midnight Ink</span>
                  </button>
                </div>
              </Card>
            </div>

            {/* Right Column: Commission Rules Editor (7 cols) */}
            <div className="md:col-span-7">
              <Card className="p-6 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-soft">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Percent className="w-4 h-4 text-plum dark:text-rose" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                      AMC Commission Rules Editor
                    </h3>
                  </div>
                  <Badge variant="default" size="sm">
                    {rules.length} Rules Active
                  </Badge>
                </div>

                <p className="text-xs text-mauve dark:text-rose/80 mb-4">
                  Define upfront brokerage percentage, annual trail accrual rate, and clawback windows used by AgentAuditor during statement reconciliation.
                </p>

                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 bg-plum/5 rounded-2xl animate-pulse" />
                    ))}
                  </div>
                ) : rules.length === 0 ? (
                  <div className="p-6 text-center text-xs text-mauve">
                    No commission rules configured.
                  </div>
                ) : (
                  <div className="divide-y divide-plum/5 dark:divide-rose/5">
                    {rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="py-3.5 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-ink dark:text-cream">
                              {rule.amc_code}
                            </span>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                rule.is_active
                                  ? "bg-success-light text-success"
                                  : "bg-danger-light text-danger"
                              }`}
                            >
                              {rule.is_active ? "Active" : "Inactive"}
                            </span>
                          </div>
                          <div className="text-[11px] text-mauve dark:text-rose/70 mt-1 flex gap-3">
                            <span>Upfront: {rule.upfront_pct}%</span>
                            <span>Trail: {rule.trail_pct_annual}% / yr</span>
                            <span>Clawback: {rule.clawback_window_days}d</span>
                          </div>
                        </div>

                        <Button
                          variant="ghost"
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

        {/* Edit Commission Rule Dialog */}
        <Dialog
          open={!!editRule}
          onClose={() => setEditRule(null)}
          title={`Edit Commission Schedule: ${editRule?.amc_code}`}
          description="Updates apply immediately to subsequent statement ingestion audits."
        >
          {editRule && (
            <form onSubmit={handleSaveRule} className="space-y-4 mt-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                    Upfront Rate (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    value={upfrontPct}
                    onChange={(e) => setUpfrontPct(parseFloat(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                    Annual Trail Rate (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    value={trailPct}
                    onChange={(e) => setTrailPct(parseFloat(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                  Clawback Window (Days)
                </label>
                <input
                  type="number"
                  min="0"
                  max="3650"
                  required
                  value={clawbackDays}
                  onChange={(e) => setClawbackDays(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="ruleActive"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded text-plum focus:ring-plum"
                />
                <label htmlFor="ruleActive" className="text-xs text-ink dark:text-cream font-medium">
                  Rule is active for automated ledger matching
                </label>
              </div>

              <div className="pt-3 flex justify-end gap-2">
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
                  icon={<Check className="w-3.5 h-3.5" />}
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
