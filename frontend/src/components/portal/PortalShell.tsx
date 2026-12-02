"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import {
  Home,
  PieChart,
  Calendar,
  FileText,
  MessageSquare,
  User,
  Sun,
  Moon,
  LogOut,
  X,
  MoreHorizontal,
  FolderOpen,
} from "lucide-react";
import { APP_NAME } from "@/config/brand";
import { useTheme } from "@/components/layout/ThemeContext";
import { supabase } from "@/lib/supabase";
import { Avatar } from "@/components/ui/Avatar";
import { formatDisplayName } from "@/lib/displayName";
import { api } from "@/lib/api";
import { PortalProfileData } from "@/types/portal";

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
}

const DESKTOP_NAV_ITEMS: NavItem[] = [
  { name: "Home", href: "/portal/home", icon: <Home className="w-4 h-4" /> },
  { name: "Holdings", href: "/portal/holdings", icon: <PieChart className="w-4 h-4" /> },
  { name: "SIPs", href: "/portal/sips", icon: <Calendar className="w-4 h-4" /> },
  { name: "Documents", href: "/portal/documents", icon: <FolderOpen className="w-4 h-4" /> },
  { name: "Requests", href: "/portal/requests", icon: <FileText className="w-4 h-4" /> },
  { name: "Chat", href: "/portal/chat", icon: <MessageSquare className="w-4 h-4" /> },
  { name: "Profile", href: "/portal/profile", icon: <User className="w-4 h-4" /> },
];

const MOBILE_PRIMARY_TABS: NavItem[] = [
  { name: "Home", href: "/portal/home", icon: <Home className="w-4 h-4" /> },
  { name: "Holdings", href: "/portal/holdings", icon: <PieChart className="w-4 h-4" /> },
  { name: "SIPs", href: "/portal/sips", icon: <Calendar className="w-4 h-4" /> },
  { name: "Requests", href: "/portal/requests", icon: <FileText className="w-4 h-4" /> },
  { name: "Chat", href: "/portal/chat", icon: <MessageSquare className="w-4 h-4" /> },
];

