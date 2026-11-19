import React, { useEffect } from "react";
import clsx from "clsx";
import { X } from "lucide-react";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl";
}

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = "md",
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) {
      window.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-ink/60 dark:bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog Surface */}
      <div
        role="dialog"
        aria-modal="true"
        className={clsx(
          "relative w-full rounded-[24px] bg-white dark:bg-indigo-surface border border-plum/15 dark:border-rose/15 shadow-2xl p-6 sm:p-7 z-10 max-h-[90vh] overflow-y-auto transition-all animate-in fade-in zoom-in-95 duration-150",
          maxWidth === "sm" && "max-w-sm",
          maxWidth === "md" && "max-w-lg",
          maxWidth === "lg" && "max-w-2xl",
          maxWidth === "xl" && "max-w-4xl"
        )}
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            {title && (
              <h2 className="text-lg font-bold text-ink dark:text-cream">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-xs text-mauve dark:text-rose/80 mt-1">
                {description}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-full text-mauve hover:text-ink hover:bg-cream/50 dark:text-rose/70 dark:hover:text-cream dark:hover:bg-plum/40 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>{children}</div>
      </div>
    </div>
  );
};
