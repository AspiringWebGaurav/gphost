"use client";

import React from "react";
import {
  KeyRound,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RotateCw,
  Eye,
  EyeOff,
  ShieldCheck,
  X,
} from "lucide-react";
import type { CandidateTestResult } from "./types";

interface XurlRotateModalProps {
  isOpen: boolean;
  candidateKey: string;
  onCandidateKeyChange: (val: string) => void;
  showCandidateKeyText: boolean;
  onToggleShowKey: () => void;
  candidateTestResult: CandidateTestResult | null;
  testingCandidate: boolean;
  rotating: boolean;
  errorBanner: string | null;
  onTestCandidate: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function XurlRotateModal({
  isOpen,
  candidateKey,
  onCandidateKeyChange,
  showCandidateKeyText,
  onToggleShowKey,
  candidateTestResult,
  testingCandidate,
  rotating,
  errorBanner,
  onTestCandidate,
  onSubmit,
  onClose,
}: XurlRotateModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !rotating && !testingCandidate) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={onSubmit}
        className="w-full max-w-lg bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150 relative"
      >
        <div className="flex items-center justify-between border-b border-border pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground">
                Rotate XURL Account API Key
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Live test and database persistence upon saving
              </p>
            </div>
          </div>

          {!rotating && !testingCandidate && (
            <button
              type="button"
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground cursor-pointer p-1.5 rounded-lg hover:bg-muted transition"
              aria-label="Close dialog"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          Enter your secret key from your{" "}
          <a
            href="https://xurl.eu.cc"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline font-semibold"
          >
            xurl.eu.cc dashboard
          </a>
          . You can test it live with &ldquo;Test Key&rdquo; before saving to verify its plan tier dynamically.
        </p>

        {errorBanner && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        <div className="space-y-2">
          <div className="relative">
            <input
              type={showCandidateKeyText ? "text" : "password"}
              value={candidateKey}
              onChange={(e) => onCandidateKeyChange(e.target.value)}
              placeholder="xurl_sk_live_..."
              className="w-full px-3.5 py-2.5 pr-10 text-xs font-mono bg-background border border-border/80 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-primary/40 focus:border-primary text-foreground placeholder:text-muted-foreground shadow-2xs"
              autoComplete="off"
              autoFocus
              disabled={rotating || testingCandidate}
            />
            <button
              type="button"
              onClick={onToggleShowKey}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              tabIndex={-1}
              aria-label={showCandidateKeyText ? "Hide key" : "Show key"}
            >
              {showCandidateKeyText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          {candidateTestResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                candidateTestResult.valid
                  ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                  : "bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300"
              }`}
            >
              <div className="flex items-center gap-2">
                {candidateTestResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                )}
                <span>
                  {candidateTestResult.valid
                    ? `✨ Key Verified! Plan detected: ${candidateTestResult.plan === "premium_permanent" ? "Premium Permanent Plan" : candidateTestResult.plan || "Active"}`
                    : candidateTestResult.message || "Key verification failed."}
                </span>
              </div>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-md bg-background/50 border border-current shrink-0">
                {candidateTestResult.status}
              </span>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-border flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            disabled={rotating || testingCandidate}
            className="px-3.5 py-2 rounded-xl border border-border/80 hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTestCandidate}
              disabled={testingCandidate || rotating || !candidateKey.trim()}
              className="px-3.5 py-2 rounded-xl bg-background hover:bg-muted border border-border/80 text-xs font-semibold text-foreground flex items-center justify-center gap-1.5 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${testingCandidate ? "animate-spin text-primary" : ""}`} />
              <span>{testingCandidate ? "Testing Key..." : "Test Key (Live)"}</span>
            </button>

            <button
              type="submit"
              disabled={rotating || testingCandidate || !candidateKey.trim()}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {rotating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Verifying &amp; Saving...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Test &amp; Save Key</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
