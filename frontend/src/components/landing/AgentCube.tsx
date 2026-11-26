"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { AGENT_NAMES } from "@/config/brand";
import styles from "./landing.module.css";

interface AgentItem {
  id: string;
  name: string;
  title: string;
  caption: string;
  gradient: string; // for visual face: teal, tangerine, pink, night
  iconSvg: React.ReactNode;
  miniUi: React.ReactNode;
}

const AGENTS: AgentItem[] = [
  {
    id: "auditor",
    name: AGENT_NAMES.auditor,
    title: "AGENTAUDITOR",
    caption:
      "Automates ledger matching, discrepancy detection, and commission reconciliation across CAMS & KFintech down to the paisa with 92% confidence scoring.",
    gradient: "linear-gradient(135deg, #1F7A87 0%, #164E63 100%)", // Teal
    iconSvg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-6 h-6">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
    miniUi: (
      <div className="space-y-2 text-paper text-xs font-mono">
        <div className="flex justify-between border-b border-paper/20 pb-2">
          <span>RTA LEDGER VERIFICATION</span>
          <span className="text-sand">● 92% CONFIDENCE</span>
        </div>
        <div className="bg-paper/10 p-2.5 rounded-lg flex justify-between items-center">
          <span>CAMS CAS · 4,210 txns</span>
          <span className="text-teal font-semibold">Matched (₹0 delta)</span>
        </div>
        <div className="bg-paper/10 p-2.5 rounded-lg flex justify-between items-center">
          <span>KFin CAS · 1,840 txns</span>
          <span className="text-teal font-semibold">Auto-Reconciled</span>
        </div>
        <div className="text-[11px] text-paper/70 pt-1">
          ✓ Discrepancies isolated: 0 · Commission ledger approved
        </div>
      </div>
    ),
  },
  {
    id: "crm",
    name: AGENT_NAMES.crm,
    title: "AGENTCRM",
    caption:
      "1536-dimensional semantic memory maps family relationships, milestone targets, risk profiles, and tax-loss harvesting moments effortlessly.",
    gradient: "linear-gradient(135deg, #F28C28 0%, #B45309 100%)", // Tangerine
    iconSvg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-6 h-6">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
    miniUi: (
      <div className="space-y-2 text-paper text-xs font-mono">
        <div className="flex justify-between border-b border-paper/20 pb-2">
          <span>SEMANTIC CLIENT VECTOR</span>
          <span className="text-sand">1536 DIMENSIONS</span>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <span className="bg-paper/20 px-2 py-1 rounded text-[11px]">[ RETIREMENT 2032 ]</span>
          <span className="bg-paper/20 px-2 py-1 rounded text-[11px]">[ 30% TAX BRACKET ]</span>
          <span className="bg-paper/20 px-2 py-1 rounded text-[11px]">[ CHILD EDUCATION ]</span>
        </div>
        <div className="bg-paper/10 p-2.5 rounded-lg text-[11px] text-paper/85 mt-2">
          Folio drift alert: Equity exposure drifted +4.2% above moderate risk envelope.
        </div>
      </div>
    ),
  },
  {
    id: "whatsapp",
    name: AGENT_NAMES.whatsapp,
    title: "AGENTWHATSAPP",
    caption:
      "Drafts personalized, regulatory-compliant client messages and portfolio summaries sent through official WhatsApp channels with advisor-in-the-loop approvals.",
    gradient: "linear-gradient(135deg, #F29CC0 0%, #BE185D 100%)", // Pink
    iconSvg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-6 h-6">
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    ),
    miniUi: (
      <div className="space-y-2 text-paper text-xs font-mono">
        <div className="flex justify-between border-b border-paper/20 pb-2">
          <span>WHATSAPP CONVERSATION</span>
          <span className="text-sand">VERIFIED DISPATCH</span>
        </div>
        <div className="bg-paper/20 rounded-xl rounded-tl-none p-3 text-[11px] font-body leading-relaxed text-paper">
          "Hi Sharma family! Your quarterly mutual fund portfolio performance report is prepared with net AUM of ₹1.42 Cr (+14.8% YoY)."
        </div>
        <div className="flex gap-2 pt-1 font-mono text-[10px]">
          <span className="bg-paper/30 px-2.5 py-1 rounded text-paper font-semibold">✓ Send WhatsApp</span>
          <span className="border border-paper/30 px-2.5 py-1 rounded text-paper/70">Edit Draft</span>
        </div>
      </div>
    ),
  },
  {
    id: "orchestrator",
    name: AGENT_NAMES.orchestrator,
    title: "AGENTORCHESTRATOR",
    caption:
      "Coordinates multi-agent workflows, scheduled statement fetches, queue retries, and cross-agent context handoffs in real time.",
    gradient: "linear-gradient(135deg, #0F1A30 0%, #16264A 100%)", // Night
    iconSvg: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-6 h-6">
        <rect x="2" y="2" width="20" height="8" rx="2" ry="2" />
        <rect x="2" y="14" width="20" height="8" rx="2" ry="2" />
        <line x1="6" y1="6" x2="6.01" y2="6" />
        <line x1="6" y1="18" x2="6.01" y2="18" />
      </svg>
    ),
    miniUi: (
      <div className="space-y-2 text-paper text-xs font-mono">
        <div className="flex justify-between border-b border-paper/20 pb-2">
          <span>MULTI-AGENT PIPELINE</span>
          <span className="text-teal">● ALL HEALTHY</span>
        </div>
        <div className="bg-paper/10 p-2 rounded flex justify-between items-center text-[11px]">
          <span>Auditor → CRM Handshake</span>
          <span className="text-sand">18ms</span>
        </div>
        <div className="bg-paper/10 p-2 rounded flex justify-between items-center text-[11px]">
          <span>CRM → WhatsApp Dispatch</span>
          <span className="text-sand">42ms</span>
        </div>
        <div className="text-[10px] text-paper/60 pt-1">
          Worker Pool: 4 active agents · 0 queued backlogs
        </div>
      </div>
    ),
  },
];

