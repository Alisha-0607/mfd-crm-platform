import React from "react";
import clsx from "clsx";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export interface HeroHeaderProps {
  badge?: React.ReactNode;
  badgeVariant?: "default" | "yellow";
  title: React.ReactNode;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  onCta?: () => void;
  ghostLabel?: string;
  ghostHref?: string;
  onGhost?: () => void;
  action?: React.ReactNode;
  children?: React.ReactNode;
  align?: "center" | "left";
  compact?: boolean;
  className?: string;
}

export const HeroHeader: React.FC<HeroHeaderProps> = ({
  badge,
  badgeVariant = "default",
  title,
  subtitle,
  ctaLabel,
  ctaHref,
  onCta,
  ghostLabel,
  ghostHref,
  onGhost,
  action,
  children,
  align = "center",
  compact = false,
  className,
}) => {
  const isLeft = align === "left";

  return (
    <div
      className={clsx(
        "flex flex-col",
        isLeft ? "items-start text-left w-full" : "items-center text-center max-w-4xl mx-auto",
        compact ? "py-6 sm:py-8" : "py-10 sm:py-16",
        className
      )}
    >
      {badge && (
        <div
          className={clsx(
            "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium border select-none",
            badgeVariant === "yellow"
              ? "bg-yellow text-ink border-line"
              : "bg-sand text-ink border-line",
            compact ? "mb-3" : "mb-6"
          )}
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-poppy" />
          {badge}
        </div>
      )}

      <h1
        className={clsx(
          "font-display uppercase text-ink tracking-normal leading-[0.95]",
          compact
            ? "text-3xl sm:text-4xl md:text-5xl"
            : "text-[clamp(44px,6vw,76px)] max-w-3xl"
        )}
      >
        {title}
      </h1>

      {subtitle && (
        <p
          className={clsx(
            "text-muted leading-relaxed font-body",
            compact
              ? "mt-2.5 text-xs sm:text-sm max-w-2xl font-normal"
              : "mt-5 text-sm sm:text-base max-w-xl"
          )}
        >
          {subtitle}
        </p>
      )}

      {(action || ctaLabel || ghostLabel || children) && (
        <div
          className={clsx(
            "flex flex-wrap items-center gap-3",
            compact ? "mt-5" : "mt-8",
            isLeft ? "justify-start" : "justify-center"
          )}
        >
          {ctaLabel && (
            ctaHref ? (
              <Link
                href={ctaHref}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-poppy text-poppy-text hover:bg-poppy-hover shadow-xs hover:-translate-y-[2px] transition-all duration-150"
              >
                {ctaLabel}
              </Link>
            ) : (
              <button
                type="button"
                onClick={onCta}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-poppy text-poppy-text hover:bg-poppy-hover shadow-xs hover:-translate-y-[2px] transition-all duration-150"
              >
                {ctaLabel}
              </button>
            )
          )}

          {ghostLabel && (
            ghostHref ? (
              <Link
                href={ghostHref}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-xs sm:text-sm font-medium text-ink hover:text-poppy transition-colors group"
              >
                <span>{ghostLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={onGhost}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-xs sm:text-sm font-medium text-ink hover:text-poppy transition-colors group"
              >
                <span>{ghostLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </button>
            )
          )}

          {action}
          {children}
        </div>
      )}
    </div>
  );
};
