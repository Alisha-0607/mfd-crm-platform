import React from "react";
import clsx from "clsx";

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
  size?: "sm" | "md";
}

export const Tabs: React.FC<TabsProps> = ({
  tabs,
  activeTab,
  onChange,
  className,
  size = "md",
}) => {
  return (
    <div
      className={clsx(
        "inline-flex p-1 rounded-full bg-sand dark:bg-sand border border-line overflow-x-auto max-w-full gap-1 shadow-xs select-none",
        className
      )}
      role="tablist"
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
              "flex items-center gap-2 rounded-full font-semibold transition-all duration-150 select-none whitespace-nowrap focus-visible:ring-2 focus-visible:ring-poppy focus-visible:outline-none uppercase tracking-[0.1em]",
              size === "sm" && "px-3.5 py-1 text-xs",
              size === "md" && "px-4.5 py-1.5 text-[13px]",
              isActive
                ? "bg-ink text-paper dark:bg-ink dark:text-paper shadow-xs"
                : "text-muted hover:text-ink hover:bg-sand/60 dark:hover:bg-sand/60"
            )}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={clsx(
                  "text-[10px] px-2 py-0.5 rounded-full font-mono font-semibold tabular-nums border",
                  isActive
                    ? "bg-paper/20 text-paper border-transparent"
                    : "bg-paper/40 text-muted border-line"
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
