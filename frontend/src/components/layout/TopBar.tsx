"use client";

import React, { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Sun,
  Moon,
  Search,
  Bell,
  LogOut,
  User,
  ShieldCheck,
} from "lucide-react";
import { useTheme } from "./ThemeContext";
import { supabase } from "@/lib/supabase";
import { Avatar } from "../ui/Avatar";
import { CommandPalette } from "./CommandPalette";
import { formatDisplayName } from "@/lib/displayName";

const PAGE_TITLES: Record<string, string> = {
  "/": "Executive Dashboard",
  "/dashboard": "Executive Dashboard",
  "/clients": "Clients & Portfolios",
  "/clients/detail": "Client Profile & Holdings",
  "/import": "RTA Statement Ingestion",
  "/review": "Review Queue & Human-in-the-Loop",
  "/commissions": "Commissions & Revenue Leaks",
  "/search": "Ask Your Clients",
  "/opportunities": "Client Opportunities",
  "/whatsapp": "WhatsApp Client Assistant",
  "/command-center": "Agent Command Center",
  "/agent-activity": "Agent Audit & Run Logs",
  "/ai-builder": "AI Builder & Architecture",
  "/developers": "Developer API & Keys",
  "/settings": "Settings & Commission Rules",
  "/login": "Sign In",
};

export const getPageTitle = (path: string | null): string => {
  if (!path || path === "/") return "Executive Dashboard";
  if (PAGE_TITLES[path]) return PAGE_TITLES[path];

  // Try prefix match for nested routes
  for (const [key, title] of Object.entries(PAGE_TITLES)) {
    if (key !== "/" && path.startsWith(key)) {
      return title;
    }
  }

  // Generate readable title from path segment
  const segments = path.split("/").filter(Boolean);
  if (segments.length > 0) {
    return segments
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " "))
      .join(" - ");
  }
  return "Executive Dashboard";
};

interface TopBarProps {
  reviewCount?: number;
}

export const TopBar: React.FC<TopBarProps> = ({ reviewCount = 0 }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [userEmail, setUserEmail] = useState<string>("advisor@mfd.local");
  const [userName, setUserName] = useState<string>("Advisor");

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserEmail(user.email || "advisor@mfd.local");
        setUserName(
          formatDisplayName(
            (user.user_metadata?.full_name as string) ||
              (user.user_metadata?.name as string),
            user.email
          )
        );
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const pageTitle = getPageTitle(pathname);

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore
    }
    router.push("/");
  };

  return (
    <>
      <header className="h-16 px-6 bg-surface dark:bg-surface border-b-[1.5px] border-border dark:border-border-card flex items-center justify-between sticky top-0 z-20 select-none">
        {/* Title */}
        <div className="flex items-center gap-3">
          <h1 className="text-base sm:text-lg font-heading font-bold text-ink dark:text-ink tracking-tight">
            {pageTitle}
          </h1>
        </div>

        {/* Actions & Utilities */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Ctrl+K Search Shortcut */}
          <button
            onClick={() => setCmdOpen(true)}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary-soft/40 dark:bg-primary/20 border border-border dark:border-border-card text-xs font-bold text-ink dark:text-ink hover:opacity-90 transition-opacity focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
          >
            <Search className="w-3.5 h-3.5 text-muted" />
            <span className="hidden sm:inline">Search or jump to...</span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-bold bg-surface rounded-full border border-border dark:border-border-card text-ink">
              Ctrl K
            </kbd>
          </button>

          {/* Review Queue Count Badge Shortcut */}
          <button
            onClick={() => router.push("/review")}
            title="Pending reviews"
            className="relative p-2 rounded-full text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            <Bell className="w-4 h-4" />
            {reviewCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-warning text-white text-[9px] font-bold flex items-center justify-center tabular-nums border border-surface">
                {reviewCount}
              </span>
            )}
          </button>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="p-2 rounded-full text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
          >
            {theme === "light" ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4 text-warning" />
            )}
          </button>

          {/* Profile Menu */}
          <div className="relative">
            <button
              onClick={() => setProfileOpen(!profileOpen)}
              className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-full hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            >
              <Avatar name={userName} size="sm" />
              <span className="hidden md:inline text-xs font-bold text-ink dark:text-ink max-w-[120px] truncate">
                {userName}
              </span>
            </button>

            {profileOpen && (
              <div
                className="absolute right-0 mt-2 w-56 rounded-[20px] bg-surface dark:bg-surface border border-border dark:border-border-card shadow-dropdown py-2 z-50 animate-in fade-in zoom-in-95 duration-100"
                onClick={() => setProfileOpen(false)}
              >
                <div className="px-4 py-2 border-b-[1.5px] border-border dark:border-border-card">
                  <p className="text-xs font-bold text-ink dark:text-ink truncate">
                    {userName}
                  </p>
                  <p className="text-[11px] text-muted dark:text-muted truncate">
                    {userEmail}
                  </p>
                </div>

                <div className="py-1">
                  <button
                    onClick={() => router.push("/settings")}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-left"
                  >
                    <User className="w-3.5 h-3.5 text-muted" />
                    <span>Account Settings</span>
                  </button>
                  <button
                    onClick={() => router.push("/developers")}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors text-left"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-muted" />
                    <span>API Credentials</span>
                  </button>
                </div>

                <div className="pt-1 border-t-[1.5px] border-border dark:border-border-card">
                  <button
                    onClick={handleSignOut}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-danger hover:bg-danger/10 transition-colors text-left font-bold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Global Command Palette */}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
};
