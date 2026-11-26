import React from "react";
import clsx from "clsx";

export interface DarkBandProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
}

/**
 * DarkBand: Section with dark background and paper cards.
 */
export const DarkBand = React.forwardRef<HTMLDivElement, DarkBandProps>(
  ({ children, className, title, subtitle, ...props }, ref) => {
    return (
      <section
        ref={ref}
        className={clsx(
          "w-full rounded-[32px] bg-[#14100F] text-[#FBF4DC] py-12 px-6 sm:px-10 my-8 relative overflow-hidden border border-line",
          className
        )}
        {...props}
      >
        {(title || subtitle) && (
          <div className="max-w-2xl mb-8">
            {title && (
              <h2 className="text-2xl sm:text-3xl font-display uppercase tracking-normal text-[#FBF4DC]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-sm text-[#FBF4DC]/70 mt-2 font-medium">
                {subtitle}
              </p>
            )}
          </div>
        )}

        <div className="relative z-10">{children}</div>
      </section>
    );
  }
);
DarkBand.displayName = "DarkBand";
