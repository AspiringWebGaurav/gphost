import { ListObjectsV2Command, ListObjectsV2CommandOutput } from "@aws-sdk/client-s3";
import { getR2Client, R2_BUCKET_NAME } from "@/lib/storage/r2";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeFilename } from "@/lib/storage/sanitizer";
import { redis } from "@/lib/redis/client";
import { purgeShareLinkRedisData } from "@/lib/storage/lifecycle";
import { extractFolderFromR2Key, normalizeFolderPath } from "@/lib/storage/folder-utils";

export interface ReconciliationResult {
  userId: string;
  r2ObjectCount: number;
  r2TotalBytes: number;
  dbFileCount: number;
  dbStorageUsedBytes: number;
  reconciledFilesCount: number;
  purgedFilesCount: number;
  prunedFoldersCount: number;
  reconciledFiles: Array<{
    id: string;
    sanitized_name: string;
    byte_size: number;
    r2_key: string;
  }>;
  syncedAt: string;
}

function isOtaSystemFolder(folderPath: string): boolean {
  try {
    const norm = normalizeFolderPath(folderPath);
    if (!norm) return false;
    return /^[^/]+\.dynamic\.ota(\/.*)?$/i.test(norm);
  } catch {
    return false;
  }
}

/**
 * Guesses MIME type from file extension.
 */
function guessMimeType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    case "pdf":
      return "application/pdf";
    case "txt":
      return "text/plain";
    case "json":
      return "application/json";
    case "zip":
      return "application/zip";
    case "mp4":
      return "video/mp4";
    case "mp3":
      return "audio/mpeg";
    default:
      return "application/octet-stream";
  }
}

/**
 * Authoritative Cloudflare R2 Physical Reconciliation Engine.
 * Scans Cloudflare R2 bucket for objects belonging to the user (or all objects if admin).
 * Auto-registers missing files in PostgreSQL and synchronizes storage_used_bytes to match physical truth.
 */
