"use client";

import React, { useState, useEffect, useCallback } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { ApiKeyItem } from "@/types";
import {
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Code,
  ShieldAlert,
  Terminal,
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-plum dark:text-rose" />
                <span>API Keys & Developer Integrations</span>
              </h2>
              <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
                Generate scoped X-API-Key credentials to authenticate external webhooks, CRM bots, or custom trading tools.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <a
                href="http://localhost:8000/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border border-plum/20 text-ink dark:text-cream hover:bg-cream-light dark:hover:bg-plum/30 transition-colors"
              >
                <span>Interactive OpenAPI Docs</span>
                <ExternalLink className="w-3.5 h-3.5 text-mauve" />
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
          </div>

          {/* Active Keys Table Card */}
          <Card className="bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 overflow-hidden shadow-soft">
            <div className="p-4 sm:p-5 border-b border-plum/10 dark:border-rose/10 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                Configured API Keys ({keys.length})
              </h3>
              <span className="text-[11px] text-mauve dark:text-rose/70">
                Secret hashes are stored with SHA-256 and never returned over the network.
              </span>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-mauve animate-pulse">
                Loading API keys...
              </div>
            ) : keys.length === 0 ? (
              <EmptyState
                icon={<KeyRound className="w-8 h-8 text-plum" />}
                title="No API keys generated"
                description="Click 'Generate New Key' to create authentication credentials."
                actionLabel="Generate Key"
                onAction={() => setCreateDialogOpen(true)}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-plum/10 dark:border-rose/10 bg-cream-light/30 dark:bg-plum/20 text-mauve dark:text-rose/80 uppercase font-semibold">
                      <th className="py-3 px-4">Key Label</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Created Date</th>
                      <th className="py-3 px-4">Last Used</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-plum/5 dark:divide-rose/5 text-ink dark:text-cream">
                    {keys.map((k) => (
                      <tr key={k.id} className="hover:bg-cream-light/30 dark:hover:bg-plum/10 transition-colors">
                        <td className="py-3.5 px-4 font-bold">{k.name}</td>
                        <td className="py-3.5 px-4">
                          <Badge variant={k.is_active ? "success" : "danger"} size="sm">
                            {k.is_active ? "Active" : "Revoked"}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-mauve dark:text-rose/70">
                          {new Date(k.created_at).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-mauve dark:text-rose/70">
                          {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {k.is_active && (
                            <button
                              onClick={() => handleRevokeKey(k.id)}
                              className="p-1.5 rounded-full text-danger hover:bg-danger-light dark:hover:bg-danger/20 transition-colors"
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

          {/* Code Examples Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* cURL Example */}
            <Card className="p-5 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-plum dark:text-rose" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                      cURL Request Example
                    </h4>
                  </div>
                  <button
                    onClick={() => handleCopyCode(curlExample, "curl")}
                    className="p-1 rounded-full text-mauve hover:text-ink dark:text-rose dark:hover:text-cream"
                    title="Copy cURL"
                  >
                    {copiedCurl ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-ink text-cream text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {curlExample}
                </pre>
              </div>
            </Card>

            {/* Python Example */}
            <Card className="p-5 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Code className="w-4 h-4 text-plum dark:text-rose" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                      Python requests Example
                    </h4>
                  </div>
                  <button
                    onClick={() => handleCopyCode(pythonExample, "python")}
                    className="p-1 rounded-full text-mauve hover:text-ink dark:text-rose dark:hover:text-cream"
                    title="Copy Python"
                  >
                    {copiedPython ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-ink text-cream text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {pythonExample}
                </pre>
              </div>
            </Card>
          </div>
        </div>

        {/* Create Key Dialog */}
        <Dialog
          open={createDialogOpen}
          onClose={() => setCreateDialogOpen(false)}
          title="Create API Key"
          description="Give your key a label to track which bot or service is using it."
        >
          <form onSubmit={handleCreateKey} className="space-y-4 mt-3">
            <div>
              <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                Key Label / Name *
              </label>
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. WhatsApp Bot Production or Zapier Webhook"
                className="w-full px-4 py-2 rounded-xl text-sm bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" loading={creating}>
                Generate Key
              </Button>
            </div>
          </form>
        </Dialog>

        {/* Display Generated Key Dialog (Shown strictly once) */}
        <Dialog
          open={newKeyDialogOpen}
          onClose={() => setNewKeyDialogOpen(false)}
          title="Save Your API Key"
          description="Make sure to copy your API key now. You won't be able to see it again!"
        >
          <div className="space-y-4 mt-3">
            <div className="relative p-3.5 rounded-xl bg-ink text-cream font-mono text-xs break-all pr-10">
              {createdPlainKey}
              <button
                onClick={() => handleCopyCode(createdPlainKey, "key")}
                className="absolute right-2.5 top-2.5 p-1 rounded-full bg-plum hover:bg-plum-hover text-cream transition-colors"
                title="Copy Key"
              >
                {copiedKey ? <Check className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-warning-light/50 border border-warning/20 text-xs text-warning-dark flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                For your security, only the cryptographic SHA-256 hash is saved in our database. We cannot recover this plain key if lost.
              </span>
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setNewKeyDialogOpen(false)}
              >
                I have stored this key safely
              </Button>
            </div>
          </div>
        </Dialog>
      </AppShell>
    </AuthGuard>
  );
}
