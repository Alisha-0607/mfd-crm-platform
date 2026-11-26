import React from "react";
import clsx from "clsx";

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

/**
 * GlassCard: 24px radius, 1px line, shadow-card.
 */
export const GlassCard = React.forwardRef<HTMLDivElement, GlassCardProps>(
  ({ children, className, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={clsx(
          "rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card transition-all duration-150 hover:-translate-y-[2px]",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
GlassCard.displayName = "GlassCard";
