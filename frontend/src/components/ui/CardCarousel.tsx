import React, { useState } from "react";
import clsx from "clsx";

export interface CardCarouselItem {
  id: string;
  title: string;
  subtitle?: string;
  content?: React.ReactNode;
  badge?: string;
  timeLabel?: string;
  fill?: "cream" | "cerulean-soft" | "surface";
}

export interface CardCarouselProps {
  items: CardCarouselItem[];
  renderItem?: (item: CardCarouselItem, isActive: boolean, index: number) => React.ReactNode;
  className?: string;
  isArch?: boolean;
}

export const CardCarousel: React.FC<CardCarouselProps> = ({
  items,
  renderItem,
  className,
  isArch = false,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <div
      className={clsx(
        "flex flex-row gap-4 overflow-x-auto snap-x snap-mandatory py-4 px-1 no-scrollbar md:overflow-visible",
        className
      )}
    >
      {items.map((item, idx) => {
        const isActive = activeIndex === idx;
        const fillClass =
          item.fill === "cream" || idx % 3 === 0
            ? "bg-sand/60 dark:bg-sand/30"
            : item.fill === "cerulean-soft" || idx % 3 === 1
            ? "bg-cerulean-pale dark:bg-cerulean/20"
            : "bg-paper dark:bg-paper";

        return (
          <div
            key={item.id}
            onMouseEnter={() => setActiveIndex(idx)}
            onClick={() => setActiveIndex(idx)}
            className={clsx(
              "snap-center shrink-0 w-[82vw] sm:w-[320px] md:w-auto md:shrink md:flex-1 min-h-[340px] p-6 border border-line transition-all duration-300 ease-out cursor-pointer flex flex-col justify-between select-none shadow-card",
              isArch
                ? "rounded-t-[999px] rounded-b-[24px] pt-12"
                : "rounded-[24px]",
              fillClass,
              isActive
                ? "md:flex-[1.6] border-accent/40"
                : "opacity-90 hover:opacity-100"
            )}
          >
            {renderItem ? (
              renderItem(item, isActive, idx)
            ) : (
              <>
                <div>
                  {item.timeLabel && (
                    <span className="text-[11px] font-mono font-medium text-muted uppercase tracking-wider block mb-3">
                      {item.timeLabel}
                    </span>
                  )}
                  {item.badge && (
                    <span className="inline-flex px-2.5 py-0.5 rounded-full font-mono text-xs font-medium bg-sand text-ink mb-3 border border-line">
                      [{item.badge}]
                    </span>
                  )}
                  <h3 className="text-xl font-display uppercase tracking-normal text-ink">
                    {item.title}
                  </h3>
                  {item.subtitle && (
                    <p className="text-sm text-muted mt-2 leading-relaxed font-body">
                      {item.subtitle}
                    </p>
                  )}
                </div>
                {item.content && <div className="mt-4">{item.content}</div>}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
