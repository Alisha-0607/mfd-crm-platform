"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { TopNavbar } from "./TopNavbar";
import { api } from "@/lib/api";
import { useProfile } from "@/hooks/useProfile";
import { DashboardSummary } from "@/types";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [reviewCount, setReviewCount] = useState(0);
  const pathname = usePathname() || "";
  const { role } = useProfile();

  useEffect(() => {
    if (role !== "staff") {
      setReviewCount(0);
      return;
    }
    let isMounted = true;
    api
      .get<DashboardSummary>("/v1/dashboard/summary")
      .then((res) => {
        if (isMounted && res?.pending_reviews !== undefined) {
          setReviewCount(res.pending_reviews);
        }
      })
      .catch(() => {
        // Soft fallback
      });

    return () => {
      isMounted = false;
    };
  }, [role]);

  const getHue = (path: string) => {
    if (path.startsWith("/platform") || path.startsWith("/firm")) return "cerulean";
    if (path.startsWith("/dashboard")) return "tangerine";
    if (path.startsWith("/clients") || path.startsWith("/agent-activity")) return "teal";
    if (path.startsWith("/import") || path.startsWith("/chat")) return "sage";
    if (path.startsWith("/review")) return "pink";
    if (path.startsWith("/opportunities")) return "gold";
    if (path.startsWith("/commissions")) return "wine";
    if (path.startsWith("/search")) return "cerulean";
    if (path.startsWith("/command-center")) return "night";
    if (path.startsWith("/settings")) return "sand";
    return "tangerine";
  };

  const hue = getHue(pathname);

  return (
    <div
      data-hue={hue}
      className="min-h-screen bg-page dark:bg-page transition-colors flex flex-col pb-24 md:pb-12 text-ink"
    >
      <TopNavbar reviewCount={reviewCount} />
      <main className="flex-1 px-4 sm:px-6 lg:px-8 pt-8 pb-16 max-w-[1200px] w-full mx-auto animate-in fade-in duration-200">
        {children}
      </main>
    </div>
  );
};
