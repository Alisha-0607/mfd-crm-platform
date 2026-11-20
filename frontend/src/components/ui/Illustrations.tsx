import React from "react";
import clsx from "clsx";

export type IllustrationName =
  | "coin-stack"
  | "piggy-bank"
  | "chart-blocks"
  | "clipboard"
  | "calendar"
  | "magnifier"
  | "shield"
  | "rocket"
  | "sparkle";

interface IllustrationProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  className?: string;
}

export const CoinStackIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-3 32 32)">
      {/* Coin 1 bottom */}
      <path d="M12 44 C12 40 52 40 52 44 V49 C52 53 12 53 12 49 Z" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      <ellipse cx="32" cy="44" rx="20" ry="5" fill="#FFF2CC" stroke="#111111" strokeWidth="1.5" />
      {/* Coin 2 middle */}
      <path d="M14 34 C14 30 50 30 50 34 V39 C50 43 14 43 14 39 Z" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      <ellipse cx="32" cy="34" rx="18" ry="4.5" fill="#FFF2CC" stroke="#111111" strokeWidth="1.5" />
      {/* Coin 3 top */}
      <path d="M16 24 C16 20 48 20 48 24 V29 C48 33 16 33 16 29 Z" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      <ellipse cx="32" cy="24" rx="16" ry="4" fill="#E8FA75" stroke="#111111" strokeWidth="1.5" />
      {/* Rupee / currency mark */}
      <circle cx="32" cy="24" r="2" fill="#111111" />
      {/* Sparkle accent */}
      <path d="M50 14 L52 18 L56 20 L52 22 L50 26 L48 22 L44 20 L48 18 Z" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  </svg>
);

export const PiggyBankIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-2 32 32)">
      {/* Piggy legs */}
      <rect x="20" y="45" width="6" height="8" rx="3" fill="#111111" stroke="#111111" strokeWidth="1.5" />
      <rect x="38" y="45" width="6" height="8" rx="3" fill="#111111" stroke="#111111" strokeWidth="1.5" />
      {/* Main Body */}
      <ellipse cx="32" cy="34" rx="22" ry="16" fill="#FFD9C7" stroke="#111111" strokeWidth="1.5" />
      {/* Snout */}
      <rect x="10" y="30" width="6" height="8" rx="3" fill="#FFC4AA" stroke="#111111" strokeWidth="1.5" />
      {/* Ear */}
      <polygon points="22,22 28,14 31,24" fill="#FFC4AA" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      {/* Eye */}
      <circle cx="22" cy="30" r="1.5" fill="#111111" />
      {/* Coin slot & Coin dropping */}
      <rect x="30" y="18" width="6" height="1.5" rx="0.75" fill="#111111" />
      <ellipse cx="33" cy="13" rx="5" ry="2" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      {/* Tail curl */}
      <path d="M54 34 C58 32 58 28 55 28" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
    </g>
  </svg>
);

export const ChartBlocksIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-2 32 32)">
      {/* Base line */}
      <path d="M10 52 H54" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
      {/* Bar 1 */}
      <rect x="14" y="36" width="9" height="15" rx="3" fill="#E4DDFF" stroke="#111111" strokeWidth="1.5" />
      {/* Bar 2 */}
      <rect x="27" y="24" width="9" height="27" rx="3" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      {/* Bar 3 */}
      <rect x="40" y="14" width="9" height="37" rx="3" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" />
      {/* Trend line and arrow */}
      <path d="M16 30 L29 20 L42 10" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 2" />
      <circle cx="43" cy="10" r="3" fill="#7B5CFA" stroke="#111111" strokeWidth="1.5" />
    </g>
  </svg>
);

export const ClipboardIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-3 32 32)">
      {/* Board */}
      <rect x="14" y="14" width="36" height="42" rx="6" fill="#FFD9C7" stroke="#111111" strokeWidth="1.5" />
      {/* Paper */}
      <rect x="18" y="20" width="28" height="32" rx="3" fill="#FFFFFF" stroke="#111111" strokeWidth="1.5" />
      {/* Clip top */}
      <rect x="25" y="10" width="14" height="6" rx="2" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      <circle cx="32" cy="13" r="1.5" fill="#111111" />
      {/* Check lines */}
      <path d="M22 28 H38" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M22 34 H34" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M22 40 H38" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" />
      {/* Lime check badge */}
      <circle cx="38" cy="44" r="5" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" />
      <path d="M36 44 L37.5 45.5 L40.5 42.5" stroke="#111111" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>
);

