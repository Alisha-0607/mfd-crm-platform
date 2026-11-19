import React from "react";
import clsx from "clsx";

export interface GlossyOrbProps {
  className?: string;
  size?: number;
}

export const GlossyOrb: React.FC<GlossyOrbProps> = ({ className, size = 140 }) => {
  return (
    <div
      className={clsx("glossy-orb shrink-0", className)}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    />
  );
};
