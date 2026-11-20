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
        "inline-flex p-1 rounded-full bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card overflow-x-auto max-w-full gap-1 shadow-xs",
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
              "flex items-center gap-2 rounded-full font-bold transition-all duration-150 select-none whitespace-nowrap focus-visible:ring-2 focus-visible:ring-purple focus-visible:outline-none",
              size === "sm" && "px-3.5 py-1 text-xs",
              size === "md" && "px-4.5 py-1.5 text-sm",
              isActive
                ? "bg-[#111111] text-white dark:bg-[#F2F2F2] dark:text-[#111111] border-[1.5px] border-transparent shadow-xs"
                : "text-muted hover:text-ink hover:bg-black/5 dark:text-muted dark:hover:text-ink dark:hover:bg-white/5 border-[1.5px] border-transparent"
            )}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={clsx(
                  "text-[10px] px-2 py-0.5 rounded-[14px] font-bold tabular-nums border-[1.5px]",
                  isActive
                    ? "bg-lime text-[#111111] border-ink dark:border-transparent"
                    : "bg-purple-light text-ink dark:bg-purple/20 dark:text-ink border-border dark:border-border-card"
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
