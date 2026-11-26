"use client";

import React, { useRef, useImperativeHandle, forwardRef, useState } from "react";
import styles from "./landing.module.css";

export interface TakeoverHandle {
  element: HTMLElement | null;
  onProgress: (p: number) => void;
}

const SLIDES = [
  {
    num: "01 / 03",
    leftTitle: "Reconciliation Engine",
    leftDesc: "Autonomous matching across CAMS, KFintech, and Karvy CAS statements with 92% confidence threshold.",
    rightTitle: "Zero Ingestion Errors",
    rightDesc: "Auto-reconciles folio transactions and commission payouts down to the paisa in seconds.",
  },
  {
    num: "02 / 03",
    leftTitle: "Semantic Memory",
    leftDesc: "1536-dimensional vector representation preserving family envelopes, risk tolerance, and advisory history.",
    rightTitle: "Proactive Folio Drift",
    rightDesc: "Identifies rebalancing opportunities and capital gains milestones before client meetings.",
  },
  {
    num: "03 / 03",
    leftTitle: "WhatsApp Dispatch",
    leftDesc: "Compliant instant client communication draft generation for portfolio performance summaries.",
    rightTitle: "Advisor In The Loop",
    rightDesc: "One-click approval workflow ensures you always retain full control of client interactions.",
  },
];

export const Takeover = forwardRef<TakeoverHandle>((_, ref) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const counterRef = useRef<HTMLDivElement | null>(null);
  const ceruleanPathRef = useRef<SVGPathElement | null>(null);
  const tangerinePathRef = useRef<SVGPathElement | null>(null);

  const [slideIndex, setSlideIndex] = useState(0);
  const slideIndexRef = useRef(0);

  useImperativeHandle(ref, () => ({
    element: sectionRef.current,
    onProgress: (p: number) => {
      // Anton counting figure tied directly to DOM (0 React re-renders per frame)
      if (counterRef.current) {
        const figure = (12.4 + p * 72.2).toFixed(1);
        counterRef.current.textContent = `₹${figure} Cr`;
      }

      // Stroke dashoffset for SVG lines (100 to 0)
      const offset = (100 * (1 - p)).toFixed(2);
      if (ceruleanPathRef.current) {
        ceruleanPathRef.current.style.strokeDashoffset = offset;
      }
      if (tangerinePathRef.current) {
        tangerinePathRef.current.style.strokeDashoffset = offset;
      }

      // Discrete slide index swap (only triggers state when crossing 1/3 and 2/3 thresholds)
      const currentSlide = Math.min(Math.floor(p * 3), 2);
      if (currentSlide !== slideIndexRef.current) {
        slideIndexRef.current = currentSlide;
        setSlideIndex(currentSlide);
      }
    },
  }));

  const activeSlide = SLIDES[slideIndex];

  return (
    <section id="product" ref={sectionRef} className={styles.takeoverTrack}>
      <div className={styles.takeoverSticky}>
        {/* Clip-path circle expanding into --night */}
        <div className={styles.takeoverNightOverlay}>
          {/* Tangerine streak + Teal glow */}
          <div className={styles.takeoverTangerineStreak} />
          <div className={styles.takeoverTealGlow} />

          {/* Three giant faded cream words sliding horizontally */}
          <div className={styles.takeoverSlidingWords} aria-hidden="true">
            <span>RECONCILE</span>
            <span>REMEMBER</span>
            <span>REPLY</span>
          </div>

          {/* Left Text Block */}
          <div className={styles.takeoverLeftText}>
            <div className="font-mono text-xs uppercase tracking-widest text-tangerine mb-2">
              [ AGENT ARCHITECTURE ]
            </div>
            <h3 className="font-display text-2xl sm:text-3xl uppercase text-paper mb-2">
              {activeSlide.leftTitle}
            </h3>
            <p className="font-body text-sm text-paper/75 leading-relaxed">
              {activeSlide.leftDesc}
            </p>
          </div>

          {/* Centred Tilted Glass Card */}
          <div className={styles.takeoverGlassCard}>
            <div className={styles.takeoverMonoHeader}>
              <span>ALL FOLIOS · ₹0,00,000 · +2.4%</span>
              <span className="text-teal">● LIVE</span>
            </div>

            <div ref={counterRef} className={styles.takeoverAntonFigure}>
              ₹12.4 Cr
            </div>

            {/* SVG line chart in Cerulean & Tangerine */}
            <svg
              viewBox="0 0 320 120"
              className={styles.takeoverChartSvg}
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id="takeoverAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A5BCD6" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#A5BCD6" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Shaded Area */}
              <path
                d="M 10 100 Q 80 85, 140 50 T 260 25 T 310 15 L 310 115 L 10 115 Z"
                fill="url(#takeoverAreaGrad)"
              />

              {/* Cerulean Primary Line */}
              <path
                ref={ceruleanPathRef}
                d="M 10 100 Q 80 85, 140 50 T 260 25 T 310 15"
                stroke="#A5BCD6"
                strokeWidth="3.5"
                strokeLinecap="round"
                pathLength={100}
                style={{
                  strokeDasharray: "100",
                  strokeDashoffset: "100",
                }}
              />

              {/* Tangerine Secondary Projection Line */}
              <path
                ref={tangerinePathRef}
                d="M 10 108 Q 80 98, 140 68 T 260 42 T 310 32"
                stroke="#F28C28"
                strokeWidth="2.5"
                strokeDasharray="4 4"
                strokeLinecap="round"
                pathLength={100}
                style={{
                  strokeDashoffset: "100",
                }}
              />
            </svg>

            <div className="flex justify-between items-center text-xs font-mono text-paper/60 mt-3 pt-3 border-t border-paper/10">
              <span>92% Auto-Match Threshold</span>
              <span className="text-sand">4 Agents Active</span>
            </div>
          </div>

          {/* Right Text Block */}
          <div className={styles.takeoverRightText}>
            <div className="font-mono text-xs uppercase tracking-widest text-cerulean mb-2">
              [ REAL-TIME ACCURACY ]
            </div>
            <h3 className="font-display text-2xl sm:text-3xl uppercase text-paper mb-2">
              {activeSlide.rightTitle}
            </h3>
            <p className="font-body text-sm text-paper/75 leading-relaxed">
              {activeSlide.rightDesc}
            </p>
          </div>

          {/* Slide Indicator */}
          <div className={styles.takeoverSlideIndicator}>{activeSlide.num}</div>
        </div>
      </div>
    </section>
  );
});

Takeover.displayName = "Takeover";
