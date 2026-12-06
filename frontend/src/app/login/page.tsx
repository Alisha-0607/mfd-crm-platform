"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { APP_NAME, TAGLINE } from "@/config/brand";
import { TiltedCard, ArchFrame } from "@/components/ui/Art";
import { Lock, Mail, ArrowRight, ShieldCheck, Sparkles } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toastError("Please enter both email and password.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        toastSuccess("Welcome back!");
        router.push("/dashboard");
      } else {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || email.split("@")[0],
            },
          },
        });
        if (error) throw error;
        toastSuccess("Account created successfully!");
        router.push("/dashboard");
      }
    } catch (err: any) {
      toastError(err.message || "Authentication failed");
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
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cream/15 backdrop-blur-md border border-cream/20 text-xs font-mono uppercase tracking-wider text-cream mb-4">
                <Sparkles className="w-3.5 h-3.5 text-yellow" />
                <span>[ VERIFIED ADVISORY ENGINE ]</span>
              </div>

              <h1 className="text-4xl sm:text-5xl font-display uppercase tracking-normal text-cream leading-tight">
                {APP_NAME}
              </h1>

              {/* Pinyon Script tagline */}
              <p className="font-script text-2xl sm:text-3xl text-cream/90 mt-2 leading-snug">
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
                  label="[ ADVISOR OS · ACTIVE ]"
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
                  onClick={() => setMode("signin")}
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
                  onClick={() => setMode("signup")}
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
                  {mode === "signin" ? "Welcome Back" : "Register Advisor"}
                </h2>
                <p className="text-xs text-muted font-body mt-1">
                  {mode === "signin"
                    ? "Enter your credentials to access your autonomous practice."
                    : "Create a verified solo advisor workspace."}
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === "signup" && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ramesh Sharma"
                      className="w-full px-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="advisor@brokerage.com"
                      className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-muted mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-muted absolute left-4 top-3.5" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-11 pr-4 py-3 rounded-full text-sm bg-paper dark:bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-colors"
                    />
                  </div>
                </div>

                {/* Poppy pill submit */}
                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={loading}
                    className="w-full rounded-full shadow-sm bg-poppy text-cream hover:bg-poppy-hover uppercase tracking-wider text-xs font-semibold py-3"
                    icon={<ArrowRight className="w-4 h-4" />}
                    iconPosition="right"
                  >
                    {mode === "signin"
                      ? "Sign In to Workspace"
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
