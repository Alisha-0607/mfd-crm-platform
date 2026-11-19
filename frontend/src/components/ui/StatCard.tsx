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
  tint?: "default" | "plum" | "mauve" | "rose" | "cream";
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
  return (
    <Card
      onClick={onClick}
      className={clsx(
        "p-6 flex flex-col justify-between relative overflow-hidden",
        onClick && "cursor-pointer hover:-translate-y-0.5",
        tint === "default" && "bg-white dark:bg-indigo-surface",
        tint === "plum" && "bg-gradient-to-br from-plum/10 to-transparent dark:from-plum/30 border-plum/20",
        tint === "mauve" && "bg-gradient-to-br from-mauve/10 to-transparent dark:from-mauve/30 border-mauve/20",
        tint === "rose" && "bg-gradient-to-br from-rose/20 to-transparent dark:from-rose/15 border-rose/30",
        tint === "cream" && "bg-gradient-to-br from-cream/40 to-white dark:from-cream/10 border-rose/20",
        className
      )}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold tracking-wide uppercase text-mauve dark:text-rose/80">
          {title}
        </span>
        {icon && (
          <div className="p-2.5 rounded-full bg-cream/50 dark:bg-plum/40 text-plum dark:text-rose">
            {icon}
          </div>
        )}
      </div>

      <div className="my-1">
        <div className="text-3xl font-bold tracking-tight text-ink dark:text-cream tabular-nums">
          {value}
        </div>
      </div>

      {(subtitle || trend) && (
        <div className="mt-3 flex items-center justify-between text-xs text-mauve/90 dark:text-rose/70">
          {subtitle && <span>{subtitle}</span>}
          {trend && (
            <span
              className={clsx(
                "font-medium px-2 py-0.5 rounded-full",
                trend.isPositive
                  ? "bg-success-light text-success dark:bg-success/20 dark:text-success-dark"
                  : "bg-danger-light text-danger dark:bg-danger/20 dark:text-danger-dark"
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
