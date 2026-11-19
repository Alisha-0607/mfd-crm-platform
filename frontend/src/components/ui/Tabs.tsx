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
        "inline-flex p-1.5 rounded-full bg-cream-light/80 dark:bg-indigo-surface border border-plum/10 dark:border-rose/15 overflow-x-auto max-w-full",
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
              "flex items-center gap-2 rounded-full font-medium transition-all duration-150 select-none whitespace-nowrap",
              size === "sm" && "px-3.5 py-1 text-xs",
              size === "md" && "px-4.5 py-1.5 text-sm",
              isActive
                ? "bg-ink text-cream shadow-sm dark:bg-plum dark:text-cream font-semibold"
                : "text-mauve hover:text-ink hover:bg-white/60 dark:text-rose/80 dark:hover:text-cream dark:hover:bg-plum/30"
            )}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={clsx(
                  "text-[10px] px-1.5 py-0.5 rounded-full font-bold tabular-nums",
                  isActive
                    ? "bg-plum text-rose dark:bg-rose dark:text-ink"
                    : "bg-plum/10 text-mauve dark:bg-rose/15 dark:text-rose"
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
