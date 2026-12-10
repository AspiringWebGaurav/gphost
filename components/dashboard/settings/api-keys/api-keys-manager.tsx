"use client";

import React, { useState, useEffect, useCallback, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Key,
  Plus,
  Copy,
  Terminal,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
  BookOpen,
  X,
} from "lucide-react";
import {
  buildSnippets,
  getMaskedKey,
  type ApiKeyItem,
  type ApiKeysSubTab,
  type ConfirmAction,
  type CurlSnippetMode,
  type SnippetLanguage,
} from "./types";
import { ApiKeysTable } from "./api-keys-table";
import { CliSnippetsPanel } from "./cli-snippets-panel";
import { ApiKeyCreateModal } from "./api-key-create-modal";
import { ApiKeyConfirmModal } from "./api-key-confirm-modal";

interface ApiKeysManagerProps {
  initialKeys?: ApiKeyItem[];
}

export function ApiKeysManager({ initialKeys = [] }: ApiKeysManagerProps) {
  const [keys, setKeys] = useState<ApiKeyItem[]>(initialKeys);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [revealSecret, setRevealSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedPrefixId, setCopiedPrefixId] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchKeyQuery, setSearchKeyQuery] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Segmented sub-toggle: Keys | CLI Snippets (avoids vertical stacking)
  const [subTab, setSubTab] = useState<ApiKeysSubTab>("keys");

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(5);

  // Terminal Drawer snippet states
  const [snippetLanguage, setSnippetLanguage] = useState<SnippetLanguage>("curl");
  const [curlSnippetMode, setCurlSnippetMode] = useState<CurlSnippetMode>("standard");

  // Dedicated API Key Modal flow states
  const [modalStep, setModalStep] = useState<"form" | "reveal">("form");
  const [activeCreatedKeyName, setActiveCreatedKeyName] = useState<string>("");
  const [modalRevealSecret, setModalRevealSecret] = useState(true);
  const [modalCopiedKey, setModalCopiedKey] = useState(false);
  const [modalCopiedCurl, setModalCopiedCurl] = useState(false);

  const closeModal = () => {
    setIsModalOpen(false);
    setTimeout(() => {
      setModalStep("form");
      setNewKeyName("");
      setModalCopiedKey(false);
      setModalCopiedCurl(false);
    }, 200);
  };

  // Blended In-App Confirmation Modal state
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "https://gphost.app"
  );

  const fetchKeys = useCallback(async () => {
    try {
      const res = await fetch("/api/user/api-keys");
      if (res.ok) {
        const data = await res.json();
        setKeys(data.keys || []);
      }
    } catch {
      setErrorMsg("Failed to load API keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialKeys.length > 0) return;
    const timer = setTimeout(() => {
      void fetchKeys();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchKeys, initialKeys.length]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;

    setGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/user/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newKeyName.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate key");
      }

      setCreatedRawKey(data.rawKey);
      setActiveCreatedKeyName(data.key?.name || newKeyName.trim());
      setRevealSecret(true);
      setModalRevealSecret(true);
      setModalCopiedKey(false);
      setModalCopiedCurl(false);
      setModalStep("reveal");
      fetchKeys();
      setSuccessToast(`New API key "${data.key?.name || "CLI Key"}" generated successfully.`);
      setTimeout(() => setSuccessToast(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error generating API key");
    } finally {
      setGenerating(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    setErrorMsg(null);

    try {
      if (confirmAction.type === "revoke" && confirmAction.keyId) {
        const res = await fetch("/api/user/api-keys", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keyId: confirmAction.keyId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to revoke key");

        setKeys((prev) => prev.filter((k) => k.id !== confirmAction.keyId));
        setSuccessToast(`API key "${confirmAction.keyName || "Selected"}" revoked.`);
        setTimeout(() => setSuccessToast(null), 3500);
      } else if (confirmAction.type === "rotate" && confirmAction.keyId) {
        const res = await fetch("/api/user/api-keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rotate", keyId: confirmAction.keyId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to rotate key");

        setCreatedRawKey(data.rawKey);
        setActiveCreatedKeyName(confirmAction.keyName || "Rotated Key");
        setRevealSecret(true);
        setModalRevealSecret(true);
        setModalCopiedKey(false);
        setModalCopiedCurl(false);
        setModalStep("reveal");
        setIsModalOpen(true);
        fetchKeys();
        setSuccessToast(`API key "${confirmAction.keyName || "Selected"}" rotated with a fresh secret.`);
        setTimeout(() => setSuccessToast(null), 4000);
      } else if (confirmAction.type === "revokeAll") {
        const res = await fetch("/api/user/api-keys", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ all: true }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to revoke all keys");

        setKeys([]);
        setSuccessToast("All active API keys have been revoked for security.");
        setTimeout(() => setSuccessToast(null), 4000);
      }
      setConfirmAction(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setActionLoading(false);
    }
  };

  const copyToClipboard = (text: string, setter: (val: boolean) => void) => {
    navigator.clipboard.writeText(text);
    setter(true);
    setTimeout(() => setter(false), 2000);
  };

  const filteredKeys = useMemo(() => {
    if (!searchKeyQuery.trim()) return keys;
    const q = searchKeyQuery.toLowerCase();
    return keys.filter(
      (k) => k.name.toLowerCase().includes(q) || k.key_prefix.toLowerCase().includes(q)
    );
  }, [keys, searchKeyQuery]);

  const [prevSearchKeyQuery, setPrevSearchKeyQuery] = useState(searchKeyQuery);
  const [prevPageSize, setPrevPageSize] = useState(pageSize);
  if (searchKeyQuery !== prevSearchKeyQuery || pageSize !== prevPageSize) {
    setPrevSearchKeyQuery(searchKeyQuery);
    setPrevPageSize(pageSize);
    setCurrentPage(1);
  }

  const totalItems = filteredKeys.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);
  const paginatedKeys = useMemo(() => {
    return filteredKeys.slice(startIndex, endIndex);
  }, [filteredKeys, startIndex, endIndex]);

  const activeTokenPlaceholder = createdRawKey || "gp_live_YOUR_SECRET_KEY";
  const snippets = useMemo(
    () => buildSnippets(origin, activeTokenPlaceholder),
    [origin, activeTokenPlaceholder]
  );

  const activeSnippet = useMemo(() => {
    if (snippetLanguage === "powershell") return snippets.samplePowerShell;
    if (snippetLanguage === "python") return snippets.samplePython;
    if (snippetLanguage === "folders") return snippets.sampleFolders;
    return curlSnippetMode === "tamperProof" ? snippets.secureSha256Curl : snippets.sampleCurl;
  }, [snippetLanguage, curlSnippetMode, snippets]);

  const openCreateModal = () => {
    setModalStep("form");
    setNewKeyName("");
    setModalCopiedKey(false);
    setModalCopiedCurl(false);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border/80 shadow-xs space-y-4">
      {/* Symmetrical Card Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/20 shadow-2xs">
            <Key className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                Developer API Keys &amp; Terminal Access
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
                {keys.length} {keys.length === 1 ? "Active Key" : "Active Keys"}
              </span>
            </div>
            <p className="text-[11.5px] text-muted-foreground mt-0.5 truncate">
              Manage cryptographic bearer tokens for CLI terminal uploads, CI/CD scripts, and REST APIs.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0 self-start lg:self-center">
          {/* Segmented Sub-Toggle: Keys | CLI Snippets */}
          <div
            role="tablist"
            aria-label="API Keys views"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-muted/60 border border-border/70"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "keys"}
              onClick={() => setSubTab("keys")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                subTab === "keys"
                  ? "bg-background text-foreground shadow-2xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Key className="w-3 h-3 text-blue-500" />
              <span>Keys</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "snippets"}
              onClick={() => setSubTab("snippets")}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                subTab === "snippets"
                  ? "bg-background text-foreground shadow-2xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Terminal className="w-3 h-3 text-blue-500" />
              <span>CLI Snippets</span>
            </button>
          </div>

          <Link
            href="/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border/80 bg-muted/20 hover:bg-muted text-foreground text-xs font-semibold transition cursor-pointer shadow-2xs hover:border-blue-500/30"
            title="Read API documentation & code examples (Opens in new tab)"
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-500" />
            <span>Docs</span>
          </Link>

          {keys.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmAction({ type: "revokeAll" })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold transition cursor-pointer shadow-2xs"
              title="Emergency Revoke All Keys for security"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Revoke All</span>
            </button>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer shadow-xs active:scale-[0.98]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New API Key</span>
          </button>
        </div>
      </div>

      {/* Success Notification */}
      {successToast && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-2 animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="font-semibold">{successToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="text-emerald-600 hover:text-emerald-700 p-0.5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error Notification */}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-600 hover:text-rose-700 p-0.5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Enterprise Raw Key Reveal Banner */}
      {createdRawKey && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-emerald-500/10 border-2 border-emerald-500/30 space-y-2.5 animate-in fade-in duration-200">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs sm:text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>New API Secret Generated — Copy Immediately</span>
            </div>
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold">
              <Lock className="w-3 h-3" />
              <span>Will not be displayed again</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <div className="flex-1 min-w-0 flex items-center bg-background border border-emerald-500/40 rounded-xl px-3.5 py-2 font-mono text-xs text-foreground select-all overflow-x-auto shadow-2xs">
              <span className="tracking-wider truncate">
                {revealSecret ? createdRawKey : getMaskedKey(createdRawKey)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setRevealSecret(!revealSecret)}
                className="px-2.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                title={revealSecret ? "Hide secret" : "Reveal secret"}
              >
                {revealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{revealSecret ? "Hide" : "Reveal"}</span>
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard(createdRawKey, setCopiedKey)}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs ${
                  copiedKey
                    ? "bg-emerald-600 text-white"
                    : "bg-blue-600 hover:bg-blue-500 text-white active:scale-[0.98]"
                }`}
              >
                {copiedKey ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey ? "Copied!" : "Copy Secret"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreatedRawKey(null);
                  setRevealSecret(false);
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active View: Keys Table OR CLI Snippets */}
      {subTab === "keys" ? (
        <ApiKeysTable
          loading={loading}
          searchKeyQuery={searchKeyQuery}
          onSearchChange={setSearchKeyQuery}
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          totalItems={totalItems}
          totalPages={totalPages}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
          startIndex={startIndex}
          endIndex={endIndex}
          paginatedKeys={paginatedKeys}
          copiedPrefixId={copiedPrefixId}
          onCopyPrefix={(id, prefix) =>
            copyToClipboard(prefix, () => {
              setCopiedPrefixId(id);
              setTimeout(() => setCopiedPrefixId(null), 2000);
            })
          }
          onConfirmAction={setConfirmAction}
          onOpenCreateModal={openCreateModal}
        />
      ) : (
        <CliSnippetsPanel
          snippetLanguage={snippetLanguage}
          onLanguageChange={setSnippetLanguage}
          curlSnippetMode={curlSnippetMode}
          onCurlModeChange={setCurlSnippetMode}
          activeSnippet={activeSnippet}
          copiedSnippet={copiedSnippet}
          onCopySnippet={() => copyToClipboard(activeSnippet, setCopiedSnippet)}
        />
      )}

      <ApiKeyCreateModal
        isOpen={isModalOpen}
        modalStep={modalStep}
        generating={generating}
        errorMsg={errorMsg}
        newKeyName={newKeyName}
        onNewKeyNameChange={setNewKeyName}
        activeCreatedKeyName={activeCreatedKeyName}
        createdRawKey={createdRawKey}
        modalRevealSecret={modalRevealSecret}
        onToggleRevealSecret={() => setModalRevealSecret(!modalRevealSecret)}
        modalCopiedKey={modalCopiedKey}
        onCopyKey={() => {
          if (createdRawKey) {
            copyToClipboard(createdRawKey, setModalCopiedKey);
          }
        }}
        curlSnippetMode={curlSnippetMode}
        onCurlModeChange={setCurlSnippetMode}
        sampleCurl={snippets.sampleCurl}
        secureSha256Curl={snippets.secureSha256Curl}
        modalCopiedCurl={modalCopiedCurl}
        onCopyCurl={() =>
          copyToClipboard(
            curlSnippetMode === "standard" ? snippets.sampleCurl : snippets.secureSha256Curl,
            setModalCopiedCurl
          )
        }
        onClose={closeModal}
        onSubmit={handleCreate}
      />

      <ApiKeyConfirmModal
        confirmAction={confirmAction}
        keysCount={keys.length}
        actionLoading={actionLoading}
        onClose={() => setConfirmAction(null)}
        onConfirm={executeConfirmedAction}
      />
    </div>
  );
}
