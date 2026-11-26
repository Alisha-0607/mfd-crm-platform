import React from "react";
import clsx from "clsx";

export interface GradientPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

/**
 * GradientPanel: Warm dark gradient panel with soft inner line.
 */
export const GradientPanel = React.forwardRef<HTMLDivElement, GradientPanelProps>(
  ({ children, className, style, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={clsx(
          "rounded-[32px] p-6 sm:p-8 text-[#FBF4DC] relative overflow-hidden transition-all duration-150 shadow-panel",
          className
        )}
        style={{
          background: "linear-gradient(145deg, #1E1816, #2A211E 55%, #14100F)",
          boxShadow: "inset 0 1px 1px 0 rgba(251, 244, 220, 0.2)",
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
GradientPanel.displayName = "GradientPanel";
