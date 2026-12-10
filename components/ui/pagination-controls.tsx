"use client";

import React from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

interface PaginationControlsProps {
  page: number;
  totalPages: number;
  totalCount: number;
  itemLabel?: string;
  loading?: boolean;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

export function PaginationControls({
  page,
  totalPages,
  totalCount,
  itemLabel = "items",
  loading = false,
  onPageChange,
  className = "",
}: PaginationControlsProps) {
  const safeTotalPages = Math.max(1, totalPages);

  return (
    <div
      className={`border-t border-border px-4 py-3 flex items-center justify-between text-xs bg-muted/20 text-muted-foreground ${className}`}
    >
      <div className="flex items-center gap-2">
        <span>
          Page <span className="font-semibold text-foreground">{page}</span> of{" "}
          <span className="font-semibold text-foreground">{safeTotalPages}</span> ({totalCount}{" "}
          {itemLabel})
        </span>
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-500" />}
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>
        <button
          type="button"
          disabled={page >= safeTotalPages || loading}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground hover:bg-muted disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
