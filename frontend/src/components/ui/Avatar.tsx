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

// Generate deterministic soft pastel gradient from palette based on name
function getAvatarGradient(name: string): string {
  const colors = [
    "from-plum to-indigo text-cream",
    "from-mauve to-plum text-cream",
    "from-rose to-mauve text-ink",
    "from-cream to-rose text-ink",
    "from-indigo to-ink text-cream",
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
  const gradientClass = getAvatarGradient(name);

  return (
    <div
      aria-label={name}
      className={clsx(
        "rounded-full inline-flex items-center justify-center font-bold uppercase select-none shadow-sm shrink-0 bg-gradient-to-br",
        gradientClass,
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
