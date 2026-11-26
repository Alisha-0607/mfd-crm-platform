import React from "react";
import clsx from "clsx";

export interface ProgressBarProps {
  value: number; // 0 to 100
  max?: number;
  className?: string;
  fillClassName?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  max = 100,
  className,
  fillClassName,
}) => {
  const percentage = Math.min(100, Math.max(0, (value / max) * 100));

  return (
    <div
      className={clsx(
        "h-2 w-full rounded-full border border-line bg-sand overflow-hidden relative",
        className
      )}
    >
      <div
        className={clsx(
          "h-full rounded-full transition-all duration-300",
          fillClassName || "bg-accent"
        )}
        style={{ width: `${percentage}%` }}
      />
    </div>
  );
};

export interface ConfidenceBarProps {
  confidence: number; // 0 to 1 or 0 to 100
  threshold?: number; // default 92
  showLabel?: boolean;
  className?: string;
}

export const ConfidenceBar: React.FC<ConfidenceBarProps> = ({
  confidence,
  threshold = 92,
  showLabel = true,
  className,
}) => {
  // Normalize to 0-100 percentage
  const pct = confidence <= 1.0 ? Math.round(confidence * 100) : Math.round(confidence);
  const isHigh = pct >= threshold;

  return (
    <div className={clsx("flex items-center gap-2.5", className)}>
      <div className="flex-1 h-2 rounded-full border border-line bg-sand overflow-hidden relative">
        <div
          className={clsx(
            "h-full rounded-full transition-all duration-300",
            isHigh
              ? "bg-accent"
              : pct >= 80
              ? "bg-gold"
              : "bg-wine"
          )}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      {showLabel && (
        <span
          className={clsx(
            "text-xs font-mono font-semibold tabular-nums min-w-[38px] text-right",
            isHigh ? "text-ink" : "text-muted"
          )}
        >
          {pct}%
        </span>
      )}
    </div>
  );
};
