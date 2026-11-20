import React from "react";
import clsx from "clsx";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated" | "subtle" | "tinted";
  rounded?: "default" | "pill" | "full";
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = "default", rounded = "default", children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={clsx(
          "border-[1.5px] border-border dark:border-border-card transition-all duration-200 hover:-translate-y-[2px]",
          rounded === "default" && "rounded-[20px]",
          rounded === "pill" && "rounded-full",
          rounded === "full" && "rounded-full",
          variant === "default" && "bg-surface dark:bg-surface",
          variant === "elevated" && "bg-surface dark:bg-surface-raised shadow-sm",
          variant === "subtle" && "bg-purple-light/30 dark:bg-surface-raised/40",
          variant === "tinted" && "bg-purple-light/45 dark:bg-surface-raised/60",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
Card.displayName = "Card";
