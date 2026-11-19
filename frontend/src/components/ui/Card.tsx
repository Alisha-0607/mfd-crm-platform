import React from "react";
import clsx from "clsx";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated" | "subtle" | "tinted";
  rounded?: "default" | "pill" | "full";
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = "default", children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={clsx(
          "rounded-[24px] transition-all duration-200",
          variant === "default" &&
            "bg-white dark:bg-indigo-surface border border-plum/10 dark:border-rose/10 shadow-soft",
          variant === "elevated" &&
            "bg-white dark:bg-indigo-card border border-plum/15 dark:border-rose/15 shadow-card hover:shadow-lg",
          variant === "subtle" &&
            "bg-cream-light dark:bg-indigo/40 border border-plum/5 dark:border-rose/5",
          variant === "tinted" &&
            "bg-gradient-to-br from-cream-light to-white dark:from-indigo-surface dark:to-plum/20 border border-rose/25",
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
