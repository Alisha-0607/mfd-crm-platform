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
          "border border-line transition-all duration-150 hover:-translate-y-[2px]",
          rounded === "default" && "rounded-[24px]",
          (rounded === "pill" || rounded === "full") && "rounded-full",
          variant === "default" && "bg-paper dark:bg-paper shadow-card",
          variant === "elevated" && "bg-paper dark:bg-paper shadow-card",
          variant === "subtle" && "bg-sand dark:bg-sand",
          variant === "tinted" && "bg-sand/40 dark:bg-sand/20",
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
