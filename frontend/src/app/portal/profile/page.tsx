"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  User,
  Mail,
  Phone,
  ShieldCheck,
  Calendar,
  LogOut,
  RefreshCw,
  Award,
  HelpCircle,
  Headphones,
} from "lucide-react";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { PortalProfileData } from "@/types/portal";
import { formatPortalDate } from "@/lib/portalUtils";
import { Avatar } from "@/components/ui/Avatar";
import { KYCBadge, RiskBadge, Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";

export default function PortalProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<PortalProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = () => {
    setLoading(true);
    setError(null);
    api
      .get<PortalProfileData>("/v1/portal/me")
      .then((data) => {
        setProfile(data);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load profile");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  return (
    <div className="space-y-6 max-w-[800px] mx-auto animate-in fade-in duration-200">
      {/* ── Page Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Account
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            Client Profile
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Personal details, risk preferences, and compliance verification status.
          </p>
        </div>

        <button
          type="button"
          onClick={loadProfile}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-paper hover:bg-sand/40 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-[24px]" />
          <Skeleton className="h-48 rounded-[24px]" />
        </div>
      ) : error ? (
        <EmptyState
          title="Could not load profile"
          description="We had trouble retrieving your profile details. Please try again."
          actionLabel="Try Again"
          onAction={loadProfile}
        />
      ) : (
        <>
          {/* ── Profile Hero Card ────────────────────────────────────── */}
          <div className="p-6 sm:p-8 rounded-[24px] bg-paper border border-line shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <Avatar name={profile?.full_name || "Client"} size="xl" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-2xl uppercase tracking-wider text-ink">
                    {profile?.full_name || "Client Member"}
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-muted uppercase tracking-wider block mt-0.5">
                  Verified Investor Account
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {profile?.kyc_status && <KYCBadge status={profile.kyc_status} size="md" />}
            </div>
          </div>

          {/* ── Contact & Investment Attributes ──────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Contact Details */}
            <div className="p-6 rounded-[24px] bg-paper border border-line shadow-card space-y-4">
              <h3 className="font-display text-sm uppercase tracking-wider text-ink flex items-center gap-2 pb-2 border-b border-line">
                <User className="w-4 h-4 text-teal" />
                <span>Contact Details</span>
              </h3>

              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted block">
                    Email Address
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Mail className="w-3.5 h-3.5 text-muted shrink-0" />
                    <span className="font-body text-xs font-semibold text-ink">
                      {profile?.email || "Not registered"}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted block">
                    Mobile Number
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Phone className="w-3.5 h-3.5 text-muted shrink-0" />
                    <span className="font-mono text-xs font-semibold text-ink">
                      {profile?.mobile_number || "Not registered"}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted block">
                    Member Since
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Calendar className="w-3.5 h-3.5 text-muted shrink-0" />
                    <span className="font-mono text-xs text-muted">
                      {formatPortalDate(profile?.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Investment Suitability & Profile */}
            <div className="p-6 rounded-[24px] bg-paper border border-line shadow-card space-y-4">
              <h3 className="font-display text-sm uppercase tracking-wider text-ink flex items-center gap-2 pb-2 border-b border-line">
                <Award className="w-4 h-4 text-tangerine" />
                <span>Investor Suitability</span>
              </h3>

              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted block mb-1">
                    Risk Category
                  </span>
                  {profile?.risk_profile ? (
                    <RiskBadge risk={profile.risk_profile} size="md" />
                  ) : (
                    <Badge variant="default" size="md">[ MODERATE ]</Badge>
                  )}
                  <p className="text-[11px] text-muted mt-1.5 leading-relaxed">
                    Determines appropriate fund allocation schemes based on your financial goals.
                  </p>
                </div>

                <div className="pt-2 border-t border-line">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-muted block mb-1">
                    Compliance Status
                  </span>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-sage shrink-0" />
                    <span className="text-xs font-body font-medium text-ink">
                      SEBI & AMFI KYC Documentation Validated
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ── Advisor Support Card ─────────────────────────────────── */}
          <div className="p-6 rounded-[24px] bg-sand/30 border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-paper border border-line flex items-center justify-center text-ink shrink-0">
                <Headphones className="w-5 h-5 text-teal" />
              </div>
              <div>
                <h4 className="font-display text-sm uppercase tracking-wider text-ink">
                  Dedicated Wealth Advisor
                </h4>
                <p className="text-xs text-muted font-body mt-0.5 max-w-md">
                  Have questions about your portfolio strategy or need advice? Your distributor and support desk are always available to help.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => router.push("/portal/requests")}
              className="inline-flex items-center justify-center px-4 py-2 rounded-full border border-line bg-paper hover:bg-sand text-xs font-semibold uppercase tracking-wider text-ink transition-colors shrink-0"
            >
              Contact Advisor
            </button>
          </div>

          {/* ── Sign Out Action ──────────────────────────────────────── */}
          <div className="pt-4 flex justify-end">
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-wine/30 text-wine hover:bg-wine/10 text-xs font-semibold uppercase tracking-wider transition-colors shadow-2xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out of Portal</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
