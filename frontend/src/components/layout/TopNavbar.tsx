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
  Settings,
  ChevronDown,
  Sun,
  Moon,
  LogOut,
  X,
  MoreHorizontal,
  Building2,
  Home,
  PieChart,
  FileText,
  FolderOpen,
} from "lucide-react";
import { APP_NAME } from "@/config/brand";
import { useTheme } from "./ThemeContext";
import { supabase } from "@/lib/supabase";
import { Avatar } from "../ui/Avatar";
import { CommandPalette } from "./CommandPalette";
import { formatDisplayName } from "@/lib/displayName";
import { useProfile, UserRole, ROLE_HOME } from "@/hooks/useProfile";

interface TopNavbarProps {
  reviewCount?: number;
}

interface NavItem {
  name: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
}

interface DropdownGroup {
  id: string;
  label: string;
  items: NavItem[];
}

// ── Role-scoped nav config ───────────────────────────────────────────────────

const FIRM_OVERVIEW_ROLES = new Set(["firm_admin", "ops", "compliance"]);

function getNavForRole(
  role: UserRole | null,
  reviewCount: number,
  canSeeFirm: boolean
): { primary: NavItem[]; groups: DropdownGroup[] } {
  if (role === "client") {
    return {
      primary: [
        { name: "Home", href: "/portal/home", icon: <Home className="w-3.5 h-3.5" /> },
        { name: "My holdings", href: "/portal/holdings", icon: <PieChart className="w-3.5 h-3.5" /> },
        { name: "Chat assistant", href: "/portal/chat", icon: <MessageSquare className="w-3.5 h-3.5" /> },
        { name: "Service requests", href: "/portal/requests", icon: <FileText className="w-3.5 h-3.5" /> },
        { name: "Documents", href: "/portal/documents", icon: <FolderOpen className="w-3.5 h-3.5" /> },
      ],
      groups: [],
    };
  }

  if (role === "platform_admin") {
    return {
      primary: [
        { name: "Firms", href: "/platform/firms", icon: <Building2 className="w-3.5 h-3.5" /> },
        { name: "Usage", href: "/platform/usage", icon: <Activity className="w-3.5 h-3.5" /> },
        { name: "Health", href: "/platform/health", icon: <CheckSquare className="w-3.5 h-3.5" /> },
      ],
      groups: [],
    };
  }

  // staff (default) — full nav
  const primary: NavItem[] = [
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

  if (canSeeFirm) {
    primary.push({
      name: "Firm",
      href: "/firm",
      icon: <Building2 className="w-3.5 h-3.5" />,
    });
  }

  return {
    primary,
    groups: [
      {
        id: "agents",
        label: "Agents",
        items: [
          { name: "Import", href: "/import", icon: <UploadCloud className="w-4 h-4" /> },
          { name: "Ask your clients", href: "/search", icon: <Search className="w-4 h-4" /> },
          { name: "Opportunities", href: "/opportunities", icon: <Sparkles className="w-4 h-4" /> },
          { name: "Chat assistant", href: "/chat", icon: <MessageSquare className="w-4 h-4" /> },
          { name: "Command Center", href: "/command-center", icon: <Terminal className="w-4 h-4" /> },
          { name: "Agent activity", href: "/agent-activity", icon: <Activity className="w-4 h-4" /> },
        ],
      },
      {
        id: "settings",
        label: "Settings",
        items: [
          { name: "Settings", href: "/settings", icon: <Settings className="w-4 h-4" /> },
        ],
      },
    ],
  };
}

// ── Component ────────────────────────────────────────────────────────────────

export const TopNavbar: React.FC<TopNavbarProps> = ({ reviewCount = 0 }) => {
  const pathname = usePathname() || "";
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { role, profile } = useProfile();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);

  const [userEmail, setUserEmail] = useState<string>("");
  const [profileName, setProfileName] = useState<string>("");

  const dropdownRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserEmail(user.email || "");
        setProfileName(
          (user.user_metadata?.full_name as string) ||
            (user.user_metadata?.name as string) ||
            ""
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

  const displayName = formatDisplayName(profileName, userEmail);

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    router.push("/");
  };

  // Brand link goes to the role's home
  const brandHref = role ? ROLE_HOME[role] : "/dashboard";

  const canSeeFirm = FIRM_OVERVIEW_ROLES.has(
    (profile?.role || "").toLowerCase()
  );

  const { primary: primaryItems, groups: dropdownGroups } = getNavForRole(
    role,
    reviewCount,
    canSeeFirm
  );

  // Only show review badge for staff
  const showReviewBadge = role === "staff";

  return (
    <>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      {/* Floating Pill Navbar */}
      <header className="sticky top-4 z-40 w-full px-4 sm:px-6 pointer-events-none">
        <div className="mx-auto max-w-[1200px] h-[58px] rounded-full bg-paper/80 dark:bg-paper/80 backdrop-blur-md border border-line px-4 sm:px-6 py-2 shadow-card flex items-center justify-between gap-4 pointer-events-auto">
          {/* Brand */}
          <Link
            href={brandHref}
            className="flex items-center gap-2 group shrink-0 select-none cursor-pointer"
            aria-label={`${APP_NAME} home`}
          >
            <span className="font-display font-normal text-2xl text-ink tracking-[0.04em] uppercase leading-none">
              {APP_NAME}
            </span>
            <span className="w-2 h-2 rounded-full bg-poppy inline-block shadow-[0_0_8px_rgba(215,38,30,0.5)]" />
          </Link>

          {/* Center Links (Desktop) */}
          <nav
            ref={dropdownRef}
            className="hidden lg:flex items-center gap-4 xl:gap-6 mx-auto"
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
                    "flex items-center gap-1.5 py-1 text-[13px] font-semibold uppercase tracking-[0.1em] transition-colors select-none whitespace-nowrap",
                    isActive
                      ? "text-ink border-b-2 border-poppy pb-0.5"
                      : "text-muted hover:text-ink pb-0.5 border-b-2 border-transparent"
                  )}
                >
                  <span>{item.name}</span>
                  {item.badge !== undefined && (
                    <span className="ml-1 px-1.5 py-0.2 rounded-full font-mono text-[10px] font-semibold bg-sand text-ink border border-line">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}

            {/* Dropdowns (staff only) */}
            {dropdownGroups.map((group) => {
              const isGroupActive = group.items.some((i) =>
                pathname.startsWith(i.href)
              );
              const isOpen = activeDropdown === group.id;

              return (
                <div key={group.id} className="relative">
                  <button
                    type="button"
                    onClick={() => setActiveDropdown(isOpen ? null : group.id)}
                    className={clsx(
                      "flex items-center gap-1 py-1 text-[13px] font-semibold uppercase tracking-[0.1em] transition-colors select-none whitespace-nowrap",
                      isGroupActive
                        ? "text-ink border-b-2 border-poppy pb-0.5"
                        : "text-muted hover:text-ink pb-0.5 border-b-2 border-transparent"
                    )}
                  >
                    <span>
                      {group.id === "settings" ? "SETTINGS" : group.label}
                    </span>
                    <ChevronDown
                      className={clsx(
                        "w-3 h-3 text-muted transition-transform duration-150",
                        isOpen && "rotate-180"
                      )}
                    />
                  </button>

                  {isOpen && (
                    <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-52 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-dropdown p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                      {group.items.map((subItem) => {
                        const isSubActive = pathname === subItem.href;
                        return (
                          <Link
                            key={subItem.name}
                            href={subItem.href}
                            onClick={() => setActiveDropdown(null)}
                            className={clsx(
                              "flex items-center gap-2.5 px-3 py-2 rounded-full text-[13px] uppercase tracking-[0.1em] transition-colors",
                              isSubActive
                                ? "bg-sand text-ink font-semibold"
                                : "text-ink hover:bg-sand/40 font-medium"
                            )}
                          >
                            <span className="shrink-0 text-muted">{subItem.icon}</span>
                            <span className="truncate">{subItem.name}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right side */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Search button (staff only) */}
            {role !== "client" && (
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="w-8 h-8 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-sand/40 transition-colors"
                title="Search commands (Ctrl+K)"
                aria-label="Search commands"
              >
              <Search className="w-3.5 h-3.5" />
            </button>
            )}

            {/* Review badge — staff only */}
            {showReviewBadge && (
              <Link
                href="/review"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sand text-ink border border-line text-xs font-semibold hover:opacity-90 active:scale-95 transition-all shadow-xs"
                title={`${reviewCount} items in review queue`}
              >
                <CheckSquare className="w-3.5 h-3.5 text-muted" />
                <span className="font-mono text-[11px] font-semibold tabular-nums">
                  {reviewCount}
                </span>
              </Link>
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="w-8 h-8 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-sand/40 transition-colors"
            >
              {theme === "dark" ? (
                <Sun className="w-3.5 h-3.5 text-poppy" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-ink" />
              )}
            </button>

            {/* Avatar Pill */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen(!profileOpen)}
                className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border border-line hover:bg-sand/40 transition-colors text-ink select-none focus:outline-none"
                aria-label="User menu"
              >
                <Avatar name={displayName} size="sm" />
                <span className="text-xs font-semibold text-ink max-w-[110px] truncate">
                  {displayName}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-dropdown p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-2 border-b border-line mb-1">
                    <p className="font-display uppercase text-sm text-ink truncate">
                      {displayName}
                    </p>
                    <p className="text-[11px] font-mono text-muted truncate">
                      {userEmail || "advisor@brokerage.com"}
                    </p>
                  </div>
                  {/* Settings link only for staff */}
                  {(!role || role === "staff") && (
                    <Link
                      href="/settings"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-full text-xs font-medium text-ink hover:bg-sand/40 transition-colors"
                    >
                      <Settings className="w-3.5 h-3.5 text-muted" />
                      <span>Settings</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-full text-xs font-medium text-wine hover:bg-wine/10 transition-colors text-left"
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

      {/* Phones: Bottom Tab Bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-paper/95 dark:bg-paper/95 backdrop-blur-md border-t border-line px-2 py-1.5">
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
                  "flex flex-col items-center gap-0.5 py-1 px-2 rounded-full transition-colors relative",
                  isActive
                    ? "text-ink font-semibold"
                    : "text-muted hover:text-ink font-medium"
                )}
              >
                <div className="p-1">{item.icon}</div>
                <span className="text-[10px] uppercase tracking-wider flex items-center gap-1 font-semibold">
                  {item.name}
                </span>
                {isActive && (
                  <span className="w-3 h-0.5 rounded-full bg-poppy mt-0.5" />
                )}
                {item.badge !== undefined && (
                  <span className="absolute top-0 right-1 px-1 py-0.2 rounded-full font-mono text-[9px] font-semibold bg-sand text-ink border border-line">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Only show More button when there are dropdown groups (staff) */}
          {dropdownGroups.length > 0 && (
            <button
              type="button"
              onClick={() => setMoreDrawerOpen(true)}
              className="flex flex-col items-center gap-0.5 py-1 px-2 text-muted hover:text-ink font-medium rounded-full"
              aria-label="More navigation options"
            >
              <div className="p-1">
                <MoreHorizontal className="w-4 h-4" />
              </div>
              <span className="text-[10px] uppercase tracking-wider font-semibold">More</span>
            </button>
          )}
        </div>
      </div>

      {/* "More" Sheet for Phones — staff only */}
      {moreDrawerOpen && dropdownGroups.length > 0 && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            className="fixed inset-0 bg-ink/60 transition-opacity"
            onClick={() => setMoreDrawerOpen(false)}
          />
          <div className="relative bg-paper dark:bg-paper border-t border-line rounded-t-[28px] p-6 max-h-[80vh] overflow-y-auto animate-in slide-in-from-bottom duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-line mb-4">
              <div className="flex items-center gap-2">
                <span className="font-display uppercase text-lg text-ink">{APP_NAME}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-poppy" />
              </div>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="w-7 h-7 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink"
                aria-label="Close sheet"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-5">
              {dropdownGroups.map((group) => (
                <div key={group.id}>
                  <h4 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted mb-2">
                    {group.label}
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((item) => (
                      <Link
                        key={item.name}
                        href={item.href}
                        onClick={() => setMoreDrawerOpen(false)}
                        className={clsx(
                          "flex items-center gap-2 p-2.5 rounded-full border border-line text-xs font-semibold uppercase tracking-wider transition-all",
                          pathname === item.href
                            ? "bg-sand text-ink"
                            : "bg-paper text-ink hover:bg-sand/40"
                        )}
                      >
                        {item.icon}
                        <span className="truncate">{item.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}

              <div className="pt-4 border-t border-line flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Avatar name={displayName} size="sm" />
                  <div className="text-left">
                    <p className="font-display uppercase text-sm text-ink leading-tight">
                      {displayName}
                    </p>
                    <p className="text-[11px] font-mono text-muted truncate max-w-[150px]">
                      {userEmail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-xs font-semibold uppercase tracking-wider text-wine px-3 py-1.5 rounded-full border border-wine/30 hover:bg-wine/10 transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
