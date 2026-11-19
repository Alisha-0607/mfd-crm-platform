import React from "react";
import clsx from "clsx";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "plum" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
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
          "inline-flex items-center justify-center font-medium rounded-full transition-all duration-150 focus-visible:ring-2 focus-visible:ring-plum dark:focus-visible:ring-rose focus-visible:outline-none disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98]",
          // Sizes
          size === "sm" && "text-xs px-3.5 py-1.5 gap-1.5",
          size === "md" && "text-sm px-5 py-2.5 gap-2",
          size === "lg" && "text-base px-6 py-3.5 gap-2.5",
          // Variants
          variant === "primary" &&
            "bg-ink text-cream hover:bg-plum active:bg-ink shadow-sm dark:bg-cream dark:text-ink dark:hover:bg-rose",
          variant === "plum" &&
            "bg-plum text-cream hover:bg-plum-hover active:bg-indigo shadow-sm",
          variant === "secondary" &&
            "bg-cream-light text-ink hover:bg-cream dark:bg-plum/40 dark:text-cream dark:hover:bg-plum/60 border border-plum/10",
          variant === "outline" &&
            "bg-transparent text-ink dark:text-cream border border-plum/25 dark:border-rose/30 hover:bg-plum/5 dark:hover:bg-plum/30",
          variant === "ghost" &&
            "bg-transparent text-ink dark:text-cream hover:bg-plum/10 dark:hover:bg-plum/30",
          variant === "danger" &&
            "bg-danger text-white hover:bg-danger/90 active:bg-danger/95 shadow-sm",
          className
        )}
        {...props}
      >
        {loading ? (
          <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          icon && iconPosition === "left" && <span className="shrink-0">{icon}</span>
        )}
        <span>{children}</span>
        {!loading && icon && iconPosition === "right" && (
          <span className="shrink-0">{icon}</span>
        )}
      </button>
    );
  }
);
Button.displayName = "Button";
