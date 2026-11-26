import React from "react";
import clsx from "clsx";

export interface StepItem {
  id: string;
  label: string;
  description?: string;
  href?: string;
  status?: "pending" | "current" | "complete";
}

export interface StepListProps {
  steps: StepItem[];
  activeId: string;
  onChange?: (id: string) => void;
  variant?: "default" | "on-gradient";
  className?: string;
}

export const StepList: React.FC<StepListProps> = ({
  steps,
  activeId,
  onChange,
  variant = "default",
  className,
}) => {
  const isOnGradient = variant === "on-gradient";

  return (
    <div className={clsx("flex flex-col gap-4 w-full", className)}>
      {steps.map((step, idx) => {
        const isActive = step.id === activeId;
        return (
          <div
            key={step.id}
            onMouseEnter={() => onChange && onChange(step.id)}
            onClick={() => onChange && onChange(step.id)}
            className={clsx(
              "text-left group transition-all duration-150 py-2.5 px-3 rounded-[16px] focus-visible:outline-none flex items-start justify-between gap-3",
              onChange ? "cursor-pointer" : "cursor-default",
              isOnGradient
                ? isActive
                  ? "bg-white/10"
                  : "hover:bg-white/5"
                : isActive
                ? "bg-sand/60 dark:bg-sand/40"
                : "hover:bg-sand/30"
            )}
          >
            <div className="flex items-baseline gap-3.5 flex-1">
              <span
                className={clsx(
                  "text-xs font-mono tabular-nums transition-colors shrink-0",
                  isOnGradient
                    ? isActive
                      ? "text-yellow font-semibold"
                      : "text-white/60"
                    : isActive
                    ? "text-poppy font-semibold"
                    : "text-muted"
                )}
              >
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div className="flex-1">
                <span
                  className={clsx(
                    "text-base sm:text-lg font-medium transition-all inline-block",
                    isOnGradient
                      ? isActive
                        ? "text-white font-semibold underline decoration-white decoration-2 underline-offset-4"
                        : "text-white/70 group-hover:text-white"
                      : isActive
                      ? "text-ink font-semibold underline decoration-accent decoration-2 underline-offset-4"
                      : "text-muted group-hover:text-ink"
                  )}
                >
                  {step.label}
                </span>
                {step.description && (
                  <p
                    className={clsx(
                      "text-xs sm:text-sm mt-1 transition-colors leading-relaxed",
                      isOnGradient
                        ? isActive
                          ? "text-white/90"
                          : "text-white/60"
                        : isActive
                        ? "text-muted"
                        : "text-muted/70"
                    )}
                  >
                    {step.description}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
