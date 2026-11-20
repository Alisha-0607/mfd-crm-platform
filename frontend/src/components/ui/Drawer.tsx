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
            "pointer-events-auto w-screen bg-surface dark:bg-surface border-l-[1.5px] border-border dark:border-border-card shadow-2xl p-6 sm:p-7 flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200",
            width === "md" && "max-w-md",
            width === "lg" && "max-w-lg",
            width === "xl" && "max-w-2xl"
          )}
        >
          <div className="flex-1">
            <div className="flex items-start justify-between pb-4 mb-4 border-b-[1.5px] border-border dark:border-border-card">
              <div>
                {title && (
                  <h3 className="text-lg font-heading font-bold text-ink dark:text-ink">
                    {title}
                  </h3>
                )}
                {description && (
                  <p className="text-xs text-muted dark:text-muted mt-0.5 font-medium">
                    {description}
                  </p>
                )}
              </div>
              <button
                onClick={onClose}
                aria-label="Close drawer"
                className="p-1.5 rounded-full text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/5 border-[1.5px] border-border dark:border-border-card transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
