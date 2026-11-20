import React from "react";
import clsx from "clsx";

export interface FloatingCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export const FloatingCard: React.FC<FloatingCardProps> = ({
  children,
  className,
  ...props
}) => {
  return (
    <div
      className={clsx(
        "relative rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card p-5 shadow-[0_12px_24px_-8px_rgba(17,17,17,0.18)] dark:shadow-[0_12px_24px_-8px_rgba(0,0,0,0.5)] transform -rotate-2 hover:rotate-0 transition-all duration-200 z-10",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
