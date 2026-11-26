import React from "react";
import clsx from "clsx";
import { Button } from "./Button";
import { ArchFrame, Leaf } from "./Art";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  illustration?: string;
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
        "flex flex-col items-center justify-center p-10 text-center rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card select-none",
        className
      )}
    >
      <div className="relative inline-flex items-center justify-center mb-4">
        {icon ? (
          <div className="w-14 h-14 rounded-full flex items-center justify-center bg-sand text-ink border border-line">
            {icon}
          </div>
        ) : (
          <div className="relative inline-flex items-center justify-center">
            <ArchFrame size={64} color="var(--cerulean)" />
            <Leaf
              size={36}
              color="var(--sage)"
              className="absolute -bottom-1 -right-2 drop-shadow-xs"
            />
          </div>
        )}
      </div>

      <h3 className="text-xl font-display uppercase tracking-normal text-ink mb-1">
        {title}
      </h3>
      {description && (
        <p className="text-sm text-muted max-w-sm mb-5 font-normal font-body leading-relaxed">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction} className="rounded-full">
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
