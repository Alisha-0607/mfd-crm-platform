import React from "react";
import clsx from "clsx";
import { Sticker } from "./Art";

export interface SimulatedBadgeProps {
  className?: string;
  size?: "sm" | "md";
}

export const SimulatedBadge: React.FC<SimulatedBadgeProps> = ({
  className,
  size = "sm",
}) => {
  return (
    <Sticker
      className={clsx(
        "bg-yellow text-ink border-gold/40 shadow-xs",
        size === "sm" ? "text-[10px] px-2.5 py-0.5" : "text-xs px-3 py-1",
        className
      )}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-poppy" />
      [ SIMULATED ]
    </Sticker>
  );
};
