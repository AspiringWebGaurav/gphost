import { NextRequest, NextResponse } from "next/server";
import { requireApprovedUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { getBatchFileStats } from "@/lib/telemetry/stats";

export const dynamic = "force-dynamic";

interface RawShareLinkRow {
  id: string;
  slug: string;
  max_downloads: number | null;
  download_count: number;
  is_single_use: boolean;
  is_active: boolean;
  expires_at: string | null;
  created_at: string;
  password_hash?: string | null;
  files:
    | {
        id: string;
        sanitized_name: string;
        byte_size: number;
        mime_type?: string;
        user_id: string;
        status: string;
        expires_at: string | null;
      }
    | {
        id: string;
        sanitized_name: string;
        byte_size: number;
        mime_type?: string;
        user_id: string;
        status: string;
        expires_at: string | null;
      }[];
  xurl_mappings?:
    | { xurl_short_url: string; status: string }
    | { xurl_short_url: string; status: string }[];
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireApprovedUser();
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10) || 20));
    const searchQuery = searchParams.get("q")?.trim() || "";
    const refreshParam = searchParams.get("refresh");
    const bypassCache = refreshParam === "1" || refreshParam === "true";

    const adminClient = createAdminClient();
    const nowIso = new Date().toISOString();
    const now = Date.now();

    let matchingFileIds: string[] = [];
    if (searchQuery) {
      const { data: matchedFiles } = await adminClient
        .from("files")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "ACTIVE")
        .ilike("sanitized_name", `%${searchQuery}%`)
        .limit(200);
      matchingFileIds = (matchedFiles || []).map((f) => f.id);
    }

    let query = adminClient
      .from("share_links")
      .select(
        `id, slug, max_downloads, download_count, is_single_use, is_active, expires_at, created_at, password_hash,
         files!inner(id, sanitized_name, byte_size, mime_type, user_id, status, expires_at),
         xurl_mappings(xurl_short_url, status)`,
        { count: "exact" }
      )
      .eq("files.user_id", user.id)
      .eq("files.status", "ACTIVE")
      .eq("is_active", true)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`);

    if (searchQuery) {
      const safeQ = searchQuery.replace(/[,()]/g, "");
      if (matchingFileIds.length > 0) {
        query = query.or(`slug.ilike.%${safeQ}%,file_id.in.(${matchingFileIds.join(",")})`);
      } else {
        query = query.ilike("slug", `%${searchQuery}%`);
      }
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data: rawLinks, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("[Links API] Query error:", error);
      return NextResponse.json({ success: false, error: "DATABASE_ERROR" }, { status: 500 });
    }

    const allRows = (rawLinks as unknown as RawShareLinkRow[] | null) || [];
    const staleLinkIds: string[] = [];

    const activeRows = allRows.filter((l) => {
      const file = Array.isArray(l.files) ? l.files[0] : l.files;
      if (!file || file.status !== "ACTIVE") {
        staleLinkIds.push(l.id);
        return false;
      }
      if (file.expires_at && new Date(file.expires_at).getTime() <= now) {
        staleLinkIds.push(l.id);
        return false;
      }
      if (l.expires_at && new Date(l.expires_at).getTime() <= now) {
        staleLinkIds.push(l.id);
        return false;
      }
      if (l.max_downloads !== null && l.download_count >= l.max_downloads) {
        staleLinkIds.push(l.id);
        return false;
      }
      return true;
    });

    if (staleLinkIds.length > 0) {
      adminClient
        .from("share_links")
        .update({ is_active: false })
        .in("id", staleLinkIds)
        .then(() => {});
    }

    const fileIds = activeRows
      .map((l: RawShareLinkRow) => {
        const file = Array.isArray(l.files) ? l.files[0] : l.files;
        return file?.id || "";
      })
      .filter(Boolean);
    const statsMap = await getBatchFileStats(adminClient, fileIds, bypassCache);

    const formattedLinks = activeRows.map((l: RawShareLinkRow) => {
      const file = Array.isArray(l.files) ? l.files[0] : l.files;
      const xurl = Array.isArray(l.xurl_mappings) ? l.xurl_mappings[0] : l.xurl_mappings;
      const isHtml =
        file?.mime_type === "text/html" ||
        file?.sanitized_name?.toLowerCase().endsWith(".html") ||
        file?.sanitized_name?.toLowerCase().endsWith(".htm");
      const fileStats = file?.id ? statsMap.get(file.id) : undefined;

      return {
        id: l.id,
        slug: l.slug,
        file_id: file?.id,
        file_name: file?.sanitized_name || "Unknown",
        byte_size: file?.byte_size || 0,
        mime_type: file?.mime_type,
        is_site: Boolean(isHtml),
        download_count: Math.max(Number(l.download_count) || 0, fileStats?.downloads || 0),
        view_count: fileStats?.views || 0,
        max_downloads: l.max_downloads,
        is_single_use: l.is_single_use,
        is_password_protected: Boolean(l.password_hash),
        is_active: l.is_active,
        expires_at: l.expires_at,
        created_at: l.created_at,
        xurl_short_url: xurl?.status === "active" ? xurl.xurl_short_url : null,
        xurl_status: xurl?.status || null,
      };
    });

    const totalCount = count || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return NextResponse.json(
      {
        success: true,
        links: formattedLinks,
        page,
        pageSize,
        totalCount,
        totalPages,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=10, stale-while-revalidate=30",
        },
      }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal Server Error";
    if (msg === "UNAUTHENTICATED") {
      return NextResponse.json({ success: false, error: "UNAUTHENTICATED" }, { status: 401 });
    }
    if (msg.includes("FORBIDDEN") || msg === "NOT_APPROVED") {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }
    console.error("[Links API] Error:", msg);
    return NextResponse.json({ success: false, error: "INTERNAL_SERVER_ERROR" }, { status: 500 });
  }
}
