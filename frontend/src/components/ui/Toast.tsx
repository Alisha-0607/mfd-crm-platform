"use client";

import React, { createContext, useContext, useState, useCallback } from "react";
import clsx from "clsx";
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from "lucide-react";
import { formatErrorDetail } from "@/lib/api";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastMessage {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
}

interface ToastContextValue {
  showToast: (message: unknown, type?: ToastType, title?: string) => void;
  success: (message: unknown, title?: string) => void;
  error: (message: unknown, title?: string) => void;
  info: (message: unknown, title?: string) => void;
  warning: (message: unknown, title?: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: unknown, type: ToastType = "info", title?: string) => {
      const safeMessage = formatErrorDetail(message);
      const id = Math.random().toString(36).substring(2, 9);
      setToasts((prev) => [...prev, { id, type, title, message: safeMessage }]);

      setTimeout(() => {
        removeToast(id);
      }, 4500);
    },
    [removeToast]
  );

  const success = useCallback(
    (msg: unknown, title?: string) => showToast(msg, "success", title),
    [showToast]
  );
  const error = useCallback(
    (msg: unknown, title?: string) => showToast(msg, "error", title),
    [showToast]
  );
  const info = useCallback(
    (msg: unknown, title?: string) => showToast(msg, "info", title),
    [showToast]
  );
  const warning = useCallback(
    (msg: unknown, title?: string) => showToast(msg, "warning", title),
    [showToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, success, error, info, warning }}>
      {children}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="alert"
            className={clsx(
              "pointer-events-auto flex items-start gap-3 p-4 rounded-[16px] shadow-modal border border-border bg-surface text-ink transition-all animate-in slide-in-from-bottom-2 duration-150"
            )}
          >
            <div className="shrink-0 mt-0.5">
              {toast.type === "success" && (
                <CheckCircle2 className="w-5 h-5 text-success" />
              )}
              {toast.type === "error" && (
                <XCircle className="w-5 h-5 text-danger" />
              )}
              {toast.type === "warning" && (
                <AlertTriangle className="w-5 h-5 text-yellow-text" />
              )}
              {toast.type === "info" && (
                <Info className="w-5 h-5 text-primary" />
              )}
            </div>

            <div className="flex-1 text-xs">
              {toast.title && (
                <h4 className="font-heading font-semibold text-ink mb-0.5">
                  {toast.title}
                </h4>
              )}
              <p className="text-muted leading-relaxed font-normal">
                {toast.message}
              </p>
            </div>

            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Dismiss notification"
              className="p-1 rounded-full text-muted hover:text-ink hover:bg-surface-2 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
};
