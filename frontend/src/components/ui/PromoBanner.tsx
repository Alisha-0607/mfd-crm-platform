import React from "react";
import clsx from "clsx";
import Link from "next/link";
import { RingGraphic } from "./Art";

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
        "relative overflow-hidden rounded-[24px] p-6 text-white border border-white/10 flex flex-col justify-between shadow-card",
        className
      )}
      style={{
        background: "var(--gradient-panel)",
        boxShadow: "inset 0 1px 1px 0 rgba(255, 255, 255, 0.25)",
      }}
    >
      <div className="flex items-start justify-between gap-4 relative z-10">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-medium tracking-wide uppercase mb-2">
            AI Assistant
          </div>
          <h3 className="text-xl font-heading font-semibold tracking-tight text-white leading-snug">
            {title}
          </h3>
          {description && (
            <p className="text-xs text-white/80 mt-1 max-w-sm font-normal">
              {description}
            </p>
          )}
        </div>
        <div className="shrink-0 -mr-1 -mt-1 opacity-80">
          <RingGraphic size={44} />
        </div>
      </div>

      <div className="mt-5 relative z-10 flex items-center">
        {actionHref ? (
          <Link
            href={actionHref}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-semibold bg-white text-ink border border-border hover:bg-white/90 active:scale-95 transition-all shadow-xs"
          >
            {actionLabel}
          </Link>
        ) : (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-semibold bg-white text-ink border border-border hover:bg-white/90 active:scale-95 transition-all shadow-xs"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
