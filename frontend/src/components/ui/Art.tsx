import React from "react";
import clsx from "clsx";

export interface ArtProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  className?: string;
  color?: string;
}

/**
 * 1. Leaf: Inline SVG, flat token fill, <1.5KB
 */
export const Leaf: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--sage)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path
      d="M12 36C12 36 14 20 28 12C36 7.5 40 8 40 8C40 8 39.5 12 35 20C27 34 12 36 12 36Z"
      fill={color}
    />
    <path
      d="M12 36C18 30 26 22 34 14M22 26L28 28M26 21L31 23"
      stroke="var(--paper)"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 2. Monstera: Inline SVG with cutouts, flat token fill, <1.5KB
 */
export const Monstera: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--sage)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path
      d="M24 4C14 4 8 13 8 24C8 35 15 42 24 44C33 42 40 35 40 24C40 13 34 4 24 4Z"
      fill={color}
    />
    {/* Monstera slits */}
    <path
      d="M24 8V40M17 16L12 14M16 23L9 22M18 30L11 31M31 16L36 14M32 23L39 22M30 30L37 31"
      stroke="var(--paper)"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * 3. Five-Petal Flower: Inline SVG, flat token fill, <1.5KB
 */
export const FivePetalFlower: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--pink)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <circle cx="24" cy="13" r="7" fill={color} />
    <circle cx="34" cy="21" r="7" fill={color} />
    <circle cx="30" cy="33" r="7" fill={color} />
    <circle cx="18" cy="33" r="7" fill={color} />
    <circle cx="14" cy="21" r="7" fill={color} />
    <circle cx="24" cy="24" r="5" fill="var(--gold)" />
  </svg>
);

/**
 * 4. Fern: Inline SVG, flat token fill, <1.5KB
 */
export const Fern: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--sage)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path d="M12 40C20 32 28 20 36 8" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M18 32C15 31 13 33 13 33" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M22 27C25 25 27 27 27 27" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M23 25C19 23 18 25 18 25" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M27 20C30 18 32 20 32 20" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M28 17C25 15 24 17 24 17" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <path d="M32 13C35 11 36 13 36 13" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);

/**
 * 5. Arch-Frame: Inline SVG, flat token fill, <1.5KB
 */
export const ArchFrame: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--cerulean)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path
      d="M12 40V24C12 17.3726 17.3726 12 24 12C30.6274 12 36 17.3726 36 24V40"
      stroke={color}
      strokeWidth="3"
      strokeLinecap="round"
    />
    <path d="M8 40H40" stroke={color} strokeWidth="3" strokeLinecap="round" />
    <path
      d="M17 40V24C17 20.134 20.134 17 24 17C27.866 17 31 20.134 31 24V40"
      stroke="var(--sand)"
      strokeWidth="1.5"
    />
  </svg>
);

/**
 * 6. Sun: Inline SVG, flat token fill, <1.5KB
 */
export const Sun: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--gold)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <circle cx="24" cy="24" r="10" fill={color} />
    <path
      d="M24 6V10M24 38V42M6 24H10M38 24H42M11.27 11.27L14.1 14.1M33.9 33.9L36.73 36.73M11.27 36.73L14.1 33.9M33.9 14.1L36.73 11.27"
      stroke={color}
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * 7. Squiggle: Inline SVG, flat token stroke, <1.5KB
 */
export const Squiggle: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--tangerine)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path
      d="M8 24C11 16 15 16 18 24C21 32 25 32 28 24C31 16 35 16 38 24"
      stroke={color}
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 8. Rupee Coin: Inline SVG, flat token fill, <1.5KB
 */
export const RupeeCoin: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--gold)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <circle cx="24" cy="24" r="20" fill={color} stroke="var(--ink)" strokeWidth="1.5" />
    <circle cx="24" cy="24" r="16" stroke="var(--sand)" strokeWidth="1" strokeDasharray="3 3" />
    <path
      d="M20 16H28M20 20H27M20 16V28M23 20C26 20 27 22.5 25 24.5L20 28M23 24.5L27 32"
      stroke="var(--ink)"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 9. Sparkle: Inline SVG, flat token fill, <1.5KB
 */
