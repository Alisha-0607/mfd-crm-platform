import React from "react";
import clsx from "clsx";
import { Button } from "./Button";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}) => {
  return (
    <div
      className={clsx(
        "flex flex-col items-center justify-center p-10 text-center rounded-[24px] bg-cream-light/40 dark:bg-indigo-surface/40 border border-dashed border-plum/15 dark:border-rose/15",
        className
      )}
    >
      {icon && (
        <div className="w-14 h-14 rounded-full flex items-center justify-center mb-4 bg-cream/70 dark:bg-plum/50 text-plum dark:text-rose">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-ink dark:text-cream mb-1">
        {title}
      </h3>
      {description && (
        <p className="text-sm text-mauve dark:text-rose/80 max-w-sm mb-5">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
