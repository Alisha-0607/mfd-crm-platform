"use client";

import React, { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useProfile, UserRole, ROLE_HOME } from "@/hooks/useProfile";

/** Route prefixes that belong exclusively to a role. */
const ROLE_PREFIXES: Record<UserRole, string[]> = {
  client: ["/portal"],
  platform_admin: ["/platform"],
  // staff owns everything that isn't a client or platform_admin route
  staff: [
    "/dashboard",
    "/clients",
    "/review",
    "/commissions",
    "/firm",
    "/search",
    "/import",
    "/opportunities",
    "/chat",
    "/command-center",
    "/agent-activity",
    "/settings",
  ],
};

/** Return true if the given path is owned by the given role. */
function isOwnedBy(path: string, role: UserRole): boolean {
  return ROLE_PREFIXES[role].some((prefix) => path.startsWith(prefix));
}

/** Return true if the path is owned by a *different* role. */
function isForeignRoute(path: string, role: UserRole): boolean {
  const other = (Object.keys(ROLE_PREFIXES) as UserRole[]).filter(
    (r) => r !== role
  );
  return other.some((r) => isOwnedBy(path, r));
}

// ── Timeout for "Loading workspace" ─────────────────────────────────────────
const LOADING_TIMEOUT_MS = 10_000;

// ── Component ────────────────────────────────────────────────────────────────
export const AuthGuard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();
  const pathname = usePathname() ?? "/";

  // Phase 1: check Supabase session
  const [sessionChecked, setSessionChecked] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  // Phase 2: fetch role (only after session is confirmed)
  const { role, loading: roleLoading, error: roleError, retry } = useProfile();

  // Timeout for the combined loading state
  const [timedOut, setTimedOut] = useState(false);

  const normalizedPath =
    pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const isPublic =
    normalizedPath === "/" ||
    normalizedPath === "/login" ||
    normalizedPath === "/set-password";

  // ── Phase 1: session check ──────────────────────────────────────────────
  useEffect(() => {
    let isMounted = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!isMounted) return;
      const authenticated = !!session;
      const needsPasswordChange = Boolean(
        session?.user?.user_metadata?.must_change_password
      );
      setHasSession(authenticated);
      setMustChangePassword(needsPasswordChange);
      setSessionChecked(true);

      if (!authenticated && !isPublic) {
        router.replace("/");
        return;
      }
      if (authenticated && needsPasswordChange && normalizedPath !== "/set-password") {
        router.replace("/set-password");
        return;
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      const needsPasswordChange = Boolean(
        session?.user?.user_metadata?.must_change_password
      );
      setHasSession(!!session);
      setMustChangePassword(needsPasswordChange);
      if (!session && !isPublic) {
        router.replace("/");
      } else if (session && needsPasswordChange && normalizedPath !== "/set-password") {
        router.replace("/set-password");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // ── Phase 2: role-based redirect ────────────────────────────────────────
  useEffect(() => {
    if (!sessionChecked || !hasSession) return;
    if (mustChangePassword && normalizedPath !== "/set-password") {
      router.replace("/set-password");
      return;
    }
    if (roleLoading || !role) return;

    const home = ROLE_HOME[role];

    // Logged-in user landing on login → send home
    if (normalizedPath === "/login") {
      router.replace(home);
      return;
    }

    // User trying to access another role's route → send to own home
    if (!isPublic && (isForeignRoute(pathname, role) || (role === "client" && !normalizedPath.startsWith("/portal")))) {
      router.replace(home);
    }
  }, [sessionChecked, hasSession, mustChangePassword, role, roleLoading, pathname, normalizedPath, router, isPublic]);

  // ── Timeout tracker ─────────────────────────────────────────────────────
  useEffect(() => {
    const isLoading = !sessionChecked || (hasSession && roleLoading);
    if (!isLoading) {
      setTimedOut(false);
      return;
    }
    const id = setTimeout(() => setTimedOut(true), LOADING_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [sessionChecked, hasSession, roleLoading]);

  // ── Loading state ───────────────────────────────────────────────────────
  const stillLoading =
    !sessionChecked || (hasSession && roleLoading && !roleError);

  if (stillLoading && !roleError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-page dark:bg-page">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium text-muted tracking-wide">
            Loading workspace...
          </span>
          {timedOut && (
            <button
              type="button"
              onClick={retry}
              className="mt-1 px-4 py-1.5 rounded-full bg-poppy text-cream text-xs font-semibold uppercase tracking-widest hover:opacity-90 active:scale-95 transition-all"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Error state (profile fetch failed) ──────────────────────────────────
  if (roleError && hasSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-page dark:bg-page">
        <div className="flex flex-col items-center gap-4 max-w-xs text-center">
          <span className="text-xs font-semibold uppercase tracking-widest text-wine">
            Could not load workspace
          </span>
          <p className="text-xs text-muted">{roleError}</p>
          <button
            type="button"
            onClick={retry}
            className="px-4 py-1.5 rounded-full bg-poppy text-cream text-xs font-semibold uppercase tracking-widest hover:opacity-90 active:scale-95 transition-all"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const redirecting =
    hasSession &&
    ((mustChangePassword && normalizedPath !== "/set-password") ||
      (!isPublic &&
        !!role &&
        (isForeignRoute(pathname, role) ||
          (role === "client" && !normalizedPath.startsWith("/portal")))));

  if (redirecting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-page dark:bg-page">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return <>{children}</>;
};