export async function reconcileUserStorage(
  userId: string,
  isAdmin: boolean = false
): Promise<ReconciliationResult> {
  const adminClient = createAdminClient();
  const r2 = getR2Client();

  // 1. Fetch physical objects from Cloudflare R2
  // We list objects with prefix `u/${userId}/`
  const userPrefix = `u/${userId}/`;
  const r2Objects: Array<{ key: string; size: number; etag: string; lastModified?: Date }> = [];

  const MAX_R2_PAGES = 50;
  let userR2Pages = 0;
  let continuationToken: string | undefined = undefined;
  do {
    userR2Pages += 1;
    const listCmd = new ListObjectsV2Command({
      Bucket: R2_BUCKET_NAME,
      Prefix: userPrefix,
      ContinuationToken: continuationToken,
      MaxKeys: 1000,
    });
    const res: ListObjectsV2CommandOutput = await r2.send(listCmd);
    if (res.Contents) {
      for (const obj of res.Contents) {
        if (obj.Key && obj.Size !== undefined) {
          r2Objects.push({
            key: obj.Key,
            size: obj.Size,
            etag: (obj.ETag || "").replace(/^"|"$/g, ""),
            lastModified: obj.LastModified,
          });
        }
      }
    }
    continuationToken = res.IsTruncated && userR2Pages < MAX_R2_PAGES ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  // If user is admin, also scan root objects
  // in case files were uploaded directly via Cloudflare Console without a `u/{userId}/` prefix.
  if (isAdmin) {
    let rootR2Pages = 0;
    let rootToken: string | undefined = undefined;
    do {
      rootR2Pages += 1;
      const rootCmd = new ListObjectsV2Command({
        Bucket: R2_BUCKET_NAME,
        ContinuationToken: rootToken,
        MaxKeys: 1000,
      });
      const res: ListObjectsV2CommandOutput = await r2.send(rootCmd);
      if (res.Contents) {
        for (const obj of res.Contents) {
          if (!obj.Key || obj.Size === undefined) continue;
          // Only process root objects that don't belong to another user (`u/...`)
          if (!obj.Key.startsWith("u/")) {
            // Root object uploaded directly to bucket!
            const alreadyIncluded = r2Objects.some((o) => o.key === obj.Key);
            if (!alreadyIncluded) {
              r2Objects.push({
                key: obj.Key,
                size: obj.Size,
                etag: (obj.ETag || "").replace(/^"|"$/g, ""),
                lastModified: obj.LastModified,
              });
            }
          }
        }
      }
      rootToken = res.IsTruncated && rootR2Pages < MAX_R2_PAGES ? res.NextContinuationToken : undefined;
    } while (rootToken);
  }

  const r2ObjectCount = r2Objects.length;
  const r2TotalBytes = r2Objects.reduce((acc, curr) => acc + curr.size, 0);

  // 2. Fetch existing database records for this user (paginated to avoid PostgREST 1,000-row cap)
  const dbFiles: Array<{ id: string; r2_key: string; byte_size: number; status: string; created_at: string }> = [];
  const DB_PAGE_SIZE = 1000;
  const MAX_DB_PAGES = 25;
  let dbFrom = 0;
  let dbPageCount = 0;
  while (dbPageCount < MAX_DB_PAGES) {
    dbPageCount += 1;
    const { data: batch, error: dbErr } = await adminClient
      .from("files")
      .select("id, r2_key, byte_size, status, created_at")
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(dbFrom, dbFrom + DB_PAGE_SIZE - 1);

    if (dbErr) {
      console.error("[Reconcile] Error fetching DB files:", dbErr);
      throw new Error("Failed to query database files during reconciliation");
    }

    const rows = batch || [];
    dbFiles.push(...rows);
    if (rows.length < DB_PAGE_SIZE) {
      break;
    }
    dbFrom += DB_PAGE_SIZE;
  }

  const dbFilesMap = new Map<string, { id: string; byte_size: number; status: string; created_at: string }>();
  dbFiles.forEach((f) => {
    dbFilesMap.set(f.r2_key, f);
  });

  const reconciledFiles: Array<{
    id: string;
    sanitized_name: string;
    byte_size: number;
    r2_key: string;
  }> = [];

  // 3. Reconcile R2 objects missing in database (batched to stay well under Vercel Hobby 10s limit)
  const nowIsoBatch = new Date().toISOString();
  const toInsert: Array<{
    user_id: string;
    filename: string;
    sanitized_name: string;
    byte_size: number;
    mime_type: string;
    r2_key: string;
    r2_etag: string;
    status: string;
    expiry_preset: string;
    expires_at: null;
    created_at: string;
    updated_at: string;
  }> = [];
  const toReactivate: Array<{
    id: string;
    key: string;
    sanitizedName: string;
    size: number;
    etag: string;
    createdAt: string;
  }> = [];

  for (const r2Obj of r2Objects) {
    const existing = dbFilesMap.get(r2Obj.key);
    if (!existing) {
      const rawName = r2Obj.key.split("/").pop() || "recovered-file.bin";
      const filename = sanitizeFilename(rawName);
      toInsert.push({
        user_id: userId,
        filename,
        sanitized_name: filename,
        byte_size: r2Obj.size,
        mime_type: guessMimeType(filename),
        r2_key: r2Obj.key,
        r2_etag: r2Obj.etag,
        status: "ACTIVE",
        expiry_preset: "never",
        expires_at: null,
        created_at: r2Obj.lastModified ? r2Obj.lastModified.toISOString() : nowIsoBatch,
        updated_at: nowIsoBatch,
      });
    } else if (existing.status !== "ACTIVE" && existing.status !== "EXPIRING") {
      toReactivate.push({
        id: existing.id,
        key: r2Obj.key,
        sanitizedName: sanitizeFilename(r2Obj.key.split("/").pop() || "recovered-file.bin"),
        size: r2Obj.size,
        etag: r2Obj.etag,
        createdAt: existing.created_at,
      });
    }
  }

  const INSERT_CHUNK = 50;
  for (let i = 0; i < toInsert.length; i += INSERT_CHUNK) {
    const batch = toInsert.slice(i, i + INSERT_CHUNK);
    const { data: insertedRows, error: insertErr } = await adminClient
      .from("files")
      .insert(batch)
      .select("id, sanitized_name, byte_size, r2_key, created_at");

    if (!insertErr && insertedRows) {
      for (const newFile of insertedRows) {
        reconciledFiles.push({
          id: newFile.id,
          sanitized_name: newFile.sanitized_name,
          byte_size: newFile.byte_size,
          r2_key: newFile.r2_key,
        });
        dbFilesMap.set(newFile.r2_key, {
          id: newFile.id,
          byte_size: newFile.byte_size,
          status: "ACTIVE",
          created_at: newFile.created_at || nowIsoBatch,
        });
      }
    }
  }

  const UPDATE_CONCURRENCY = 10;
  for (let i = 0; i < toReactivate.length; i += UPDATE_CONCURRENCY) {
    const chunk = toReactivate.slice(i, i + UPDATE_CONCURRENCY);
    await Promise.all(
      chunk.map(async (item) => {
        const { error: updateErr } = await adminClient
          .from("files")
          .update({
            status: "ACTIVE",
            byte_size: item.size,
            r2_etag: item.etag,
            updated_at: nowIsoBatch,
          })
          .eq("id", item.id);

        if (!updateErr) {
          reconciledFiles.push({
            id: item.id,
            sanitized_name: item.sanitizedName,
            byte_size: item.size,
            r2_key: item.key,
          });
          dbFilesMap.set(item.key, {
            id: item.id,
            byte_size: item.size,
            status: "ACTIVE",
            created_at: item.createdAt,
          });
        }
      })
    );
  }

  // 3b. Bidirectional R2 -> DB purge: mark DB rows as PURGED when their r2_key no longer exists in R2
  const r2KeySet = new Set(r2Objects.map((o) => o.key));
  const nowMs = Date.now();
  const UPLOAD_GRACE_MS = 15 * 60 * 1000;
  const missingFileIds: string[] = [];

  for (const f of dbFiles || []) {
    if (f.status === "PURGED") continue;
    if (r2KeySet.has(f.r2_key)) continue;

    // Only purge keys within the scope we actually listed from R2
    const inScope = f.r2_key.startsWith("u/") ? f.r2_key.startsWith(userPrefix) : isAdmin;
    if (!inScope) continue;

    // Protect active in-flight uploads younger than 15 minutes
    if (f.status === "UPLOADING") {
      const createdMs = Date.parse(f.created_at);
      if (!Number.isNaN(createdMs) && nowMs - createdMs < UPLOAD_GRACE_MS) {
        continue;
      }
    }

    missingFileIds.push(f.id);
  }

  let purgedFilesCount = 0;
  const purgedIdSet = new Set<string>();
  if (missingFileIds.length > 0) {
    const nowIso = new Date().toISOString();
    const CHUNK = 100;
    for (let i = 0; i < missingFileIds.length; i += CHUNK) {
      const batchIds = missingFileIds.slice(i, i + CHUNK);

      const [{ error: purgeErr }, { data: activeLinks }] = await Promise.all([
        adminClient
          .from("files")
          .update({ status: "PURGED", updated_at: nowIso })
          .in("id", batchIds),
        adminClient
          .from("share_links")
          .select("id, slug")
          .in("file_id", batchIds)
          .eq("is_active", true),
      ]);

      if (!purgeErr) {
        purgedFilesCount += batchIds.length;
        for (const id of batchIds) purgedIdSet.add(id);
      }

      if (activeLinks && activeLinks.length > 0) {
        await adminClient
          .from("share_links")
          .update({ is_active: false })
          .in("file_id", batchIds)
          .eq("is_active", true);

        await Promise.all(
          activeLinks.map((link) => (link.slug ? purgeShareLinkRedisData(link.slug) : Promise.resolve()))
        ).catch(() => {});
      }
    }
  }

  // 3c. Prune empty OTA/system folders (e.g. *.dynamic.ota/*) from Redis folders:store:<userId>
  // and Supabase `folders` while preserving intentionally created empty user folders.
  const activeFolderPaths = new Set<string>();
  for (const r2Obj of r2Objects) {
    const folder = extractFolderFromR2Key(r2Obj.key);
    if (folder) {
      let normalizedFolder = folder;
      try {
        normalizedFolder = normalizeFolderPath(folder) || folder;
      } catch {
        normalizedFolder = folder;
      }
      const parts = normalizedFolder.split("/");
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        activeFolderPaths.add(acc);
      }
    }
  }

  let prunedFoldersCount = 0;
  const prunedOtaPathSet = new Set<string>();
  if (redis) {
    try {
      const redisFolderKey = `folders:store:${userId}`;
      const allEntries = await redis.hgetall<Record<string, string>>(redisFolderKey);
      if (allEntries && Object.keys(allEntries).length > 0) {
        const keysToDelete: string[] = [];
        for (const rawKey of Object.keys(allEntries)) {
          let norm = "";
          try {
            norm = normalizeFolderPath(rawKey);
          } catch {
            continue;
          }
          if (norm && isOtaSystemFolder(norm) && !activeFolderPaths.has(norm)) {
            keysToDelete.push(rawKey);
            prunedOtaPathSet.add(norm);
          }
        }
        if (keysToDelete.length > 0) {
          await redis.hdel(redisFolderKey, ...keysToDelete);
          prunedFoldersCount += keysToDelete.length;
        }
      }
    } catch (err) {
      console.warn("[Reconcile] Redis folder prune warning:", err);
    }
  }

  try {
    const { data: dbFolders } = await adminClient
      .from("folders")
      .select("path")
      .eq("user_id", userId);

    const dbOtaToDelete = new Set<string>();
    for (const row of dbFolders || []) {
      const rawPath = row.path;
      if (!rawPath) continue;
      let norm = "";
      try {
        norm = normalizeFolderPath(rawPath);
      } catch {
        continue;
      }
      if (norm && isOtaSystemFolder(norm) && !activeFolderPaths.has(norm)) {
        dbOtaToDelete.add(rawPath);
        if (!prunedOtaPathSet.has(norm)) {
          prunedFoldersCount += 1;
        }
      }
    }

    if (dbOtaToDelete.size > 0) {
      await adminClient
        .from("folders")
        .delete()
        .eq("user_id", userId)
        .in("path", Array.from(dbOtaToDelete));
    }
  } catch {}

  // 4. Compute true active file storage from reconciled in-memory map (avoids redundant query & 1,000-row cap)
  let trueDbStorageBytes = 0;
  let dbFileCount = 0;
  for (const f of dbFilesMap.values()) {
    if (purgedIdSet.has(f.id)) continue;
    if (f.status === "ACTIVE" || f.status === "EXPIRING") {
      trueDbStorageBytes += f.byte_size || 0;
      dbFileCount += 1;
    }
  }

  // 5. Update user's profile with true storage bytes
  const { error: profileUpdateErr } = await adminClient
    .from("profiles")
    .update({
      storage_used_bytes: trueDbStorageBytes,
      reserved_bytes: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);

  if (profileUpdateErr) {
    console.error("[Reconcile] Failed to update profile storage_used_bytes:", profileUpdateErr);
  }

  if (purgedFilesCount > 0 || reconciledFiles.length > 0) {
    try {
      await redis.del("admin:dashboard:stats");
    } catch {}
  }

  return {
    userId,
    r2ObjectCount,
    r2TotalBytes,
    dbFileCount,
    dbStorageUsedBytes: trueDbStorageBytes,
    reconciledFilesCount: reconciledFiles.length,
    purgedFilesCount,
    prunedFoldersCount,
    reconciledFiles,
    syncedAt: new Date().toISOString(),
  };
}
