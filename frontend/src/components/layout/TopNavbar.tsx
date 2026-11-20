"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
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
  ChevronDown,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  MoreHorizontal,
} from "lucide-react";
import { APP_NAME } from "@/config/brand";
import { useTheme } from "./ThemeContext";
import { supabase } from "@/lib/supabase";
import { Avatar } from "../ui/Avatar";
import { CommandPalette } from "./CommandPalette";

interface TopNavbarProps {
  reviewCount?: number;
}

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({ reviewCount = 0 }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  const [userEmail, setUserEmail] = useState<string>("advisor@mfd.local");
  const [userName, setUserName] = useState<string>("Advisor");

  const dropdownRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserEmail(user.email || "advisor@mfd.local");
        setUserName(
          (user.user_metadata?.full_name as string) ||
            user.email?.split("@")[0] ||
            "Advisor"
        );
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setActiveDropdown(null);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    router.push("/login");
  };

  const primaryItems: NavItem[] = [
    { name: "Dashboard", href: "/dashboard", icon: <LayoutDashboard className="w-3.5 h-3.5" /> },
    { name: "Clients", href: "/clients", icon: <Users className="w-3.5 h-3.5" /> },
    {
      name: "Review queue",
      href: "/review",
      icon: <CheckSquare className="w-3.5 h-3.5" />,
      badge: reviewCount > 0 ? reviewCount : undefined,
    },
    { name: "Commissions", href: "/commissions", icon: <Percent className="w-3.5 h-3.5" /> },
    { name: "Search", href: "/search", icon: <Search className="w-3.5 h-3.5" /> },
  ];

  const dropdownGroups = [
    {
      id: "agents",
      label: "Agents",
      items: [
        { name: "Import", href: "/import", icon: <UploadCloud className="w-4 h-4" /> },
        { name: "Ask your clients", href: "/search", icon: <Search className="w-4 h-4" /> },
        { name: "Opportunities", href: "/opportunities", icon: <Sparkles className="w-4 h-4" /> },
        { name: "WhatsApp", href: "/whatsapp", icon: <MessageSquare className="w-4 h-4" /> },
        { name: "Command Center", href: "/command-center", icon: <Terminal className="w-4 h-4" /> },
      ],
    },
    {
      id: "business",
      label: "Business",
      items: [
        { name: "Agent activity", href: "/agent-activity", icon: <Activity className="w-4 h-4" /> },
      ],
    },
    {
      id: "build",
      label: "Build",
      items: [
        { name: "AI Builder", href: "/ai-builder", icon: <Code2 className="w-4 h-4" /> },
        { name: "Developers", href: "/developers", icon: <KeyRound className="w-4 h-4" /> },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      items: [
        { name: "Settings", href: "/settings", icon: <Settings className="w-4 h-4" /> },
      ],
    },
  ];

  return (
    <>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      {/* Top Navbar: Inside a rounded white panel on the lavender page */}
      <header className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card px-4 sm:px-5 py-2.5 shadow-xs relative z-30">
        <div className="flex items-center justify-between gap-2">
          {/* Left: Logo */}
          <Link href="/dashboard" className="flex items-center gap-2.5 group shrink-0">
            <div className="w-8 h-8 rounded-full bg-lime border-[1.5px] border-border flex items-center justify-center font-heading font-black text-xs text-[#111111] shadow-xs group-hover:scale-105 transition-transform">
              M
            </div>
            <span className="font-heading font-bold text-sm sm:text-base text-ink tracking-tight">
              {APP_NAME}
            </span>
          </Link>

          {/* Center: Nav center (icon + label, active = dark pill) */}
          <nav
            ref={dropdownRef}
            className="hidden lg:flex items-center gap-1 xl:gap-1.5"
            aria-label="Main Navigation"
          >
            {primaryItems.map((item) => {
              const isActive =
                item.href === "/dashboard"
                  ? pathname === "/dashboard" || pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={clsx(
                    "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all duration-150 select-none whitespace-nowrap",
                    isActive
                      ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] border-[1.5px] border-transparent shadow-xs"
                      : "text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/5 border-[1.5px] border-transparent"
                  )}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span>{item.name}</span>
                  {item.badge !== undefined && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-lime text-[#111111] border-[1px] border-border">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}

            {/* Dropdowns */}
            {dropdownGroups.map((group) => {
              const isGroupActive = group.items.some((i) => pathname.startsWith(i.href));
              const isOpen = activeDropdown === group.id;

              return (
                <div key={group.id} className="relative">
                  <button
                    onClick={() => setActiveDropdown(isOpen ? null : group.id)}
                    className={clsx(
                      "flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold transition-all duration-150 select-none",
                      isGroupActive
                        ? "text-ink bg-black/5 dark:bg-white/10"
                        : "text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/5"
                    )}
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={clsx(
                        "w-3 h-3 transition-transform duration-150",
                        isOpen && "rotate-180"
                      )}
                    />
                  </button>

                  {isOpen && (
                    <div className="absolute top-full left-0 mt-2 w-48 rounded-[16px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xl p-1.5 z-40 animate-in fade-in zoom-in-95 duration-100">
                      {group.items.map((subItem) => {
                        const isSubActive = pathname === subItem.href;
                        return (
                          <Link
                            key={subItem.name}
                            href={subItem.href}
                            onClick={() => setActiveDropdown(null)}
                            className={clsx(
                              "flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-xs font-bold transition-colors",
                              isSubActive
                                ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111]"
                                : "text-ink hover:bg-black/5 dark:hover:bg-white/5"
                            )}
                          >
                            <span className="shrink-0">{subItem.icon}</span>
                            <span>{subItem.name}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right side: Ctrl+K, review badge, theme toggle, avatar menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Ctrl+K Button */}
            <button
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border-[1.5px] border-border dark:border-border-card bg-surface hover:bg-black/5 dark:hover:bg-white/5 text-xs text-muted font-bold transition-colors shadow-xs"
              title="Search commands (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-muted" />
              <span className="hidden xl:inline text-[11px]">Search</span>
              <kbd className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono text-muted border border-border/30">
                Ctrl+K
              </kbd>
            </button>

            {/* Review Badge */}
            {reviewCount > 0 && (
              <Link
                href="/review"
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-lime border-[1.5px] border-border text-xs font-bold text-[#111111] hover:scale-105 active:scale-95 transition-transform shadow-xs"
                title={`${reviewCount} items in review queue`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span className="tabular-nums">{reviewCount}</span>
              </Link>
            )}

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-1.5 rounded-full border-[1.5px] border-border dark:border-border-card hover:bg-black/5 dark:hover:bg-white/5 text-ink transition-colors"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-lime" />
              ) : (
                <Moon className="w-4 h-4 text-ink" />
              )}
            </button>

            {/* Avatar Menu */}
            <div ref={profileRef} className="relative">
              <button
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-purple active:scale-95 transition-transform"
                aria-label="User menu"
              >
                <Avatar name={userName} size="sm" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-[16px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xl p-2 z-40 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-2 border-b-[1.5px] border-border dark:border-border-card mb-1">
                    <p className="text-xs font-heading font-bold text-ink truncate">
                      {userName}
                    </p>
                    <p className="text-[11px] text-muted truncate">
                      {userEmail}
                    </p>
                  </div>
                  <Link
                    href="/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 rounded-[10px] text-xs font-bold text-ink hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Settings</span>
                  </Link>
                  <button
                    onClick={handleSignOut}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-[10px] text-xs font-bold text-danger hover:bg-danger/10 transition-colors text-left"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Below 768px: Bottom Tab Bar (5 primary items + "More" sheet) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface dark:bg-surface border-t-[1.5px] border-border dark:border-border-card px-2 py-1.5 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <div className="flex items-center justify-around">
          {primaryItems.map((item) => {
            const isActive =
              item.href === "/dashboard"
                ? pathname === "/dashboard" || pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.name}
                href={item.href}
                className={clsx(
                  "flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-full transition-colors relative",
                  isActive
                    ? "text-[#111111] dark:text-[#F2F2F2] font-bold"
                    : "text-muted hover:text-ink font-medium"
                )}
              >
                <div
                  className={clsx(
                    "p-1 rounded-full",
                    isActive ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111]" : ""
                  )}
                >
                  {item.icon}
                </div>
                <span className="text-[10px]">{item.name}</span>
                {item.badge !== undefined && (
                  <span className="absolute top-0 right-1 px-1 py-0.2 rounded-full text-[9px] font-bold bg-lime text-[#111111] border border-border">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {/* "More" button */}
          <button
            onClick={() => setMoreDrawerOpen(true)}
            className="flex flex-col items-center gap-0.5 py-1 px-2.5 text-muted hover:text-ink font-medium rounded-full"
          >
            <div className="p-1">
              <MoreHorizontal className="w-4 h-4" />
            </div>
            <span className="text-[10px]">More</span>
          </button>
        </div>
      </div>

      {/* "More" Sheet Modal for mobile */}
      {moreDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="fixed inset-0 bg-ink/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMoreDrawerOpen(false)}
          />
          <div className="relative bg-surface dark:bg-surface border-t-[1.5px] border-border dark:border-border-card rounded-t-[24px] p-5 max-h-[80vh] overflow-y-auto animate-in slide-in-from-bottom duration-200">
            <div className="flex items-center justify-between pb-3 border-b-[1.5px] border-border dark:border-border-card mb-4">
              <h3 className="font-heading font-bold text-base text-ink">All Modules</h3>
              <button
                onClick={() => setMoreDrawerOpen(false)}
                className="p-1 rounded-full text-muted hover:text-ink border-[1.5px] border-border"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {dropdownGroups.map((group) => (
                <div key={group.id}>
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted mb-2">
                    {group.label}
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((item) => (
                      <Link
                        key={item.name}
                        href={item.href}
                        onClick={() => setMoreDrawerOpen(false)}
                        className={clsx(
                          "flex items-center gap-2 p-2.5 rounded-[14px] border-[1.5px] border-border dark:border-border-card text-xs font-bold transition-all",
                          pathname === item.href
                            ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111]"
                            : "bg-surface text-ink hover:bg-black/5"
                        )}
                      >
                        {item.icon}
                        <span className="truncate">{item.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
