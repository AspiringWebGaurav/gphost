"use client";

import React from "react";
import {
  Key,
  Copy,
  Check,
  Terminal,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
  X,
} from "lucide-react";
import {
  KEY_NAME_PRESETS,
  getMaskedKey,
  type CurlSnippetMode,
} from "./types";

interface ApiKeyCreateModalProps {
  isOpen: boolean;
  modalStep: "form" | "reveal";
  generating: boolean;
  errorMsg: string | null;
  newKeyName: string;
  onNewKeyNameChange: (name: string) => void;
  activeCreatedKeyName: string;
  createdRawKey: string | null;
  modalRevealSecret: boolean;
  onToggleRevealSecret: () => void;
  modalCopiedKey: boolean;
  onCopyKey: () => void;
  curlSnippetMode: CurlSnippetMode;
  onCurlModeChange: (mode: CurlSnippetMode) => void;
  sampleCurl: string;
  secureSha256Curl: string;
  modalCopiedCurl: boolean;
  onCopyCurl: () => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function ApiKeyCreateModal({
  isOpen,
  modalStep,
  generating,
  errorMsg,
  newKeyName,
  onNewKeyNameChange,
  activeCreatedKeyName,
  createdRawKey,
  modalRevealSecret,
  onToggleRevealSecret,
  modalCopiedKey,
  onCopyKey,
  curlSnippetMode,
  onCurlModeChange,
  sampleCurl,
  secureSha256Curl,
  modalCopiedCurl,
  onCopyCurl,
  onClose,
  onSubmit,
}: ApiKeyCreateModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !generating) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150 relative">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                modalStep === "reveal"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
              }`}
            >
              {modalStep === "reveal" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <Key className="w-4 h-4 text-blue-500" />
              )}
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground flex items-center gap-2">
                <span>{modalStep === "reveal" ? "API Key Created" : "Generate New API Key"}</span>
                {modalStep === "reveal" ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                    Secret Ready
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 text-[10px] font-bold">
                    Step 1 of 2
                  </span>
                )}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {modalStep === "reveal" ? (
                  <span>
                    Key for <strong className="text-foreground">{activeCreatedKeyName || "CLI Access"}</strong>
                  </span>
                ) : (
                  "Create a secret token for terminal uploads and automated scripts."
                )}
              </p>
            </div>
          </div>

          {!generating && (
            <button
              type="button"
              onClick={onClose}
              className="text-muted-foreground hover:text-foreground cursor-pointer text-sm font-bold p-1.5 rounded-lg hover:bg-muted transition"
              aria-label="Close dialog"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Error Message inside modal if generation fails */}
        {errorMsg && modalStep === "form" && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {modalStep === "form" ? (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Key Name / Description
                </label>
                <span className="text-[11px] text-muted-foreground font-mono">
                  {newKeyName.length}/64
                </span>
              </div>

              <input
                type="text"
                placeholder="e.g. CI/CD Pipeline, MacBook Terminal"
                value={newKeyName}
                onChange={(e) => onNewKeyNameChange(e.target.value)}
                maxLength={64}
                autoFocus
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition"
              />

              {/* Quick-fill preset chips */}
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] text-muted-foreground font-medium">
                  Quick presets:
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {KEY_NAME_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onNewKeyNameChange(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition cursor-pointer active:scale-95 ${
                        newKeyName === preset
                          ? "bg-blue-500/15 border-blue-500/40 text-blue-600 dark:text-blue-400 font-semibold"
                          : "border-border bg-muted/40 hover:bg-muted text-foreground/80 hover:text-foreground"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Scope & Security Information Card */}
            <div className="p-3 rounded-xl bg-muted/20 border border-border space-y-1.5 text-xs">
              <div className="flex items-center gap-2 text-foreground font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-500" />
                <span>Upload &amp; File Management Access</span>
              </div>
              <p className="text-[11.5px] text-muted-foreground leading-relaxed pl-5.5">
                This key grants full programmatic access to upload files, manage folders, and delete objects via the CLI or cURL. The secret key is hashed with SHA-256 and will only be displayed once upon generation.
              </p>
            </div>

            {/* Framed Footer */}
            <div className="pt-3 border-t border-border -mx-5 -mb-5 sm:-mx-6 sm:-mb-6 p-4 bg-muted/10 rounded-b-2xl flex items-center justify-between">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating || !newKeyName.trim()}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold transition disabled:opacity-50 flex items-center gap-2 cursor-pointer shadow-xs active:scale-[0.98]"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Key...</span>
                  </>
                ) : (
                  <>
                    <Key className="w-4 h-4" />
                    <span>Generate Key</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                <strong className="font-bold">Copy your secret key now.</strong> For your security, this raw secret will <span className="underline decoration-amber-500/50 underline-offset-2 font-semibold">never be shown again</span> once you leave this window.
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">Secret API Key</span>
                <button
                  type="button"
                  onClick={onToggleRevealSecret}
                  className="text-muted-foreground hover:text-foreground flex items-center gap-1 transition cursor-pointer text-[11px] font-medium"
                  title={modalRevealSecret ? "Hide secret" : "Reveal secret"}
                >
                  {modalRevealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{modalRevealSecret ? "Hide" : "Reveal"}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 bg-background border border-border rounded-xl px-3.5 py-2.5 font-mono text-xs sm:text-sm text-foreground select-all overflow-x-auto tracking-wide">
                  {modalRevealSecret
                    ? (createdRawKey || "")
                    : getMaskedKey(createdRawKey || "")}
                </div>

                <button
                  type="button"
                  onClick={onCopyKey}
                  className={`shrink-0 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs ${
                    modalCopiedKey
                      ? "bg-emerald-600 text-white"
                      : "bg-blue-600 hover:bg-blue-500 text-white active:scale-[0.98]"
                  }`}
                  title="Copy secret key to clipboard"
                >
                  {modalCopiedKey ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Key</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background overflow-hidden">
              <div className="px-3 py-1.5 bg-muted/40 border-b border-border flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <Terminal className="w-3.5 h-3.5 text-blue-500" />
                    <span>Upload Command</span>
                  </div>
                  <div className="flex items-center gap-0.5 bg-muted p-0.5 rounded-lg text-[10.5px]">
                    <button
                      type="button"
                      onClick={() => onCurlModeChange("standard")}
                      className={`px-2 py-0.5 rounded-md transition cursor-pointer font-medium ${
                        curlSnippetMode === "standard"
                          ? "bg-background text-foreground shadow-2xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Standard
                    </button>
                    <button
                      type="button"
                      onClick={() => onCurlModeChange("tamperProof")}
                      className={`px-2 py-0.5 rounded-md transition cursor-pointer font-medium flex items-center gap-1 ${
                        curlSnippetMode === "tamperProof"
                          ? "bg-background text-emerald-600 dark:text-emerald-400 shadow-2xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                      title="Verify payload hash to prevent tampering in transit"
                    >
                      <ShieldCheck className="w-3 h-3 text-emerald-500" />
                      <span>Anti-Tamper (SHA-256)</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onCopyCurl}
                  className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 transition cursor-pointer px-2 py-0.5 rounded-lg hover:bg-muted"
                >
                  {modalCopiedCurl ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span className={modalCopiedCurl ? "text-emerald-500 font-bold" : ""}>
                    {modalCopiedCurl ? "Copied" : "Copy cURL"}
                  </span>
                </button>
              </div>
              <pre suppressHydrationWarning className="p-2.5 font-mono text-[11.5px] text-foreground/90 overflow-x-auto select-all leading-relaxed">
                {curlSnippetMode === "standard" ? sampleCurl : secureSha256Curl}
              </pre>
            </div>

            <div className="pt-3 border-t border-border -mx-5 -mb-5 sm:-mx-6 sm:-mb-6 p-4 bg-muted/10 rounded-b-2xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs">
                {modalCopiedKey ? (
                  <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Key saved to clipboard
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-muted-foreground font-medium">
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    Store key securely before closing
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-foreground text-background hover:bg-foreground/90 text-xs sm:text-sm font-bold transition cursor-pointer shadow-xs active:scale-[0.98]"
              >
                Done / I&apos;ve Saved My Key
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
