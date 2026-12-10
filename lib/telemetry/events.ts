import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis/client";

const BINARY_DOWNLOAD_EXTENSIONS = [
  ".exe",
  ".msi",
  ".dmg",
  ".appimage",
  ".zip",
  ".tar.gz",
  ".tgz",
  ".iso",
  ".sig",
];

/**
 * Returns true for binary/archive installer filenames that are always downloaded
 * rather than streamed inline in a browser.
 */
export function isBinaryDownloadFilename(filename: string | null | undefined): boolean {
  const lower = (filename || "").toLowerCase();
  return BINARY_DOWNLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export interface HeaderReader {
  headers: {
    get(name: string): string | null;
  };
}

export interface LogEventParams {
  fileId: string;
  shareLinkId?: string | null;
  eventType: "download" | "preview" | "raw_view";
  req: HeaderReader;
}

/**
 * Asynchronously logs an edge telemetry event (country, city, referrer)
 * without blocking or slowing down the primary response pipeline.
 */
export async function logFileEvent({
  fileId,
  shareLinkId,
  eventType,
  req,
}: LogEventParams): Promise<void> {
  try {
    const country =
      req.headers.get("cf-ipcountry") ||
      req.headers.get("x-vercel-ip-country") ||
      null;
    const city =
      req.headers.get("cf-ipcity") ||
      req.headers.get("x-vercel-ip-city") ||
      null;
    const referrer = req.headers.get("referer") || null;
    const userAgent = req.headers.get("user-agent") || null;

    const adminClient = createAdminClient();
    await adminClient.from("file_events").insert({
      file_id: fileId,
      share_link_id: shareLinkId || null,
      event_type: eventType,
      country_code: country,
      city,
      referrer,
      user_agent: userAgent,
    });

    // Invalidate on-demand analytics and file stats caches so next manual view/refresh is immediate
    await Promise.allSettled([
      redis.del(`analytics:${fileId}`),
      redis.del(`file_stats:${fileId}`),
    ]);
  } catch (err) {
    // Non-blocking telemetry: never throw or break user downloads
    console.error("Telemetry event logging error:", err);
  }
}
