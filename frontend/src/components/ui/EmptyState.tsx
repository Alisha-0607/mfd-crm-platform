import React from "react";
import clsx from "clsx";
import { Button } from "./Button";
import { Illustration, IllustrationName } from "./Illustrations";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  illustration?: IllustrationName;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  illustration,
  title,
  description,
  actionLabel,
  onAction,
  className,
}) => {
  return (
    <div
      className={clsx(
        "flex flex-col items-center justify-center p-10 text-center rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-dashed border-border dark:border-border-card",
        className
      )}
    >
      {illustration ? (
        <div className="mb-4">
          <Illustration name={illustration} size={64} />
        </div>
      ) : icon ? (
        <div className="w-14 h-14 rounded-full flex items-center justify-center mb-4 bg-purple-light text-ink border-[1.5px] border-border dark:border-border-card shadow-xs">
          {icon}
        </div>
      ) : (
        <div className="mb-4">
          <Illustration name="magnifier" size={64} />
        </div>
      )}
      <h3 className="text-base font-heading font-bold text-ink dark:text-ink mb-1">
        {title}
      </h3>
      {description && (
        <p className="text-sm text-muted dark:text-muted max-w-sm mb-5 font-medium">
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
