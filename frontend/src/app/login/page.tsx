"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { api, API_BASE_URL, clearAllCache, clearTokenCache } from "@/lib/api";
import { normalizeRole, ROLE_HOME } from "@/hooks/useProfile";
import { UserProfile } from "@/types";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { APP_NAME, TAGLINE } from "@/config/brand";
import { TiltedCard, ArchFrame } from "@/components/ui/Art";
import { Lock, Mail, ArrowRight, ShieldCheck, Building2 } from "lucide-react";

type LoginRoleChoice = "Advisor" | "Client" | "Firm";

const ROLE_OPTIONS: LoginRoleChoice[] = ["Advisor", "Client", "Firm"];

const ROLE_MATCHERS: Record<LoginRoleChoice, ReadonlySet<string>> = {
  Advisor: new Set(["solo", "rm", "branch_head"]),
  Firm: new Set(["firm_admin", "ops", "compliance", "platform_admin", "admin"]),
  Client: new Set(["client"]),
};

const MIN_PASSWORD_LENGTH = 10;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function matchesRoleChoice(choice: LoginRoleChoice, rawRole: string | null | undefined): boolean {
  if (!rawRole) return false;
  return ROLE_MATCHERS[choice].has(rawRole.toLowerCase());
}

async function fetchRoleWithToken(accessToken: string): Promise<UserProfile | null> {
  const res = await fetch(`${API_BASE_URL}/v1/me`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Role check failed (${res.status})`);
  }
  const data = (await res.json()) as UserProfile | null;
  if (!data || !data.role) {
    return null;
  }
  return data;
}

export default function LoginPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [roleChoice, setRoleChoice] = useState<LoginRoleChoice>("Advisor");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [firmName, setFirmName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isClientSignupDisabled = mode === "signup" && roleChoice === "Client";

  const handleModeChange = (nextMode: "signin" | "signup") => {
    setMode(nextMode);
    setFormError(null);
  };

  const handleRoleChoiceChange = (nextRole: LoginRoleChoice) => {
    setRoleChoice(nextRole);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isClientSignupDisabled) return;

    setFormError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      const msg = "Please enter a valid email address.";
      setFormError(msg);
      toastError(msg);
      return;
    }

    if (!password) {
      const msg = "Please enter both email and password.";
      setFormError(msg);
      toastError(msg);
      return;
    }

    if (mode === "signup" && password.length < MIN_PASSWORD_LENGTH) {
      const msg = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
      setFormError(msg);
      toastError(msg);
      return;
    }

    if (mode === "signup" && roleChoice === "Firm" && !firmName.trim()) {
      const msg = "Please enter your firm name.";
      setFormError(msg);
      toastError(msg);
      return;
    }

    setLoading(true);
    try {
      if (mode === "signin") {
        clearTokenCache();
        clearAllCache();

        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) throw error;

        const accessToken = data.session?.access_token;
        if (!accessToken) {
          const msg = "Could not verify your account, try again";
          setFormError(msg);
          toastError(msg);
          return;
        }

        let profile: UserProfile | null = null;
        try {
          profile = await fetchRoleWithToken(accessToken);
        } catch {
          profile = null;
        }

        if (!profile?.role) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          try {
            profile = await fetchRoleWithToken(accessToken);
          } catch {
            profile = null;
          }
        }

        if (!profile?.role) {
          await supabase.auth.signOut();
          clearTokenCache();
          clearAllCache();
          const msg = "Could not verify your account, try again";
          setFormError(msg);
          toastError(msg);
          return;
        }

        if (!matchesRoleChoice(roleChoice, profile.role)) {
          await supabase.auth.signOut();
          clearTokenCache();
          clearAllCache();
          const msg = `This account is not a ${roleChoice} account. Pick the right role.`;
          setFormError(msg);
          toastError(msg);
          return;
        }

        if (data.user?.user_metadata?.must_change_password) {
          toastSuccess("Please set a new password to continue.");
          router.push("/set-password");
          return;
        }

        const role = normalizeRole(profile?.role);
        const destination = role ? ROLE_HOME[role] : ROLE_HOME.staff;
        toastSuccess("Welcome back!");
        router.push(destination);
      } else if (roleChoice === "Firm") {
        const { data: signUpData, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim() || trimmedEmail.split("@")[0],
            },
          },
        });
        if (error) throw error;
        clearTokenCache();

        if (!signUpData.session) {
          throw new Error("Please verify your email before completing firm registration.");
        }

        await api.post("/v1/auth/register-firm", {
          firm_name: firmName.trim(),
          full_name: fullName.trim() || undefined,
        });

        toastSuccess("Firm account created successfully!");
        router.push("/dashboard");
      } else {
        const { error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim() || trimmedEmail.split("@")[0],
            },
          },
        });
        if (error) throw error;
        toastSuccess("Account created successfully!");
        router.push("/dashboard");
      }
    } catch (err: any) {
      const msg = err?.message || "Authentication failed";
      setFormError(msg);
      toastError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-page dark:bg-page transition-colors flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
      <div className="w-full max-w-5xl mx-auto flex flex-col md:flex-row gap-6 md:gap-8 items-stretch justify-center">
        {/* Left half: Gradient #5C1118 -> #D7261E -> #F28C28 with a TiltedCard, arch frame, Pinyon Script tagline */}
        <div className="w-full md:w-1/2 flex flex-col">
          <div
            className="flex-1 rounded-[32px] p-6 sm:p-10 flex flex-col justify-between relative overflow-hidden shadow-card min-h-[380px] md:min-h-[520px]"
            style={{
              background: "linear-gradient(135deg, #5C1118 0%, #D7261E 50%, #F28C28 100%)",
            }}
          >
            {/* Header branding */}
            <div className="relative z-10">
              <h1 className="text-4xl sm:text-5xl font-display uppercase tracking-normal text-cream leading-tight">
                {APP_NAME}
              </h1>

              {/* Pinyon Script tagline */}
              <p className="font-script text-2xl sm:text-3xl !text-[#FFF8E7] mt-2 leading-snug">
                {TAGLINE}
              </p>
            </div>

            {/* Visual center: Arch frame + TiltedCard */}
            <div className="relative z-10 my-6 flex items-center justify-center">
              <div className="relative w-full max-w-xs">
                {/* Arch frame behind/beside card */}
                <div className="absolute -top-6 -left-4 opacity-40 pointer-events-none select-none">
                  <ArchFrame size={80} color="var(--paper)" />
                </div>

                <TiltedCard
                  label="ADVISOR OS · ACTIVE"
                  className="bg-paper/95 dark:bg-paper/95 text-ink shadow-2xl backdrop-blur-sm"
                >
                  <div className="space-y-2 font-mono text-xs">
                    <div className="flex justify-between border-b border-line pb-1.5">
                      <span className="text-muted">RECONCILIATION</span>
                      <span className="text-ink font-semibold">AUTONOMOUS</span>
                    </div>
                    <div className="flex justify-between border-b border-line pb-1.5">
                      <span className="text-muted">ENCRYPTION</span>
                      <span className="text-ink font-semibold">256-BIT AES</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">COMPLIANCE</span>
                      <span className="text-sage font-semibold">AMFI / SEBI</span>
                    </div>
                  </div>
                </TiltedCard>
              </div>
            </div>

            {/* Bottom footnote */}
            <div className="relative z-10 pt-4 border-t border-cream/20 text-xs font-mono uppercase tracking-wider text-cream/70 flex items-center justify-between">
              <span>Solo Advisor Workspace</span>
              <span>v1.0 Production</span>
            </div>
          </div>
        </div>

        {/* Right half: Paper form card (outlined inputs, poppy pill submit) */}
        <div className="w-full md:w-1/2 flex flex-col justify-center">
          <div className="p-6 sm:p-10 rounded-[32px] border border-line shadow-card bg-paper dark:bg-paper flex flex-col justify-between">
            <div>
              {/* Mode switch */}
              <div className="flex rounded-full bg-sand/70 p-1 mb-6 border border-line">
                <button
                  type="button"
                  onClick={() => handleModeChange("signin")}
                  className={`flex-1 py-2 text-xs font-semibold uppercase tracking-wider rounded-full transition-all ${
                    mode === "signin"
                      ? "bg-ink text-paper shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange("signup")}
                  className={`flex-1 py-2 text-xs font-semibold uppercase tracking-wider rounded-full transition-all ${
                    mode === "signup"
                      ? "bg-ink text-paper shadow-sm"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="mb-6">
                <h2 className="text-2xl font-display uppercase tracking-normal text-ink">
                  {mode === "signin"
                    ? "Sign in to Anvesh"
                    : roleChoice === "Firm"
                    ? "Register Firm"
                    : roleChoice === "Client"
                    ? "Client Account"
                    : "Register Advisor"}
                </h2>
                <p className="text-xs text-muted font-body mt-1">
                  {mode === "signin"
                    ? "Advisors, clients and administrators use the same login."
                    : roleChoice === "Firm"
                    ? "Create a firm workspace and become its administrator."
                    : roleChoice === "Client"
                    ? "Client portal access is provisioned by your advisor."
                    : "Create a verified solo advisor workspace."}
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-role-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
                  >
                    {mode === "signin" ? "I am signing in as" : "Create account as"}
                  </label>
                  <select
                    id="login-role-select"
                    value={roleChoice}
                    onChange={(e) => handleRoleChoiceChange(e.target.value as LoginRoleChoice)}
                    className="w-full px-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                  >
                    {ROLE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                {isClientSignupDisabled && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-line bg-sand/50 px-4 py-3 text-xs text-ink leading-relaxed"
                  >
                    Client accounts are created by your advisor. Ask them for a temporary password, then use Sign in.
                  </div>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-poppy/40 bg-poppy/10 px-4 py-3 text-xs text-poppy font-medium"
                  >
                    {formError}
                  </div>
                )}

                {mode === "signup" && roleChoice === "Firm" && (
                  <div>
                    <label
                      htmlFor="login-firm-name"
                      className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
                    >
                      Firm Name
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                      <input
                        id="login-firm-name"
                        type="text"
                        required
                        disabled={isClientSignupDisabled}
                        value={firmName}
                        onChange={(e) => setFirmName(e.target.value)}
                        placeholder="e.g. Acme Wealth Advisors"
                        className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                )}

                {mode === "signup" && (
                  <div>
                    <label
                      htmlFor="login-full-name"
                      className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="login-full-name"
                      type="text"
                      required={!isClientSignupDisabled}
                      disabled={isClientSignupDisabled}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ramesh Sharma"
                      className="w-full px-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      disabled={isClientSignupDisabled}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="advisor@brokerage.com"
                      className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                    <input
                      id="login-password"
                      type="password"
                      required
                      minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined}
                      disabled={isClientSignupDisabled}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                  </div>
                  {mode === "signin" && (
                    <p className="mt-2 text-xs text-muted text-right">
                      Forgot your password? Ask your advisor for a new temporary password.
                    </p>
                  )}
                </div>

                {/* Poppy pill submit */}
                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={loading}
                    disabled={isClientSignupDisabled}
                    className="w-full rounded-full shadow-sm bg-poppy text-cream hover:bg-poppy-hover uppercase tracking-wider text-xs font-semibold py-3"
                    icon={<ArrowRight className="w-4 h-4" />}
                    iconPosition="right"
                  >
                    {mode === "signin"
                      ? "Sign In to Workspace"
                      : roleChoice === "Firm"
                      ? "Register Firm"
                      : "Register as Advisor"}
                  </Button>
                </div>
              </form>
            </div>

            <div className="mt-8 pt-5 border-t border-line flex items-center justify-center gap-1.5 text-[11px] text-muted font-mono uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-sage" />
              <span>Single-tenant safe environment</span>
            </div>
          </div>

          <div className="mt-5 text-center">
            <Link
              href="/"
              className="text-xs font-mono uppercase tracking-wider text-muted hover:text-ink underline transition-colors"
            >
              ← Back to homepage
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
