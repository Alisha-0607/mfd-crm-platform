"use client";

import React, { useState, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { api } from "@/lib/api";
import { DashboardSummary } from "@/types";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [reviewCount, setReviewCount] = useState(0);

  useEffect(() => {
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
  }, []);

  return (
    <div className="flex min-h-screen bg-cream-page dark:bg-ink transition-colors">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(!collapsed)}
        reviewCount={reviewCount}
      />
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <TopBar reviewCount={reviewCount} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto animate-in fade-in duration-200">
          {children}
        </main>
      </div>
    </div>
  );
};
