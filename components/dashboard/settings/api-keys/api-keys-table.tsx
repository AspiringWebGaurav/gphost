"use client";

import React from "react";
import {
  Key,
  Plus,
  Trash2,
  Copy,
  Check,
  Loader2,
  Search,
  X,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Clock,
} from "lucide-react";
import type { ApiKeyItem, ConfirmAction } from "./types";

interface ApiKeysTableProps {
  loading: boolean;
  searchKeyQuery: string;
  onSearchChange: (value: string) => void;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
  totalItems: number;
  totalPages: number;
  currentPage: number;
  onPageChange: (page: number) => void;
  startIndex: number;
  endIndex: number;
  paginatedKeys: ApiKeyItem[];
  copiedPrefixId: string | null;
  onCopyPrefix: (id: string, prefix: string) => void;
  onConfirmAction: (action: ConfirmAction) => void;
  onOpenCreateModal: () => void;
}

export function ApiKeysTable({
  loading,
  searchKeyQuery,
  onSearchChange,
  pageSize,
  onPageSizeChange,
  totalItems,
  totalPages,
  currentPage,
  onPageChange,
  startIndex,
  endIndex,
  paginatedKeys,
  copiedPrefixId,
  onCopyPrefix,
  onConfirmAction,
  onOpenCreateModal,
}: ApiKeysTableProps) {
  return (
    <div className="space-y-3">
      {/* Symmetrical Search & Controls Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            placeholder="Search API keys by name or prefix..."
            value={searchKeyQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 h-9 rounded-xl bg-background border border-border/80 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-blue-500 transition shadow-2xs"
          />
          {searchKeyQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center text-xs">
          <span className="text-muted-foreground text-[11px] font-medium">Show:</span>
          <div className="flex items-center border border-border/80 rounded-xl bg-muted/20 p-0.5">
            {[5, 10, 20].map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => onPageSizeChange(size)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  pageSize === size
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {size}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground font-mono pl-1">
            {totalItems} total
          </span>
        </div>
      </div>

      {/* Primary API Keys Table UI */}
      <div className="border border-border/80 rounded-xl overflow-hidden bg-background shadow-2xs">
        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center text-muted-foreground gap-2.5 text-xs font-medium">
            <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
            <span>Loading authorized API keys...</span>
          </div>
        ) : totalItems === 0 ? (
          <div className="py-10 px-4 flex flex-col items-center justify-center text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-muted/50 border border-border/80 flex items-center justify-center text-muted-foreground">
              <Key className="w-5 h-5 opacity-60" />
            </div>
            <div className="max-w-sm space-y-1">
              <h4 className="text-sm font-bold text-foreground">
                {searchKeyQuery ? "No matching API keys" : "No API keys generated yet"}
              </h4>
              <p className="text-xs text-muted-foreground">
                {searchKeyQuery
                  ? `No keys found matching "${searchKeyQuery}". Clear your search query to view all.`
                  : "Generate your first API key to enable fast file uploads from your terminal or CI/CD pipelines."}
              </p>
            </div>
            {!searchKeyQuery && (
              <button
                type="button"
                onClick={onOpenCreateModal}
                className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer shadow-xs active:scale-[0.98]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create First API Key</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-muted/30 text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  <th className="py-2.5 px-4">Key Name &amp; Target</th>
                  <th className="py-2.5 px-3">Secret Key Prefix</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3">Last Used</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {paginatedKeys.map((k) => (
                  <tr
                    key={k.id}
                    className="hover:bg-muted/30 transition-colors group"
                  >
                    <td className="py-2.5 px-4 min-w-[180px]">
                      <div className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        <span className="truncate">{k.name}</span>
                      </div>
                      <div className="text-[10.5px] text-muted-foreground mt-0.5 font-mono">
                        ID: {k.id.slice(0, 8)}...
                      </div>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-muted/50 border border-border/70 font-mono text-[11.5px] text-foreground">
                        <span>{k.key_prefix}••••••••</span>
                        <button
                          type="button"
                          onClick={() => onCopyPrefix(k.id, k.key_prefix)}
                          className="p-0.5 rounded hover:bg-background text-muted-foreground hover:text-foreground transition cursor-pointer"
                          title="Copy key prefix"
                        >
                          {copiedPrefixId === k.id ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Active
                      </span>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground text-[11.5px]">
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-muted-foreground opacity-70" />
                        <span>
                          {new Date(k.created_at).toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground text-[11.5px]">
                      <div className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-muted-foreground opacity-70" />
                        <span>
                          {k.last_used_at
                            ? new Date(k.last_used_at).toLocaleDateString(undefined, {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })
                            : "Never used"}
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onConfirmAction({ type: "rotate", keyId: k.id, keyName: k.name })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border/80 bg-background hover:bg-muted text-blue-600 dark:text-blue-400 text-xs font-semibold transition cursor-pointer shadow-2xs"
                          title="Rotate secret key (invalidates previous secret)"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span className="hidden sm:inline">Rotate</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onConfirmAction({ type: "revoke", keyId: k.id, keyName: k.name })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold transition cursor-pointer shadow-2xs"
                          title="Revoke this API key permanently"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span className="hidden sm:inline">Revoke</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Symmetrical Pagination Footer */}
        {totalItems > 0 && (
          <div className="p-2.5 sm:px-4 border-t border-border/80 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="text-muted-foreground text-[11.5px] font-medium">
              Showing <strong className="text-foreground">{startIndex + 1}</strong> to{" "}
              <strong className="text-foreground">{endIndex}</strong> of{" "}
              <strong className="text-foreground">{totalItems}</strong> {totalItems === 1 ? "key" : "keys"}
            </div>

            <div className="flex items-center gap-1.5 self-center sm:self-auto">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border/80 bg-background hover:bg-muted text-foreground disabled:opacity-40 disabled:pointer-events-none text-xs font-medium transition cursor-pointer shadow-2xs"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => {
                  if (
                    totalPages > 7 &&
                    num !== 1 &&
                    num !== totalPages &&
                    Math.abs(num - currentPage) > 1
                  ) {
                    if (num === 2 || num === totalPages - 1) {
                      return (
                        <span key={num} className="px-1 text-muted-foreground text-xs">
                          ...
                        </span>
                      );
                    }
                    return null;
                  }

                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => onPageChange(num)}
                      className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center transition cursor-pointer ${
                        currentPage === num
                          ? "bg-blue-600 text-white shadow-xs"
                          : "border border-border/80 bg-background hover:bg-muted text-foreground"
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border/80 bg-background hover:bg-muted text-foreground disabled:opacity-40 disabled:pointer-events-none text-xs font-medium transition cursor-pointer shadow-2xs"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
