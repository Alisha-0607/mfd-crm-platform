"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { DarkBand } from "@/components/ui/DarkBand";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { ApiKeyItem } from "@/types";
import {
  Plus,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Key,
} from "lucide-react";

export default function DevelopersPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [creating, setCreating] = useState(false);

  const [newKeyDialogOpen, setNewKeyDialogOpen] = useState(false);
  const [createdPlainKey, setCreatedPlainKey] = useState("");
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedPython, setCopiedPython] = useState(false);

  const fetchKeys = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<ApiKeyItem[]>("/v1/api-keys");
      setKeys(data || []);
    } catch (err: any) {
      toastError(err.message || "Failed to load API keys");
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<ApiKeyItem>("/v1/api-keys", {
        name: keyName.trim(),
      });
      setCreateDialogOpen(false);
      setKeyName("");
      setCreatedPlainKey(res.key || "");
      setNewKeyDialogOpen(true);
      fetchKeys();
    } catch (err: any) {
      toastError(err.message || "Failed to generate API key");
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!confirm("Are you sure you want to deactivate this API key? This action cannot be undone.")) return;
    try {
      await api.delete(`/v1/api-keys/${keyId}`);
      toastSuccess("API key deactivated.");
      setKeys((prev) => prev.map((k) => (k.id === keyId ? { ...k, is_active: false } : k)));
    } catch (err: any) {
      toastError(err.message || "Failed to deactivate key");
    }
  };

  const curlExample = `curl -X GET "http://localhost:8000/v1/dashboard/summary" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"`;

  const pythonExample = `import requests

API_KEY = "YOUR_API_KEY_HERE"
headers = {"X-API-Key": API_KEY}

response = requests.get(
    "http://localhost:8000/v1/dashboard/summary",
    headers=headers
)
print(response.json())`;

  const handleCopyCode = (code: string, type: "curl" | "python" | "key") => {
    navigator.clipboard.writeText(code);
    if (type === "key") {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else if (type === "curl") {
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 2000);
    } else {
      setCopiedPython(true);
      setTimeout(() => setCopiedPython(false), 2000);
    }
    toastSuccess("Copied to clipboard!");
  };

  return (
    <AuthGuard>
      <AppShell>
        <div data-hue="night" className="space-y-6 max-w-5xl mx-auto">
          {/* Night hero band */}
          <div className="bg-night border border-night-2 text-cream rounded-[32px] px-8 py-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border bg-night-2 text-cream/70 border-white/10 mb-4">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-poppy" />
                [ DEVELOPER · CREDENTIALS ]
              </span>
              <h1 className="font-display uppercase text-cream text-4xl sm:text-5xl leading-[0.95] tracking-normal">
                API <span className="font-script text-poppy lowercase">keys</span>
              </h1>
              <p className="mt-3 text-cream/60 text-sm font-normal max-w-md">
                Generate scoped X-API-Key credentials to authenticate webhooks, bots, or custom trading tools.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="http://localhost:8000/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium border border-white/20 text-cream/70 hover:text-cream hover:bg-white/10 transition-colors"
              >
                <span>OpenAPI Docs</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => setCreateDialogOpen(true)}
              >
                Generate Key
              </Button>
            </div>
          </div>

          {/* Keys Table */}
          <GlassCard className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-muted" />
                <h3 className="text-xs font-medium uppercase tracking-wider text-muted tracking-[0.1em]">
                  Configured API Keys
                </h3>
              </div>
              <span className="text-[11px] text-muted font-normal">
                SHA-256 hashed — never returned over the network.
              </span>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-muted animate-pulse">
                Loading API keys…
              </div>
            ) : keys.length === 0 ? (
              <EmptyState
                illustration="shield"
                title="No API keys generated"
                description="Click 'Generate Key' to create authentication credentials."
                actionLabel="Generate Key"
                onAction={() => setCreateDialogOpen(true)}
              />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-sand/30 text-muted uppercase text-[11px] font-medium tracking-[0.1em]">
                        <th className="py-3 px-5">Key Label</th>
                        <th className="py-3 px-5">Status</th>
                        <th className="py-3 px-5">Created</th>
                        <th className="py-3 px-5">Last Used</th>
                        <th className="py-3 px-5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/60 text-ink">
                      {keys.map((k) => (
                        <tr key={k.id} className="hover:bg-sand/30 transition-colors">
                          <td className="py-3.5 px-5 font-semibold">{k.name}</td>
                          <td className="py-3.5 px-5">
                            <Badge variant={k.is_active ? "success" : "danger"} size="sm">
                              {k.is_active ? "Active" : "Revoked"}
                            </Badge>
                          </td>
                          <td className="py-3.5 px-5 tabular-nums text-muted font-normal">
                            {new Date(k.created_at).toLocaleDateString()}
                          </td>
                          <td className="py-3.5 px-5 tabular-nums text-muted font-normal">
                            {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {k.is_active && (
                              <button
                                onClick={() => handleRevokeKey(k.id)}
                                className="p-1.5 rounded-full text-danger hover:bg-danger-light transition-colors"
                                title="Revoke Key"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile stacked cards */}
                <div className="sm:hidden divide-y divide-line/60">
                  {keys.map((k) => (
                    <div key={k.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-ink">{k.name}</span>
                        <Badge variant={k.is_active ? "success" : "danger"} size="sm">
                          {k.is_active ? "Active" : "Revoked"}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted font-normal">
                        <span>Created {new Date(k.created_at).toLocaleDateString()}</span>
                        {k.last_used_at && (
                          <span>Used {new Date(k.last_used_at).toLocaleString()}</span>
                        )}
                      </div>
                      {k.is_active && (
                        <button
                          onClick={() => handleRevokeKey(k.id)}
                          className="flex items-center gap-1.5 text-xs text-danger hover:underline font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </GlassCard>

          {/* Code examples on DarkBand */}
          <DarkBand
            title="Authentication Examples"
            subtitle="Integrate your custom scripts, bot webhooks, or scheduled workers using X-API-Key."
            className="my-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* cURL */}
              <div className="p-5 rounded-[20px] bg-[#1E1816] border border-white/10 text-[#FBF4DC]">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#FBF4DC]">cURL HTTP Header</span>
                  <button
                    onClick={() => handleCopyCode(curlExample, "curl")}
                    className="inline-flex items-center gap-1 text-[11px] text-[#FBF4DC]/70 hover:text-[#FBF4DC] font-medium transition-colors"
                  >
                    {copiedCurl ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCurl ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className="p-4 rounded-[16px] bg-[#14100F] border border-white/10 text-[#FBF4DC] text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {curlExample}
                </pre>
              </div>

              {/* Python */}
              <div className="p-5 rounded-[20px] bg-[#1E1816] border border-white/10 text-[#FBF4DC]">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#FBF4DC]">Python Requests SDK</span>
                  <button
                    onClick={() => handleCopyCode(pythonExample, "python")}
                    className="inline-flex items-center gap-1 text-[11px] text-white/70 hover:text-white font-medium transition-colors"
                  >
                    {copiedPython ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedPython ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className="p-4 rounded-[16px] bg-[#1A1210] border border-white/10 text-cream text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {pythonExample}
                </pre>
              </div>
            </div>
          </DarkBand>
        </div>

        {/* Generate Key Dialog */}
        <Dialog
          open={createDialogOpen}
          onClose={() => setCreateDialogOpen(false)}
          title="Create New API Key"
          description="Assign a descriptive name to identify which microservice or client bot is calling."
          maxWidth="sm"
        >
          <form onSubmit={handleCreateKey} className="space-y-4 mt-3">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1.5">
                Key Label / Description *
              </label>
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. WhatsApp Ingestion Bot"
                className="w-full px-4 py-2.5 rounded-full text-sm bg-paper border border-line text-ink focus:outline-none focus:ring-2 focus:ring-poppy/30 font-normal"
              />
            </div>
            <div className="pt-2 flex items-center justify-end gap-2.5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={creating}>
                Generate Key
              </Button>
            </div>
          </form>
        </Dialog>

        {/* Single-view Key Dialog */}
        <Dialog
          open={newKeyDialogOpen}
          onClose={() => setNewKeyDialogOpen(false)}
          title="API Key Created"
          description="Copy this secret key now. For your security, it will NEVER be displayed again."
          maxWidth="md"
        >
          <div className="space-y-4 mt-3">
            <div className="p-3.5 rounded-[14px] bg-yellow/40 border border-line text-xs text-ink font-normal leading-relaxed">
              Save this key in your environment variables or password manager. If lost, you must revoke and regenerate.
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={createdPlainKey}
                className="w-full px-4 py-2.5 rounded-full text-xs font-mono bg-paper border border-line text-ink"
              />
              <Button
                variant="primary"
                size="md"
                onClick={() => handleCopyCode(createdPlainKey, "key")}
                icon={copiedKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              >
                {copiedKey ? "Copied" : "Copy"}
              </Button>
            </div>
            <div className="pt-2 flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setNewKeyDialogOpen(false)}>
                Done
              </Button>
            </div>
          </div>
        </Dialog>
      </AppShell>
    </AuthGuard>
  );
}
