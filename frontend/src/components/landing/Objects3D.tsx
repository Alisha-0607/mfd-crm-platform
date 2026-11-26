"use client";

import React, { useEffect, useRef, useState } from "react";
import styles from "./landing.module.css";

interface Objects3DProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
}

// 10 glossy 3D objects arranged on a wide S-curve
// 3 depth layers: 1 = back (scale 0.75, z: -50), 2 = mid (scale 1.0, z: 0), 3 = front (scale 1.25, z: 80)
const OBJECTS_DATA = [
  // 1. Gold Coin 1 (top-left of S-curve)
  { id: "gold-1", type: "goldCoin", left: "12%", top: "18%", layer: 2, scale: 1.0 },
  // 2. Cerulean Cube 1 (upper curve)
  { id: "cube-1", type: "ceruleanCube", left: "26%", top: "12%", layer: 3, scale: 1.2 },
  // 3. Teal Ring (upper transition)
  { id: "ring-teal", type: "ringTeal", left: "82%", top: "16%", layer: 1, scale: 0.8 },
  // 4. Gold Coin 2 (upper right)
  { id: "gold-2", type: "goldCoin", left: "88%", top: "34%", layer: 2, scale: 0.95 },
  // 5. Tangerine % Coin (center curve)
  { id: "tangerine-pct", type: "tangerineCoin", left: "68%", top: "48%", layer: 3, scale: 1.15 },
  // 6. Gem (center left)
  { id: "gem-1", type: "gem", left: "18%", top: "52%", layer: 2, scale: 1.05 },
  // 7. Poppy Ring (lower curve)
  { id: "ring-poppy", type: "ringPoppy", left: "24%", top: "74%", layer: 1, scale: 0.85 },
  // 8. Gold Coin 3 (lower left)
  { id: "gold-3", type: "goldCoin", left: "10%", top: "82%", layer: 3, scale: 1.2 },
  // 9. Cerulean Cube 2 (lower center-right)
  { id: "cube-2", type: "ceruleanCube", left: "74%", top: "76%", layer: 2, scale: 1.0 },
  // 10. Gold Coin 4 (lower right)
  { id: "gold-4", type: "goldCoin", left: "86%", top: "84%", layer: 1, scale: 0.85 },
];

// 20 CSS sparkles along the S-curve
const SPARKLES = [
  { left: "15%", top: "14%", delay: "0s", size: 16 },
  { left: "22%", top: "20%", delay: "0.4s", size: 14 },
  { left: "30%", top: "10%", delay: "0.8s", size: 18 },
  { left: "42%", top: "16%", delay: "1.2s", size: 12 },
  { left: "55%", top: "14%", delay: "0.2s", size: 15 },
  { left: "70%", top: "18%", delay: "0.7s", size: 20 },
  { left: "80%", top: "24%", delay: "1.5s", size: 14 },
  { left: "85%", top: "42%", delay: "0.5s", size: 16 },
  { left: "75%", top: "45%", delay: "1.1s", size: 18 },
  { left: "62%", top: "52%", delay: "0.3s", size: 13 },
  { left: "50%", top: "58%", delay: "1.6s", size: 15 },
  { left: "38%", top: "54%", delay: "0.9s", size: 17 },
  { left: "25%", top: "50%", delay: "1.4s", size: 14 },
  { left: "14%", top: "60%", delay: "0.6s", size: 16 },
  { left: "16%", top: "72%", delay: "1.0s", size: 20 },
  { left: "28%", top: "80%", delay: "0.1s", size: 13 },
  { left: "45%", top: "82%", delay: "1.7s", size: 15 },
  { left: "60%", top: "78%", delay: "0.8s", size: 14 },
  { left: "78%", top: "82%", delay: "1.3s", size: 18 },
  { left: "90%", top: "76%", delay: "0.5s", size: 15 },
];

