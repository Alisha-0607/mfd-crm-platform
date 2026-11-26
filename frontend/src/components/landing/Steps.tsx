"use client";

import React, { useState, useRef, useImperativeHandle, forwardRef } from "react";
import Link from "next/link";
import { DEMO_URL } from "@/config/brand";
import styles from "./landing.module.css";

export interface StepsHandle {
  element: HTMLElement | null;
  onProgress: (p: number) => void;
}

const STEPS_DATA = [
  {
    key: "import",
    title: "IMPORT",
    desc: "Drop CAMS, KFintech, or Karvy CAS statements. Autonomous parsing normalizes double-entry ledgers instantly.",
  },
  {
    key: "review",
    title: "REVIEW",
    desc: "AgentAuditor flags ledger discrepancies and commissions with a 92% confidence auto-matching threshold.",
  },
  {
    key: "advise",
    title: "ADVISE",
    desc: "1536-dimensional semantic memory drafts compliant client summaries and WhatsApp advisory proposals.",
  },
];

export const Steps = forwardRef<StepsHandle>((_, ref) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const activeStepRef = useRef(0);

  useImperativeHandle(ref, () => ({
    element: sectionRef.current,
    onProgress: (p: number) => {
      const nextStep = Math.min(Math.floor(p * 3), 2);
      if (nextStep !== activeStepRef.current) {
        activeStepRef.current = nextStep;
        setActiveStep(nextStep);
      }
    },
  }));

  const handleStepClick = (idx: number) => {
    setActiveStep(idx);
    activeStepRef.current = idx;
    const elem = sectionRef.current;
    if (elem && typeof window !== "undefined") {
      const scrollTotal = elem.offsetHeight - window.innerHeight;
      if (scrollTotal > 0) {
        const targetScrollTop = elem.offsetTop + (idx / 2.5) * scrollTotal;
        window.scrollTo({
          top: targetScrollTop,
          behavior: "smooth",
        });
      }
    }
  };

  return (
    <section ref={sectionRef} className={styles.stepsTrack}>
      <div className={styles.stepsSticky}>
        <div className="max-w-[1200px] w-full mx-auto">
          {/* Mono Title */}
          <div className={styles.stepsMonoTitle}>[ THREE STEPS TO START ]</div>

          <div className={styles.stepsMainRow}>
            {/* Left: 32px panel gradient #5C1118 -> #D7261E -> #F28C28 with tilted glass card */}
            <div className={styles.stepsGradientCard}>
              <div className={styles.stepsTiltedGlass}>
                {/* Step 0: IMPORT (Drop zone + files) */}
                {activeStep === 0 && (
                  <div>
                    <div className="flex justify-between items-center mb-4 pb-2 border-b border-paper/20">
                      <span className="font-mono text-xs uppercase tracking-wider text-paper/80">
                        RTA Statement Ingestion
                      </span>
                      <span className="bg-sand/30 text-paper font-mono text-[10px] px-2 py-0.5 rounded-full">
                        Auto-Parse
                      </span>
                    </div>

                    {/* Drop zone */}
                    <div className="border-2 border-dashed border-paper/40 rounded-xl p-5 text-center mb-4 bg-paper/5">
                      <div className="w-10 h-10 mx-auto mb-2 rounded-full bg-paper/20 flex items-center justify-center text-paper">
                        ↑
                      </div>
                      <div className="font-display uppercase text-sm tracking-wide text-paper">
                        Drop CAS Statement Files
                      </div>
                      <div className="font-mono text-xs text-paper/60 mt-1">
                        Supports CAMS, KFintech, and Bank XLS
                      </div>
                    </div>

                    {/* Parsed files */}
                    <div className="space-y-2">
                      <div className="flex justify-between items-center bg-paper/10 px-3 py-2 rounded-lg text-xs font-mono">
                        <span className="flex items-center gap-2">
                          <span className="text-sand">📄</span> CAMS_CAS_OCT2026.pdf
                        </span>
                        <span className="text-paper/80">✓ Parsed 2.8k rows</span>
                      </div>
                      <div className="flex justify-between items-center bg-paper/10 px-3 py-2 rounded-lg text-xs font-mono">
                        <span className="flex items-center gap-2">
                          <span className="text-sand">📊</span> KFIN_PORTFOLIO.xlsx
                        </span>
                        <span className="text-paper/80">✓ Parsed 1.4k rows</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Step 1: REVIEW (92% confidence bar + Approve/Reject) */}
                {activeStep === 1 && (
                  <div>
                    <div className="flex justify-between items-center mb-4 pb-2 border-b border-paper/20">
                      <span className="font-mono text-xs uppercase tracking-wider text-paper/80">
                        AgentAuditor Ledger Diff
                      </span>
                      <span className="bg-poppy/80 text-paper font-mono text-[10px] px-2 py-0.5 rounded-full">
                        92% Match
                      </span>
                    </div>

                    {/* Matched Transaction */}
                    <div className="bg-paper/10 p-3 rounded-xl mb-4">
                      <div className="flex justify-between text-xs font-mono text-paper/80 mb-1">
                        <span>Folio #884920 · SBI Bluechip</span>
                        <span className="text-sand">₹4,50,000</span>
                      </div>
                      <div className="text-[11px] text-paper/60 font-body">
                        Bank credit ledger confirmed against AMC statement.
                      </div>
                    </div>

                    {/* Confidence bar */}
                    <div className="mb-5">
                      <div className="flex justify-between text-xs font-mono mb-1 text-paper/90">
                        <span>Confidence Threshold</span>
                        <span>92% Verified</span>
                      </div>
                      <div className="w-full h-2.5 bg-paper/20 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sand rounded-full"
                          style={{ width: "92%" }}
                        />
                      </div>
                    </div>

                    {/* Approve / Reject buttons */}
                    <div className="flex gap-2">
                      <button className="flex-1 py-2 rounded-lg bg-poppy text-poppy-text font-mono text-xs uppercase font-semibold tracking-wider shadow">
                        Approve Match
                      </button>
                      <button className="flex-1 py-2 rounded-lg border border-paper/40 text-paper font-mono text-xs uppercase font-semibold tracking-wider hover:bg-paper/10">
                        Flag For Review
                      </button>
                    </div>
                  </div>
                )}

                {/* Step 2: ADVISE (chat bubble + opportunity card) */}
                {activeStep === 2 && (
                  <div>
                    <div className="flex justify-between items-center mb-4 pb-2 border-b border-paper/20">
                      <span className="font-mono text-xs uppercase tracking-wider text-paper/80">
                        WhatsApp Advisory
                      </span>
                      <span className="bg-teal/80 text-paper font-mono text-[10px] px-2 py-0.5 rounded-full">
                        1536-dim Memory
                      </span>
                    </div>

                    {/* WhatsApp Chat Bubble */}
                    <div className="bg-paper/15 rounded-2xl rounded-tl-none p-3.5 mb-3 text-xs leading-relaxed font-body border border-paper/20 text-paper">
                      <div className="font-semibold text-sand mb-1 font-mono text-[11px]">
                        AgentWhatsApp · Client Draft
                      </div>
                      "Hello Priya, your quarterly review shows ₹2.4L in tax-free LTCG gains. Shall we rebalance ₹15,000/mo into your diversified equity SIP?"
                    </div>

                    {/* Opportunity Card */}
                    <div className="bg-paper/10 rounded-xl p-3 border border-paper/20">
                      <div className="flex justify-between items-center font-mono text-xs">
                        <span className="text-sand font-semibold">SIP Step-up Opportunity</span>
                        <span className="bg-poppy/60 text-paper px-2 py-0.5 rounded text-[10px]">
                          +₹15,000 / mo
                        </span>
                      </div>
                      <div className="text-[11px] text-paper/70 mt-1">
                        Matches client goal: Child Education (2032 milestone).
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Anton 72px list IMPORT, REVIEW, ADVISE */}
            <div className={styles.stepsListGroup}>
              {STEPS_DATA.map((step, idx) => {
                const isActive = activeStep === idx;
                return (
                  <div
                    key={step.key}
                    onClick={() => handleStepClick(idx)}
                    className={`${styles.stepsListItem} ${
                      isActive ? styles.stepsItemActive : styles.stepsItemInactive
                    }`}
                  >
                    <div className={styles.stepsItemText}>
                      {step.title}
                      {isActive && <div className={styles.stepsPoppyUnderline} />}
                    </div>
                    {isActive && (
                      <p className={styles.stepsDescText}>{step.desc}</p>
                    )}
                  </div>
                );
              })}

              {/* Action Buttons */}
              <div className={styles.stepsActionsRow}>
                <Link href={DEMO_URL} className={styles.heroBtnPoppy}>
                  Learn More
                </Link>
                <Link href={DEMO_URL} className={styles.heroBtnGhost}>
                  Watch The Demo
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});

Steps.displayName = "Steps";
