"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import {
  Home,
  PieChart,
  FileText,
  MessageSquare,
  Sun,
  Moon,
  LogOut,
  ChevronDown,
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

const CLIENT_NAV_ITEMS: NavItem[] = [
  { name: "Home", href: "/portal/home", icon: <Home className="w-4 h-4" /> },
  { name: "My holdings", href: "/portal/holdings", icon: <PieChart className="w-4 h-4" /> },
  { name: "Chat assistant", href: "/portal/chat", icon: <MessageSquare className="w-4 h-4" /> },
  { name: "Service requests", href: "/portal/requests", icon: <FileText className="w-4 h-4" /> },
  { name: "Documents", href: "/portal/documents", icon: <FolderOpen className="w-4 h-4" /> },
];

export const PortalShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const pathname = usePathname() || "";
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [displayName, setDisplayName] = useState("Client");
  const [userEmail, setUserEmail] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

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
              {CLIENT_NAV_ITEMS.map((item) => {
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

            {/* Right Controls: Profile menu with theme and sign out */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((prev) => !prev)}
                className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full border border-line bg-paper hover:bg-sand/40 transition-colors"
                aria-label="Profile menu"
              >
                <Avatar name={displayName} size="sm" />
                <span className="text-xs font-display uppercase tracking-wide text-ink max-w-[100px] truncate hidden sm:inline">
                  {displayName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-muted" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-dropdown p-3 z-50">
                  <div className="pb-2.5 mb-2 border-b border-line px-1">
                    <p className="text-xs font-display uppercase text-ink truncate">
                      {displayName}
                    </p>
                    {userEmail && (
                      <p className="text-[11px] font-mono text-muted truncate">
                        {userEmail}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-full text-xs font-semibold uppercase tracking-wider text-ink hover:bg-sand/40 transition-colors"
                  >
                    <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
                    {theme === "dark" ? (
                      <Sun className="w-3.5 h-3.5 text-muted" />
                    ) : (
                      <Moon className="w-3.5 h-3.5 text-muted" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-full text-xs font-semibold uppercase tracking-wider text-wine hover:bg-wine/10 transition-colors mt-1"
                  >
                    <span>Sign out</span>
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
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
          {CLIENT_NAV_ITEMS.map((item) => {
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
                <span className="text-[10px] uppercase tracking-wider font-semibold truncate max-w-[68px]">
                  {item.name}
                </span>
                {isActive && (
                  <span className="w-3 h-0.5 rounded-full bg-poppy mt-0.5" />
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
