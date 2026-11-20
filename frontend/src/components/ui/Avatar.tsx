import React from "react";
import clsx from "clsx";

export interface AvatarProps {
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

function getInitials(name: string): string {
  if (!name) return "??";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    return parts[0].substring(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Generate deterministic pastel background from palette based on name
function getAvatarPastel(name: string): string {
  const pastels = [
    "bg-[#E4DDFF] text-[#111111]",
    "bg-[#FFE9A8] text-[#111111]",
    "bg-[#FFD9C7] text-[#111111]",
    "bg-[#CCFBF1] text-[#0F766E]",
    "bg-[#D7F23C] text-[#111111]",
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum += name.charCodeAt(i);
  }
  return pastels[sum % pastels.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  size = "md",
  className,
}) => {
  const initials = getInitials(name);
  const pastelClass = getAvatarPastel(name);

  return (
    <div
      aria-label={name}
      className={clsx(
        "rounded-full inline-flex items-center justify-center font-heading font-bold uppercase select-none shrink-0 border-[1.5px] border-border dark:border-border-card shadow-xs",
        pastelClass,
        size === "sm" && "w-7 h-7 text-[11px]",
        size === "md" && "w-9 h-9 text-xs",
        size === "lg" && "w-12 h-12 text-sm",
        size === "xl" && "w-16 h-16 text-lg",
        className
      )}
    >
      {initials}
    </div>
  );
};
