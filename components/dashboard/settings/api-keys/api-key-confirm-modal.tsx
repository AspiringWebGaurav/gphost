"use client";

import React from "react";
import { Trash2, Loader2, ShieldAlert, X, RefreshCw } from "lucide-react";
import type { ConfirmAction } from "./types";

interface ApiKeyConfirmModalProps {
  confirmAction: ConfirmAction | null;
  keysCount: number;
  actionLoading: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ApiKeyConfirmModal({
  confirmAction,
  keysCount,
  actionLoading,
  onClose,
  onConfirm,
}: ApiKeyConfirmModalProps) {
  if (!confirmAction) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !actionLoading) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150 relative">
        {!actionLoading && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              confirmAction.type === "rotate"
                ? "bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 shadow-sm shadow-blue-500/10"
                : "bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 shadow-sm shadow-rose-500/10"
            }`}
          >
            {confirmAction.type === "rotate" ? (
              <RefreshCw className="w-5 h-5 text-blue-500" />
            ) : confirmAction.type === "revokeAll" ? (
              <ShieldAlert className="w-5 h-5 text-rose-500" />
            ) : (
              <Trash2 className="w-5 h-5 text-rose-500" />
            )}
          </div>

          <div className="min-w-0 pr-6 space-y-1">
            <h3 className="text-base font-bold text-foreground tracking-tight">
              {confirmAction.type === "rotate"
                ? "Rotate API Key Secret?"
                : confirmAction.type === "revokeAll"
                ? "Emergency Revoke All Keys?"
                : "Revoke API Key?"}
            </h3>
            <div className="text-xs text-muted-foreground leading-relaxed">
              {confirmAction.type === "rotate" ? (
                <>
                  Rotating key{" "}
                  <strong className="text-foreground">{confirmAction.keyName}</strong> will immediately invalidate its current secret and generate a brand-new live key. CLI scripts or automation pipelines using the old secret will stop working until updated.
                </>
              ) : confirmAction.type === "revokeAll" ? (
                <>
                  Are you sure you want to revoke{" "}
                  <strong className="text-rose-600 dark:text-rose-400">ALL {keysCount} active API keys</strong>? All terminal uploads, background scripts, and CI/CD pipelines will lose access immediately. This cannot be undone.
                </>
              ) : (
                <>
                  Are you sure you want to revoke key{" "}
                  <strong className="text-foreground">{confirmAction.keyName}</strong>? CLI scripts and terminal commands using it will stop working immediately.
                </>
              )}
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-border flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={actionLoading}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={actionLoading}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white transition shadow-sm disabled:opacity-50 cursor-pointer ${
              confirmAction.type === "rotate"
                ? "bg-blue-600 hover:bg-blue-500 shadow-blue-600/20"
                : "bg-rose-600 hover:bg-rose-500 shadow-rose-600/20"
            }`}
          >
            {actionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {confirmAction.type === "rotate"
                ? "Rotate Secret"
                : confirmAction.type === "revokeAll"
                ? "Revoke All Keys"
                : "Revoke Key"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