export const Sparkle: React.FC<ArtProps> = ({
  size = 48,
  className,
  color = "var(--poppy)",
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    aria-hidden="true"
    {...props}
  >
    <path
      d="M24 6C24 15.9411 15.9411 24 6 24C15.9411 24 24 32.0589 24 42C24 32.0589 32.0589 24 42 24C32.0589 24 24 15.9411 24 6Z"
      fill={color}
    />
  </svg>
);

/* Compatibility aliases for legacy Graphics imports */
export const CoinGraphic = RupeeCoin;
export const CubeGraphic = ArchFrame;
export const RingGraphic = Sparkle;
export const BarsGraphic = Squiggle;
export const NodeGraphic = FivePetalFlower;
export const GemGraphic = Sparkle;
export const GradientOrb = Sun;

/**
 * 10. Marquee: Giant repeating Anton words, CSS loop, pauses offscreen
 */
export interface MarqueeProps {
  words?: string[];
  repeat?: number;
  className?: string;
  speedSec?: number;
}

export const Marquee: React.FC<MarqueeProps> = ({
  words = ["RECONCILE", "REMEMBER", "REPLY", "AUTONOMOUS", "SCALE"],
  repeat = 4,
  className,
  speedSec = 22,
}) => {
  const combined = Array.from({ length: repeat }).flatMap(() => words);

  return (
    <div
      className={clsx(
        "w-full overflow-hidden whitespace-nowrap select-none py-6 border-y border-line",
        className
      )}
      aria-hidden="true"
    >
      <div
        className="inline-flex gap-8 animate-marquee motion-reduce:animate-none hover:[animation-play-state:paused]"
        style={{ animationDuration: `${speedSec}s` }}
      >
        {combined.map((word, i) => (
          <span
            key={i}
            className="font-display font-normal uppercase text-5xl sm:text-7xl md:text-8xl text-ink/80 tracking-normal flex items-center gap-8"
          >
            <span>{word}</span>
            <span className="text-poppy text-3xl sm:text-4xl">✦</span>
          </span>
        ))}
      </div>
    </div>
  );
};

/**
 * 11. TiltedCard: Paper card rotated -4deg with mono label row
 */
export interface TiltedCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
  children: React.ReactNode;
  className?: string;
}

export const TiltedCard: React.FC<TiltedCardProps> = ({
  label = "[ VERIFIED · ID ]",
  children,
  className,
  ...props
}) => {
  return (
    <div
      className={clsx(
        "rounded-[24px] bg-paper dark:bg-paper border border-line p-6 shadow-card -rotate-[4deg] transition-transform duration-200 hover:rotate-0 hover:-translate-y-1",
        className
      )}
      {...props}
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-line">
        <span className="font-mono text-xs uppercase tracking-wider text-muted">
          {label}
        </span>
        <span className="w-2 h-2 rounded-full bg-poppy" />
      </div>
      {children}
    </div>
  );
};

/**
 * 12. Sticker: Rotated pill
 */
export interface StickerProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  className?: string;
  rotation?: string;
}

export const Sticker: React.FC<StickerProps> = ({
  children,
  className,
  rotation = "-rotate-3",
  ...props
}) => {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-xs uppercase tracking-wider bg-sand text-ink border border-line shadow-xs select-none transition-transform duration-150 hover:scale-105",
        rotation,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};

/**
 * 13. ArchCard: Arch-top card
 */
export interface ArchCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export const ArchCard: React.FC<ArchCardProps> = ({
  children,
  className,
  ...props
}) => {
  return (
    <div
      className={clsx(
        "rounded-t-[999px] rounded-b-[24px] bg-paper dark:bg-paper border border-line p-6 shadow-card overflow-hidden transition-all duration-200 hover:-translate-y-1",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
