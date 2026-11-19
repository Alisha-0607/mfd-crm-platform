"use client";

import React, { useState } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  Search as SearchIcon,
  Sparkles,
  Calendar,
  Plus,
  Send,
  MessageSquare,
  Phone,
  Mail,
  Zap,
} from "lucide-react";

interface SearchResultItem {
  interaction_id: string;
  client_id: string;
  client_name?: string;
  channel_source: string;
  raw_content_text: string;
  summary_json?: any;
  similarity_score?: number;
  logged_timestamp: string;
}

interface SearchResponse {
  query: string;
  ai_answer?: string;
  search_mode: "semantic" | "keyword";
  results: SearchResultItem[];
}

export default function SearchPage() {
  const { error: toastError, success: toastSuccess } = useToast();

  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);

  // Add conversation drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [convClientId, setConvClientId] = useState("");
  const [convText, setConvText] = useState("");
  const [convChannel, setConvChannel] = useState<"VoiceCall" | "WhatsApp" | "Email">("VoiceCall");
  const [savingConv, setSavingConv] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    try {
      const res = await api.post<SearchResponse>("/v1/search", {
        query: query.trim(),
        limit: 10,
      });
      setSearchResponse(res);
    } catch (err: any) {
      toastError(err.message || "Failed to perform semantic search");
    } finally {
      setLoading(false);
    }
  };

  const handleAddConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convClientId || !convText.trim()) {
      toastError("Please enter both Client ID and conversation notes.");
      return;
    }

    setSavingConv(true);
    try {
      const formData = new FormData();
      formData.append("client_id", convClientId.trim());
      formData.append("channel_source", convChannel);
      formData.append("text_content", convText.trim());

      await api.post("/v1/agents/crm/run", formData);
      toastSuccess("Conversation indexed into semantic memory!");
      setConvText("");
      setConvClientId("");
      setDrawerOpen(false);
    } catch (err: any) {
      toastError(err.message || "Failed to log conversation");
    } finally {
      setSavingConv(false);
    }
  };

  return (
    <AuthGuard>
      <AppShell>
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink dark:text-cream tracking-tight">
                Ask Your Clients
              </h2>
              <p className="text-xs sm:text-sm text-mauve dark:text-rose/80">
                1536-dimensional semantic memory search across all client phone calls, meetings, and WhatsApp messages.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              icon={<Plus className="w-4 h-4" />}
              onClick={() => setDrawerOpen(true)}
            >
              Add Conversation
            </Button>
          </div>

          {/* Big Search Box */}
          <Card className="p-4 sm:p-5 bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-card">
            <form onSubmit={handleSearch} className="flex items-center gap-3">
              <div className="relative flex-1">
                <SearchIcon className="w-5 h-5 text-mauve/60 absolute left-4 top-3.5" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Which clients asked about retiring early or buying commercial real estate?"
                  className="w-full pl-12 pr-4 py-3 rounded-full text-sm sm:text-base bg-cream-light/40 dark:bg-plum/20 border border-plum/15 dark:border-rose/20 text-ink dark:text-cream placeholder-mauve/50 focus:outline-none focus:ring-2 focus:ring-plum"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={loading}
                disabled={!query.trim()}
              >
                Search
              </Button>
            </form>
          </Card>

          {/* Search Results Display */}
          {searchResponse && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Short AI Answer & Mode Badge */}
              <Card className="p-6 bg-gradient-to-br from-cream-light via-white to-rose/15 dark:from-indigo-surface dark:via-indigo-card dark:to-plum/25 border border-plum/15 shadow-soft">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-plum dark:text-rose" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                      AI Synthesis
                    </h3>
                  </div>
                  <Badge
                    variant={searchResponse.search_mode === "semantic" ? "rose" : "warning"}
                    size="sm"
                  >
                    <Zap className="w-3 h-3" />
                    <span>
                      {searchResponse.search_mode === "semantic"
                        ? "Semantic Vector Search"
                        : "Keyword Fallback Mode"}
                    </span>
                  </Badge>
                </div>

                <p className="text-sm text-ink dark:text-cream leading-relaxed font-medium">
                  {searchResponse.ai_answer || "Relevant client communications retrieved below."}
                </p>
              </Card>

              {/* Result Cards List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-mauve dark:text-rose">
                  Matching Interactions ({searchResponse.results.length})
                </h4>

                {searchResponse.results.length === 0 ? (
                  <EmptyState
                    title="No matching client interactions"
                    description="Try a different query or log new conversation notes."
                  />
                ) : (
                  searchResponse.results.map((res) => (
                    <Card
                      key={res.interaction_id}
                      className="p-5 bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-xs hover:shadow-card transition-all"
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-ink dark:text-cream">
                            {res.client_name || `Client ${res.client_id.substring(0, 8)}`}
                          </span>
                          <Badge variant="default" size="sm">
                            {res.channel_source}
                          </Badge>
                          {res.similarity_score !== undefined && (
                            <span className="text-[11px] text-success font-semibold tabular-nums">
                              {Math.round(res.similarity_score * 100)}% match
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-mauve dark:text-rose/70 tabular-nums">
                          {new Date(res.logged_timestamp).toLocaleDateString()}
                        </span>
                      </div>

                      <p className="text-xs text-ink dark:text-cream leading-relaxed whitespace-pre-wrap">
                        {res.raw_content_text}
                      </p>
                    </Card>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Add Conversation Drawer */}
        <Drawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title="Add Client Conversation"
          description="Vectorizes speech or meeting notes directly into PostgreSQL pgvector."
          width="md"
        >
          <form onSubmit={handleAddConversation} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                Client Profile UUID *
              </label>
              <input
                type="text"
                required
                value={convClientId}
                onChange={(e) => setConvClientId(e.target.value)}
                placeholder="Paste client UUID..."
                className="w-full px-3.5 py-2 rounded-xl text-xs font-mono bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                Channel
              </label>
              <select
                value={convChannel}
                onChange={(e) => setConvChannel(e.target.value as any)}
                className="w-full px-3.5 py-2 rounded-xl text-xs bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
              >
                <option value="VoiceCall">Phone Call</option>
                <option value="WhatsApp">WhatsApp Message</option>
                <option value="Email">Email Communication</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-mauve dark:text-rose/80 mb-1">
                Interaction Transcript / Notes *
              </label>
              <textarea
                rows={5}
                required
                value={convText}
                onChange={(e) => setConvText(e.target.value)}
                placeholder="e.g. Investor asked whether to redeem debt funds to pay off home mortgage early..."
                className="w-full px-3.5 py-2.5 rounded-xl text-xs bg-cream-light/40 dark:bg-plum/20 border border-plum/15 text-ink dark:text-cream focus:outline-none"
              />
            </div>

            <div className="pt-3 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDrawerOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={savingConv}
                icon={<Send className="w-3.5 h-3.5" />}
              >
                Store & Embed
              </Button>
            </div>
          </form>
        </Drawer>
      </AppShell>
    </AuthGuard>
  );
}
