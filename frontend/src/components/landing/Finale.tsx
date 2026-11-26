"use client";

import React from "react";
import Link from "next/link";
import { APP_NAME, DEMO_URL } from "@/config/brand";
import styles from "./landing.module.css";

export const Finale: React.FC = () => {
  return (
    <section className={styles.finaleSection}>
      {/* Tangerine glow */}
      <div className={styles.finaleTangerineGlow} />

      {/* Anton cream heading */}
      <h2 className={styles.finaleHeading}>
        START ADVISING SMARTER WITH {APP_NAME}
      </h2>

      {/* Pinyon Script line in poppy */}
      <div className={styles.finaleScriptLine}>while you advise.</div>

      {/* Center Stage: Large central coin & 6 radiating objects */}
      <div className={styles.finaleCenterStage}>
        {/* Radiating lines SVG */}
        <svg
          viewBox="0 0 320 320"
          className={styles.radiatingLinesSvg}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <line x1="160" y1="160" x2="30" y2="40" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
          <line x1="160" y1="160" x2="290" y2="40" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
          <line x1="160" y1="160" x2="20" y2="160" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
          <line x1="160" y1="160" x2="300" y2="160" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
          <line x1="160" y1="160" x2="40" y2="280" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
          <line x1="160" y1="160" x2="280" y2="280" stroke="#FFFBEF" strokeOpacity="0.25" strokeDasharray="3 3" />
        </svg>

        {/* 6 Radiating floating objects */}
        {/* 1. Gold coin (top left) */}
        <div className={styles.radiatingObj} style={{ top: "18px", left: "18px" }}>
          <div className="w-8 h-8 rounded-full bg-gold border border-wine flex items-center justify-center font-display text-xs text-wine">
            ₹
          </div>
        </div>

        {/* 2. Cerulean cube (top right) */}
        <div className={styles.radiatingObj} style={{ top: "18px", right: "18px" }}>
          <div className="w-8 h-8 bg-cerulean rounded border border-paper/40 shadow" />
        </div>

        {/* 3. Tangerine % coin (left) */}
        <div className={styles.radiatingObj} style={{ top: "144px", left: "6px" }}>
          <div className="w-7 h-7 rounded-full bg-tangerine border border-ink flex items-center justify-center font-display text-[10px] text-ink">
            %
          </div>
        </div>

        {/* 4. Teal ring (right) */}
        <div className={styles.radiatingObj} style={{ top: "144px", right: "6px" }}>
          <div className="w-8 h-8 rounded-full border-4 border-teal" />
        </div>

        {/* 5. Poppy gem (bottom left) */}
        <div className={styles.radiatingObj} style={{ bottom: "24px", left: "26px" }}>
          <div className="w-7 h-7 bg-poppy rounded-sm rotate-45 border border-paper/50" />
        </div>

        {/* 6. Sage disk (bottom right) */}
        <div className={styles.radiatingObj} style={{ bottom: "24px", right: "26px" }}>
          <div className="w-7 h-7 rounded-full bg-sage border border-paper/30" />
        </div>

        {/* Central Large Coin */}
        <div className={styles.finaleLargeCoin}>
          <span>₹</span>
        </div>
      </div>

      {/* Poppy pill TRY THE DEMO */}
      <Link href={DEMO_URL} className={styles.heroBtnPoppy}>
        Try The Demo
      </Link>
    </section>
  );
};