export const PortalShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const pathname = usePathname() || "";
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [displayName, setDisplayName] = useState("Client");
  const [userEmail, setUserEmail] = useState("");
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  useEffect(() => {
    let isMounted = true;

    // Fetch client profile from portal endpoint
    api
      .get<PortalProfileData>("/v1/portal/me")
      .then((data) => {
        if (!isMounted) return;
        if (data?.full_name) {
          setDisplayName(data.full_name);
        }
        if (data?.email) {
          setUserEmail(data.email);
        }
      })
      .catch(() => {
        // Fallback to session
        supabase.auth.getUser().then(({ data: { user } }) => {
          if (!isMounted) return;
          if (user?.email) {
            setUserEmail(user.email);
            setDisplayName(formatDisplayName(null, user.email));
          }
        });
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  const isMoreActive =
    pathname.startsWith("/portal/documents") ||
    pathname.startsWith("/portal/profile");

  return (
    <div
      data-hue="teal"
      className="min-h-screen bg-page dark:bg-page transition-colors flex flex-col pb-24 md:pb-12 text-ink"
    >
      {/* ── Top Header / Pill (Desktop & Mobile) ────────────────────────── */}
      <header className="sticky top-0 z-40 px-4 sm:px-6 lg:px-8 pt-4 pb-2">
        <div className="max-w-[1200px] mx-auto">
          <div className="h-[58px] bg-paper/85 dark:bg-paper/85 backdrop-blur-md border border-line rounded-full px-4 sm:px-6 flex items-center justify-between shadow-card">
            {/* Logo */}
            <div className="flex items-center gap-3">
              <Link href="/portal/home" className="flex items-center gap-1.5 group">
                <span className="font-display tracking-[0.04em] uppercase text-xl text-ink">
                  {APP_NAME}
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-poppy" />
              </Link>
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted border border-line rounded-full px-2 py-0.5 bg-sand/60">
                Portal
              </span>
            </div>

            {/* Desktop Navigation Links */}
            <nav className="hidden lg:flex items-center gap-1">
              {DESKTOP_NAV_ITEMS.map((item) => {
                const isActive = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={clsx(
                      "px-3 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-colors relative flex items-center gap-1.5",
                      isActive
                        ? "bg-sand text-ink shadow-xs"
                        : "text-muted hover:text-ink hover:bg-sand/40"
                    )}
                  >
                    {item.icon}
                    <span>{item.name}</span>
                    {isActive && (
                      <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-poppy rounded-full" />
                    )}
                  </Link>
                );
              })}
            </nav>

            {/* Right Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
                className="w-8 h-8 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-sand/50 transition-colors"
              >
                {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <Link
                href="/portal/profile"
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full border border-line bg-paper hover:bg-sand/40 transition-colors"
              >
                <Avatar name={displayName} size="sm" />
                <span className="text-xs font-display uppercase tracking-wide text-ink max-w-[100px] truncate hidden sm:inline">
                  {displayName}
                </span>
              </Link>

              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="w-8 h-8 rounded-full border border-line hidden sm:flex items-center justify-center text-muted hover:text-wine hover:border-wine/40 hover:bg-wine/10 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ── Main Content Container ───────────────────────────────────────── */}
      <main className="flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-20 md:pb-12 max-w-[1200px] w-full mx-auto animate-in fade-in duration-200">
        {children}
      </main>

      {/* ── Mobile Bottom Tab Bar ────────────────────────────────────────── */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-paper/95 dark:bg-paper/95 backdrop-blur-md border-t border-line px-2 py-1.5 shadow-dropdown safe-area-bottom"
      >
        <div className="flex items-center justify-around">
          {MOBILE_PRIMARY_TABS.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  "flex flex-col items-center gap-0.5 py-1 px-2 rounded-full transition-colors relative min-w-[52px]",
                  isActive
                    ? "text-ink font-semibold"
                    : "text-muted hover:text-ink font-medium"
                )}
              >
                <div className="p-1">{item.icon}</div>
                <span className="text-[10px] uppercase tracking-wider font-semibold">
                  {item.name}
                </span>
                {isActive && (
                  <span className="w-3 h-0.5 rounded-full bg-poppy mt-0.5" />
                )}
              </Link>
            );
          })}

          {/* More Drawer Trigger (for Documents & Profile) */}
          <button
            type="button"
            onClick={() => setMoreDrawerOpen(true)}
            className={clsx(
              "flex flex-col items-center gap-0.5 py-1 px-2 rounded-full transition-colors relative min-w-[52px]",
              isMoreActive
                ? "text-ink font-semibold"
                : "text-muted hover:text-ink font-medium"
            )}
            aria-label="More navigation options"
          >
            <div className="p-1">
              <MoreHorizontal className="w-4 h-4" />
            </div>
            <span className="text-[10px] uppercase tracking-wider font-semibold">More</span>
            {isMoreActive && (
              <span className="w-3 h-0.5 rounded-full bg-poppy mt-0.5" />
            )}
          </button>
        </div>
      </nav>

      {/* ── Mobile "More" Sheet ─────────────────────────────────────────── */}
      {moreDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            className="fixed inset-0 bg-ink/60 transition-opacity"
            onClick={() => setMoreDrawerOpen(false)}
          />
          <div className="relative bg-paper dark:bg-paper border-t border-line rounded-t-[28px] p-6 max-h-[80vh] overflow-y-auto animate-in slide-in-from-bottom duration-200 shadow-modal">
            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <div className="flex items-center gap-2">
                <span className="font-display uppercase text-lg text-ink">Client Portal</span>
                <span className="w-1.5 h-1.5 rounded-full bg-poppy" />
              </div>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="w-8 h-8 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink"
                aria-label="Close sheet"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  href="/portal/documents"
                  onClick={() => setMoreDrawerOpen(false)}
                  className={clsx(
                    "flex items-center gap-2.5 p-3 rounded-[16px] border border-line text-xs font-semibold uppercase tracking-wider transition-all",
                    pathname.startsWith("/portal/documents")
                      ? "bg-sand text-ink shadow-xs"
                      : "bg-paper text-ink hover:bg-sand/40"
                  )}
                >
                  <FolderOpen className="w-4 h-4 text-teal" />
                  <span>Documents</span>
                </Link>

                <Link
                  href="/portal/profile"
                  onClick={() => setMoreDrawerOpen(false)}
                  className={clsx(
                    "flex items-center gap-2.5 p-3 rounded-[16px] border border-line text-xs font-semibold uppercase tracking-wider transition-all",
                    pathname.startsWith("/portal/profile")
                      ? "bg-sand text-ink shadow-xs"
                      : "bg-paper text-ink hover:bg-sand/40"
                  )}
                >
                  <User className="w-4 h-4 text-teal" />
                  <span>My Profile</span>
                </Link>
              </div>

              <div className="pt-4 border-t border-line flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Avatar name={displayName} size="sm" />
                  <div className="text-left">
                    <p className="font-display uppercase text-sm text-ink leading-tight">
                      {displayName}
                    </p>
                    {userEmail && (
                      <p className="text-[11px] font-mono text-muted truncate max-w-[160px]">
                        {userEmail}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-xs font-semibold uppercase tracking-wider text-wine px-3.5 py-1.5 rounded-full border border-wine/30 hover:bg-wine/10 transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
