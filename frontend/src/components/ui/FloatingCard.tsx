import React from "react";
import clsx from "clsx";

export interface FloatingCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

/**
 * FloatingCard: Calm unrotated card with hairline border and soft shadow.
 */
export const FloatingCard: React.FC<FloatingCardProps> = ({
  children,
  className,
  ...props
}) => {
  return (
    <div
      className={clsx(
        "relative rounded-[24px] bg-surface border border-border p-6 shadow-card transition-all duration-150 hover:-translate-y-[2px]",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
