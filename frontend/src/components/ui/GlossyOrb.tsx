import React from "react";
import clsx from "clsx";

export interface GlossyOrbProps {
  className?: string;
  size?: number;
}

export const GlossyOrb: React.FC<GlossyOrbProps> = ({ className, size = 140 }) => {
  return (
    <div
      className={clsx("shrink-0 select-none flex items-center justify-center", className)}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 140 140"
        width={size}
        height={size}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
      >
        {/* Background circular sticker */}
        <circle
          cx="70"
          cy="70"
          r="62"
          fill="#E4DDFF"
          stroke="var(--illustration-stroke)"
          strokeWidth="3"
        />
        {/* Playful lime badge offset */}
        <circle
          cx="44"
          cy="52"
          r="26"
          fill="#D7F23C"
          stroke="var(--illustration-stroke)"
          strokeWidth="3"
        />
        {/* Peach accent bubble */}
        <circle
          cx="96"
          cy="88"
          r="22"
          fill="#FFD9C7"
          stroke="var(--illustration-stroke)"
          strokeWidth="3"
        />
        {/* Cute star / sparkle in yellow */}
        <path
          d="M92 40L95 49L104 52L95 55L92 64L89 55L80 52L89 49L92 40Z"
          fill="#FFE9A8"
          stroke="var(--illustration-stroke)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Small teal decorative dot */}
        <circle
          cx="42"
          cy="98"
          r="10"
          fill="#2DD4BF"
          stroke="var(--illustration-stroke)"
          strokeWidth="2.5"
        />
        {/* Playful smiling eyes or face details */}
        <path
          d="M60 76C63 80 69 82 74 81"
          stroke="var(--illustration-stroke)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="56" cy="67" r="3.5" fill="var(--illustration-stroke)" />
        <circle cx="78" cy="67" r="3.5" fill="var(--illustration-stroke)" />
      </svg>
    </div>
  );
};