export const CalendarIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-2 32 32)">
      {/* Calendar body */}
      <rect x="13" y="16" width="38" height="38" rx="6" fill="#FFFFFF" stroke="#111111" strokeWidth="1.5" />
      {/* Header bar */}
      <path d="M13 22 C13 18.6863 15.6863 16 19 16 H45 C48.3137 16 51 18.6863 51 22 V27 H13 V22 Z" fill="#7B5CFA" stroke="#111111" strokeWidth="1.5" />
      {/* Spiral loops */}
      <rect x="20" y="11" width="4" height="8" rx="2" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      <rect x="40" y="11" width="4" height="8" rx="2" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      {/* Date squares */}
      <rect x="18" y="32" width="6" height="5" rx="1.5" fill="#E4DDFF" stroke="#111111" strokeWidth="1.5" />
      <rect x="29" y="32" width="6" height="5" rx="1.5" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" />
      <rect x="40" y="32" width="6" height="5" rx="1.5" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" />
      <rect x="18" y="41" width="6" height="5" rx="1.5" fill="#FFD9C7" stroke="#111111" strokeWidth="1.5" />
      <rect x="29" y="41" width="6" height="5" rx="1.5" fill="#CCFBF1" stroke="#111111" strokeWidth="1.5" />
      <rect x="40" y="41" width="6" height="5" rx="1.5" fill="#E4DDFF" stroke="#111111" strokeWidth="1.5" />
    </g>
  </svg>
);

export const MagnifierIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-3 32 32)">
      {/* Handle */}
      <path d="M37 37 L51 51" stroke="#111111" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M39 39 L49 49" stroke="#FFE9A8" strokeWidth="2" strokeLinecap="round" />
      {/* Lens rim and glass */}
      <circle cx="27" cy="27" r="16" fill="#CCFBF1" stroke="#111111" strokeWidth="1.5" />
      {/* Inner highlight arc */}
      <path d="M17 25 C18 20 22 16 27 15" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
      {/* Mini document or spark in lens */}
      <rect x="23" y="24" width="8" height="6" rx="2" fill="#D7F23C" stroke="#111111" strokeWidth="1.5" />
    </g>
  </svg>
);

export const ShieldIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-2 32 32)">
      {/* Outer shield */}
      <path
        d="M32 10 L48 16 V31 C48 42 39 49 32 54 C25 49 16 42 16 31 V16 L32 10 Z"
        fill="#E4DDFF"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Inner shield layer */}
      <path
        d="M32 16 L43 20 V30 C43 38 36 44 32 48 C28 44 21 38 21 30 V20 L32 16 Z"
        fill="#D7F23C"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Shield checkmark */}
      <path
        d="M27 31 L30.5 34.5 L37 27"
        stroke="#111111"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  </svg>
);

export const RocketIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-3 32 32)">
      {/* Flame */}
      <path d="M21 43 L17 53 L27 49 Z" fill="#FFE9A8" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M23 45 L21 50 L26 48 Z" fill="#D7F23C" />
      {/* Fins */}
      <path d="M19 33 L14 43 L25 39 Z" fill="#FFD9C7" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M31 21 L41 16 L37 27 Z" fill="#FFD9C7" stroke="#111111" strokeWidth="1.5" strokeLinejoin="round" />
      {/* Rocket fuselage */}
      <path
        d="M20 40 C28 38 38 28 48 14 C34 24 24 34 22 42 Z"
        fill="#FFFFFF"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Rocket Nose tip */}
      <path
        d="M44 18 C47 15 48 14 48 14 C48 14 47 15 44 18 Z"
        fill="#7B5CFA"
        stroke="#111111"
        strokeWidth="1.5"
      />
      {/* Porthole */}
      <circle cx="33" cy="27" r="4.5" fill="#CCFBF1" stroke="#111111" strokeWidth="1.5" />
    </g>
  </svg>
);

export const SparkleIllustration: React.FC<IllustrationProps> = ({
  size = 64,
  className,
  ...props
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={clsx("shrink-0 select-none", className)}
    {...props}
  >
    <g transform="rotate(-3 32 32)">
      {/* Main big 4-point sparkle */}
      <path
        d="M32 10 C32 22 34 24 46 24 C34 24 32 26 32 38 C32 26 30 24 18 24 C30 24 32 22 32 10 Z"
        fill="#D7F23C"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Secondary small sparkle */}
      <path
        d="M48 38 C48 44 49 45 55 45 C49 45 48 46 48 52 C48 46 47 45 41 45 C47 45 48 44 48 38 Z"
        fill="#FFE9A8"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Little accents */}
      <circle cx="16" cy="42" r="3" fill="#E4DDFF" stroke="#111111" strokeWidth="1.5" />
      <circle cx="48" cy="16" r="2" fill="#7B5CFA" stroke="#111111" strokeWidth="1.5" />
    </g>
  </svg>
);

export const Illustration: React.FC<{
  name: IllustrationName;
  size?: number | string;
  className?: string;
}> = ({ name, size = 64, className }) => {
  switch (name) {
    case "coin-stack":
      return <CoinStackIllustration size={size} className={className} />;
    case "piggy-bank":
      return <PiggyBankIllustration size={size} className={className} />;
    case "chart-blocks":
      return <ChartBlocksIllustration size={size} className={className} />;
    case "clipboard":
      return <ClipboardIllustration size={size} className={className} />;
    case "calendar":
      return <CalendarIllustration size={size} className={className} />;
    case "magnifier":
      return <MagnifierIllustration size={size} className={className} />;
    case "shield":
      return <ShieldIllustration size={size} className={className} />;
    case "rocket":
      return <RocketIllustration size={size} className={className} />;
    case "sparkle":
      return <SparkleIllustration size={size} className={className} />;
    default:
      return null;
  }
};
