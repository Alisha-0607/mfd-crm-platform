"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DEMO_URL } from "@/config/brand";
import { supabase } from "@/lib/supabase";
import { Objects3D } from "./Objects3D";
import styles from "./landing.module.css";

const VERBS = ["Reconcile", "Remember", "Reply", "Build"];

export const Hero: React.FC = () => {
  const router = useRouter();
  const heroRef = useRef<HTMLDivElement | null>(null);
  const [cubeStep, setCubeStep] = useState(0);

  // Vertical cube flips rotateX(-90deg) every 2.2s over 800ms
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let timer: NodeJS.Timeout | null = null;
    const startTimer = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (!document.hidden) {
          setCubeStep((prev) => prev + 1);
        }
      }, 2200);
    };

    startTimer();

    const handleVisibility = () => {
      if (document.hidden) {
        if (timer) clearInterval(timer);
      } else {
        startTimer();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const handleDevApiClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session) {
      router.push("/developers");
    } else {
      router.push("/login");
    }
  };

  const handleScrollExplore = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = document.getElementById("product");
    if (target) {
      target.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <section ref={heroRef} className={styles.heroSection}>
      {/* Radial glows: Cerulean top-right, Tangerine bottom-left */}
      <div className={styles.heroGlowTopRight} />
      <div className={styles.heroGlowBottomLeft} />

      {/* 10 glossy 3D objects & 20 sparkles on S-curve */}
      <Objects3D containerRef={heroRef} />

      <div className={styles.heroContent}>
        {/* Mono badge */}
        <div className={styles.heroBadge}>
          [ AI-NATIVE WORKSPACE · MUTUAL FUND DISTRIBUTORS ]
        </div>

        {/* Giant Anton word 3D Box + Pinyon Script line */}
        <h1 className={styles.heroH1}>
          <div className={styles.cubePerspectiveContainer}>
            <div
              className={styles.cubeVerticalBox}
              style={{
                transform: `rotateX(${cubeStep * -90}deg)`,
              }}
            >
              {VERBS.map((verb, idx) => (
                <div
                  key={verb}
                  className={`${styles.cubeFace} ${
                    idx === 0
                      ? styles.cubeFace0
                      : idx === 1
                      ? styles.cubeFace1
                      : idx === 2
                      ? styles.cubeFace2
                      : styles.cubeFace3
                  }`}
                >
                  <span className={styles.cubeVerbText}>{verb}</span>
                </div>
              ))}
            </div>
          </div>
          <span className={styles.heroScript}>while you advise.</span>
        </h1>

        {/* Subline */}
        <p className={styles.heroSubline}>
          An AI-native workspace for mutual fund distributors: reconciliation, client memory and a
          WhatsApp assistant, run by AI agents.
        </p>

        {/* Actions */}
        <div className={styles.heroActions}>
          <Link href={DEMO_URL} className={styles.heroBtnPoppy}>
            Try The Demo
          </Link>
          <a
            href="/login"
            onClick={handleDevApiClick}
            className={styles.heroBtnGhost}
          >
            Developer API
          </a>
        </div>

        {/* Scroll hint */}
        <a
          href="#product"
          onClick={handleScrollExplore}
          className={styles.heroScrollHint}
        >
          <span>↓</span>
          <span>Scroll to explore</span>
        </a>
      </div>
    </section>
  );
};
