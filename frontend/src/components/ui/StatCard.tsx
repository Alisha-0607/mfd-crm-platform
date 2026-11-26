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
  tint?:
    | "default"
    | "accent-soft"
    | "peach"
    | "cerulean-pale"
    | "sage-pale"
    | "pink-pale"
    | "yellow"
    | "cream"
    | "cerulean-soft"
    | "cerulean"
    | "surface";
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
      case "accent-soft":
        return "bg-accent-soft/50 dark:bg-accent-soft/20";
      case "peach":
        return "bg-peach dark:bg-peach/20";
      case "cerulean-pale":
      case "cerulean-soft":
      case "cerulean":
        return "bg-cerulean-pale dark:bg-cerulean/20";
      case "sage-pale":
        return "bg-sage-pale dark:bg-sage/20";
      case "pink-pale":
        return "bg-pink-pale dark:bg-pink/20";
      case "yellow":
      case "cream":
        return "bg-yellow dark:bg-yellow/20";
      case "surface":
      case "default":
      default:
        return "bg-paper dark:bg-paper";
    }
  };

  return (
    <Card
      onClick={onClick}
      className={clsx(
        "p-6 flex flex-col justify-between relative overflow-hidden border border-line shadow-card rounded-[24px]",
        getTintBg(),
        onClick && "cursor-pointer hover:-translate-y-1 transition-transform",
        className
      )}
    >
      <div className="flex items-center justify-between mb-3 relative z-10">
        <span className="text-[13px] font-semibold tracking-[0.1em] uppercase text-muted">
          {title}
        </span>
        {icon && (
          <div className="p-2.5 rounded-full bg-sand text-ink border border-line shadow-xs">
            {icon}
          </div>
        )}
      </div>

      <div className="my-1 relative z-10">
        <div className="text-3xl sm:text-4xl font-display font-normal tracking-normal uppercase text-ink tabular-nums leading-none">
          {value}
        </div>
      </div>

      {(subtitle || trend) && (
        <div className="mt-3 flex items-center justify-between text-xs text-muted relative z-10">
          {subtitle && <span className="font-normal font-body">{subtitle}</span>}
          {trend && (
            <span
              className={clsx(
                "font-mono font-medium px-2.5 py-0.5 rounded-full border tabular-nums text-xs",
                trend.isPositive
                  ? "bg-sage-pale text-ink border-sage/30 dark:bg-sage/20 dark:text-ink"
                  : "bg-wine/15 text-wine border-wine/30 dark:bg-wine/20 dark:text-pink-pale"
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
