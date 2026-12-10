import { redirect } from "next/navigation";
import { requireApprovedUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { LinksTable, ShareLinkItem } from "@/components/dashboard/links-table";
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

const LINKS_PAGE_SIZE = 20;

async function fetchActiveShareLinks(userId: string): Promise<{
  links: ShareLinkItem[];
  totalCount: number;
  totalPages: number;
}> {
  const adminClient = createAdminClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  // Query user's share links (Page 1 only) with target file metadata and xurl mappings
  // Strictly enforce that the target file is ACTIVE and link is active
  const { data: rawLinks, count } = await adminClient
    .from("share_links")
    .select(
      `id, slug, max_downloads, download_count, is_single_use, is_active, expires_at, created_at, password_hash,
       files!inner(id, sanitized_name, byte_size, mime_type, user_id, status, expires_at),
       xurl_mappings(xurl_short_url, status)`,
      { count: "exact" }
    )
    .eq("files.user_id", userId)
    .eq("files.status", "ACTIVE")
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order("created_at", { ascending: false })
    .range(0, LINKS_PAGE_SIZE - 1);

  const allRows = (rawLinks as unknown as RawShareLinkRow[] | null) || [];
  const staleLinkIds: string[] = [];

  const activeRows = allRows.filter((l) => {
    const file = Array.isArray(l.files) ? l.files[0] : l.files;
    if (!file || file.status !== "ACTIVE") {
      staleLinkIds.push(l.id);
      return false;
    }

    // Target file expired
    if (file.expires_at && new Date(file.expires_at).getTime() <= now) {
      staleLinkIds.push(l.id);
      return false;
    }

    // Share link expired
    if (l.expires_at && new Date(l.expires_at).getTime() <= now) {
      staleLinkIds.push(l.id);
      return false;
    }

    // Single-use or max downloads exhausted
    if (l.max_downloads !== null && l.download_count >= l.max_downloads) {
      staleLinkIds.push(l.id);
      return false;
    }

    return true;
  });

  // Proactively deactivate any stale or expired links discovered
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
  const statsMap = await getBatchFileStats(adminClient, fileIds);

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
  const totalPages = Math.max(1, Math.ceil(totalCount / LINKS_PAGE_SIZE));

  return {
    links: formattedLinks,
    totalCount,
    totalPages,
  };
}

export default async function LinksPage() {
  let user;
  try {
    const auth = await requireApprovedUser();
    user = auth.user;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "UNAUTHENTICATED") {
      redirect("/login?next=/links");
    }
    redirect("/access-gate");
  }

  const { links: formattedLinks, totalCount, totalPages } = await fetchActiveShareLinks(user.id);

  return (
    <div className="space-y-3 sm:space-y-6 max-w-6xl w-full mx-auto">
      <div>
        <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-foreground">
          Active Share Links
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
          View, copy, or delete links you&apos;ve created to share your files.
        </p>
      </div>

      <LinksTable
        initialLinks={formattedLinks}
        initialTotalCount={totalCount}
        initialTotalPages={totalPages}
      />
    </div>
  );
}
