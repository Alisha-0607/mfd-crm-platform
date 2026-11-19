"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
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
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-cream-page dark:bg-ink">
      {/* Brand header */}
      <div className="text-center mb-8">
        <div className="inline-flex w-12 h-12 rounded-full bg-gradient-to-tr from-indigo to-plum items-center justify-center text-cream font-black text-xl mb-3 shadow-md">
          MF
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-ink dark:text-cream">
          {APP_NAME}
        </h1>
        <p className="text-xs text-mauve dark:text-rose/80 mt-1 max-w-sm">
          {TAGLINE}
        </p>
      </div>

      {/* Auth Card */}
      <Card className="w-full max-w-md p-7 sm:p-8 border border-plum/15 dark:border-rose/15 shadow-card bg-white dark:bg-indigo-surface">
        <div className="flex rounded-full bg-cream-light/70 dark:bg-plum/30 p-1 mb-6 border border-plum/10 dark:border-rose/15">
          <button
            type="button"
            onClick={() => setMode("signin")}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-all ${
              mode === "signin"
                ? "bg-ink text-cream shadow-xs dark:bg-plum dark:text-cream"
                : "text-mauve hover:text-ink dark:text-rose/80 dark:hover:text-cream"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-all ${
              mode === "signup"
                ? "bg-ink text-cream shadow-xs dark:bg-plum dark:text-cream"
                : "text-mauve hover:text-ink dark:text-rose/80 dark:hover:text-cream"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ramesh Sharma"
                  className="w-full px-4 py-2.5 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none focus:ring-2 focus:ring-plum dark:focus:ring-rose"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-mauve/60 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="advisor@brokerage.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none focus:ring-2 focus:ring-plum dark:focus:ring-rose"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-mauve/60 absolute left-3.5 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none focus:ring-2 focus:ring-plum dark:focus:ring-rose"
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

        <div className="mt-6 pt-5 border-t border-plum/10 dark:border-rose/10 flex items-center justify-center gap-1.5 text-[11px] text-mauve dark:text-rose/70">
          <ShieldCheck className="w-3.5 h-3.5 text-success" />
          <span>Role auto-assigned as Solo Advisor. Demo safe environment.</span>
        </div>
      </Card>

      <div className="mt-6 text-center">
        <a
          href="/landing.html"
          className="text-xs text-mauve hover:text-ink dark:text-rose/70 dark:hover:text-cream underline transition-colors"
        >
          ← Back to overview landing page
        </a>
      </div>
    </div>
  );
}
