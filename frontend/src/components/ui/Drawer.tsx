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
      {/* Backdrop: backdrop-filter blur ONLY on navbar and drawers */}
      <div
        className="fixed inset-0 bg-ink/30 dark:bg-black/60 backdrop-blur-md transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10 pointer-events-none">
        <div
          role="dialog"
          aria-modal="true"
          className={clsx(
            "pointer-events-auto w-screen bg-surface border-l border-border shadow-modal p-6 sm:p-7 flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200",
            width === "md" && "max-w-md",
            width === "lg" && "max-w-lg",
            width === "xl" && "max-w-2xl"
          )}
        >
          <div className="flex-1">
            <div className="flex items-start justify-between pb-4 mb-4 border-b border-border">
              <div>
                {title && (
                  <h3 className="text-lg font-heading font-semibold text-ink">
                    {title}
                  </h3>
                )}
                {description && (
                  <p className="text-xs text-muted mt-0.5 font-normal">
                    {description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="p-1.5 rounded-full text-muted hover:text-ink hover:bg-surface-2 border border-border transition-colors"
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
