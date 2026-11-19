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
        "inline-flex items-center rounded-full font-semibold bg-rose/25 text-ink dark:bg-rose/15 dark:text-rose border border-rose/40",
        size === "sm" && "text-[10px] px-2 py-0.5 gap-1",
        size === "md" && "text-xs px-2.5 py-1 gap-1.5",
        className
      )}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-mauve animate-pulse" />
      Simulated
    </span>
  );
};
