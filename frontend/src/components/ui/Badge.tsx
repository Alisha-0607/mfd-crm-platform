import React from "react";
import clsx from "clsx";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | "default"
    | "rose"
    | "cream"
    | "mauve"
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
        "inline-flex items-center font-medium rounded-full transition-colors",
        size === "sm" && "text-[11px] px-2.5 py-0.5 gap-1",
        size === "md" && "text-xs px-3 py-1 gap-1.5",
        // Variants
        variant === "default" &&
          "bg-cream-light text-ink dark:bg-plum/50 dark:text-cream border border-plum/10 dark:border-rose/15",
        variant === "rose" &&
          "bg-rose/25 text-ink dark:bg-rose/15 dark:text-cream border border-rose/40 font-semibold",
        variant === "cream" &&
          "bg-cream text-ink border border-plum/15 font-semibold",
        variant === "mauve" &&
          "bg-mauve/15 text-mauve dark:bg-mauve/30 dark:text-rose border border-mauve/25",
        variant === "success" &&
          "bg-success-light text-success dark:bg-success/20 dark:text-success-dark border border-success/20",
        variant === "warning" &&
          "bg-warning-light text-warning dark:bg-warning/20 dark:text-warning-dark border border-warning/20",
        variant === "danger" &&
          "bg-danger-light text-danger dark:bg-danger/20 dark:text-danger-dark border border-danger/20",
        variant === "info" &&
          "bg-info-light text-info dark:bg-info/20 dark:text-info-dark border border-info/20",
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
    return <Badge variant="info" size={size}>Conservative</Badge>;
  }
  return <Badge variant="default" size={size}>Unassigned</Badge>;
};
