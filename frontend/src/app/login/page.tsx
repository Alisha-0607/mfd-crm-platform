"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { PiggyBankIllustration } from "@/components/ui/Illustrations";
import { APP_NAME, TAGLINE } from "@/config/brand";
import { Lock, Mail, ArrowRight, ShieldCheck } from "lucide-react";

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
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-page dark:bg-page transition-colors">
      {/* Brand header */}
      <div className="text-center mb-6 flex flex-col items-center">
        <div className="mb-2">
          <PiggyBankIllustration size={68} />
        </div>
        <h1 className="text-2xl sm:text-3xl font-heading font-bold tracking-tight text-ink dark:text-ink">
          {APP_NAME}
        </h1>
        <p className="text-xs text-muted dark:text-muted mt-1 max-w-sm font-medium">
          {TAGLINE}
        </p>
      </div>

      {/* Auth Card: Centered outlined card with piggy bank */}
      <Card className="w-full max-w-md p-7 sm:p-8 border-[1.5px] border-border dark:border-border-card shadow-sm bg-surface dark:bg-surface rounded-[20px]">
        <div className="flex rounded-full bg-black/5 dark:bg-white/5 p-1 mb-6 border-[1.5px] border-border dark:border-border-card">
          <button
            type="button"
            onClick={() => setMode("signin")}
            className={`flex-1 py-1.5 text-xs font-bold rounded-full transition-all ${
              mode === "signin"
                ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`flex-1 py-1.5 text-xs font-bold rounded-full transition-all ${
              mode === "signup"
                ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] shadow-xs"
                : "text-muted hover:text-ink"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <label className="block text-xs font-bold text-ink dark:text-ink mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ramesh Sharma"
                  className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple font-medium"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-ink dark:text-ink mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-muted absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="advisor@brokerage.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple font-medium"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-ink dark:text-ink mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-muted absolute left-3.5 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple font-medium"
              />
            </div>
          </div>

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              className="w-full"
              icon={<ArrowRight className="w-4 h-4" />}
              iconPosition="right"
            >
              {mode === "signin" ? "Sign In to Workspace" : "Register as Advisor"}
            </Button>
          </div>
        </form>

        <div className="mt-6 pt-5 border-t-[1.5px] border-border dark:border-border-card flex items-center justify-center gap-1.5 text-[11px] text-muted font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-success" />
          <span>Role auto-assigned as Solo Advisor. Demo safe environment.</span>
        </div>
      </Card>

      <div className="mt-6 text-center">
        <a
          href="/landing.html"
          className="text-xs text-muted hover:text-ink underline transition-colors font-medium"
        >
          ← Back to overview landing page
        </a>
      </div>
    </div>
  );
}
