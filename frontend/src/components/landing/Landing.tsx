"use client";

import React, { useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Nav } from "./Nav";
import { Hero } from "./Hero";
import { Takeover, TakeoverHandle } from "./Takeover";
import { Steps, StepsHandle } from "./Steps";
import { AgentCube } from "./AgentCube";
import { Finale } from "./Finale";
import { Footer } from "./Footer";
import { useScrollProgress } from "./useScrollProgress";
import styles from "./landing.module.css";

export const Landing: React.FC = () => {
  const router = useRouter();

  // Non-blocking Supabase session check after first paint
  useEffect(() => {
    let isMounted = true;
    const checkAuth = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (isMounted && session) {
          router.replace("/dashboard");
        }
      } catch {
        // Non-blocking error handling
      }
    };

    checkAuth();
    return () => {
      isMounted = false;
    };
  }, [router]);

  // Section refs for single passive scroll listener
  const takeoverRef = useRef<TakeoverHandle | null>(null);
  const stepsRef = useRef<StepsHandle | null>(null);

  const getSections = useCallback(() => {
    return [
      {
        element: takeoverRef.current?.element ?? null,
        onProgress: (p: number) => takeoverRef.current?.onProgress(p),
      },
      {
        element: stepsRef.current?.element ?? null,
        onProgress: (p: number) => stepsRef.current?.onProgress(p),
      },
    ];
  }, []);

  useScrollProgress(getSections);

  return (
    <div className={styles.landingRoot}>
      {/* 1. NAV */}
      <Nav />

      {/* 2. HERO */}
      <Hero />

      {/* 3. TAKEOVER (pinned 300vh) */}
      <Takeover ref={takeoverRef} />

      {/* 4. STEPS (pinned 300vh) */}
      <Steps ref={stepsRef} />

      {/* 5. AGENT BOX */}
      <AgentCube />

      {/* 6. FINALE */}
      <Finale />

      {/* 7. FOOTER */}
      <Footer />
    </div>
  );
};
