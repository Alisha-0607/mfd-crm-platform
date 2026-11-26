import React from "react";
import clsx from "clsx";

export interface SegmentedTabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface SegmentedTabsProps {
  tabs: SegmentedTabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
  size?: "sm" | "md";
}

export const SegmentedTabs: React.FC<SegmentedTabsProps> = ({
  tabs,
  activeTab,
  onChange,
  className,
  size = "md",
}) => {
  return (
    <div
      role="tablist"
      className={clsx(
        "inline-flex items-center p-1 rounded-full bg-sand dark:bg-sand border border-line overflow-x-auto max-w-full gap-1 select-none",
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-full font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-poppy whitespace-nowrap uppercase tracking-[0.1em]",
              size === "sm" ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-[13px]",
              isActive
                ? "bg-ink text-paper dark:bg-ink dark:text-paper shadow-xs"
                : "text-muted hover:text-ink hover:bg-sand/60"
            )}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={clsx(
                  "text-[10px] px-1.5 py-0.2 rounded-full font-mono font-semibold tabular-nums",
                  isActive
                    ? "bg-paper/20 text-paper"
                    : "bg-paper/40 text-muted"
                )}
              >
                [{tab.count}]
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
