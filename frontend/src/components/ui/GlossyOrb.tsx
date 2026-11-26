import React from "react";
import clsx from "clsx";

export interface GlossyOrbProps {
  className?: string;
  size?: number;
}

/**
 * Modern CSS Gradient Orb
 */
export const GlossyOrb: React.FC<GlossyOrbProps> = ({ className, size = 140 }) => {
  return (
    <div
      className={clsx(
        "shrink-0 select-none rounded-full pointer-events-none blur-2xl opacity-25 bg-gradient-to-tr from-accent via-cerulean to-poppy",
        className
      )}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    />
  );
};
