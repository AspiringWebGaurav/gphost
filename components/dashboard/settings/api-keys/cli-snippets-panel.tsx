"use client";

import React from "react";
import Link from "next/link";
import {
  Copy,
  Check,
  Terminal,
  ShieldCheck,
  Lock,
  Code2,
  FolderTree,
} from "lucide-react";
import type { CurlSnippetMode, SnippetLanguage } from "./types";

interface CliSnippetsPanelProps {
  snippetLanguage: SnippetLanguage;
  onLanguageChange: (lang: SnippetLanguage) => void;
  curlSnippetMode: CurlSnippetMode;
  onCurlModeChange: (mode: CurlSnippetMode) => void;
  activeSnippet: string;
  copiedSnippet: boolean;
  onCopySnippet: () => void;
}

export function CliSnippetsPanel({
  snippetLanguage,
  onLanguageChange,
  curlSnippetMode,
  onCurlModeChange,
  activeSnippet,
  copiedSnippet,
  onCopySnippet,
}: CliSnippetsPanelProps) {
  return (
    <div className="rounded-xl border border-border/80 bg-muted/15 overflow-hidden space-y-0">
      <div className="p-3 sm:px-4 bg-muted/40 border-b border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/20">
            <Terminal className="w-3.5 h-3.5" />
          </div>
          <div>
            <span className="text-xs font-bold text-foreground">CLI &amp; Terminal Upload Code Snippets</span>
            <p className="text-[11px] text-muted-foreground">Select your preferred tool or programming language</p>
          </div>
        </div>

        {/* Language Selector Tabs */}
        <div className="flex items-center gap-1 bg-background border border-border/80 p-0.5 rounded-xl text-xs shrink-0 self-start sm:self-center flex-wrap">
          <button
            type="button"
            onClick={() => onLanguageChange("curl")}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer ${
              snippetLanguage === "curl"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            cURL (Bash)
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange("powershell")}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer ${
              snippetLanguage === "powershell"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            PowerShell
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange("python")}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer ${
              snippetLanguage === "python"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Python
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange("folders")}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer flex items-center gap-1 ${
              snippetLanguage === "folders"
                ? "bg-blue-600 text-white shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FolderTree className="w-3 h-3" />
            <span>Folders API</span>
          </button>
        </div>
      </div>

      {/* Sub-toolbar: Anti-tamper mode for cURL & Copy button */}
      <div className="px-3.5 py-2 bg-muted/20 border-b border-border/60 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs">
          {snippetLanguage === "curl" && (
            <div className="flex items-center gap-1 bg-background border border-border/80 p-0.5 rounded-lg text-[10.5px]">
              <button
                type="button"
                onClick={() => onCurlModeChange("standard")}
                className={`px-2 py-0.5 rounded font-medium transition cursor-pointer ${
                  curlSnippetMode === "standard"
                    ? "bg-muted text-foreground font-bold shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                onClick={() => onCurlModeChange("tamperProof")}
                className={`px-2 py-0.5 rounded font-medium transition cursor-pointer flex items-center gap-1 ${
                  curlSnippetMode === "tamperProof"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/30"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Uploads with cryptographic SHA-256 checksum to prevent MITM tampering"
              >
                <ShieldCheck className="w-3 h-3 text-emerald-500" />
                <span>Anti-Tamper (SHA-256)</span>
              </button>
            </div>
          )}
          <span className="text-[11px] text-muted-foreground">
            {snippetLanguage === "folders"
              ? "Full programmatic folder creation, nesting & scoped uploads"
              : "Runs directly in your terminal, Docker container, or CI/CD runner"}
          </span>
        </div>

        <button
          type="button"
          onClick={onCopySnippet}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-border/80 bg-background hover:bg-muted text-foreground text-xs font-semibold transition cursor-pointer shadow-2xs"
        >
          {copiedSnippet ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">Copied Snippet!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Snippet</span>
            </>
          )}
        </button>
      </div>

      {/* Monospace Snippet Box */}
      <pre
        suppressHydrationWarning
        className="p-3.5 sm:p-4 bg-background/95 font-mono text-xs sm:text-[12px] text-foreground leading-relaxed overflow-x-auto select-all font-medium"
      >
        {activeSnippet}
      </pre>

      {/* Symmetrical Reassurance Footer */}
      <div className="p-2.5 sm:px-4 bg-muted/30 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <span>Encrypted with HTTPS TLS 1.3 &bull; SHA-256 Tamper Resistance &bull; Rate-limit Protected</span>
        </div>
        <Link
          href="/docs"
          target="_blank"
          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold"
        >
          <Code2 className="w-3 h-3" />
          <span>View Full Developer REST API Reference &rarr;</span>
        </Link>
      </div>
    </div>
  );
}