export const AgentCube: React.FC = () => {
  const [step, setStep] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [isReduced, setIsReduced] = useState(false);
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const touchStartY = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setIsReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
  }, []);

  const nextStep = useCallback(() => {
    setStep((prev) => (prev + 1) % AGENTS.length);
  }, []);

  const prevStep = useCallback(() => {
    setStep((prev) => (prev - 1 + AGENTS.length) % AGENTS.length);
  }, []);

  // Auto-advance 4s until user interaction
  useEffect(() => {
    if (hasInteracted || isReduced) return;
    const interval = setInterval(() => {
      if (!document.hidden) {
        nextStep();
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [hasInteracted, isReduced, nextStep]);

  // Touch Swipe
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const diff = touchStartY.current - e.changedTouches[0].clientY;
    if (Math.abs(diff) > 40) {
      setHasInteracted(true);
      if (diff > 0) nextStep();
      else prevStep();
    }
    touchStartY.current = null;
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      setHasInteracted(true);
      nextStep();
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      setHasInteracted(true);
      prevStep();
    }
  };

  return (
    <section
      id="agents"
      ref={sectionRef}
      className={styles.agentCubeSection}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      aria-label="Agent Capabilities"
    >
      <h2 className={styles.agentHeader}>WHAT THE AGENTS DO</h2>

      {/* Two synced 3D boxes side by side */}
      <div className={styles.agentSyncedWrapper}>
        {/* LEFT BOX: Text Faces */}
        <div className={styles.agentPerspectiveBox}>
          <div
            className={styles.agent3dCube}
            style={
              isReduced
                ? {}
                : {
                    transform: `rotateX(${-90 * step}deg)`,
                  }
            }
          >
            {AGENTS.map((agent, i) => (
              <div
                key={agent.id}
                className={`${styles.agentFaceWrapper} ${
                  i === 0
                    ? styles.agentFace0
                    : i === 1
                    ? styles.agentFace1
                    : i === 2
                    ? styles.agentFace2
                    : styles.agentFace3
                }`}
                style={isReduced ? { opacity: step === i ? 1 : 0, transition: "opacity 0.3s ease" } : {}}
              >
                <div className={styles.agentPaperCard}>
                  <div className={styles.agentCardIcon}>{agent.iconSvg}</div>
                  <h3 className={styles.agentCardTitle}>{agent.title}</h3>
                  <p className={styles.agentCardCaption}>{agent.caption}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* RIGHT BOX: Visual Faces (80ms later transition) */}
        <div className={styles.agentPerspectiveBox}>
          <div
            className={styles.agent3dCube}
            style={
              isReduced
                ? {}
                : {
                    transform: `rotateX(${-90 * step}deg)`,
                    transitionDelay: "80ms",
                  }
            }
          >
            {AGENTS.map((agent, i) => (
              <div
                key={agent.id}
                className={`${styles.agentFaceWrapper} ${
                  i === 0
                    ? styles.agentFace0
                    : i === 1
                    ? styles.agentFace1
                    : i === 2
                    ? styles.agentFace2
                    : styles.agentFace3
                }`}
                style={isReduced ? { opacity: step === i ? 1 : 0, transition: "opacity 0.3s ease" } : {}}
              >
                <div
                  className={styles.agentVisualCard}
                  style={{ background: agent.gradient }}
                >
                  <div className={styles.agentMiniGlassUI}>{agent.miniUi}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Controls Bar: Dots left, Circular arrows right */}
      <div className={styles.agentControlsBar}>
        <div className={styles.agentDotsRow}>
          {AGENTS.map((_, i) => (
            <div
              key={i}
              onClick={() => {
                setHasInteracted(true);
                setStep(i);
              }}
              className={`${styles.agentDotItem} ${
                step === i ? styles.agentDotActive : ""
              }`}
              aria-label={`Jump to agent ${i + 1}`}
            />
          ))}
        </div>

        <div className={styles.agentArrowsRow}>
          <button
            onClick={() => {
              setHasInteracted(true);
              prevStep();
            }}
            className={styles.agentCircleArrow}
            aria-label="Previous Agent"
          >
            ↑
          </button>
          <button
            onClick={() => {
              setHasInteracted(true);
              nextStep();
            }}
            className={styles.agentCircleArrow}
            aria-label="Next Agent"
          >
            ↓
          </button>
        </div>
      </div>
    </section>
  );
};
