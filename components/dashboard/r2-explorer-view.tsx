"use client";

import Link from "next/link";
import { useState, useMemo, useCallback } from "react";
import {
  ArrowLeft,
  Trash2,
  RefreshCw,
  LayoutGrid,
  List,
  Search,
  AlertTriangle,
  HardDrive,
  FileArchive,
  File as FileIcon,
  CheckSquare,
  Square,
  X,
  Loader2,
  FolderOpen,
} from "lucide-react";

type Category = "old_binary" | "protected" | "hosted";
type FilterTab = "all" | "old_binary" | "orphan" | "protected";
type ViewMode = "grid" | "list";

interface R2Item {
  key: string;
  filename: string;
  folder: string;
  size: number;
  lastModified: string | null;
  category: Category;
  isProtected: boolean;
  isOldBinary: boolean;
  isOrphan: boolean;
  fileId: string | null;
  appName: string | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

interface R2ExplorerViewProps {
  initialObjects: R2Item[];
  initialTotalBytes: number;
}

export function R2ExplorerView({ initialObjects, initialTotalBytes }: R2ExplorerViewProps) {
  const [loading, setLoading] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [r2Objects, setR2Objects] = useState<R2Item[]>(initialObjects);
  const [r2TotalBytes, setR2TotalBytes] = useState(initialTotalBytes);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadR2Bucket = useCallback(async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/admin/maintenance/r2-explorer", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || "Failed to load R2 bucket");
      }
      setR2Objects(data.objects || []);
      setR2TotalBytes(data.totalBytes || 0);
      setSelectedKeys(new Set());
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load R2 bucket",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const filteredObjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return r2Objects.filter((obj) => {
      if (filterTab === "old_binary" && !obj.isOldBinary) return false;
      if (filterTab === "orphan" && !obj.isOrphan) return false;
      if (filterTab === "protected" && !obj.isProtected) return false;
      if (q) {
        return (
          obj.key.toLowerCase().includes(q) ||
          obj.filename.toLowerCase().includes(q) ||
          obj.folder.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [r2Objects, filterTab, searchQuery]);

  const selectedItems = useMemo(
    () => r2Objects.filter((obj) => selectedKeys.has(obj.key)),
    [r2Objects, selectedKeys]
  );

  const selectedBytes = useMemo(
    () => selectedItems.reduce((sum, obj) => sum + obj.size, 0),
    [selectedItems]
  );

  const selectedProtectedCount = useMemo(
    () => selectedItems.filter((obj) => obj.isProtected).length,
    [selectedItems]
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllVisible = () => {
    const allVisibleSelected =
      filteredObjects.length > 0 && filteredObjects.every((o) => selectedKeys.has(o.key));
    if (allVisibleSelected) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        filteredObjects.forEach((o) => next.delete(o.key));
        return next;
      });
    } else {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        filteredObjects.forEach((o) => next.add(o.key));
        return next;
      });
    }
  };

  const selectAllNonProtected = () => {
    const nonProtected = filteredObjects.filter((o) => !o.isProtected);
    setSelectedKeys(new Set(nonProtected.map((o) => o.key)));
  };

  const handleConfirmBatchDelete = async () => {
    const keysToDelete = Array.from(selectedKeys);
    if (keysToDelete.length === 0) return;

    setDeletingBatch(true);
    try {
      const res = await fetch("/api/admin/maintenance/r2-explorer", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: keysToDelete }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Batch delete failed");
      }
      setShowBatchModal(false);
      setStatusMessage({
        type: "success",
        text: `Deleted ${data.deletedCount} R2 ${data.deletedCount === 1 ? "object" : "objects"} (${formatBytes(data.freedBytes)} freed).`,
      });
      await loadR2Bucket();
    } catch (err) {
      setStatusMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Batch delete failed",
      });
    } finally {
      setDeletingBatch(false);
    }
  };

  const allVisibleSelected =
    filteredObjects.length > 0 && filteredObjects.every((o) => selectedKeys.has(o.key));

  return (
    <div className="space-y-4 sm:space-y-5 max-w-6xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/60">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/settings?tab=owner"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-border bg-background hover:bg-muted transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Settings
          </Link>
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0 border border-blue-500/20">
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground truncate">
                Cloudflare R2 Bucket Explorer
              </h1>
              {!loading && (
                <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-mono text-[11px] shrink-0">
                  {r2Objects.length} objects • {formatBytes(r2TotalBytes)}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate">
              Destructive storage management — select and batch-delete objects directly from R2 and Supabase.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadR2Bucket}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-border bg-background hover:bg-muted transition-colors disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Bucket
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

      {/* Windows-style Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 rounded-2xl bg-card border border-border/70">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search R2 keys, files, folders..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-background border border-border focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div className="flex items-center gap-1 bg-background border border-border rounded-lg p-0.5">
            {(
              [
                ["all", "All"],
                ["old_binary", "Old Binaries"],
                ["orphan", "Orphans"],
                ["protected", "Protected"],
              ] as [FilterTab, string][]
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterTab(tab)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  filterTab === tab
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectAllVisible}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
          >
            {allVisibleSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-blue-500" />
            ) : (
              <Square className="w-3.5 h-3.5 text-muted-foreground" />
            )}
            {allVisibleSelected ? "Unselect Visible" : "Select All"}
          </button>

          <button
            type="button"
            onClick={selectAllNonProtected}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-border bg-background hover:bg-muted transition-colors cursor-pointer"
          >
            Select Non-Protected
          </button>

          {selectedKeys.size > 0 && (
            <button
              type="button"
              onClick={() => setShowBatchModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected ({selectedKeys.size} • {formatBytes(selectedBytes)})
            </button>
          )}

          {/* Grid / List Toggle */}
          <div className="flex items-center gap-0.5 bg-background border border-border rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Grid view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === "grid"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="List view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === "list"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground border border-border/70 rounded-2xl bg-card/50">
          <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          <span>Loading Cloudflare R2 bucket objects...</span>
        </div>
      ) : filteredObjects.length === 0 ? (
        <div className="py-16 text-center text-xs text-muted-foreground border border-dashed border-border rounded-2xl">
          No R2 objects match the current filter.
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {filteredObjects.map((obj) => {
            const isSelected = selectedKeys.has(obj.key);
            return (
              <div
                key={obj.key}
                onClick={() => toggleKey(obj.key)}
                className={`group relative rounded-xl border p-3.5 transition-all cursor-pointer select-none ${
                  isSelected
                    ? "border-blue-500 bg-blue-500/5 ring-1 ring-blue-500/30"
                    : "border-border/70 bg-card/80 hover:border-border hover:bg-muted/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2.5">
                  <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    {obj.isOldBinary || obj.filename.endsWith(".bin") ? (
                      <FileArchive className="w-4 h-4 text-amber-500" />
                    ) : (
                      <FileIcon className="w-4 h-4 text-blue-500" />
                    )}
                  </div>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => {}}
                    className="mt-1 h-4 w-4 rounded border-border accent-blue-600 cursor-pointer"
                  />
                </div>

                <p className="text-xs font-medium text-foreground truncate" title={obj.filename}>
                  {obj.filename}
                </p>
                <p
                  className="text-[11px] text-muted-foreground truncate mt-0.5 flex items-center gap-1"
                  title={obj.key}
                >
                  <FolderOpen className="w-3 h-3 shrink-0" />
                  <span className="truncate">{obj.folder || "/"}</span>
                </p>

                <div className="flex items-center justify-between gap-1 mt-2.5 pt-2 border-t border-border/50">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {formatBytes(obj.size)}
                  </span>
                  <div className="flex items-center gap-1">
                    {obj.isProtected && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        Protected
                      </span>
                    )}
                    {obj.isOldBinary && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                        Old
                      </span>
                    )}
                    {obj.isOrphan && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                        Orphan
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border border-border/70 rounded-2xl overflow-hidden bg-card">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/60 text-muted-foreground border-b border-border">
              <tr>
                <th className="p-3 w-9">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={selectAllVisible}
                    className="h-4 w-4 rounded accent-blue-600 cursor-pointer"
                  />
                </th>
                <th className="p-3 font-medium">Name / R2 Key</th>
                <th className="p-3 font-medium hidden md:table-cell">Status</th>
                <th className="p-3 font-medium hidden sm:table-cell">Modified</th>
                <th className="p-3 font-medium text-right">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {filteredObjects.map((obj) => {
                const isSelected = selectedKeys.has(obj.key);
                return (
                  <tr
                    key={obj.key}
                    onClick={() => toggleKey(obj.key)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-blue-500/5" : "hover:bg-muted/40"
                    }`}
                  >
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="h-4 w-4 rounded accent-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="p-3 max-w-[340px]">
                      <div className="font-medium text-foreground truncate" title={obj.filename}>
                        {obj.filename}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono truncate" title={obj.key}>
                        {obj.key}
                      </div>
                    </td>
                    <td className="p-3 hidden md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {obj.isProtected && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            Protected
                          </span>
                        )}
                        {obj.isOldBinary && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                            Old Binary
                          </span>
                        )}
                        {obj.isOrphan && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                            Orphan
                          </span>
                        )}
                        {!obj.isProtected && !obj.isOldBinary && !obj.isOrphan && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground">
                            Hosted
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                      {formatDate(obj.lastModified)}
                    </td>
                    <td className="p-3 text-right font-mono text-muted-foreground whitespace-nowrap">
                      {formatBytes(obj.size)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Batch Delete Confirmation Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Confirm R2 Batch Delete
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Permanently removes selected objects from Cloudflare R2 and Supabase.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="p-1 rounded-lg hover:bg-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-muted/50 border border-border text-xs flex items-center justify-between">
              <span>
                Selected: <strong>{selectedKeys.size}</strong> {selectedKeys.size === 1 ? "object" : "objects"}
              </span>
              <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                {formatBytes(selectedBytes)}
              </span>
            </div>

            {selectedProtectedCount > 0 && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Warning: <strong>{selectedProtectedCount}</strong> selected{" "}
                  {selectedProtectedCount === 1 ? "item is" : "items are"} marked{" "}
                  <strong>Protected</strong> (<code className="font-mono">base/</code> or{" "}
                  <code className="font-mono">new/</code>).
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium border border-border hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchDelete}
                disabled={deletingBatch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-60 cursor-pointer"
              >
                {deletingBatch && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {deletingBatch ? "Deleting from R2..." : "Delete Permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
