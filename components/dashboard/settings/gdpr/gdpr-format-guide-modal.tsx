"use client";

import React from "react";
import { HelpCircle, X } from "lucide-react";

interface GdprFormatGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GdprFormatGuideModal({ isOpen, onClose }: GdprFormatGuideModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150 relative">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 flex items-center justify-center shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-bold text-foreground">
                Understanding Your 3 Export Options
              </h4>
              <p className="text-xs text-muted-foreground">
                Choose the format that fits your workflow
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground cursor-pointer p-1.5 rounded-lg hover:bg-muted transition"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-3 text-muted-foreground text-xs leading-relaxed">
          <li className="p-3 rounded-xl bg-muted/30 border border-border/70 space-y-1">
            <div className="text-foreground font-semibold">🌐 Web Report (HTML)</div>
            <p>
              A visual document that opens in any browser on your phone or computer. Shows styled tables and charts of your files, links, and logs. You can save or print it as a clean PDF with one click.
            </p>
          </li>
          <li className="p-3 rounded-xl bg-muted/30 border border-border/70 space-y-1">
            <div className="text-foreground font-semibold">⚡ Raw Data (JSON)</div>
            <p>
              The complete raw database export in standard JSON format. Best for developers, custom backup scripts, or migrating to another service.
            </p>
          </li>
          <li className="p-3 rounded-xl bg-muted/30 border border-border/70 space-y-1">
            <div className="text-foreground font-semibold">🛡️ License &amp; Checksum (TXT)</div>
            <p>
              A signed text certificate containing your official SHA-256 security fingerprint, personal data ownership license from Gaurav, and verification instructions.
            </p>
          </li>
        </ul>

        <div className="pt-2 border-t border-border flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-foreground text-background hover:bg-foreground/90 text-xs font-bold transition cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
