import type { SupabaseClient } from "@supabase/supabase-js";
import { redis } from "@/lib/redis/client";

export interface FileStatsSummary {
  views: number;
  downloads: number;
}

const STATS_CACHE_TTL_SECONDS = 60;

/**
 * Fetches aggregated view and download counts for a batch of file IDs
 * in O(1) Redis + at most 2 batch Supabase queries (zero N+1 queries, zero polling).
 */
export async function getBatchFileStats(
  adminClient: SupabaseClient,
  fileIds: string[],
  bypassCache = false
): Promise<Map<string, FileStatsSummary>> {
  const result = new Map<string, FileStatsSummary>();
  const uniqueIds = Array.from(new Set(fileIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  let missingIds = uniqueIds;

  if (!bypassCache) {
    try {
      const cacheKeys = uniqueIds.map((id) => `file_stats:${id}`);
      const cachedList = await redis.mget<Array<FileStatsSummary | null>>(...cacheKeys);
      const uncached: string[] = [];
      uniqueIds.forEach((id, idx) => {
        const hit = cachedList?.[idx];
        if (hit && typeof hit.views === "number" && typeof hit.downloads === "number") {
          result.set(id, hit);
        } else {
          uncached.push(id);
        }
      });
      missingIds = uncached;
    } catch {
      missingIds = uniqueIds;
    }
  }

  if (missingIds.length === 0) return result;

  const statsAcc = new Map<
    string,
    { views: number; eventDownloads: number; linkDownloads: number }
  >();
  for (const id of missingIds) {
    statsAcc.set(id, { views: 0, eventDownloads: 0, linkDownloads: 0 });
  }

  try {
    const [eventsRes, linksRes] = await Promise.all([
      adminClient
        .from("file_events")
        .select("file_id, event_type")
        .in("file_id", missingIds)
        .limit(5000),
      adminClient
        .from("share_links")
        .select("file_id, download_count")
        .in("file_id", missingIds),
    ]);

    for (const ev of eventsRes.data || []) {
      const entry = statsAcc.get(ev.file_id);
      if (!entry) continue;
      if (ev.event_type === "download") {
        entry.eventDownloads++;
      } else if (ev.event_type === "preview" || ev.event_type === "raw_view") {
        entry.views++;
      }
    }

    for (const link of linksRes.data || []) {
      const entry = statsAcc.get(link.file_id);
      if (!entry) continue;
      entry.linkDownloads += Number(link.download_count) || 0;
    }
  } catch (err) {
    console.error("Failed to batch-fetch file stats:", err);
  }

  const cacheWrites: Promise<unknown>[] = [];
  for (const id of missingIds) {
    const acc = statsAcc.get(id)!;
    const summary: FileStatsSummary = {
      views: acc.views,
      downloads: Math.max(acc.eventDownloads, acc.linkDownloads),
    };
    result.set(id, summary);
    cacheWrites.push(
      redis.set(`file_stats:${id}`, summary, { ex: STATS_CACHE_TTL_SECONDS })
    );
  }

  await Promise.allSettled(cacheWrites);
  return result;
}
