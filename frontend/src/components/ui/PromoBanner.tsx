import React from "react";
import clsx from "clsx";
import Link from "next/link";
import { SparkleIllustration } from "./Illustrations";

export interface PromoBannerProps {
  title: string;
  description?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  className?: string;
}

export const PromoBanner: React.FC<PromoBannerProps> = ({
  title,
  description,
  actionLabel = "Explore",
  actionHref = "/search",
  onAction,
  className,
}) => {
  return (
    <div
      className={clsx(
        "relative overflow-hidden rounded-[20px] p-6 text-white bg-gradient-to-br from-[#7B5CFA] via-[#6F4EF2] to-[#5527D7] border-[1.5px] border-border dark:border-border-card flex flex-col justify-between shadow-sm",
        className
      )}
    >
      <div className="flex items-start justify-between gap-4 relative z-10">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-bold tracking-wide uppercase mb-2">
            AI Assistant
          </div>
          <h3 className="text-xl font-heading font-bold tracking-tight text-white leading-snug">
            {title}
          </h3>
          {description && (
            <p className="text-xs text-white/80 mt-1 max-w-sm font-medium">
              {description}
            </p>
          )}
        </div>
        <div className="shrink-0 -mr-2 -mt-2">
          <SparkleIllustration size={48} className="opacity-90" />
        </div>
      </div>

      <div className="mt-5 relative z-10 flex items-center">
        {actionHref ? (
          <Link
            href={actionHref}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-bold bg-white text-[#111111] border-[1.5px] border-border hover:bg-white/90 active:scale-95 transition-all shadow-sm"
          >
            {actionLabel}
          </Link>
        ) : (
          <button
            onClick={onAction}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-bold bg-white text-[#111111] border-[1.5px] border-border hover:bg-white/90 active:scale-95 transition-all shadow-sm"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
