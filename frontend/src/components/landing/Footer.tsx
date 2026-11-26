"use client";

import React from "react";
import Link from "next/link";
import { APP_NAME, DEMO_URL, AGENT_NAMES } from "@/config/brand";
import styles from "./landing.module.css";

export const Footer: React.FC = () => {
  return (
    <footer id="footer" className={styles.footerSection}>
      {/* 6px top edge: tangerine -> poppy -> wine */}
      <div className={styles.footerTopEdge} />

      <div className={styles.footerInner}>
        <div className={styles.footerColsGrid}>
          {/* Column 1: Product */}
          <div className={styles.footerCol}>
            <div className={styles.footerColTitle}>Product</div>
            <div className={styles.footerLinksList}>
              <a href="#product" className={styles.footerLinkItem}>
                Reconciliation Engine
              </a>
              <a href="#agents" className={styles.footerLinkItem}>
                Semantic Memory
              </a>
              <Link href={DEMO_URL} className={styles.footerLinkItem}>
                WhatsApp Advisory
              </Link>
              <Link href={DEMO_URL} className={styles.footerLinkItem}>
                Commission Audits
              </Link>
            </div>
          </div>

          {/* Column 2: Agents */}
          <div className={styles.footerCol}>
            <div className={styles.footerColTitle}>Agents</div>
            <div className={styles.footerLinksList}>
              <a href="#agents" className={styles.footerLinkItem}>
                {AGENT_NAMES.auditor}
              </a>
              <a href="#agents" className={styles.footerLinkItem}>
                {AGENT_NAMES.crm}
              </a>
              <a href="#agents" className={styles.footerLinkItem}>
                {AGENT_NAMES.whatsapp}
              </a>
              <a href="#agents" className={styles.footerLinkItem}>
                {AGENT_NAMES.orchestrator}
              </a>
            </div>
          </div>

          {/* Column 3: API */}
          <div className={styles.footerCol}>
            <div className={styles.footerColTitle}>API</div>
            <div className={styles.footerLinksList}>
              <Link href="/login" className={styles.footerLinkItem}>
                Developer Documentation
              </Link>
              <Link href="/login" className={styles.footerLinkItem}>
                Python SDK
              </Link>
              <Link href="/login" className={styles.footerLinkItem}>
                Webhook Events
              </Link>
              <Link href="/login" className={styles.footerLinkItem}>
                API Keys & Sandbox
              </Link>
            </div>
          </div>

          {/* Column 4: Legal */}
          <div className={styles.footerCol}>
            <div className={styles.footerColTitle}>Legal</div>
            <div className={styles.footerLinksList}>
              <span className={styles.footerLinkItem}>Privacy Policy</span>
              <span className={styles.footerLinkItem}>Terms of Service</span>
              <span className={styles.footerLinkItem}>SEBI Compliance Guidelines</span>
              <span className={styles.footerLinkItem}>Data Protection & ISO 27001</span>
            </div>
          </div>
        </div>

        {/* Bottom row: mono small text, footnote */}
        <div className={styles.footerBottomRow}>
          <span>Demo environment with simulated data.</span>
          <span>© 2026 {APP_NAME} Technologies. All rights reserved.</span>
          <span>ENTERPRISE MFD PLATFORM</span>
        </div>
      </div>
    </footer>
  );
};
