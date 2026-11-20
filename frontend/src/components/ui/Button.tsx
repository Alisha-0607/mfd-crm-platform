import React from "react";
import clsx from "clsx";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "plum" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg" | "icon";
  icon?: React.ReactNode;
  iconPosition?: "left" | "right";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      icon,
      iconPosition = "left",
      loading = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={clsx(
          "inline-flex items-center justify-center font-bold rounded-full transition-all duration-150 focus-visible:ring-2 focus-visible:ring-purple focus-visible:outline-none disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98]",
          // Sizes
          size === "sm" && "text-xs px-3.5 py-1.5 gap-1.5",
          size === "md" && "text-sm px-5 py-2.5 gap-2",
          size === "lg" && "text-base px-6 py-3.5 gap-2.5",
          size === "icon" && "p-2.5 aspect-square rounded-full",
          // Variants
          // Primary: Black pill
          variant === "primary" &&
            "bg-[#111111] text-white hover:bg-[#2A2A2D] dark:bg-[#F2F2F2] dark:text-[#111111] dark:hover:bg-white border-[1.5px] border-border dark:border-border-card shadow-xs",
          // Secondary / outline: Outlined
          (variant === "secondary" || variant === "outline" || variant === "plum") &&
            "bg-transparent text-ink dark:text-ink border-[1.5px] border-border dark:border-border-card hover:bg-black/5 dark:hover:bg-white/5",
          variant === "ghost" &&
            "bg-transparent text-ink dark:text-ink hover:bg-black/5 dark:hover:bg-white/5",
          variant === "danger" &&
            "bg-danger text-white border-[1.5px] border-border dark:border-danger hover:bg-danger/90 active:bg-danger/95 shadow-xs",
          className
        )}
        {...props}
      >
        {loading ? (
          <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          icon && iconPosition === "left" && <span className="shrink-0">{icon}</span>
        )}
        {children && <span>{children}</span>}
        {!loading && icon && iconPosition === "right" && (
          <span className="shrink-0">{icon}</span>
        )}
      </button>
    );
  }
);
Button.displayName = "Button";
