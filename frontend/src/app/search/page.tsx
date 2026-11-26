"use client";

import React, { useState } from "react";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppShell } from "@/components/layout/AppShell";
import { GlassCard } from "@/components/ui/GlassCard";
import { GradientPanel } from "@/components/ui/GradientPanel";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Drawer } from "@/components/ui/Drawer";
import { HeroHeader } from "@/components/ui/HeroHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { RingGraphic } from "@/components/ui/Art";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import {
  Search as SearchIcon,
  Sparkles,
  Calendar,
  Plus,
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
        <div data-hue="cerulean" className="space-y-6 max-w-4xl mx-auto">
          {/* Compact HeroHeader */}
          <HeroHeader
            compact
            align="center"
            badge="[ SEMANTIC · MEMORY ]"
            title={
              <>
                ASK YOUR <span className="font-script text-poppy lowercase">clients</span>
              </>
            }
            subtitle="Search across all client conversations, audio call transcripts, WhatsApp interactions, and notes."
            ctaLabel="Index Note / Call"
            onCta={() => setDrawerOpen(true)}
          />

          {/* Big Centered Search Field in GlassCard */}
          <GlassCard className="p-6 sm:p-8 border border-line bg-paper dark:bg-paper">
            <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3 items-center">
              <div className="relative flex-1 w-full">
                <SearchIcon className="w-5 h-5 text-muted absolute left-4 top-3.5" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Which clients expressed worry about capital gains tax changes?"
                  className="w-full pl-12 pr-4 py-3 rounded-full text-sm sm:text-base bg-paper border border-line text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy font-normal shadow-xs transition-all"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={loading}
                className="w-full sm:w-auto px-8 py-3 rounded-full bg-poppy text-cream hover:bg-poppy-hover font-semibold uppercase text-xs tracking-wider"
              >
                Search
              </Button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted font-normal">
              <span className="font-semibold text-ink">Try asking:</span>
              {[
                "Who wanted to pause their SIPs?",
                "Clients wanting to deploy festive bonus",
                "Retirement plan discussions",
                "Concerns over equity market volatility",
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setQuery(sample)}
                  className="px-3 py-1 rounded-full bg-sand border border-line text-xs text-ink hover:text-poppy hover:border-poppy/40 transition-colors font-medium"
                >
                  {sample}
                </button>
              ))}
            </div>
          </GlassCard>

          {/* AI Synthesis Answer Box on a WINE PANEL */}
          {searchResponse?.ai_answer && (
            <div className="p-6 sm:p-8 bg-wine text-cream rounded-[28px] border border-wine/40 shadow-card animate-in fade-in duration-200">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="w-4 h-4 text-cream" />
                <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-cream/90">
                  AgentCRM Synthesis Answer
                </h3>
              </div>
              <p className="text-sm sm:text-base text-cream leading-relaxed font-normal">
                {searchResponse.ai_answer}
              </p>
              <div className="mt-4 pt-3 border-t border-cream/20 flex items-center justify-between text-xs font-mono text-cream/70 font-normal">
                <span>Vector Model: Ada-002 (1536 dims)</span>
                <span className="capitalize font-medium text-cream">Mode: {searchResponse.search_mode}</span>
              </div>
            </div>
          )}

          {/* Search Results List */}
          {searchResponse && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-muted font-medium px-1">
                <span>
                  Found {searchResponse.results.length} relevant interaction snippet(s)
                </span>
              </div>

              {searchResponse.results.length === 0 ? (
                <EmptyState
                  illustration="magnifier"
                  title="No Matching Client Interactions"
                  description="Try rephrasing your question or check if client conversations have been logged."
                />
              ) : (
                <div className="space-y-3">
                  {searchResponse.results.map((item) => (
                    <GlassCard
                      key={item.interaction_id}
                      className="p-5"
                    >
                      <div className="flex items-center justify-between text-xs mb-2.5">
                        <div className="flex items-center gap-2">
                          <Badge variant="info" size="sm">
                            {item.channel_source}
                          </Badge>
                          {item.similarity_score !== undefined && (
                            <span className="text-[11px] font-semibold text-success tabular-nums px-2.5 py-0.5 rounded-full bg-success-light border border-success/20">
                              {(item.similarity_score * 100).toFixed(0)}% Match
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-muted font-normal">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>
                            {new Date(item.logged_timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-ink leading-relaxed font-normal whitespace-pre-wrap">
                        {item.raw_content_text}
                      </p>

                      {/* Topics / Tags */}
                      {item.summary_json?.topics && (
                        <div className="flex flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-border">
                          {item.summary_json.topics.map((t: string, idx: number) => (
                            <span
                              key={idx}
                              className="text-[11px] px-2.5 py-0.5 rounded-full bg-surface-2 border border-border text-ink font-medium"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </GlassCard>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Initial Empty State */}
          {!searchResponse && !loading && (
            <EmptyState
              illustration="magnifier"
              title="Semantic Client Memory is Ready"
              description="Type any natural-language question above to search across phone calls, notes, and WhatsApp messages."
            />
          )}

          {/* Add Conversation Drawer */}
          <Drawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            title="Index Client Note / Transcript"
            description="Log new conversations to populate vector embeddings for semantic recall."
          >
            <form onSubmit={handleAddConversation} className="space-y-4 mt-3">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Client ID *
                </label>
                <input
                  type="text"
                  required
                  value={convClientId}
                  onChange={(e) => setConvClientId(e.target.value)}
                  placeholder="Paste UUID or Client ID"
                  className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-surface border border-border text-ink font-mono font-medium focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Channel Source
                </label>
                <select
                  value={convChannel}
                  onChange={(e) => setConvChannel(e.target.value as any)}
                  className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-primary font-normal cursor-pointer"
                >
                  <option value="VoiceCall">Phone Call</option>
                  <option value="WhatsApp">WhatsApp Message</option>
                  <option value="Email">Email Communication</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Conversation Content *
                </label>
                <textarea
                  rows={5}
                  required
                  value={convText}
                  onChange={(e) => setConvText(e.target.value)}
                  placeholder="Enter notes, call transcript, or meeting memo..."
                  className="w-full px-4 py-2.5 rounded-[14px] text-sm bg-surface border border-border text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary font-normal"
                />
              </div>

              <div className="pt-3 border-t border-border flex items-center justify-end gap-2.5">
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
                >
                  Index Vector
                </Button>
              </div>
            </form>
          </Drawer>
        </div>
      </AppShell>
    </AuthGuard>
  );
}
