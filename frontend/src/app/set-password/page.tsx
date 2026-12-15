"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { api } from "@/lib/api";
import { normalizeRole, ROLE_HOME } from "@/hooks/useProfile";
import { UserProfile } from "@/types";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { APP_NAME } from "@/config/brand";
import { Lock, ArrowRight, ShieldCheck } from "lucide-react";

const MIN_PASSWORD_LENGTH = 10;

export default function SetPasswordPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [checkingSession, setCheckingSession] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      if (session) {
        setHasSession(true);
      }
      setCheckingSession(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setHasSession(!!session);
      setCheckingSession(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    setFormError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFormError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password,
        data: { must_change_password: false },
      });
      if (error) throw error;

      let destination = ROLE_HOME.staff;
      try {
        const profile = await api.get<UserProfile>("/v1/me");
        const role = normalizeRole(profile?.role);
        if (role) {
          destination = ROLE_HOME[role];
        }
      } catch {
        // Fallback to default home; AuthGuard will route appropriately
      }

      toastSuccess("Password updated successfully.");
      router.replace(destination);
    } catch (err: any) {
      const msg = err?.message || "Failed to update password.";
      setFormError(msg);
      toastError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-page dark:bg-page transition-colors flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
      <div className="w-full max-w-md mx-auto">
        <div className="p-6 sm:p-10 rounded-[32px] border border-line shadow-card bg-paper dark:bg-paper">
          <div className="mb-6">
            <span className="text-[11px] font-mono uppercase tracking-wider text-muted">
              {APP_NAME}
            </span>
            <h1 className="text-2xl font-display uppercase tracking-normal text-ink mt-1">
              Set Your Password
            </h1>
            <p className="text-xs text-muted font-body mt-1">
              Choose a password of at least {MIN_PASSWORD_LENGTH} characters to activate your account.
            </p>
          </div>

          {checkingSession ? (
            <div className="py-10 flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-muted">Checking session...</span>
            </div>
          ) : !hasSession ? (
            <div className="space-y-4">
              <div className="p-4 rounded-[18px] bg-wine/10 border border-wine/30 text-xs text-wine">
                Please sign in with your temporary password to set a new password.
              </div>
              <Link
                href="/login"
                className="block w-full text-center py-3 rounded-full bg-poppy text-cream hover:bg-poppy-hover uppercase tracking-wider text-xs font-semibold transition-colors"
              >
                Back to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                  <input
                    type="password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 10 characters"
                    className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                  <input
                    type="password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-xs text-wine font-medium">{formError}</p>
              )}

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={saving}
                  className="w-full rounded-full shadow-sm bg-poppy text-cream hover:bg-poppy-hover uppercase tracking-wider text-xs font-semibold py-3"
                  icon={<ArrowRight className="w-4 h-4" />}
                  iconPosition="right"
                >
                  Save Password &amp; Continue
                </Button>
              </div>
            </form>
          )}

          <div className="mt-8 pt-5 border-t border-line flex items-center justify-center gap-1.5 text-[11px] text-muted font-mono uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5 text-sage" />
            <span>Encrypted session</span>
          </div>
        </div>
      </div>
    </div>
  );
}
