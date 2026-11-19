"use client";

import React from "react";
import Link from "next/navigation";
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
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { APP_NAME } from "@/config/brand";

export interface NavGroup {
  name: string;
  items: {
    name: string;
    href: string;
    icon: React.ReactNode;
    badge?: number;
  }[];
}

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  reviewCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  reviewCount = 0,
}) => {
  const pathname = usePathname();
  const router = useRouter();

  const groups: NavGroup[] = [
    {
      name: "Overview",
      items: [
        { name: "Dashboard", href: "/dashboard", icon: <LayoutDashboard className="w-4 h-4" /> },
        { name: "Clients", href: "/clients", icon: <Users className="w-4 h-4" /> },
      ],
    },
    {
      name: "Agents",
      items: [
        { name: "Import data", href: "/import", icon: <UploadCloud className="w-4 h-4" /> },
        {
          name: "Review queue",
          href: "/review",
          icon: <CheckSquare className="w-4 h-4" />,
          badge: reviewCount > 0 ? reviewCount : undefined,
        },
        { name: "Ask your clients", href: "/search", icon: <Search className="w-4 h-4" /> },
        { name: "Opportunities", href: "/opportunities", icon: <Sparkles className="w-4 h-4" /> },
        { name: "WhatsApp assistant", href: "/whatsapp", icon: <MessageSquare className="w-4 h-4" /> },
        { name: "Command Center", href: "/command-center", icon: <Terminal className="w-4 h-4" /> },
      ],
    },
    {
      name: "Business",
      items: [
        { name: "Commissions", href: "/commissions", icon: <Percent className="w-4 h-4" /> },
        { name: "Agent activity", href: "/agent-activity", icon: <Activity className="w-4 h-4" /> },
      ],
    },
    {
      name: "Build",
      items: [
        { name: "AI Builder", href: "/ai-builder", icon: <Code2 className="w-4 h-4" /> },
        { name: "API and developers", href: "/developers", icon: <KeyRound className="w-4 h-4" /> },
      ],
    },
    {
      name: "Settings",
      items: [
        { name: "Settings", href: "/settings", icon: <Settings className="w-4 h-4" /> },
      ],
    },
  ];

  const handleNav = (href: string) => {
    router.push(href);
  };

  return (
    <>
      {/* Desktop / Tablet Sidebar */}
      <aside
        className={clsx(
          "hidden md:flex flex-col shrink-0 h-screen sticky top-0 bg-white/70 dark:bg-indigo-surface/70 backdrop-blur-md border-r border-plum/10 dark:border-rose/10 z-30 transition-all duration-200 select-none",
          collapsed ? "w-20" : "w-64"
        )}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-5 border-b border-plum/10 dark:border-rose/10">
          {!collapsed && (
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo to-plum flex items-center justify-center text-cream font-black text-sm shrink-0 shadow-sm">
                MF
              </div>
              <span className="font-bold text-sm tracking-tight text-ink dark:text-cream truncate">
                {APP_NAME}
              </span>
            </div>
          )}
          {collapsed && (
            <div className="w-8 h-8 mx-auto rounded-full bg-gradient-to-tr from-indigo to-plum flex items-center justify-center text-cream font-black text-sm shadow-sm">
              MF
            </div>
          )}
          <button
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="p-1 rounded-full text-mauve hover:text-ink hover:bg-cream/60 dark:text-rose/70 dark:hover:text-cream dark:hover:bg-plum/40 transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation list */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {groups.map((group) => (
            <div key={group.name} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-mauve/80 dark:text-rose/60">
                  {group.name}
                </div>
              )}
              {group.items.map((item) => {
                const isActive =
                  pathname === item.href ||
                  (item.href !== "/dashboard" && pathname?.startsWith(item.href));

                return (
                  <button
                    key={item.href}
                    onClick={() => handleNav(item.href)}
                    title={collapsed ? item.name : undefined}
                    className={clsx(
                      "w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-xs transition-all duration-150 relative",
                      isActive
                        ? "bg-ink text-cream font-semibold shadow-sm dark:bg-plum dark:text-cream"
                        : "text-mauve hover:text-ink hover:bg-cream-light dark:text-rose/80 dark:hover:text-cream dark:hover:bg-plum/30 font-medium",
                      collapsed && "justify-center px-0"
                    )}
                  >
                    <span className={isActive ? "text-rose" : "text-mauve dark:text-rose shrink-0"}>
                      {item.icon}
                    </span>
                    {!collapsed && <span className="truncate">{item.name}</span>}
                    {!collapsed && item.badge !== undefined && (
                      <span
                        className={clsx(
                          "ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums",
                          isActive
                            ? "bg-rose text-ink"
                            : "bg-warning-light text-warning dark:bg-warning/20 dark:text-warning-dark"
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                    {collapsed && item.badge !== undefined && (
                      <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-warning" />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </aside>

      {/* Mobile Bottom Tab Bar (phones <= 768px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 dark:bg-indigo-surface/95 backdrop-blur-md border-t border-plum/10 dark:border-rose/10 z-40 px-2 py-1.5 flex items-center justify-around">
        <button
          onClick={() => handleNav("/dashboard")}
          className={clsx(
            "flex flex-col items-center gap-1 p-1.5 rounded-full text-[10px]",
            pathname === "/dashboard"
              ? "text-plum dark:text-rose font-bold"
              : "text-mauve dark:text-rose/70"
          )}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span>Overview</span>
        </button>

        <button
          onClick={() => handleNav("/clients")}
          className={clsx(
            "flex flex-col items-center gap-1 p-1.5 rounded-full text-[10px]",
            pathname?.startsWith("/clients")
              ? "text-plum dark:text-rose font-bold"
              : "text-mauve dark:text-rose/70"
          )}
        >
          <Users className="w-5 h-5" />
          <span>Clients</span>
        </button>

        <button
          onClick={() => handleNav("/review")}
          className={clsx(
            "flex flex-col items-center gap-1 p-1.5 rounded-full text-[10px] relative",
            pathname === "/review"
              ? "text-plum dark:text-rose font-bold"
              : "text-mauve dark:text-rose/70"
          )}
        >
          <CheckSquare className="w-5 h-5" />
          <span>Review</span>
          {reviewCount > 0 && (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-warning" />
          )}
        </button>

        <button
          onClick={() => handleNav("/whatsapp")}
          className={clsx(
            "flex flex-col items-center gap-1 p-1.5 rounded-full text-[10px]",
            pathname === "/whatsapp"
              ? "text-plum dark:text-rose font-bold"
              : "text-mauve dark:text-rose/70"
          )}
        >
          <MessageSquare className="w-5 h-5" />
          <span>WhatsApp</span>
        </button>

        <button
          onClick={() => handleNav("/command-center")}
          className={clsx(
            "flex flex-col items-center gap-1 p-1.5 rounded-full text-[10px]",
            pathname === "/command-center"
              ? "text-plum dark:text-rose font-bold"
              : "text-mauve dark:text-rose/70"
          )}
        >
          <Terminal className="w-5 h-5" />
          <span>Agent</span>
        </button>
      </nav>
    </>
  );
};
