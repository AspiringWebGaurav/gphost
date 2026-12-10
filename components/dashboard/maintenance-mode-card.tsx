"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Wrench,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  HardDrive,
  ArrowRight,
  X,
  Loader2,
} from "lucide-react";

interface OldBinaryItem {
  key: string;
  size: number;
}

interface OldBinariesScanResult {
  count: number;
  totalBytes: number;
  items: OldBinaryItem[];
  protectedCount?: number;
  protectedBytes?: number;
  protectedItems?: OldBinaryItem[];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

export function MaintenanceModeCard() {
  const router = useRouter();

  // Old Binaries state
  const [scanningOld, setScanningOld] = useState(false);
  const [deletingOld, setDeletingOld] = useState(false);
  const [oldScan, setOldScan] = useState<OldBinariesScanResult | null>(null);
  const [showOldModal, setShowOldModal] = useState(false);
  const [oldPage, setOldPage] = useState(1);
  const [protectedPage, setProtectedPage] = useState(1);
  const PAGE_SIZE = 10;

  // Destructive warning modal before navigating to /settings/r2-explorer
  const [showDestructiveGate, setShowDestructiveGate] = useState(false);

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    const hasOpenModal = showDestructiveGate || (showOldModal && Boolean(oldScan));
    if (!hasOpenModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showDestructiveGate) {
          setShowDestructiveGate(false);
        } else if (showOldModal && !deletingOld) {
          setShowOldModal(false);
        }
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showDestructiveGate, showOldModal, oldScan, deletingOld]);

  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleScanOldBinaries = async () => {
    setScanningOld(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/admin/maintenance/old-binaries", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || "Failed to scan old binaries");
      }
      setOldScan(data);
      setOldPage(1);
      setProtectedPage(1);
      setShowOldModal(true);
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to scan old binaries",
      });
    } finally {
      setScanningOld(false);
    }
  };

  const handleConfirmDeleteOldBinaries = async () => {
    if (!oldScan || oldScan.count === 0) return;
    setDeletingOld(true);
    try {
      const res = await fetch("/api/admin/maintenance/old-binaries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: oldScan.items.map((i) => i.key) }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Failed to purge old binaries");
      }
      setShowOldModal(false);
      setOldScan(null);
      setStatusMessage({
        type: "success",
        text: `Deleted ${data.deletedCount} outdated ${data.deletedCount === 1 ? "binary" : "binaries"} (${formatBytes(data.freedBytes)} freed). Latest binaries, base installers, and hosted files were kept.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete old binaries",
      });
    } finally {
      setDeletingOld(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/60">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-foreground">
                Maintenance Mode &amp; R2 Storage Explorer
              </h2>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                Owner Only
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Purge outdated OTA binaries or open the dedicated R2 Bucket Explorer for batch management.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScanOldBinaries}
          disabled={scanningOld}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-colors disabled:opacity-60 cursor-pointer shrink-0"
        >
          {scanningOld ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          {scanningOld ? "Scanning Old Binaries..." : "Delete Old Binaries"}
        </button>
      </div>

      {/* Status Banner */}
      {statusMessage && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-xs border ${
            statusMessage.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
              : "bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300"
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* R2 Bucket Explorer Launcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
          <HardDrive className="w-4 h-4 text-blue-500 shrink-0" />
          <div>
            <span className="font-medium text-foreground">Cloudflare R2 Bucket Explorer</span>
            <p className="text-[11px] text-muted-foreground">
              Open a dedicated page with Windows-style Grid/List view and batch delete for your entire R2 bucket.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowDestructiveGate(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-border bg-background hover:bg-muted transition-colors cursor-pointer shrink-0"
        >
          <HardDrive className="w-3.5 h-3.5 text-blue-500" />
          Open R2 Bucket Explorer
          <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </div>

      {/* Modal 1: Destructive Operation Warning Gate before opening /settings/r2-explorer */}
      {mounted && showDestructiveGate && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 dark:bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    This Operation Is Destructive
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    You are about to open the full Cloudflare R2 Bucket Explorer.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDestructiveGate(false)}
                className="p-1 rounded-lg hover:bg-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300 space-y-1">
              <p className="font-medium">Proceed with caution:</p>
              <p>
                Objects deleted in the R2 Bucket Explorer are permanently removed from Cloudflare R2 and Supabase and cannot be recovered.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDestructiveGate(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium border border-border hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDestructiveGate(false);
                  router.push("/settings/r2-explorer");
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
              >
                Continue to R2 Explorer
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal 2: Old Binaries Preview & Confirmation (Viewport-locked, Scrollable & Paginated) */}
      {mounted && showOldModal && oldScan && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 dark:bg-black/65 backdrop-blur-md p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            {/* Fixed Header */}
            <div className="flex items-start justify-between gap-3 p-5 pb-3.5 border-b border-border/60 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Delete Outdated Binaries
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Keeps <code className="font-mono">base/</code>, <code className="font-mono">new/</code> (latest binary), and all hosted files.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deletingOld && setShowOldModal(false)}
                disabled={deletingOld}
                className="p-1 rounded-lg hover:bg-muted disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {oldScan.count === 0 ? (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>No outdated binaries found in any <code className="font-mono">old/</code> or stale <code className="font-mono">new/</code> folder. Your R2 bucket is already clean.</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>This operation is destructive:</strong> Confirmed outdated binaries will be permanently removed from Cloudflare R2 and Supabase.
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-muted/50 border border-border text-xs flex items-center justify-between">
                    <span>
                      Found <strong>{oldScan.count}</strong> outdated {oldScan.count === 1 ? "binary" : "binaries"}
                    </span>
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {formatBytes(oldScan.totalBytes)} to free
                    </span>
                  </div>

                  <div className="border border-border rounded-xl divide-y divide-border/50 text-xs">
                    {oldScan.items
                      .slice((oldPage - 1) * PAGE_SIZE, oldPage * PAGE_SIZE)
                      .map((item) => (
                        <div key={item.key} className="px-3 py-2 flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] truncate" title={item.key}>
                            {item.key}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                            {formatBytes(item.size)}
                          </span>
                        </div>
                      ))}
                  </div>

                  {Math.ceil(oldScan.items.length / PAGE_SIZE) > 1 && (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                      <span>
                        Showing {(oldPage - 1) * PAGE_SIZE + 1}–{Math.min(oldPage * PAGE_SIZE, oldScan.items.length)} of {oldScan.items.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setOldPage((p) => Math.max(1, p - 1))}
                          disabled={oldPage === 1}
                          className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                        >
                          Prev
                        </button>
                        <span className="font-mono">
                          {oldPage} / {Math.ceil(oldScan.items.length / PAGE_SIZE)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOldPage((p) => Math.min(Math.ceil(oldScan.items.length / PAGE_SIZE), p + 1))
                          }
                          disabled={oldPage >= Math.ceil(oldScan.items.length / PAGE_SIZE)}
                          className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {oldScan.protectedItems && oldScan.protectedItems.length > 0 && (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      Protected &amp; Kept Safe ({oldScan.protectedCount ?? oldScan.protectedItems.length})
                    </span>
                    <span className="font-mono text-[11px]">
                      {formatBytes(oldScan.protectedBytes || 0)}
                    </span>
                  </div>
                  <div className="border border-emerald-500/20 bg-emerald-500/5 rounded-xl divide-y divide-emerald-500/10 text-xs">
                    {oldScan.protectedItems
                      .slice((protectedPage - 1) * PAGE_SIZE, protectedPage * PAGE_SIZE)
                      .map((item) => (
                        <div key={item.key} className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-foreground truncate" title={item.key}>
                            {item.key}
                          </span>
                          <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 shrink-0">
                            {formatBytes(item.size)}
                          </span>
                        </div>
                      ))}
                  </div>

                  {Math.ceil(oldScan.protectedItems.length / PAGE_SIZE) > 1 && (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
                      <span>
                        Showing {(protectedPage - 1) * PAGE_SIZE + 1}–{Math.min(protectedPage * PAGE_SIZE, oldScan.protectedItems.length)} of {oldScan.protectedItems.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProtectedPage((p) => Math.max(1, p - 1))}
                          disabled={protectedPage === 1}
                          className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                        >
                          Prev
                        </button>
                        <span className="font-mono">
                          {protectedPage} / {Math.ceil(oldScan.protectedItems.length / PAGE_SIZE)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setProtectedPage((p) =>
                              Math.min(Math.ceil((oldScan.protectedItems?.length || 0) / PAGE_SIZE), p + 1)
                            )
                          }
                          disabled={protectedPage >= Math.ceil(oldScan.protectedItems.length / PAGE_SIZE)}
                          className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Fixed Footer */}
            <div className="flex items-center justify-end gap-2 p-4 px-5 border-t border-border/60 bg-muted/20 shrink-0">
              <button
                type="button"
                onClick={() => !deletingOld && setShowOldModal(false)}
                disabled={deletingOld}
                className="px-3.5 py-2 rounded-xl text-xs font-medium border border-border bg-background hover:bg-muted disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              {oldScan.count > 0 && (
                <button
                  type="button"
                  onClick={handleConfirmDeleteOldBinaries}
                  disabled={deletingOld}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-60 cursor-pointer"
                >
                  {deletingOld && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {deletingOld ? "Deleting..." : `Confirm Delete (${oldScan.count})`}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
