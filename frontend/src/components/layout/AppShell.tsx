"use client";

import React, { useState, useEffect } from "react";
import { TopNavbar } from "./TopNavbar";
import { api } from "@/lib/api";
import { DashboardSummary } from "@/types";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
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
    <div className="min-h-screen bg-page dark:bg-page transition-colors flex flex-col pb-20 md:pb-8">
      <TopNavbar reviewCount={reviewCount} />
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 max-w-7xl w-full mx-auto animate-in fade-in duration-200">
        {children}
      </main>
    </div>
  );
};
