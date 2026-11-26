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

function getAvatarColor(name: string): string {
  const colors = [
    "bg-peach text-ink border-peach/40",
    "bg-cerulean-pale text-ink border-cerulean/40",
    "bg-sage-pale text-ink border-sage/40",
    "bg-pink-pale text-ink border-pink/40",
    "bg-sand text-ink border-line",
  ];
  let sum = 0;
  for (let i = 0; i < name.length; i++) {
    sum += name.charCodeAt(i);
  }
  return colors[sum % colors.length];
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  size = "md",
  className,
}) => {
  const initials = getInitials(name);
  const colorClass = getAvatarColor(name);

  return (
    <div
      aria-label={name}
      className={clsx(
        "rounded-full inline-flex items-center justify-center font-display font-normal uppercase select-none shrink-0 border shadow-xs",
        colorClass,
        size === "sm" && "w-7 h-7 text-xs",
        size === "md" && "w-9 h-9 text-sm",
        size === "lg" && "w-12 h-12 text-base",
        size === "xl" && "w-16 h-16 text-xl",
        className
      )}
    >
      {initials}
    </div>
  );
};
