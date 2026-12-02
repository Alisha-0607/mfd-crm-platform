"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  FolderOpen,
  Download,
  Search,
  RefreshCw,
  FileText,
  Calendar,
  ExternalLink,
} from "lucide-react";
import { api } from "@/lib/api";
import { PortalDocumentsResponse, PortalDocumentItem } from "@/types/portal";
import { formatPortalDate, humanizeRequestType } from "@/lib/portalUtils";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";

export default function PortalDocumentsPage() {
  const [documents, setDocuments] = useState<PortalDocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const { info: toastInfo } = useToast();

  const loadDocuments = () => {
    setLoading(true);
    setError(null);
    api
      .get<PortalDocumentsResponse>("/v1/portal/documents")
      .then((data) => {
        setDocuments(data.items || []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load documents");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadDocuments();
  }, []);

  const filteredDocuments = useMemo(() => {
    if (!searchQuery.trim()) return documents;
    const q = searchQuery.toLowerCase();
    return documents.filter(
      (doc) =>
        (doc.file_name || "").toLowerCase().includes(q) ||
        (doc.document_type || "").toLowerCase().includes(q)
    );
  }, [documents, searchQuery]);

  const handleDownload = (doc: PortalDocumentItem) => {
    if (doc.storage_url) {
      window.open(doc.storage_url, "_blank", "noopener,noreferrer");
    } else {
      toastInfo("Document statement is archived and available upon advisor request.");
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* ── Page Header ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-line">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2.5 py-0.5 bg-sand/60">
              Files & Records
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-[0.04em] text-ink">
            Statements & Documents
          </h1>
          <p className="text-sm text-muted mt-1 font-body">
            Access your mutual fund account statements, capital gains reports, and KYC records.
          </p>
        </div>

        <button
          type="button"
          onClick={loadDocuments}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-paper hover:bg-sand/40 text-xs font-semibold uppercase tracking-wider text-muted hover:text-ink transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-12 rounded-full" />
          <Skeleton className="h-48 rounded-[24px]" />
        </div>
      ) : error ? (
        <EmptyState
          title="Could not load documents"
          description="We had trouble retrieving your document archive. Please try again."
          actionLabel="Try Again"
          onAction={loadDocuments}
        />
      ) : documents.length === 0 ? (
        <EmptyState
          title="No documents available yet"
          description="Statements, tax reports, and investment confirmations uploaded by your advisor will be safely archived here."
        />
      ) : (
        <>
          {/* ── Search Bar ─────────────────────────────────────────────── */}
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by document name or statement type..."
              className="w-full pl-10 pr-4 py-2.5 rounded-full border border-line bg-paper text-ink text-xs placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-poppy transition-all shadow-xs"
            />
          </div>

          {/* ── Documents List ─────────────────────────────────────────── */}
          {filteredDocuments.length === 0 ? (
            <div className="py-12 text-center">
              <EmptyState
                title="No matching documents"
                description={`No document matched "${searchQuery}". Clear your search to see all files.`}
                actionLabel="Clear Search"
                onAction={() => setSearchQuery("")}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDocuments.map((doc, idx) => (
                <div
                  key={idx}
                  className="p-5 rounded-[20px] bg-paper border border-line shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-ink/20 transition-all"
                >
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-sand border border-line flex items-center justify-center text-teal shrink-0 mt-0.5">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="info" size="sm">
                          {humanizeRequestType(doc.document_type || "statement")}
                        </Badge>
                        <span className="text-[11px] font-mono text-muted flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatPortalDate(doc.uploaded_at || doc.created_at)}
                        </span>
                      </div>
                      <h3 className="font-body font-semibold text-sm text-ink truncate">
                        {doc.file_name || "Account Statement Document"}
                      </h3>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDownload(doc)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-line bg-sand/40 hover:bg-sand text-xs font-semibold uppercase tracking-wider text-ink transition-colors self-start sm:self-auto shrink-0"
                  >
                    <Download className="w-3.5 h-3.5 text-muted" />
                    <span>Download</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
