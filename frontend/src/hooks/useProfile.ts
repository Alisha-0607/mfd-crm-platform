"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { UserProfile } from "@/types";

export type UserRole = "staff" | "client" | "platform_admin";

/** Canonical home route for each role. */
export const ROLE_HOME: Record<UserRole, string> = {
  client: "/portal/home",
  platform_admin: "/platform/firms",
  staff: "/dashboard",
};

/**
 * Maps the role stored in the database (solo, rm, branch_head, firm_admin,
 * ops, compliance, platform_admin, client, ...) to one of the three app areas.
 * "admin" is the older name for the platform administrator role.
 */
export function normalizeRole(raw: string | null | undefined): UserRole | null {
  if (!raw) return null;
  const value = raw.toLowerCase();
  if (value === "client") return "client";
  if (value === "platform_admin" || value === "admin") return "platform_admin";
  return "staff";
}

interface UseProfileResult {
  role: UserRole | null;
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

/** Fetch the authenticated user's profile from GET /v1/me and expose their role. */
export function useProfile(): UseProfileResult {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Only call /v1/me when there is an active session to avoid spurious 401s
    // on public pages (landing, login).
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      if (!session) {
        // No session - treat as not loading; role stays null
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      api
        .get<UserProfile>("/v1/me")
        .then((data) => {
          if (cancelled) return;
          setProfile(data);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setError(
            err instanceof Error ? err.message : "Failed to load profile"
          );
          setLoading(false);
        });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const role = normalizeRole(profile?.role);

  return { role, profile, loading, error, retry };
}