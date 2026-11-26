import React from "react";
import clsx from "clsx";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | "default"
    | "info"
    | "pending"
    | "yellow"
    | "warning"
    | "danger"
    | "destructive"
    | "success"
    | "cream"
    | "cerulean"
    | "cerulean-soft"
    | "teal"
    | "peach"
    | "rose";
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
        "inline-flex items-center font-mono font-medium rounded-full border transition-colors select-none",
        size === "sm" && "text-[11px] px-2.5 py-0.5 gap-1",
        size === "md" && "text-xs px-3 py-1 gap-1.5",
        // Light & Dark tokens:
        // Info / Cerulean: cerulean-pale light / 18% dark
        (variant === "info" || variant === "cerulean" || variant === "cerulean-soft" || variant === "teal" || variant === "default") &&
          "bg-cerulean-pale text-ink border-cerulean/40 dark:bg-cerulean/18 dark:text-ink dark:border-cerulean/30",
        // Yellow / Pending: yellow light / 18% dark
        (variant === "pending" || variant === "yellow" || variant === "warning" || variant === "cream") &&
          "bg-yellow text-ink border-gold/30 dark:bg-gold/18 dark:text-ink dark:border-gold/30",
        // Danger / Destructive: wine
        (variant === "danger" || variant === "destructive" || variant === "rose") &&
          "bg-wine/15 text-wine border-wine/30 dark:bg-wine/20 dark:text-pink-pale dark:border-wine/40",
        // Success: sage-pale light / 18% dark
        variant === "success" &&
          "bg-sage-pale text-ink border-sage/40 dark:bg-sage/18 dark:text-ink dark:border-sage/30",
        variant === "peach" &&
          "bg-peach text-ink border-peach/40 dark:bg-peach/18 dark:text-ink dark:border-peach/30",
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
    return <Badge variant="success" size={size}>[ VERIFIED · ID ]</Badge>;
  }
  if (norm.includes("pend")) {
    return <Badge variant="pending" size={size}>[ PENDING · KYC ]</Badge>;
  }
  return <Badge variant="danger" size={size}>[ {status || "UNVERIFIED"} ]</Badge>;
};

export const RiskBadge: React.FC<{ risk: string; size?: "sm" | "md" }> = ({
  risk,
  size = "sm",
}) => {
  const norm = risk?.toLowerCase() || "";
  if (norm.includes("aggress")) {
    return <Badge variant="danger" size={size}>[ AGGRESSIVE ]</Badge>;
  }
  if (norm.includes("moderat")) {
    return <Badge variant="pending" size={size}>[ MODERATE ]</Badge>;
  }
  if (norm.includes("conservat")) {
    return <Badge variant="info" size={size}>[ CONSERVATIVE ]</Badge>;
  }
  return <Badge variant="default" size={size}>[ UNASSIGNED ]</Badge>;
};
