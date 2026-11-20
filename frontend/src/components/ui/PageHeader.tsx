import React from "react";
import clsx from "clsx";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  action,
  children,
  className,
}) => {
  return (
    <div
      className={clsx(
        "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6",
        className
      )}
    >
      <div>
        <h1 className="text-2xl sm:text-3xl font-heading font-bold text-ink dark:text-ink tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-muted dark:text-muted mt-1 font-medium">
            {subtitle}
          </p>
        )}
      </div>
      {(action || children) && (
        <div className="flex items-center gap-2.5 shrink-0">
          {action}
          {children}
        </div>
      )}
    </div>
  );
};
