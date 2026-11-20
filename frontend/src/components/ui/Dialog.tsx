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
          "relative w-full rounded-[20px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-2xl p-6 sm:p-7 z-10 max-h-[90vh] overflow-y-auto transition-all animate-in fade-in zoom-in-95 duration-150",
          maxWidth === "sm" && "max-w-sm",
          maxWidth === "md" && "max-w-lg",
          maxWidth === "lg" && "max-w-2xl",
          maxWidth === "xl" && "max-w-4xl"
        )}
      >
        <div className="flex items-start justify-between mb-4">
          <div>
            {title && (
              <h2 className="text-xl font-heading font-bold text-ink dark:text-ink">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-xs text-muted dark:text-muted mt-1 font-medium">
                {description}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-full text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/5 border-[1.5px] border-border dark:border-border-card transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>{children}</div>
      </div>
    </div>
  );
};
