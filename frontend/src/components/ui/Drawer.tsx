import React, { useEffect } from "react";
import clsx from "clsx";
import { X } from "lucide-react";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  width?: "md" | "lg" | "xl";
}

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  width = "md",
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
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-ink/50 dark:bg-black/70 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10 pointer-events-none">
        <div
          role="dialog"
          aria-modal="true"
          className={clsx(
            "pointer-events-auto w-screen bg-white dark:bg-indigo-surface border-l border-plum/15 dark:border-rose/15 shadow-2xl p-6 sm:p-7 flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200",
            width === "md" && "max-w-md",
            width === "lg" && "max-w-lg",
            width === "xl" && "max-w-2xl"
          )}
        >
          <div className="flex-1">
            <div className="flex items-start justify-between pb-4 mb-4 border-b border-plum/10 dark:border-rose/10">
              <div>
                {title && (
                  <h3 className="text-base font-bold text-ink dark:text-cream">
                    {title}
                  </h3>
                )}
                {description && (
                  <p className="text-xs text-mauve dark:text-rose/80 mt-0.5">
                    {description}
                  </p>
                )}
              </div>
              <button
                onClick={onClose}
                aria-label="Close drawer"
                className="p-1.5 rounded-full text-mauve hover:text-ink hover:bg-cream/50 dark:text-rose/70 dark:hover:text-cream dark:hover:bg-plum/40 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
