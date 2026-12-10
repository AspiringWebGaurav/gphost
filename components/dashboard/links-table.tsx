"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Link as LinkIcon,
  Copy,
  Check,
  Globe,
  Lock,
  Flame,
  Trash2,
  ExternalLink,
  Download,
  Eye,
  Activity,
  RotateCw,
  AlertTriangle,
  FileText,
  Image as ImageIcon,
  Film,
  Archive,
  Music,
  Code2,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { ConfirmationModal } from "@/components/ui/confirmation-modal";
import { ExpiryStatusBadge } from "@/components/ui/expiry-status-badge";
import { FileAnalyticsModal } from "@/components/dashboard/file-analytics-modal";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { QrCodeModal } from "@/components/ui/qr-code-modal";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { storageEvents } from "@/lib/storage/events";
import { authFetch } from "@/lib/auth/client-fetch";

export interface ShareLinkItem {
  id: string;
  slug: string;
  file_id?: string;
  file_name: string;
  byte_size: number;
  mime_type?: string;
  is_site?: boolean;
  download_count: number;
  view_count?: number;
  max_downloads: number | null;
  is_single_use: boolean;
  is_password_protected: boolean;
  is_active: boolean;
  expires_at: string | null;
  created_at: string;
  xurl_short_url?: string | null;
  xurl_status?: string | null;
}

function getFileIcon(filename: string, mimeType?: string) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  if (mimeType?.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"].includes(ext)) {
    return <ImageIcon className="w-4 h-4 text-sky-500 shrink-0" />;
  }
  if (mimeType?.startsWith("video/") || ["mp4", "webm", "mov", "avi", "mkv"].includes(ext)) {
    return <Film className="w-4 h-4 text-purple-500 shrink-0" />;
  }
  if (mimeType?.startsWith("audio/") || ["mp3", "wav", "ogg", "flac", "m4a"].includes(ext)) {
    return <Music className="w-4 h-4 text-emerald-500 shrink-0" />;
  }
  if (mimeType?.includes("zip") || ["zip", "tar", "gz", "7z", "rar", "bz2"].includes(ext)) {
    return <Archive className="w-4 h-4 text-amber-500 shrink-0" />;
  }
  if (mimeType === "text/html" || ["html", "htm"].includes(ext)) {
    return <Globe className="w-4 h-4 text-emerald-500 shrink-0" />;
  }
  if (["js", "ts", "json", "py", "sh", "css", "tsx", "jsx", "md"].includes(ext)) {
    return <Code2 className="w-4 h-4 text-blue-500 shrink-0" />;
  }
  return <FileText className="w-4 h-4 text-muted-foreground shrink-0" />;
}

interface LinksTableProps {
  initialLinks: ShareLinkItem[];
  initialTotalCount?: number;
  initialTotalPages?: number;
}

const LINKS_PAGE_SIZE = 20;
const LINKS_CACHE_TTL_MS = 45_000;

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

