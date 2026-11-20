"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  UploadCloud,
  CheckSquare,
  Search,
  Sparkles,
  MessageSquare,
  Terminal,
  Percent,
  Activity,
  Code2,
  KeyRound,
  Settings,
  Search as SearchIcon,
} from "lucide-react";

interface CommandItem {
  id: string;
  title: string;
  group: string;
  path: string;
  icon: React.ReactNode;
}

const COMMAND_ITEMS: CommandItem[] = [
  { id: "dashboard", title: "Dashboard", group: "Overview", path: "/dashboard", icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: "clients", title: "Clients Directory", group: "Overview", path: "/clients", icon: <Users className="w-4 h-4" /> },
  { id: "import", title: "Import RTA Feeds", group: "Agents", path: "/import", icon: <UploadCloud className="w-4 h-4" /> },
  { id: "review", title: "Review Queue", group: "Agents", path: "/review", icon: <CheckSquare className="w-4 h-4" /> },
  { id: "search", title: "Ask Your Clients (Semantic Search)", group: "Agents", path: "/search", icon: <Search className="w-4 h-4" /> },
  { id: "opportunities", title: "Client Opportunities", group: "Agents", path: "/opportunities", icon: <Sparkles className="w-4 h-4" /> },
  { id: "whatsapp", title: "WhatsApp Assistant & Simulator", group: "Agents", path: "/whatsapp", icon: <MessageSquare className="w-4 h-4" /> },
  { id: "command-center", title: "Command Center (Orchestrator)", group: "Agents", path: "/command-center", icon: <Terminal className="w-4 h-4" /> },
  { id: "commissions", title: "Commissions & Leaks", group: "Business", path: "/commissions", icon: <Percent className="w-4 h-4" /> },
  { id: "agent-activity", title: "Agent Run Activity", group: "Business", path: "/agent-activity", icon: <Activity className="w-4 h-4" /> },
  { id: "ai-builder", title: "AI Builder (AgentDeveloper)", group: "Build", path: "/ai-builder", icon: <Code2 className="w-4 h-4" /> },
  { id: "developers", title: "API Keys & Developers", group: "Build", path: "/developers", icon: <KeyRound className="w-4 h-4" /> },
  { id: "settings", title: "Settings & Commission Rules", group: "Settings", path: "/settings", icon: <Settings className="w-4 h-4" /> },
];

export const CommandPalette: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filtered = COMMAND_ITEMS.filter(
    (item) =>
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.group.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
    }
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % (filtered.length || 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filtered.length) % (filtered.length || 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (filtered[selectedIndex]) {
          router.push(filtered[selectedIndex].path);
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, filtered, selectedIndex, router, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 p-4">
      <div
        className="fixed inset-0 bg-ink/60 dark:bg-black/75 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-xl rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-2xl overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-100">
        <div className="flex items-center px-4 py-3.5 border-b-[1.5px] border-border dark:border-border-card gap-3">
          <SearchIcon className="w-5 h-5 text-muted shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Type a command or jump to page... (ESC to exit)"
            className="w-full bg-transparent border-0 text-sm text-ink dark:text-ink placeholder:text-muted focus:outline-none font-medium"
          />
          <kbd className="px-2 py-0.5 text-[10px] font-bold text-muted bg-black/5 dark:bg-white/10 rounded-md border-[1.5px] border-border dark:border-border-card">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted font-medium">
              No matching pages found.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <div
                key={item.id}
                onClick={() => {
                  router.push(item.path);
                  onClose();
                }}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-[12px] cursor-pointer text-xs transition-colors ${
                  idx === selectedIndex
                    ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] font-bold"
                    : "text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5 font-medium"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className={idx === selectedIndex ? "text-lime" : "text-muted"}>
                    {item.icon}
                  </span>
                  <span>{item.title}</span>
                </div>
                <span className={`text-[10px] uppercase font-bold ${idx === selectedIndex ? "text-white/80 dark:text-black/70" : "text-muted"}`}>
                  {item.group}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
