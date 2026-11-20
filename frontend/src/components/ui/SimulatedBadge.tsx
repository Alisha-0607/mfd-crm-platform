import React from "react";
import clsx from "clsx";

export interface SimulatedBadgeProps {
  className?: string;
  size?: "sm" | "md";
}

export const SimulatedBadge: React.FC<SimulatedBadgeProps> = ({
  className,
  size = "sm",
}) => {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full font-bold bg-[#FFD9C7] text-[#111111] border-[1.5px] border-border dark:border-border-card shadow-xs",
        size === "sm" && "text-[10px] px-2.5 py-0.5 gap-1",
        size === "md" && "text-xs px-3 py-1 gap-1.5",
        className
      )}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#111111] animate-pulse" />
      Simulated
    </span>
  );
};
