"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        router.replace("/dashboard");
      } else {
        // Redirect to static landing page
        window.location.replace("/landing.html");
      }
    });
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-cream-page dark:bg-ink">
      <div className="w-8 h-8 border-3 border-plum dark:border-rose border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
