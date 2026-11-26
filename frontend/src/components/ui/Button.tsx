import React from "react";
import clsx from "clsx";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "destructive" | "plum";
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
          "inline-flex items-center justify-center font-semibold rounded-full transition-all duration-150 focus-visible:ring-2 focus-visible:ring-poppy focus-visible:outline-none disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98] hover:-translate-y-[2px]",
          // Sizes
          size === "sm" && "text-xs px-3.5 py-1.5 gap-1.5",
          size === "md" && "text-sm px-5 py-2.5 gap-2",
          size === "lg" && "text-base px-6 py-3.5 gap-2.5",
          size === "icon" && "p-2.5 aspect-square rounded-full",
          // Variants
          // Primary: Poppy (#D7261E, hover #B01E17; ONLY primary button colour, text #FFF8E8)
          variant === "primary" &&
            "bg-poppy text-poppy-text hover:bg-poppy-hover shadow-xs border border-transparent",
          // Secondary / outline: 1.5px ink outline
          (variant === "secondary" || variant === "outline") &&
            "bg-transparent text-ink border-[1.5px] border-ink hover:bg-sand/40 shadow-xs",
          variant === "plum" &&
            "bg-cerulean-pale text-ink hover:bg-poppy hover:text-poppy-text border border-line",
          // Ghost: clean text with hover
          variant === "ghost" &&
            "bg-transparent text-ink hover:text-poppy hover:bg-sand/30",
          // Destructive: Wine (#5C1118)
          (variant === "danger" || variant === "destructive") &&
            "bg-wine text-white hover:bg-wine/90 border border-transparent shadow-xs",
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
