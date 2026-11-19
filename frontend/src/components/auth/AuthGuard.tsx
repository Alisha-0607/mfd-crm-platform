"use client";

import React, { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";

export const AuthGuard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let isMounted = true;

    // Check existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!isMounted) return;

      const isLoginPage = pathname === "/login";

      if (!session && !isLoginPage) {
        router.replace("/login");
      } else if (session && isLoginPage) {
        router.replace("/dashboard");
      } else {
        setChecking(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!isMounted) return;
        if (!session && pathname !== "/login") {
          router.replace("/login");
        }
      }
    );

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [pathname, router]);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cream-page dark:bg-ink">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-3 border-plum dark:border-rose border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium text-mauve dark:text-rose tracking-wide">
            Loading workspace...
          </span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
