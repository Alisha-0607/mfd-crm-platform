import React from "react";
import clsx from "clsx";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | "default"
    | "rose"
    | "cream"
    | "mauve"
    | "lime"
    | "teal"
    | "purple"
    | "peach"
    | "yellow"
    | "success"
    | "warning"
    | "danger"
    | "info";
  size?: "sm" | "md";
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "default",
  size = "md",
  className,
  children,
  ...props
}) => {
  return (
    <span
      className={clsx(
        "inline-flex items-center font-bold rounded-[14px] border-[1.5px] transition-colors tabular-nums",
        size === "sm" && "text-[11px] px-2.5 py-0.5 gap-1",
        size === "md" && "text-xs px-3 py-1 gap-1.5",
        // Pastel variants matching tokens
        (variant === "default" || variant === "purple" || variant === "mauve" || variant === "info") &&
          "bg-[var(--chip-purple-bg)] text-[var(--chip-purple-text)] border-border dark:border-border-card",
        (variant === "cream" || variant === "yellow") &&
          "bg-[var(--chip-yellow-bg)] text-[var(--chip-yellow-text)] border-border dark:border-border-card",
        (variant === "rose" || variant === "peach") &&
          "bg-[var(--chip-peach-bg)] text-[var(--chip-peach-text)] border-border dark:border-border-card",
        variant === "lime" &&
          "bg-[var(--chip-lime-bg)] text-[var(--chip-lime-text)] border-border dark:border-border-card",
        variant === "teal" &&
          "bg-[var(--chip-teal-bg)] text-[var(--chip-teal-text)] border-border dark:border-border-card",
        variant === "success" &&
          "bg-[var(--chip-success-bg)] text-[var(--chip-success-text)] border-border dark:border-border-card",
        variant === "warning" &&
          "bg-[var(--chip-warning-bg)] text-[var(--chip-warning-text)] border-border dark:border-border-card",
        variant === "danger" &&
          "bg-[var(--chip-danger-bg)] text-[var(--chip-danger-text)] border-border dark:border-border-card",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};

export const KYCBadge: React.FC<{ status: string; size?: "sm" | "md" }> = ({
  status,
  size = "sm",
}) => {
  const norm = status?.toLowerCase() || "";
  if (norm.includes("verif")) {
    return <Badge variant="success" size={size}>Verified</Badge>;
  }
  if (norm.includes("pend")) {
    return <Badge variant="warning" size={size}>Pending KYC</Badge>;
  }
  return <Badge variant="danger" size={size}>{status || "Unverified"}</Badge>;
};

export const RiskBadge: React.FC<{ risk: string; size?: "sm" | "md" }> = ({
  risk,
  size = "sm",
}) => {
  const norm = risk?.toLowerCase() || "";
  if (norm.includes("aggress")) {
    return <Badge variant="danger" size={size}>Aggressive</Badge>;
  }
  if (norm.includes("moderat")) {
    return <Badge variant="warning" size={size}>Moderate</Badge>;
  }
  if (norm.includes("conservat")) {
    return <Badge variant="teal" size={size}>Conservative</Badge>;
  }
  return <Badge variant="default" size={size}>Unassigned</Badge>;
};