export function LinksTable({
  initialLinks,
  initialTotalCount,
  initialTotalPages,
}: LinksTableProps) {
  const resolvedInitialTotal = initialTotalCount ?? initialLinks.length;
  const resolvedInitialPages =
    initialTotalPages ?? Math.max(1, Math.ceil(resolvedInitialTotal / LINKS_PAGE_SIZE));

  const [links, setLinks] = useState<ShareLinkItem[]>(initialLinks);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(resolvedInitialTotal);
  const [totalPages, setTotalPages] = useState(resolvedInitialPages);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [fetchError, setFetchError] = useState<string | null>(null);

  const pageCacheRef = useRef<
    Map<
      string,
      {
        links: ShareLinkItem[];
        totalCount: number;
        totalPages: number;
        fetchedAt: number;
      }
    >
  >(new Map());
  const abortRef = useRef<AbortController | null>(null);

  // Keep links synchronized when Server Component re-renders (e.g. router.refresh())
  useEffect(() => {
    setLinks(initialLinks);
    setTotalCount(resolvedInitialTotal);
    setTotalPages(resolvedInitialPages);
    setPage(1);
    pageCacheRef.current.set("|1", {
      links: initialLinks,
      totalCount: resolvedInitialTotal,
      totalPages: resolvedInitialPages,
      fetchedAt: Date.now(),
    });
  }, [initialLinks, resolvedInitialTotal, resolvedInitialPages]);

  const fetchLinksPage = useCallback(
    async (nextPage: number, nextQuery: string, force = false) => {
      const trimmedQuery = nextQuery.trim();
      const cacheKey = `${trimmedQuery}|${nextPage}`;
      if (!force) {
        const cached = pageCacheRef.current.get(cacheKey);
        if (cached && Date.now() - cached.fetchedAt < LINKS_CACHE_TTL_MS) {
          setLinks(cached.links);
          setTotalCount(cached.totalCount);
          setTotalPages(cached.totalPages);
          setPage(nextPage);
          setFetchError(null);
          return;
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setFetchError(null);

      try {
        const params = new URLSearchParams({
          page: nextPage.toString(),
          pageSize: LINKS_PAGE_SIZE.toString(),
        });
        if (trimmedQuery) {
          params.set("q", trimmedQuery);
        }
        if (force) {
          params.set("refresh", "1");
        }

        const res = await authFetch(`/api/links?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to load share links");
        }

        const nextLinks: ShareLinkItem[] = Array.isArray(data.links) ? data.links : [];
        const nextTotalCount = Number(data.totalCount ?? nextLinks.length);
        const nextTotalPages = Math.max(1, Number(data.totalPages ?? 1));

        pageCacheRef.current.set(cacheKey, {
          links: nextLinks,
          totalCount: nextTotalCount,
          totalPages: nextTotalPages,
          fetchedAt: Date.now(),
        });

        setLinks(nextLinks);
        setTotalCount(nextTotalCount);
        setTotalPages(nextTotalPages);
        setPage(Number(data.page ?? nextPage));
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") {
          return;
        }
        console.error("Failed to fetch links:", err);
        setFetchError(err instanceof Error ? err.message : "Failed to load share links");
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    []
  );

  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void fetchLinksPage(1, searchTerm);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm, fetchLinksPage]);

  const handlePageChange = (nextPage: number) => {
    if (nextPage >= 1 && nextPage <= totalPages && !loading) {
      void fetchLinksPage(nextPage, searchTerm);
    }
  };
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [linkToDelete, setLinkToDelete] = useState<ShareLinkItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [analyticsFile, setAnalyticsFile] = useState<{ id: string; filename: string } | null>(null);
  const [retryingSlug, setRetryingSlug] = useState<string | null>(null);
  const [xurlActionError, setXurlActionError] = useState<{ [slug: string]: string }>({});
  const [activeQrModal, setActiveQrModal] = useState<{
    url: string;
    title: string;
    subtitle?: string;
    filename?: string;
  } | null>(null);

  const [mounted, setMounted] = useState(false);
  // Real-time live countdown ticker (ticks every second after mount)
  const [currentTime, setCurrentTime] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
    setCurrentTime(Date.now());
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const copyToClipboard = (text: string, slug: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const handleGenerateXurl = async (slug: string) => {
    setRetryingSlug(slug);
    setXurlActionError((prev) => ({ ...prev, [slug]: "" }));
    try {
      const res = await authFetch(`/api/share/${slug}/xurl`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.shortUrl) {
        pageCacheRef.current.clear();
        setLinks((prev) =>
          prev.map((l) =>
            l.slug === slug
              ? { ...l, xurl_short_url: data.shortUrl, xurl_status: "active" }
              : l
          )
        );
      } else {
        setXurlActionError((prev) => ({
          ...prev,
          [slug]: data.error || "Failed to generate XURL shortlink",
        }));
      }
    } catch (err: unknown) {
      setXurlActionError((prev) => ({
        ...prev,
        [slug]: err instanceof Error ? err.message : "Network error",
      }));
    } finally {
      setRetryingSlug(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!linkToDelete) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      // Nuclear permanent deletion of link via DELETE endpoint (preserves target file)
      const res = await authFetch(`/api/share/${linkToDelete.slug}`, {
        method: "DELETE",
      });

      if (res.ok) {
        pageCacheRef.current.clear();
        const remainingOnPage = links.filter((l) => l.id !== linkToDelete.id);
        setLinks(remainingOnPage);
        setTotalCount((c) => Math.max(0, c - 1));
        storageEvents.emit("share:lifecycle", {
          action: "deleted",
          oldShareLink: linkToDelete as unknown as Record<string, unknown>,
        });
        setLinkToDelete(null);
        if (remainingOnPage.length === 0 && page > 1) {
          void fetchLinksPage(page - 1, searchTerm, true);
        } else {
          void fetchLinksPage(page, searchTerm, true);
        }
      } else {
        const data = await res.json().catch(() => ({}));
        setDeleteError(data.error || "Failed to delete share link");
      }
    } catch (err) {
      console.error("Failed to delete share link:", err);
      setDeleteError("Network error deleting share link");
    } finally {
      setIsDeleting(false);
    }
  };

  const defaultPublicOrigin = (
    (process.env.NEXT_PUBLIC_APP_URL && process.env.NEXT_PUBLIC_APP_URL.startsWith("https://")
      ? process.env.NEXT_PUBLIC_APP_URL
      : null) ||
    "https://gphost.eu.cc"
  ).replace(/\/+$/, "");

  // Safe origin resolution: matches on SSR and client hydration to prevent hydration mismatch.
  // After mount, if user is browsing on HTTPS (e.g. custom domain), updates to current origin.
  const publicGphostOrigin =
    mounted && typeof window !== "undefined" && window.location.protocol === "https:"
      ? window.location.origin
      : defaultPublicOrigin;

  // Filter out expired or exhausted links dynamically
  const visibleLinks = links.filter((link) => {
    if (currentTime && link.expires_at && new Date(link.expires_at).getTime() <= currentTime) {
      return false;
    }
    if (link.max_downloads !== null && link.download_count >= link.max_downloads) {
      return false;
    }
    return true;
  });

  if (visibleLinks.length === 0 && !searchTerm.trim() && page === 1 && !loading) {
    return (
      <div className="p-10 text-center rounded-2xl border border-border bg-card shadow-2xs text-muted-foreground">
        <LinkIcon className="w-10 h-10 mx-auto mb-2 opacity-40 text-blue-500" />
        <p className="text-base sm:text-lg font-bold text-foreground">No active share links</p>
        <p className="text-sm text-muted-foreground mt-0.5">Create a share link from your files to share them with others.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Search Bar & Manual On-Demand Refresh */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-2.5 flex-1 min-w-0 px-3.5 py-2.5 bg-card border border-border rounded-xl focus-within:ring-2 focus-within:ring-blue-500/30 transition">
          <Search className="w-4 h-4 text-muted-foreground shrink-0 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search active share links by filename or slug..."
            className="flex-1 min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
              title="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => void fetchLinksPage(page, searchTerm, true)}
          disabled={loading}
          title="Refresh link stats on demand"
          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-xs font-medium text-foreground transition cursor-pointer shrink-0 disabled:opacity-50"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-blue-500" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {fetchError && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-2xs overflow-hidden">
        {visibleLinks.length === 0 ? (
          <div className="p-10 text-center text-muted-foreground">
            <LinkIcon className="w-8 h-8 mx-auto mb-2 opacity-40 text-blue-500" />
            <p className="text-sm font-semibold text-foreground">
              {loading ? "Loading share links..." : "No matching share links found"}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {searchTerm.trim()
                ? "Try a different filename or slug."
                : "No active links on this page."}
            </p>
          </div>
        ) : (
        <div className="divide-y divide-border">
        {visibleLinks.map((link) => {
          const gphostPublicUrl = `${publicGphostOrigin}/f/${link.slug}`;
          const gphostOpenUrl = `/f/${link.slug}`;

          const isSite = Boolean(link.is_site);
          const directStreamPath = isSite ? `/site/${link.slug}` : `/raw/${link.slug}`;
          const directStreamPublicUrl = `${publicGphostOrigin}${directStreamPath}`;
          const directStreamOpenUrl = directStreamPath;

          const formattedXurl = link.xurl_short_url
            ? link.xurl_short_url.startsWith("http://") || link.xurl_short_url.startsWith("https://")
              ? link.xurl_short_url
              : `https://${link.xurl_short_url}`
            : null;

          return (
            <div
              key={link.id}
              className="p-4 sm:p-5 flex flex-col gap-3.5 hover:bg-muted/15 transition-colors"
            >
              {/* Header: File identity + Metadata + Actions */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/50">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0 border border-border/60">
                    {getFileIcon(link.file_name, link.mime_type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3
                        className="font-bold text-foreground text-sm sm:text-base truncate max-w-xs sm:max-w-md"
                        title={link.file_name}
                      >
                        {link.file_name}
                      </h3>
                      <span className="text-xs font-mono text-muted-foreground shrink-0">
                        ({formatBytes(link.byte_size)})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 text-[11px] font-medium shrink-0"
                        title="Total views (preview & direct stream)"
                      >
                        <Eye className="w-3 h-3 text-blue-500 shrink-0" />
                        <span>
                          <strong>{link.view_count ?? 0}</strong>{" "}
                          {(link.view_count ?? 0) === 1 ? "view" : "views"}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20 text-[11px] font-medium shrink-0">
                        <Download className="w-3 h-3 text-purple-500 shrink-0" />
                        <span>
                          <strong>{link.download_count}</strong>{" "}
                          {link.download_count === 1 ? "download" : "downloads"}
                          {link.max_downloads ? ` / ${link.max_downloads} max` : ""}
                        </span>
                      </span>

                      {link.is_single_use && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 shrink-0">
                          <Flame className="w-3 h-3 shrink-0" />
                          <span>Single-Use</span>
                        </span>
                      )}

                      {link.is_password_protected && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Protected</span>
                        </span>
                      )}

                      <ExpiryStatusBadge expiresAt={link.expires_at} size="xs" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  <button
                    onClick={() =>
                      setActiveQrModal({
                        url: gphostPublicUrl,
                        title: link.file_name,
                        subtitle: "Public Share Page",
                        filename: link.file_name,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30 text-xs font-medium transition cursor-pointer"
                    title="View & Download QR Code"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">QR Code</span>
                  </button>

                  {link.file_id && (
                    <button
                      onClick={() => setAnalyticsFile({ id: link.file_id!, filename: link.file_name })}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30 text-xs font-medium transition cursor-pointer"
                      title="View File Analytics & Downloads"
                      data-testid={`link-analytics-btn-${link.slug}`}
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Analytics</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setDeleteError(null);
                      setLinkToDelete(link);
                    }}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                    title="Delete link"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 3 Active Link Channels with Role Badges & Explanations */}
              <div className="space-y-2">
                {/* 1. Default Public Landing Page */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-xl bg-muted/20 border border-border/80 hover:border-blue-500/30 transition shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/25 tracking-wider uppercase">
                      Default
                    </span>
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground truncate">
                        Public Share Page
                      </span>
                      <InfoTooltip
                        title="Default Public Link"
                        content="The standard public landing page for recipients with live preview, expiry timer, password check, and download slot claim."
                        variant="info"
                        iconClassName="w-3 h-3 text-muted-foreground/60"
                      />
                    </div>
                    <span className="hidden lg:inline font-mono text-[11px] text-muted-foreground truncate max-w-sm">
                      {gphostPublicUrl}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <a
                      href={gphostOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition shadow-2xs cursor-pointer"
                      title={`Open ${gphostPublicUrl} in new tab`}
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      onClick={() => copyToClipboard(gphostPublicUrl, `default-${link.slug}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                      title="Copy default share URL"
                    >
                      {copiedSlug === `default-${link.slug}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-muted-foreground" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() =>
                        setActiveQrModal({
                          url: gphostPublicUrl,
                          title: link.file_name,
                          subtitle: "Public Share Page",
                          filename: link.file_name,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                      title="View & Download QR Code for Public Share Page"
                    >
                      <QrCode className="w-3 h-3 text-blue-500" />
                      <span>QR</span>
                    </button>
                  </div>
                </div>

                {/* 2. Direct CDN / Embed Stream */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-xl bg-muted/20 border border-border/80 hover:border-purple-500/30 transition shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/25 tracking-wider uppercase">
                      {isSite ? "Live Site" : "Direct / Embed"}
                    </span>
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {isSite ? "Hosted Webpage" : "Direct CDN Stream"}
                      </span>
                      <InfoTooltip
                        title={isSite ? "Live Hosted Website" : "Direct CDN / Raw Embed"}
                        content={
                          isSite
                            ? "Live sandboxed HTML page stream hosted under /site/[slug]."
                            : "Raw edge stream URL directly from Cloudflare R2 CDN. Use for <img>, <video>, audio, iframes, markdown embeds, or direct download scripts."
                        }
                        variant="purple"
                        iconClassName="w-3 h-3 text-muted-foreground/60"
                      />
                    </div>
                    <span className="hidden lg:inline font-mono text-[11px] text-muted-foreground truncate max-w-sm">
                      {directStreamPublicUrl}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <a
                      href={directStreamOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition shadow-2xs cursor-pointer"
                      title={isSite ? "Open live hosted site" : "Open raw CDN stream in new tab"}
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      onClick={() => copyToClipboard(directStreamPublicUrl, `raw-${link.slug}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                      title={isSite ? "Copy live site URL" : "Copy direct stream URL"}
                    >
                      {copiedSlug === `raw-${link.slug}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-muted-foreground" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() =>
                        setActiveQrModal({
                          url: directStreamPublicUrl,
                          title: link.file_name,
                          subtitle: isSite ? "Hosted Webpage" : "Direct CDN Stream",
                          filename: `${link.file_name}-direct`,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                      title="View & Download QR Code for Direct Stream"
                    >
                      <QrCode className="w-3 h-3 text-purple-500" />
                      <span>QR</span>
                    </button>
                  </div>
                </div>

                {/* 3. XURL Shortlink (Dynamic) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-xl bg-muted/20 border border-border/80 hover:border-emerald-500/30 transition shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 tracking-wider uppercase">
                      XURL Shortlink
                    </span>
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {formattedXurl ? "Short Vanity URL" : "Dynamic Shortlink"}
                      </span>
                      <InfoTooltip
                        title="XURL Shortlink"
                        content="Compact shortened vanity alias for social sharing, chat apps (WhatsApp, Telegram), and SMS. Redirects automatically to the public download portal."
                        variant="emerald"
                        iconClassName="w-3 h-3 text-muted-foreground/60"
                      />
                    </div>
                    {formattedXurl ? (
                      <span className="hidden lg:inline font-mono text-[11px] text-emerald-600 dark:text-emerald-400 truncate max-w-sm">
                        {formattedXurl}
                      </span>
                    ) : (
                      <span className="hidden sm:inline text-[11px] text-muted-foreground truncate">
                        Click generate to create a dynamic short URL
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    {formattedXurl ? (
                      <>
                        <a
                          href={formattedXurl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition shadow-2xs cursor-pointer"
                          title={`Open shortlink: ${formattedXurl}`}
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          onClick={() => copyToClipboard(formattedXurl, `xurl-${link.slug}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                          title="Copy XURL shortlink"
                        >
                          {copiedSlug === `xurl-${link.slug}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          onClick={() =>
                            setActiveQrModal({
                              url: formattedXurl,
                              title: link.file_name,
                              subtitle: "XURL Shortlink",
                              filename: `${link.file_name}-xurl`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground text-xs font-medium transition cursor-pointer"
                          title="View & Download QR Code for XURL Shortlink"
                        >
                          <QrCode className="w-3.5 h-3.5 text-emerald-500" />
                          <span>QR</span>
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => handleGenerateXurl(link.slug)}
                        disabled={retryingSlug === link.slug}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition cursor-pointer disabled:opacity-50"
                        title="Generate dynamic XURL shortlink now"
                      >
                        {retryingSlug === link.slug ? (
                          <RotateCw className="w-3 h-3 animate-spin" />
                        ) : (
                          <Globe className="w-3 h-3" />
                        )}
                        <span>+ Generate XURL</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* XURL Action Error if any */}
                {(!link.xurl_short_url && link.xurl_status === "failed") || xurlActionError[link.slug] ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-amber-600 dark:text-amber-400 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="text-[11px]">
                      {xurlActionError[link.slug] || "XURL shortlink creation failed"}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleGenerateXurl(link.slug)}
                      disabled={retryingSlug === link.slug}
                      className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {retryingSlug === link.slug && <RotateCw className="w-3 h-3 animate-spin" />}
                      <span>Retry XURL</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
        </div>
        )}
        <PaginationControls
          page={page}
          totalPages={totalPages}
          totalCount={totalCount}
          itemLabel="links"
          loading={loading}
          onPageChange={handlePageChange}
        />
      </div>

      {/* Confirmation Modal for Nuclear Share Link Deletion */}
      <ConfirmationModal
        isOpen={Boolean(linkToDelete)}
        onClose={() => !isDeleting && setLinkToDelete(null)}
        onConfirm={handleDeleteConfirm}
        isLoading={isDeleting}
        title="Delete Share Link?"
        description={
          <div className="space-y-2">
            <p>
              Are you sure you want to delete the share link for{" "}
              <strong className="text-foreground">{linkToDelete?.file_name}</strong>?
            </p>
            <p className="font-mono text-[11px] bg-muted/60 p-1.5 rounded border border-border text-foreground truncate">
              {publicGphostOrigin}/f/{linkToDelete?.slug}
            </p>
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              This will permanently revoke access. Anyone with this link will immediately be unable to download the file.
            </p>
            {deleteError && (
              <p className="text-xs text-red-500 font-medium bg-red-500/10 p-2 rounded border border-red-500/20">
                {deleteError}
              </p>
            )}
          </div>
        }
        confirmText="Yes, Delete Link"
        cancelText="Cancel"
        variant="danger"
      />

      {/* Analytics Modal */}
      {analyticsFile && (
        <FileAnalyticsModal
          fileId={analyticsFile.id}
          filename={analyticsFile.filename}
          onClose={() => setAnalyticsFile(null)}
        />
      )}

      {/* QR Code Viewer & Download Modal */}
      {activeQrModal && (
        <QrCodeModal
          isOpen={Boolean(activeQrModal)}
          onClose={() => setActiveQrModal(null)}
          url={activeQrModal.url}
          title={activeQrModal.title}
          subtitle={activeQrModal.subtitle}
          filename={activeQrModal.filename}
        />
      )}
    </div>
  );
}
