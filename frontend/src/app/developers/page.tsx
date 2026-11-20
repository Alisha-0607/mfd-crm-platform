"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Dialog } from "@/components/ui/Dialog";
import { PageHeader } from "@/components/ui/PageHeader";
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
} from "lucide-react";

export default function DevelopersPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create key dialog state
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [creating, setCreating] = useState(false);

  // New key display dialog state (shown strictly ONCE)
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
    if (!confirm("Are you sure you want to deactivate this API key? This action cannot be undone.")) {
      return;
    }

    try {
      await api.delete(`/v1/api-keys/${keyId}`);
      toastSuccess("API key deactivated.");
      setKeys((prev) =>
        prev.map((k) => (k.id === keyId ? { ...k, is_active: false } : k))
      );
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
        <div className="space-y-6 max-w-5xl mx-auto">
          {/* Header */}
          <PageHeader
            title="API Keys & Developer Integrations"
            subtitle="Generate scoped X-API-Key credentials to authenticate external webhooks, CRM bots, or custom trading tools."
            action={
              <div className="flex items-center gap-2">
                <a
                  href="http://localhost:8000/docs"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border-[1.5px] border-border text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <span>Interactive OpenAPI Docs</span>
                  <ExternalLink className="w-3.5 h-3.5 text-muted" />
                </a>

                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setCreateDialogOpen(true)}
                >
                  Generate New Key
                </Button>
              </div>
            }
          />

          {/* Active Keys Table Card */}
          <Card className="bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card overflow-hidden shadow-xs">
            <div className="p-4 sm:p-5 border-b-[1.5px] border-border/10 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                Configured API Keys ({keys.length})
              </h3>
              <span className="text-[11px] text-muted font-medium">
                Secret hashes are stored with SHA-256 and never returned over the network.
              </span>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-muted font-medium animate-pulse">
                Loading API keys...
              </div>
            ) : keys.length === 0 ? (
              <EmptyState
                illustration="shield"
                title="No API keys generated"
                description="Click 'Generate New Key' to create authentication credentials."
                actionLabel="Generate Key"
                onAction={() => setCreateDialogOpen(true)}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b-[1.5px] border-border/10 bg-black/[0.02] dark:bg-white/[0.02] text-muted uppercase font-bold text-[11px]">
                      <th className="py-3 px-4">Key Label</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Created Date</th>
                      <th className="py-3 px-4">Last Used</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/10 text-ink">
                    {keys.map((k) => (
                      <tr key={k.id} className="hover:bg-black/5 transition-colors">
                        <td className="py-3.5 px-4 font-bold">{k.name}</td>
                        <td className="py-3.5 px-4">
                          <Badge variant={k.is_active ? "success" : "danger"} size="sm">
                            {k.is_active ? "Active" : "Revoked"}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-muted font-medium">
                          {new Date(k.created_at).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-muted font-medium">
                          {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {k.is_active && (
                            <button
                              onClick={() => handleRevokeKey(k.id)}
                              className="p-1.5 rounded-full text-danger hover:bg-danger/10 transition-colors"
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
            )}
          </Card>

          {/* Quickstart Code Samples */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
              Authentication Examples
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="p-5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-ink">cURL HTTP Header</span>
                  <button
                    onClick={() => handleCopyCode(curlExample, "curl")}
                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink font-medium"
                  >
                    {copiedCurl ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCurl ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className="p-3.5 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-ink text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {curlExample}
                </pre>
              </Card>

              <Card className="p-5 bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-ink">Python Requests SDK</span>
                  <button
                    onClick={() => handleCopyCode(pythonExample, "python")}
                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink font-medium"
                  >
                    {copiedPython ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedPython ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <pre className="p-3.5 rounded-[14px] bg-black/5 dark:bg-white/5 border-[1.5px] border-border/20 text-ink text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {pythonExample}
                </pre>
              </Card>
            </div>
          </div>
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
              <label className="block text-xs font-bold text-ink mb-1">
                Key Label / Description *
              </label>
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. WhatsApp Ingestion Bot"
                className="w-full px-4 py-2 rounded-[14px] text-sm bg-surface border-[1.5px] border-border dark:border-border-card text-ink focus:outline-none font-medium"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCreateDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={creating}
              >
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
            <div className="p-3.5 rounded-[14px] bg-[var(--chip-yellow-bg)] border-[1.5px] border-border text-xs text-ink font-medium">
              Save this key in your environment variables or password manager. If lost, you must revoke and regenerate.
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={createdPlainKey}
                className="w-full px-4 py-2.5 rounded-[14px] text-xs font-mono font-bold bg-surface border-[1.5px] border-border text-ink"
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
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNewKeyDialogOpen(false)}
              >
                Done
              </Button>
            </div>
          </div>
        </Dialog>
      </AppShell>
    </AuthGuard>
  );
}
