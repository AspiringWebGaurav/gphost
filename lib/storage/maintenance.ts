import { createAdminClient } from "@/lib/supabase/admin";
import {
  abortR2MultipartUpload,
  deleteR2Object,
  listAllR2Objects,
  listR2ObjectsPage,
  type R2ObjectSummary,
} from "@/lib/storage/r2";
import { redis } from "@/lib/redis/client";

export type R2ItemCategory = "old_binary" | "protected" | "hosted";

export interface ClassifiedR2Object {
  key: string;
  filename: string;
  folder: string;
  size: number;
  lastModified: string | null;
  category: R2ItemCategory;
  isProtected: boolean;
  isOldBinary: boolean;
  isOrphan: boolean;
  fileId: string | null;
  appName: string | null;
}

/**
 * Classifies an R2 key into protected (`base/`, `base-android/`, `skills-backup/`),
 * outdated binary (`*.dynamic.ota/old/`, `*.dynamic.ota/new/`, or `old/` release binary),
 * or regular hosted file. Note: live releases in `*.dynamic.ota/new/` are upgraded to
 * `protected` in `listClassifiedR2Objects()` via `app_releases` / `share_links` metadata.
 */
export function classifyR2Key(
  key: string,
  dbFolder?: string | null
): {
  category: R2ItemCategory;
  isProtected: boolean;
  isOldBinary: boolean;
  appName: string | null;
  folder: string;
  filename: string;
} {
  const normalizedKey = key.replace(/^\/+/, "");
  const lowerKey = normalizedKey.toLowerCase();
  const lowerFolder = (dbFolder || "").trim().toLowerCase();
  const combined = `${lowerFolder}/${lowerKey}`;

  const lastSlash = normalizedKey.lastIndexOf("/");
  const folder = lastSlash >= 0 ? normalizedKey.slice(0, lastSlash) : "";
  const filename = lastSlash >= 0 ? normalizedKey.slice(lastSlash + 1) : normalizedKey;

  const otaMatch = normalizedKey.match(/([a-z0-9._-]+)\.dynamic\.ota\//i);
  const appName = otaMatch ? otaMatch[1] : null;

  const isBase =
    /(^|\/)(base|base-android)\//i.test(lowerKey) ||
    /(^|\/)(base|base-android)(\/|$)/i.test(lowerFolder);

  const isCompanionExtension =
    /\.dynamic\.ota\//i.test(lowerKey) && lowerKey.includes("extension");

  const isSkillsBackup =
    /(^|\/)skills-backup\//i.test(lowerKey) ||
    /(^|\/)skills-backup(\/|$)/i.test(lowerFolder);

  if (isBase || isCompanionExtension || isSkillsBackup) {
    return {
      category: "protected",
      isProtected: true,
      isOldBinary: false,
      appName,
      folder,
      filename,
    };
  }

  const isOtaNewBinary = /\.dynamic\.ota\/new\/.+/i.test(lowerKey);

  const isOldOtaBinary =
    isOtaNewBinary ||
    /\.dynamic\.ota\/old\//i.test(lowerKey) ||
    /\.dynamic\.ota\/old(\/|$)/i.test(lowerFolder) ||
    (/(^|\/)old\//i.test(combined) && /\.(bin|exe|apk|zip|msi|dmg|appimage)$/i.test(filename));

  if (isOldOtaBinary) {
    return {
      category: "old_binary",
      isProtected: false,
      isOldBinary: true,
      appName,
      folder,
      filename,
    };
  }

  return {
    category: "hosted",
    isProtected: false,
    isOldBinary: false,
    appName,
    folder,
    filename,
  };
}

interface DbFileRow {
  id: string;
  user_id: string;
  r2_key: string;
  sanitized_name: string;
  byte_size: number;
  status: string;
}

/**
 * Fetches all non-purged `files` rows with deterministic pagination so >1,000-row
 * buckets are never silently truncated by PostgREST's default row cap.
 */
async function fetchAllActiveDbFiles(
  adminClient: ReturnType<typeof createAdminClient>
): Promise<DbFileRow[]> {
  const PAGE_SIZE = 1000;
  const MAX_DB_PAGES = 25;
  const rows: DbFileRow[] = [];
  let from = 0;
  let pageCount = 0;

  while (pageCount < MAX_DB_PAGES) {
    pageCount += 1;
    const { data, error } = await adminClient
      .from("files")
      .select("id, user_id, r2_key, sanitized_name, byte_size, status")
      .neq("status", "PURGED")
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed to query files metadata: ${error.message}`);
    }

    const batch = (data || []) as DbFileRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
    from += PAGE_SIZE;
  }

  return rows;
}

export interface ClassifiedR2Page {
  objects: ClassifiedR2Object[];
  nextCursor: string | null;
  isTruncated: boolean;
}

async function classifyR2ObjectsList(
  adminClient: ReturnType<typeof createAdminClient>,
  r2Objects: R2ObjectSummary[]
): Promise<ClassifiedR2Object[]> {
  if (r2Objects.length === 0) {
    return [];
  }

  const normalizedKeys = Array.from(
    new Set(r2Objects.map((o) => o.key.replace(/^\/+/, "")).filter(Boolean))
  );

  // Query only the matching DB files for this R2 batch when <= 200 keys, else full active scan
  const dbRowsPromise =
    normalizedKeys.length <= 200
      ? adminClient
          .from("files")
          .select("id, user_id, r2_key, sanitized_name, byte_size, status")
          .neq("status", "PURGED")
          .in("r2_key", normalizedKeys)
          .then(({ data, error }) => {
            if (error) throw new Error(`Failed to query files metadata: ${error.message}`);
            return (data || []) as DbFileRow[];
          })
      : fetchAllActiveDbFiles(adminClient);

  const [dbRows, activeReleasesRes, protectedLinksRes] = await Promise.all([
    dbRowsPromise,
    adminClient
      .from("app_releases")
      .select("binary_file_id, signature_file_id, binary_r2_key")
      .or("is_active.eq.true,is_locked.eq.true"),
    adminClient
      .from("share_links")
      .select("file_id, slug")
      .eq("is_active", true),
  ]);

  if (activeReleasesRes.error) {
    throw new Error(`Failed to query active app_releases: ${activeReleasesRes.error.message}`);
  }
  if (protectedLinksRes.error) {
    throw new Error(`Failed to query protected share_links: ${protectedLinksRes.error.message}`);
  }

  const protectedFileIds = new Set<string>();
  const protectedR2Keys = new Set<string>();

  for (const rel of activeReleasesRes.data || []) {
    if (rel.binary_file_id) protectedFileIds.add(rel.binary_file_id);
    if (rel.signature_file_id) protectedFileIds.add(rel.signature_file_id);
    if (rel.binary_r2_key) protectedR2Keys.add(rel.binary_r2_key.replace(/^\/+/, ""));
  }

  for (const link of protectedLinksRes.data || []) {
    const slug = (link.slug || "").toLowerCase();
    if (
      link.file_id &&
      (slug === "gpn-app" ||
        slug === "gpn-app-sig" ||
        slug.endsWith("-desktop") ||
        slug.endsWith("-base") ||
        slug.endsWith("-app") ||
        slug.endsWith("-extension"))
    ) {
      protectedFileIds.add(link.file_id);
    }
  }

  const dbByKey = new Map<string, DbFileRow>();
  for (const row of dbRows) {
    if (row.r2_key) {
      dbByKey.set(row.r2_key.replace(/^\/+/, ""), row);
    }
  }

  // Track `*.dynamic.ota/new/` folders so if an app has no live release match at all,
  // we protect its newest file by `lastModified` as a safety fallback.
  const otaNewGroups = new Map<
    string,
    { hasLiveProtected: boolean; indices: number[] }
  >();

  const items: ClassifiedR2Object[] = r2Objects.map((obj: R2ObjectSummary, index: number) => {
    const normalizedKey = obj.key.replace(/^\/+/, "");
    const dbRow = dbByKey.get(normalizedKey);
    const classified = classifyR2Key(obj.key);
    const isLiveReleaseProtected =
      protectedR2Keys.has(normalizedKey) || (dbRow?.id ? protectedFileIds.has(dbRow.id) : false);

    const normalizedLowerKey = obj.key.replace(/^\/+/, "").toLowerCase();
    const otaNewMatch = normalizedLowerKey.match(/^(.*?\.dynamic\.ota\/new)\/.+/i);
    if (otaNewMatch) {
      const groupKey = otaNewMatch[1];
      let group = otaNewGroups.get(groupKey);
      if (!group) {
        group = { hasLiveProtected: false, indices: [] };
        otaNewGroups.set(groupKey, group);
      }
      if (isLiveReleaseProtected) {
        group.hasLiveProtected = true;
      }
      group.indices.push(index);
    }

    const isProtected = classified.isProtected || isLiveReleaseProtected;
    const isOldBinary = isProtected ? false : classified.isOldBinary;
    const category: R2ItemCategory = isProtected
      ? "protected"
      : isOldBinary
      ? "old_binary"
      : classified.category;

    return {
      key: obj.key,
      filename: dbRow?.sanitized_name || classified.filename,
      folder: classified.folder,
      size: obj.size || dbRow?.byte_size || 0,
      lastModified: obj.lastModified,
      category,
      isProtected,
      isOldBinary,
      isOrphan: !dbRow,
      fileId: dbRow?.id || null,
      appName: classified.appName,
    };
  });

  for (const group of otaNewGroups.values()) {
    if (group.hasLiveProtected || group.indices.length === 0) continue;

    let newestIdx = group.indices[0];
    const newestRaw = items[newestIdx].lastModified;
    let newestTs = newestRaw ? Date.parse(newestRaw) : Number.NEGATIVE_INFINITY;
    if (Number.isNaN(newestTs)) newestTs = Number.NEGATIVE_INFINITY;

    for (let i = 1; i < group.indices.length; i++) {
      const idx = group.indices[i];
      const raw = items[idx].lastModified;
      let ts = raw ? Date.parse(raw) : Number.NEGATIVE_INFINITY;
      if (Number.isNaN(ts)) ts = Number.NEGATIVE_INFINITY;

      if (ts > newestTs || (ts === newestTs && items[idx].key > items[newestIdx].key)) {
        newestTs = ts;
        newestIdx = idx;
      }
    }

    items[newestIdx].category = "protected";
    items[newestIdx].isProtected = true;
    items[newestIdx].isOldBinary = false;
  }

  return items;
}

/**
 * Fetches a single cursor-paginated page of R2 bucket objects (default maxKeys=100)
 * and cross-references them with Supabase `files` metadata.
 */
export async function listClassifiedR2ObjectsPage(options?: {
  cursor?: string | null;
  maxKeys?: number;
}): Promise<ClassifiedR2Page> {
  const adminClient = createAdminClient();
  const page = await listR2ObjectsPage({
    cursor: options?.cursor,
    maxKeys: options?.maxKeys ?? 100,
  });
  const objects = await classifyR2ObjectsList(adminClient, page.objects);
  return {
    objects,
    nextCursor: page.nextCursor,
    isTruncated: page.isTruncated,
  };
}

/**
 * Fetches all R2 bucket objects and cross-references them with Supabase `files` metadata.
 */
export async function listClassifiedR2Objects(): Promise<ClassifiedR2Object[]> {
  const adminClient = createAdminClient();
  const r2Objects = await listAllR2Objects();
  return classifyR2ObjectsList(adminClient, r2Objects);
}

/**
 * Deletes a list of R2 keys from Cloudflare R2 and purges any linked Supabase `files` rows
 * using the atomic `admin_force_delete_file` RPC for quota reclamation.
 */
export async function batchDeleteR2Keys(
  keys: string[],
  adminId: string,
  ipHash: string,
  knownSizes?: ReadonlyMap<string, number>
): Promise<{
  deletedCount: number;
  freedBytes: number;
  deletedKeys: string[];
  errors: string[];
}> {
  const uniqueKeys = Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean)));
  if (uniqueKeys.length === 0) {
    return { deletedCount: 0, freedBytes: 0, deletedKeys: [], errors: [] };
  }

  const adminClient = createAdminClient();
  const { data: matchingRows } = await adminClient
    .from("files")
    .select("id, r2_key, byte_size, status")
    .in("r2_key", uniqueKeys)
    .neq("status", "PURGED");

  const rowByKey = new Map<string, { id: string; r2_key: string; byte_size: number; status: string }>();
  for (const row of matchingRows || []) {
    if (row.r2_key) rowByKey.set(row.r2_key, row);
  }

  const sizeByKey: ReadonlyMap<string, number> = knownSizes ?? new Map<string, number>();

  let deletedCount = 0;
  let freedBytes = 0;
  const deletedKeys: string[] = [];
  const errors: string[] = [];

  const CONCURRENCY = 8;
  for (let i = 0; i < uniqueKeys.length; i += CONCURRENCY) {
    const chunk = uniqueKeys.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (key) => {
        const r2Ok = await deleteR2Object(key);
        if (!r2Ok) {
          errors.push(`Failed to delete R2 object: ${key}`);
          return;
        }

        const dbRow = rowByKey.get(key);
        if (dbRow) {
          const { error: rpcError } = await adminClient.rpc("admin_force_delete_file", {
            p_admin_id: adminId,
            p_file_id: dbRow.id,
            p_ip_hash: ipHash,
          });
          if (rpcError) {
            errors.push(`R2 deleted but DB purge warning for ${key}: ${rpcError.message}`);
          } else {
            await adminClient
              .from("files")
              .update({ status: "PURGED", updated_at: new Date().toISOString() })
              .eq("id", dbRow.id);
          }
        }

        deletedCount += 1;
        freedBytes += sizeByKey.get(key) || dbRow?.byte_size || 0;
        deletedKeys.push(key);
      })
    );
  }

  if (deletedCount > 0) {
    try {
      await redis.del("admin:dashboard:stats");
    } catch {}
  }

  return { deletedCount, freedBytes, deletedKeys, errors };
}

/**
 * Batch-aborts incomplete R2 multipart uploads so orphaned parts are reclaimed.
 */
export async function batchAbortR2MultipartUploads(
  uploads: Array<{ key: string; uploadId: string }>
): Promise<{
  abortedCount: number;
  errors: string[];
}> {
  const uniqueUploads = Array.from(
    new Map(
      uploads
        .filter((u) => typeof u.key === "string" && u.key.trim() && typeof u.uploadId === "string" && u.uploadId.trim())
        .map((u) => [`${u.key.trim()}::${u.uploadId.trim()}`, { key: u.key.trim(), uploadId: u.uploadId.trim() }])
    ).values()
  );

  if (uniqueUploads.length === 0) {
    return { abortedCount: 0, errors: [] };
  }

  let abortedCount = 0;
  const errors: string[] = [];

  const CONCURRENCY = 6;
  for (let i = 0; i < uniqueUploads.length; i += CONCURRENCY) {
    const chunk = uniqueUploads.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (u) => {
        try {
          await abortR2MultipartUpload(u.key, u.uploadId);
          abortedCount += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Abort failed";
          errors.push(`Failed to abort multipart upload ${u.key}: ${msg}`);
        }
      })
    );
  }

  return { abortedCount, errors };
}