export const Objects3D: React.FC<Objects3DProps> = ({ containerRef }) => {
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [isReduced, setIsReduced] = useState(false);

  useEffect(() => {
    const checkViewport = () => {
      setIsMobile(window.innerWidth <= 760);
      setIsReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    };
    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  // Pointer tilt up to 8 degrees (eased)
  useEffect(() => {
    if (isMobile || isReduced || typeof window === "undefined") return;

    let targetX = 0;
    let targetY = 0;
    let currX = 0;
    let currY = 0;
    let rafId: number | null = null;
    let isVisible = true;

    const onPointerMove = (e: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;

      targetY = nx * 16; // -8deg to +8deg
      targetX = -ny * 16;
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
    };

    const animate = () => {
      if (isVisible) {
        currX += (targetX - currX) * 0.08;
        currY += (targetY - currY) * 0.08;
        if (sceneRef.current) {
          sceneRef.current.style.transform = `perspective(1200px) rotateX(${currX.toFixed(2)}deg) rotateY(${currY.toFixed(2)}deg)`;
        }
      }
      rafId = requestAnimationFrame(animate);
    };

    const container = containerRef.current;
    if (container) {
      container.addEventListener("pointermove", onPointerMove);
      container.addEventListener("pointerleave", onPointerLeave);
    }

    rafId = requestAnimationFrame(animate);

    const onVisChange = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVisChange);

    return () => {
      if (container) {
        container.removeEventListener("pointermove", onPointerMove);
        container.removeEventListener("pointerleave", onPointerLeave);
      }
      document.removeEventListener("visibilitychange", onVisChange);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [containerRef, isMobile, isReduced]);

  // Mobile limit: 8 objects max
  const visibleObjects = isMobile ? OBJECTS_DATA.slice(0, 8) : OBJECTS_DATA;

  return (
    <div className={styles.objectsOverlay} aria-hidden="true">
      <div ref={sceneRef} className={styles.objectsTiltWrapper}>
        {/* Render 10 3D objects */}
        {visibleObjects.map((obj) => {
          const zDepth = obj.layer === 1 ? -40 : obj.layer === 3 ? 60 : 0;
          const style: React.CSSProperties = {
            left: obj.left,
            top: obj.top,
            transform: `translateZ(${zDepth}px) scale(${obj.scale})`,
            zIndex: obj.layer,
          };

          return (
            <div key={obj.id} className={styles.object3d} style={style}>
              {/* 4 Cream-gold coins with wine rim and rupee symbol */}
              {obj.type === "goldCoin" && (
                <div className={styles.goldCoin}>
                  <span>₹</span>
                </div>
              )}

              {/* 1 Tangerine % coin */}
              {obj.type === "tangerineCoin" && (
                <div className={styles.tangerineCoin}>
                  <span>%</span>
                </div>
              )}

              {/* 2 Rings (teal, poppy) */}
              {obj.type === "ringTeal" && <div className={styles.ringTeal} />}
              {obj.type === "ringPoppy" && <div className={styles.ringPoppy} />}

              {/* 2 Cerulean cubes (6 faces) */}
              {obj.type === "ceruleanCube" && (
                <div className={styles.cubeContainer}>
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceFront}`} />
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceBack}`} />
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceRight}`} />
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceLeft}`} />
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceTop}`} />
                  <div className={`${styles.cubeFaceInner} ${styles.cubeFaceBottom}`} />
                </div>
              )}

              {/* 1 Gem (multi-faceted gradient polygon) */}
              {obj.type === "gem" && (
                <svg
                  viewBox="0 0 100 100"
                  className={styles.gemPolygon}
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="gemGradTop" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#FFFBEF" stopOpacity="0.9" />
                      <stop offset="100%" stopColor="#D7261E" />
                    </linearGradient>
                    <linearGradient id="gemGradMid" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#D7261E" />
                      <stop offset="100%" stopColor="#5C1118" />
                    </linearGradient>
                    <linearGradient id="gemGradBottom" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#5C1118" />
                      <stop offset="100%" stopColor="#1E1512" />
                    </linearGradient>
                  </defs>
                  {/* Facet Top */}
                  <polygon points="50,5 90,32 10,32" fill="url(#gemGradTop)" />
                  {/* Facet Center Left */}
                  <polygon points="10,32 50,5 50,60" fill="url(#gemGradTop)" opacity="0.8" />
                  {/* Facet Center Right */}
                  <polygon points="90,32 50,5 50,60" fill="url(#gemGradMid)" />
                  {/* Facet Lower Left */}
                  <polygon points="10,32 50,60 50,95" fill="url(#gemGradBottom)" />
                  {/* Facet Lower Right */}
                  <polygon points="90,32 50,60 50,95" fill="url(#gemGradMid)" />
                </svg>
              )}
            </div>
          );
        })}

        {/* 20 CSS Sparkles */}
        {!isMobile &&
          SPARKLES.map((sp, idx) => (
            <div
              key={idx}
              className={styles.sparkleDot}
              style={{
                left: sp.left,
                top: sp.top,
                animationDelay: sp.delay,
                width: sp.size,
                height: sp.size,
              }}
            >
              <svg viewBox="0 0 24 24" fill="#E8B923" width="100%" height="100%">
                <path d="M12 0 L14 9 L23 12 L14 15 L12 24 L10 15 L1 12 L10 9 Z" />
              </svg>
            </div>
          ))}
      </div>
    </div>
  );
};
