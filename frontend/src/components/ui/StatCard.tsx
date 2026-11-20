import React from "react";
import clsx from "clsx";
import { Card } from "./Card";

export interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: {
    value: string;
    isPositive?: boolean;
  };
  tint?: "default" | "plum" | "mauve" | "rose" | "cream" | "lime" | "teal" | "purple" | "yellow" | "peach";
  className?: string;
  onClick?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  trend,
  tint = "default",
  className,
  onClick,
}) => {
  const getTintBg = () => {
    switch (tint) {
      case "plum":
      case "purple":
        return "bg-[#E4DDFF] dark:bg-surface";
      case "cream":
      case "yellow":
        return "bg-[#FFE9A8] dark:bg-surface";
      case "rose":
      case "peach":
        return "bg-[#FFD9C7] dark:bg-surface";
      case "teal":
        return "bg-[#CCFBF1] dark:bg-surface";
      case "lime":
        return "bg-[#D7F23C] dark:bg-surface";
      case "mauve":
      case "default":
      default:
        return "bg-surface dark:bg-surface";
    }
  };

  return (
    <Card
      onClick={onClick}
      className={clsx(
        "p-6 flex flex-col justify-between relative overflow-hidden border-[1.5px] border-border dark:border-border-card",
        getTintBg(),
        onClick && "cursor-pointer",
        className
      )}
    >
      {/* Faint circle pattern */}
      <svg
        className="absolute -right-6 -bottom-6 w-32 h-32 opacity-15 pointer-events-none text-ink dark:text-muted"
        viewBox="0 0 100 100"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="50" cy="50" r="42" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
        <circle cx="50" cy="50" r="28" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="50" cy="50" r="14" stroke="currentColor" strokeWidth="1" />
      </svg>

      <div className="flex items-center justify-between mb-3 relative z-10">
        <span className="text-xs font-bold tracking-wider uppercase text-muted dark:text-muted">
          {title}
        </span>
        {icon && (
          <div className="p-2.5 rounded-[14px] bg-white/80 dark:bg-black/30 text-ink dark:text-ink border-[1.5px] border-border dark:border-border-card shadow-xs">
            {icon}
          </div>
        )}
      </div>

      <div className="my-1 relative z-10">
        <div className="text-3xl sm:text-4xl font-heading font-bold tracking-tight text-ink dark:text-ink tabular-nums">
          {value}
        </div>
      </div>

      {(subtitle || trend) && (
        <div className="mt-3 flex items-center justify-between text-xs text-muted dark:text-muted relative z-10">
          {subtitle && <span className="font-medium">{subtitle}</span>}
          {trend && (
            <span
              className={clsx(
                "font-bold px-2.5 py-0.5 rounded-[14px] border-[1.5px] tabular-nums",
                trend.isPositive
                  ? "bg-[var(--chip-success-bg)] text-[var(--chip-success-text)] border-border dark:border-border-card"
                  : "bg-[var(--chip-danger-bg)] text-[var(--chip-danger-text)] border-border dark:border-border-card"
              )}
            >
              {trend.value}
            </span>
          )}
        </div>
      )}
    </Card>
  );
};
