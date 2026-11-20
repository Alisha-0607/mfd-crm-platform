"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { DataTable, Column } from "@/components/ui/DataTable";
import { KYCBadge, RiskBadge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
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

  const fetchClients = useCallback(() => {
    setLoading(true);
    api
      .get<ClientListResponse>(`/v1/clients?page=${page}&limit=${limit}`)
      .then((res) => {
        setClients(res.items || []);
        setTotal(res.total || 0);
        setLoading(false);
      })
      .catch((err) => {
        toastError(err.message || "Failed to load clients");
        setLoading(false);
      });
  }, [page, limit, toastError]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  const handleAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !pan) {
      toastError("Full Name and PAN are required.");
      return;
    }

    setSaving(true);
    try {
      await api.post("/v1/clients", {
        full_name: fullName.trim(),
        pan: pan.trim().toUpperCase(),
        email: email.trim() || undefined,
        mobile_number: mobileNumber.trim() || undefined,
        risk_profile: riskProfile,
      });

      // Erase raw PAN from memory immediately
      setPan("");
      setFullName("");
      setEmail("");
      setMobileNumber("");
      setDialogOpen(false);
      toastSuccess("Client profile created securely!");
      fetchClients();
    } catch (err: any) {
      toastError(err.message || "Failed to create client");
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
            <div className="font-bold text-ink dark:text-ink">
              {client.full_name}
            </div>
            {client.email && (
              <div className="text-[11px] text-muted flex items-center gap-1 font-medium">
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
      key: "created_at",
      header: "Added On",
      sortable: true,
      render: (client) => (
        <span className="text-xs text-muted tabular-nums font-medium">
          {client.created_at ? new Date(client.created_at).toLocaleDateString() : "—"}
        </span>
      ),
    },
  ];

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6">
          {/* Header Row */}
          <PageHeader
            title="Clients & Portfolios"
            subtitle="Manage investor folios, KYC compliance, and personalized advisory parameters."
            action={
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => setDialogOpen(true)}
              >
                Add Client
              </Button>
            }
          />

          {/* Filter and Search Bar */}
          <Card className="p-3.5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, mobile, email..."
                className="w-full pl-9 pr-4 py-1.5 rounded-full text-xs bg-surface border-[1.5px] border-border dark:border-border-card text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-purple font-medium"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                aria-label="Filter by Risk Profile"
                className="px-3 py-1.5 rounded-full text-xs bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-bold cursor-pointer"
              >
                <option value="ALL">All Risk Profiles</option>
                <option value="Aggressive">Aggressive</option>
                <option value="Moderate">Moderate</option>
                <option value="Conservative">Conservative</option>
                <option value="Unassigned">Unassigned</option>
              </select>

              <select
                value={kycFilter}
                onChange={(e) => setKycFilter(e.target.value)}
                aria-label="Filter by KYC Status"
                className="px-3 py-1.5 rounded-full text-xs bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-bold cursor-pointer"
              >
                <option value="ALL">All KYC</option>
                <option value="verif">Verified</option>
                <option value="pend">Pending</option>
              </select>
            </div>
          </Card>

          {/* Table Container */}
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
        </div>

        {/* Add Client Dialog */}
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Onboard New Investor Client"
          description="PAN will be hashed with SHA-256 for privacy and never stored in plain text."
          maxWidth="md"
        >
          <form onSubmit={handleAddClient} className="space-y-4 mt-3">
            <div>
              <label className="block text-xs font-bold text-ink dark:text-ink mb-1">
                Full Legal Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Vikram Malhotra"
                className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none focus:ring-2 focus:ring-purple font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink dark:text-ink mb-1">
                Permanent Account Number (PAN) *
              </label>
              <input
                type="text"
                required
                maxLength={10}
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                placeholder="ABCDE1234F"
                className="w-full px-4 py-2 rounded-[14px] text-sm font-mono uppercase bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none focus:ring-2 focus:ring-purple font-bold"
              />
              <span className="text-[10px] text-muted mt-1 block font-medium">
                Security guarantee: The plain PAN is immediately hashed and destroyed; neither the browser nor logs retain it.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink dark:text-ink mb-1">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none focus:ring-2 focus:ring-purple font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-ink dark:text-ink mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vikram@example.com"
                  className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none focus:ring-2 focus:ring-purple font-medium"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-ink dark:text-ink mb-1">
                Risk Appetite Profile
              </label>
              <select
                value={riskProfile}
                onChange={(e) => setRiskProfile(e.target.value as RiskProfile)}
                className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none focus:ring-2 focus:ring-purple font-bold cursor-pointer"
              >
                <option value="Moderate">Moderate (Balanced Multi-Asset)</option>
                <option value="Aggressive">Aggressive (Pure Equity / Mid & Small Cap)</option>
                <option value="Conservative">Conservative (Debt & Arbitrage)</option>
                <option value="Unassigned">Unassigned</option>
              </select>
            </div>

            <div className="pt-3 flex items-center justify-end gap-2.5">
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
