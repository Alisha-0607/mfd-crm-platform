import React from "react";
import clsx from "clsx";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "text" | "rectangular" | "circular" | "pill";
}

export const Skeleton: React.FC<SkeletonProps> = ({
  variant = "rectangular",
  className,
  ...props
}) => {
  return (
    <div
      className={clsx(
        "animate-pulse bg-black/8 dark:bg-white/10",
        variant === "text" && "h-4 rounded-md my-1",
        variant === "rectangular" && "rounded-[14px]",
        variant === "circular" && "rounded-full",
        variant === "pill" && "rounded-full h-8",
        className
      )}
      {...props}
    />
  );
};

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 5,
  cols = 4,
}) => {
  return (
    <div className="space-y-3 p-4">
      <div className="flex gap-4 pb-2 border-b-[1.5px] border-border dark:border-border-card">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} variant="text" className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-4 items-center py-2.5">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} variant="text" className="h-5 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
};
