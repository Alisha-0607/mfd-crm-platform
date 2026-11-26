"use client";

import { useEffect, useRef } from "react";

export interface ScrollSectionRegistration {
  element: HTMLElement | null;
  onProgress?: (progress: number) => void;
}

export function useScrollProgress(
  getSections: () => (HTMLElement | null | { element: HTMLElement | null; onProgress?: (p: number) => void })[]
) {
  const getSectionsRef = useRef(getSections);
  getSectionsRef.current = getSections;

  useEffect(() => {
    if (typeof window === "undefined") return;

    let rafId: number | null = null;
    let isHidden = typeof document !== "undefined" ? document.hidden : false;

    const onVisibilityChange = () => {
      isHidden = document.hidden;
      if (!isHidden) {
        requestUpdate();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const update = () => {
      rafId = null;
      if (isHidden) return;

      const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const sections = getSectionsRef.current();

      sections.forEach((item) => {
        if (!item) return;
        const element = "element" in item ? item.element : item;
        const onProgress = "onProgress" in item ? item.onProgress : undefined;

        if (!element) return;

        if (isReduced) {
          element.style.setProperty("--p", "0");
          if (onProgress) onProgress(0);
          return;
        }

        const rect = element.getBoundingClientRect();
        const totalScrollable = element.offsetHeight - window.innerHeight;

        let p = 0;
        if (totalScrollable > 0) {
          p = Math.min(Math.max(-rect.top / totalScrollable, 0), 1);
        } else {
          // Fallback for single viewport sections
          const traveled = window.innerHeight - rect.top;
          const range = window.innerHeight + element.offsetHeight;
          p = Math.min(Math.max(traveled / range, 0), 1);
        }

        // Direct CSS variable update on the section DOM node (zero React state updates per frame)
        element.style.setProperty("--p", p.toFixed(4));
        if (onProgress) {
          onProgress(p);
        }
      });
    };

    const requestUpdate = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate, { passive: true });

    // Initial calculation on mount
    requestUpdate();

    return () => {
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);
}
