"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { Button } from "@/components/ui/Button";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Badge, KYCBadge, RiskBadge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedTabs } from "@/components/ui/SegmentedTabs";
import { RingGraphic } from "@/components/ui/Art";
import { useToast } from "@/components/ui/Toast";
import { api, formatErrorDetail, invalidateCache } from "@/lib/api";
import { ClientProfile, ClientListResponse, RiskProfile } from "@/types";
import { Plus, Search, Mail } from "lucide-react";

export default function ClientsPage() {
  const router = useRouter();
  const { error: toastError, success: toastSuccess } = useToast();

  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [riskFilter, setRiskFilter] = useState<string>("ALL");
  const [kycFilter, setKycFilter] = useState<string>("ALL");

  // Add Client Modal State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [pan, setPan] = useState(""); // Raw PAN: sent to backend only, never stored or displayed
  const [riskProfile, setRiskProfile] = useState<RiskProfile>("Moderate");
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    pan?: string;
    mobileNumber?: string;
    email?: string;
  }>({});

  const fetchClients = useCallback(() => {
    setLoading(true);
    setListError(null);
    api
      .get<ClientListResponse>(`/v1/clients?page=${page}&limit=${limit}`)
      .then((res) => {
        setClients(res.items || []);
        setTotal(res.total || 0);
        setListError(null);
        setLoading(false);
      })
      .catch((err) => {
        const msg = formatErrorDetail(err, "Failed to load clients");
        setListError(msg);
        toastError(msg);
        setLoading(false);
      });
  }, [page, limit, toastError]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedName = fullName.trim();
    const trimmedPan = pan.trim().toUpperCase();
    const trimmedEmail = email.trim();
    const cleanedMobile = mobileNumber.replace(/[\s-]/g, "").trim();

    const errors: {
      fullName?: string;
      pan?: string;
      mobileNumber?: string;
      email?: string;
    } = {};

    if (!trimmedName) {
      errors.fullName = "Full name is required.";
    }
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(trimmedPan)) {
      errors.pan = "PAN must match 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).";
    }
    if (!/^\+91[6-9][0-9]{9}$/.test(cleanedMobile)) {
      errors.mobileNumber = "Enter a valid Indian mobile (+91 followed by 10 digits starting 6-9).";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = "Please enter a valid email address.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      await api.post("/v1/clients", {
        full_name: trimmedName,
        pan: trimmedPan,
        email: trimmedEmail,
        mobile_number: cleanedMobile,
        risk_profile: riskProfile,
      });

      // Erase raw PAN from memory immediately
      setPan("");
      setFullName("");
      setEmail("");
      setMobileNumber("");
      setFieldErrors({});
      setDialogOpen(false);
      toastSuccess("Client profile created securely!");
      invalidateCache("/v1/clients");
      if (page !== 1) {
        setPage(1);
      } else {
        fetchClients();
      }
    } catch (err: unknown) {
      toastError(formatErrorDetail(err, "Failed to create client"));
    } finally {
      setSaving(false);
    }
  };

  // Filter clients client-side by search query & tags
  const filteredClients = clients.filter((c) => {
    const matchesSearch =
      c.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.mobile_number && c.mobile_number.includes(searchQuery)) ||
      (c.email && c.email.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesRisk =
      riskFilter === "ALL" || c.risk_profile?.toLowerCase() === riskFilter.toLowerCase();

    const matchesKYC =
      kycFilter === "ALL" || c.kyc_status?.toLowerCase().includes(kycFilter.toLowerCase());

    return matchesSearch && matchesRisk && matchesKYC;
  });

  const columns: Column<ClientProfile>[] = [
    {
      key: "full_name",
      header: "Client Name",
      sortable: true,
      render: (client) => (
        <div className="flex items-center gap-3">
          <Avatar name={client.full_name} size="sm" />
          <div>
            <div className="font-semibold text-ink">
              {client.full_name}
            </div>
            {client.email && (
              <div className="text-[11px] text-muted flex items-center gap-1 font-normal">
                <Mail className="w-3 h-3 text-muted" />
                <span>{client.email}</span>
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "mobile_number",
      header: "Mobile",
      render: (client) => (
        <span className="text-xs text-muted font-mono font-medium">
          {client.mobile_number || "—"}
        </span>
      ),
    },
    {
      key: "kyc_status",
      header: "KYC Status",
      sortable: true,
      render: (client) => <KYCBadge status={client.kyc_status} size="sm" />,
    },
    {
      key: "risk_profile",
      header: "Risk Profile",
      sortable: true,
      render: (client) => <RiskBadge risk={client.risk_profile} size="sm" />,
    },
    {
      key: "portal_status",
      header: "Portal",
      sortable: true,
      render: (client) => {
        const status = client.portal_status ?? "not_invited";
        if (status === "active") {
          return <Badge variant="success" size="sm">Active</Badge>;
        }
        if (status === "invited") {
          return <Badge variant="pending" size="sm">Password not changed</Badge>;
        }
        return <Badge variant="default" size="sm">No access</Badge>;
      },
    },
    {
      key: "created_at",
      header: "Added On",
      sortable: true,
      render: (client) => (
        <span className="text-xs text-muted tabular-nums font-normal">
          {client.created_at ? new Date(client.created_at).toLocaleDateString() : "—"}
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="teal" className="space-y-6">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="left"
            title={
              <>
                CLIENT <span className="font-script text-poppy lowercase">directory</span>
              </>
            }
            subtitle="Manage investor folios, KYC compliance, and personalized advisory parameters."
            ctaLabel="Add Client"
            onCta={() => setDialogOpen(true)}
          />

          {/* Filter and Search Bar in GlassCard */}
          <GlassCard className="p-4 flex flex-col md:flex-row gap-3 items-center justify-between border border-line bg-paper dark:bg-paper">
            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, mobile, email..."
                className="w-full pl-9 pr-4 py-2 rounded-full text-xs sm:text-sm bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal transition-all"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              <SegmentedTabs
                size="sm"
                tabs={[
                  { id: "ALL", label: "All KYC" },
                  { id: "verif", label: "Verified" },
                  { id: "pend", label: "Pending" },
                ]}
                activeTab={kycFilter}
                onChange={setKycFilter}
              />

              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                aria-label="Filter by Risk Profile"
                className="px-3.5 py-1.5 rounded-full text-xs bg-sand border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-medium cursor-pointer"
              >
                <option value="ALL">All Risk Profiles</option>
                <option value="Aggressive">Aggressive</option>
                <option value="Moderate">Moderate</option>
                <option value="Conservative">Conservative</option>
                <option value="Unassigned">Unassigned</option>
              </select>
            </div>
          </GlassCard>

          {/* Table Container in GlassCard */}
          <GlassCard className="p-2 sm:p-4 overflow-hidden border border-line bg-paper dark:bg-paper">
            {!loading && listError ? (
              <EmptyState
                title="Failed to load clients"
                description={listError}
                actionLabel="Retry"
                onAction={fetchClients}
              />
            ) : !loading && clients.length === 0 ? (
              <EmptyState
                title="No clients yet"
                description="No clients yet. Add your first client."
                actionLabel="Add Client"
                onAction={() => setDialogOpen(true)}
              />
            ) : (
              <DataTable
                columns={columns}
                data={filteredClients}
                loading={loading}
                emptyTitle="No clients found"
                emptyDescription="No investor accounts match your active search or filters."
                onRowClick={(client) => router.push(`/clients/detail?id=${client.client_id}`)}
                page={page}
                limit={limit}
                total={total}
                onPageChange={(p) => setPage(p)}
              />
            )}
          </GlassCard>
        </div>

        {/* Add Client Dialog */}
        <Dialog
          open={dialogOpen}
          onClose={() => {
            setDialogOpen(false);
            setFieldErrors({});
          }}
          title="Onboard New Investor Client"
          description="PAN will be hashed with SHA-256 for privacy and never stored in plain text."
          maxWidth="md"
        >
          <form onSubmit={handleAddClient} noValidate className="space-y-4 mt-3">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                Full Legal Name *
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (fieldErrors.fullName) setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                }}
                placeholder="e.g. Vikram Malhotra"
                className="w-full px-4 py-2.5 rounded-full text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-normal"
              />
              {fieldErrors.fullName && (
                <p className="text-[11px] text-danger mt-1 font-medium">{fieldErrors.fullName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                Permanent Account Number (PAN) *
              </label>
              <input
                type="text"
                maxLength={10}
                value={pan}
                onChange={(e) => {
                  setPan(e.target.value.toUpperCase());
                  if (fieldErrors.pan) setFieldErrors((prev) => ({ ...prev, pan: undefined }));
                }}
                placeholder="ABCDE1234F"
                className="w-full px-4 py-2.5 rounded-full text-sm font-mono uppercase bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-semibold tracking-wider"
              />
              {fieldErrors.pan && (
                <p className="text-[11px] text-danger mt-1 font-medium">{fieldErrors.pan}</p>
              )}
              <span className="text-[11px] text-muted mt-1.5 block font-normal">
                Security guarantee: The plain PAN is immediately hashed and destroyed; neither the browser nor logs retain it.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  value={mobileNumber}
                  onChange={(e) => {
                    setMobileNumber(e.target.value);
                    if (fieldErrors.mobileNumber) setFieldErrors((prev) => ({ ...prev, mobileNumber: undefined }));
                  }}
                  placeholder="+91 98765 43210"
                  className="w-full px-4 py-2.5 rounded-full text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-normal"
                />
                {fieldErrors.mobileNumber && (
                  <p className="text-[11px] text-danger mt-1 font-medium">{fieldErrors.mobileNumber}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Email Address *
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="vikram@example.com"
                  className="w-full px-4 py-2.5 rounded-full text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-normal"
                />
                {fieldErrors.email && (
                  <p className="text-[11px] text-danger mt-1 font-medium">{fieldErrors.email}</p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                Risk Appetite Profile
              </label>
              <select
                value={riskProfile}
                onChange={(e) => setRiskProfile(e.target.value as RiskProfile)}
                className="w-full px-4 py-2.5 rounded-full text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy font-medium cursor-pointer"
              >
                <option value="Moderate">Moderate (Balanced Multi-Asset)</option>
                <option value="Aggressive">Aggressive (Pure Equity / Mid & Small Cap)</option>
                <option value="Conservative">Conservative (Debt & Arbitrage)</option>
                <option value="Unassigned">Unassigned</option>
              </select>
            </div>

            <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-border">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={saving}
                disabled={saving}
              >
                Save Client Profile
              </Button>
            </div>
          </form>
        </Dialog>
      </AppShell>
    </AuthGuard>
  );
}
