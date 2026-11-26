import React from "react";
import clsx from "clsx";

export interface StatStripItem {
  label: string;
  value: React.ReactNode;
  change?: string;
  isPositive?: boolean;
}

export interface StatStripProps {
  items: StatStripItem[];
  className?: string;
}

/**
 * StatStrip: Big numbers divided by thin lines, no boxes.
 * Key numbers rendered in Anton font-display.
 */
export const StatStrip: React.FC<StatStripProps> = ({ items, className }) => {
  const count = items.length;
  return (
    <div
      className={clsx(
        "grid grid-cols-2 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-line py-6 w-full",
        count === 5 ? "lg:grid-cols-5" : count === 4 ? "lg:grid-cols-4" : "md:grid-cols-3",
        className
      )}
    >
      {items.map((item, idx) => (
        <div key={idx} className="flex flex-col px-4 sm:px-6 py-3">
          <span className="text-[13px] font-semibold text-muted uppercase tracking-[0.1em] mb-1">
            {item.label}
          </span>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl sm:text-3xl lg:text-4xl font-display uppercase tracking-normal text-accent tabular-nums leading-none">
              {item.value}
            </span>
            {item.change && (
              <span
                className={clsx(
                  "text-xs font-mono font-medium tabular-nums",
                  item.isPositive ? "text-ink" : "text-wine"
                )}
              >
                {item.change}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
