if (typeof window !== "undefined") {
  throw new Error("Cloudflare R2 storage client cannot be executed in browser/client environments.");
}
import {
  S3Client,
  PutObjectCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  ListMultipartUploadsCommand,
  ListPartsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";

export const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "gphosting-files";

let r2ClientInstance: S3Client | null = null;

/**
 * Returns the singleton server-only S3Client configured for Cloudflare R2.
 */
export function getR2Client(): S3Client {
  if (!r2ClientInstance) {
    const endpoint = process.env.R2_ENDPOINT;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new Error("Missing Cloudflare R2 storage credentials in environment variables");
    }

    r2ClientInstance = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  return r2ClientInstance;
}

export interface GenerateKeyOptions {
  folder?: string | null;
  customKey?: string | null;
}

/**
 * Generates an R2 object key.
 * 1. If customKey is specified by authorized API key: sanitizes and uses directly.
 * 2. If folder is specified by authorized API key: places file in `{folder}/{filename}`.
 * 3. Default fallback: owner-embedded random UUID `u/{userId}/{YYYY}/{MM}/{uuid}{ext}`.
 */
export function generateR2ObjectKey(
  userId: string,
  filename: string,
  options?: GenerateKeyOptions
): string {
  // Option 1: Direct custom key
  if (options?.customKey && typeof options.customKey === "string") {
    const clean = options.customKey
      .trim()
      .replace(/^\/+/, "")
      .replace(/\.\.+/g, "");
    if (clean.length > 0) return clean;
  }

  // Option 2: Custom dynamic folder
  if (options?.folder && typeof options.folder === "string") {
    const cleanFolder = options.folder
      .trim()
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.\.+/g, "");
    if (cleanFolder.length > 0) {
      const sanitizedFile = filename.replace(/[^\w.-]/g, "_");
      return `${cleanFolder}/${sanitizedFile}`;
    }
  }

  // Option 3: Default random UUID path
  const date = new Date();
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const randomUUID = crypto.randomUUID();

  const dotIndex = filename.lastIndexOf(".");
  let ext = "";
  if (dotIndex > 0 && dotIndex < filename.length - 1) {
    const rawExt = filename.slice(dotIndex).toLowerCase().replace(/[^a-z0-9.]/g, "");
    if (rawExt.length <= 10) {
      ext = rawExt;
    }
  }

  return `u/${userId}/${year}/${month}/${randomUUID}${ext}`;
}

/**
 * Generates a presigned PUT URL for single-part direct browser-to-R2 upload.
 */
export async function createPresignedPutUrl(
  key: string,
  mimeType: string,
  expiresInSec = 900
): Promise<string> {
  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ContentType: mimeType,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSec });
}

/**
 * Initiates an S3/R2 multipart upload for files >= 100 MB.
 * Returns the authoritative R2 UploadId.
 */
export async function initiateR2MultipartUpload(
  key: string,
  mimeType: string
): Promise<string> {
  const client = getR2Client();
  const command = new CreateMultipartUploadCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ContentType: mimeType,
  });

  const res = await client.send(command);
  if (!res.UploadId) {
    throw new Error("Failed to initiate R2 multipart upload: missing UploadId");
  }

  return res.UploadId;
}

/**
 * Generates a presigned URL for an individual multipart part upload.
 */
export async function createPresignedPartUrl(
  key: string,
  uploadId: string,
  partNumber: number,
  expiresInSec = 900
): Promise<string> {
  const client = getR2Client();
  const command = new UploadPartCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSec });
}

/**
 * Finalizes an R2 multipart upload by assembling uploaded parts.
 */
export async function completeR2MultipartUpload(
  key: string,
  uploadId: string,
  parts: { PartNumber: number; ETag: string }[]
): Promise<string | undefined> {
  const client = getR2Client();
  const sortedParts = [...parts].sort((a, b) => a.PartNumber - b.PartNumber);

  const command = new CompleteMultipartUploadCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: {
      Parts: sortedParts,
    },
  });

  const res = await client.send(command);
  return res.ETag ? res.ETag.replace(/^"|"$/g, "") : undefined;
}

/**
 * Aborts an active R2 multipart upload, cleaning up orphaned parts.
 */
export async function abortR2MultipartUpload(
  key: string,
  uploadId: string
): Promise<void> {
  const client = getR2Client();
  const command = new AbortMultipartUploadCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
  });

  await client.send(command);
}

/**
 * Authoritatively inspects an R2 object using HeadObject.
 * Returns null if the object does not exist.
 */
export async function headR2Object(
  key: string
): Promise<{ contentLength: number; eTag: string } | null> {
  const client = getR2Client();
  try {
    const command = new HeadObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    });

    const res = await client.send(command);
    if (res.ContentLength === undefined) {
      return null;
    }

    return {
      contentLength: res.ContentLength,
      eTag: (res.ETag || "").replace(/^"|"$/g, ""),
    };
  } catch (err: unknown) {
    const s3Err = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (s3Err.name === "NotFound" || s3Err.$metadata?.httpStatusCode === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Physically deletes an object from Cloudflare R2.
 */
export async function deleteR2Object(key: string): Promise<boolean> {
  const client = getR2Client();
  try {
    const command = new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    });

    await client.send(command);
    return true;
  } catch (err) {
    console.error(`Failed to delete R2 object ${key}:`, err);
    return false;
  }
}

/**
 * Generates a short-lived presigned GET URL for secure downloading from Cloudflare R2.
 * Enforces a strict 50-second expiration and RFC 5987 / RFC 6266 attachment Content-Disposition.
 */
export async function createPresignedGetUrl(
  key: string,
  filename: string,
  expiresInSec = 50,
  mimeType?: string
): Promise<string> {
  const client = getR2Client();

  const asciiFilename = filename.replace(/["\\]/g, "_").replace(/[^\x20-\x7E]/g, "_");
  const encodedFilename = encodeURIComponent(filename);
  const contentDisposition = `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`;

  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ResponseContentDisposition: contentDisposition,
    ...(mimeType ? { ResponseContentType: mimeType } : {}),
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSec });
}

/**
 * Generates a presigned GET URL with 'inline' Content-Disposition for browser previews
 * (images, PDFs, media). Does NOT force download attachment.
 */
export async function createPresignedPreviewUrl(
  key: string,
  filename: string,
  expiresInSec = 600,
  mimeType?: string
): Promise<string> {
  const client = getR2Client();

  const asciiFilename = filename.replace(/["\\]/g, "_").replace(/[^\x20-\x7E]/g, "_");
  const encodedFilename = encodeURIComponent(filename);
  const contentDisposition = `inline; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`;

  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ResponseContentDisposition: contentDisposition,
    ...(mimeType ? { ResponseContentType: mimeType } : {}),
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSec });
}

/**
 * Generates a presigned GET URL for direct raw CDN asset delivery (/raw/[slug]).
 * Configures 'inline' Content-Disposition, exact Content-Type, and HTTP cache headers.
 */
export async function createPresignedRawUrl(
  key: string,
  filename: string,
  expiresInSec = 3600,
  mimeType?: string
): Promise<string> {
  const client = getR2Client();

  const asciiFilename = filename.replace(/["\\]/g, "_").replace(/[^\x20-\x7E]/g, "_");
  const encodedFilename = encodeURIComponent(filename);
  const contentDisposition = `inline; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`;

  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ResponseContentDisposition: contentDisposition,
    ResponseCacheControl: "public, max-age=3600, stale-while-revalidate=86400",
    ...(mimeType ? { ResponseContentType: mimeType } : {}),
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSec });
}

/**
 * Fetches an R2 object stream directly for secure backend proxying.
 * Keeps the browser address bar on the custom-slug link (/site/[slug] or /raw/[slug])
 * without redirecting or exposing Cloudflare R2 bucket URLs, keys, or presigned tokens.
 */
export async function getR2ObjectStream(key: string, range?: string) {
  const client = getR2Client();
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ...(range ? { Range: range } : {}),
  });

  return client.send(command);
}

/**
 * Lists objects in Cloudflare R2 matching a specific prefix.
 * Used for authoritative reconciliation and pruning of orphaned/stale objects.
 */
export async function listR2Objects(prefix?: string): Promise<{ key: string; size: number }[]> {
  const client = getR2Client();
  try {
    const command = new ListObjectsV2Command({
      Bucket: R2_BUCKET_NAME,
      Prefix: prefix,
    });
    const res = await client.send(command);
    return (res.Contents || [])
      .filter((o) => !!o.Key)
      .map((o) => ({ key: o.Key!, size: o.Size || 0 }));
  } catch (err) {
    console.error(`Failed to list R2 objects with prefix ${prefix}:`, err);
    return [];
  }
}

export interface R2ObjectSummary {
  key: string;
  size: number;
  lastModified: string | null;
}

export interface R2ObjectPage {
  objects: R2ObjectSummary[];
  nextCursor: string | null;
  isTruncated: boolean;
}

/**
 * Lists a single page of objects in Cloudflare R2 using S3 ContinuationToken cursor pagination.
 */
export async function listR2ObjectsPage(options?: {
  prefix?: string;
  cursor?: string | null;
  maxKeys?: number;
}): Promise<R2ObjectPage> {
  const client = getR2Client();
  const maxKeys = Math.min(200, Math.max(1, options?.maxKeys ?? 100));
  const command = new ListObjectsV2Command({
    Bucket: R2_BUCKET_NAME,
    Prefix: options?.prefix,
    MaxKeys: maxKeys,
    ContinuationToken: options?.cursor || undefined,
  });
  const res = await client.send(command);
  const objects: R2ObjectSummary[] = [];
  for (const obj of res.Contents || []) {
    if (!obj.Key) continue;
    objects.push({
      key: obj.Key,
      size: obj.Size || 0,
      lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
    });
  }
  const isTruncated = Boolean(res.IsTruncated && res.NextContinuationToken);
  return {
    objects,
    nextCursor: isTruncated ? res.NextContinuationToken || null : null,
    isTruncated,
  };
}

/**
 * Lists all objects in Cloudflare R2 (paginating with ContinuationToken)
 * with size and lastModified metadata for Maintenance Mode & R2 Explorer.
 */
export async function listAllR2Objects(prefix?: string): Promise<R2ObjectSummary[]> {
  const client = getR2Client();
  const results: R2ObjectSummary[] = [];
  let continuationToken: string | undefined;
  const MAX_PAGES = 50;
  let pageCount = 0;

  do {
    pageCount += 1;
    const command = new ListObjectsV2Command({
      Bucket: R2_BUCKET_NAME,
      Prefix: prefix,
      ContinuationToken: continuationToken,
    });
    const res = await client.send(command);
    for (const obj of res.Contents || []) {
      if (!obj.Key) continue;
      results.push({
        key: obj.Key,
        size: obj.Size || 0,
        lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
      });
    }
    continuationToken = res.IsTruncated && pageCount < MAX_PAGES ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  return results;
}

export interface R2MultipartUploadSummary {
  key: string;
  uploadId: string;
  initiated: string | null;
  partsCount: number;
  totalBytes: number;
  partsTruncated?: boolean;
}

/**
 * Lists incomplete/in-progress multipart uploads in Cloudflare R2,
 * with bounded ListParts inspection to protect Vercel Hobby 10s timeouts
 * and avoid unbounded R2 Class A operation burn.
 */
export async function listR2MultipartUploads(prefix?: string): Promise<R2MultipartUploadSummary[]> {
  const client = getR2Client();
  const uploads: Array<{ key: string; uploadId: string; initiated: string | null }> = [];
  let keyMarker: string | undefined;
  let uploadIdMarker: string | undefined;
  const MAX_UPLOAD_PAGES = 5;
  let uploadPages = 0;

  do {
    uploadPages += 1;
    const command = new ListMultipartUploadsCommand({
      Bucket: R2_BUCKET_NAME,
      Prefix: prefix,
      KeyMarker: keyMarker,
      UploadIdMarker: uploadIdMarker,
    });
    const res = await client.send(command);
    for (const u of res.Uploads || []) {
      if (!u.Key || !u.UploadId) continue;
      uploads.push({
        key: u.Key,
        uploadId: u.UploadId,
        initiated: u.Initiated ? u.Initiated.toISOString() : null,
      });
    }
    if (res.IsTruncated && uploadPages < MAX_UPLOAD_PAGES) {
      keyMarker = res.NextKeyMarker;
      uploadIdMarker = res.NextUploadIdMarker;
    } else {
      keyMarker = undefined;
      uploadIdMarker = undefined;
    }
  } while (keyMarker || uploadIdMarker);

  if (uploads.length === 0) {
    return [];
  }

  const MAX_PARTS_INSPECT = 20;
  const MAX_PART_PAGES_PER_UPLOAD = 2;
  const PARTS_TIME_BUDGET_MS = 2500;
  const startedAt = Date.now();

  const toInspect = uploads.slice(0, MAX_PARTS_INSPECT);
  const skipped = uploads.slice(MAX_PARTS_INSPECT);

  const results: R2MultipartUploadSummary[] = [];
  const CONCURRENCY = 6;
  for (let i = 0; i < toInspect.length; i += CONCURRENCY) {
    if (Date.now() - startedAt > PARTS_TIME_BUDGET_MS) {
      for (const u of toInspect.slice(i)) {
        results.push({
          key: u.key,
          uploadId: u.uploadId,
          initiated: u.initiated,
          partsCount: 0,
          totalBytes: 0,
          partsTruncated: true,
        });
      }
      break;
    }

    const chunk = toInspect.slice(i, i + CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (u): Promise<R2MultipartUploadSummary> => {
        let partsCount = 0;
        let totalBytes = 0;
        let partNumberMarker: string | undefined;
        let partPages = 0;
        let partsTruncated = false;

        try {
          do {
            partPages += 1;
            const partsRes = await client.send(
              new ListPartsCommand({
                Bucket: R2_BUCKET_NAME,
                Key: u.key,
                UploadId: u.uploadId,
                PartNumberMarker: partNumberMarker,
              })
            );
            for (const part of partsRes.Parts || []) {
              partsCount += 1;
              totalBytes += part.Size || 0;
            }
            if (partsRes.IsTruncated) {
              if (partPages < MAX_PART_PAGES_PER_UPLOAD && Date.now() - startedAt <= PARTS_TIME_BUDGET_MS) {
                partNumberMarker = partsRes.NextPartNumberMarker;
              } else {
                partsTruncated = true;
                partNumberMarker = undefined;
              }
            } else {
              partNumberMarker = undefined;
            }
          } while (partNumberMarker);
        } catch (err) {
          console.warn(`Failed to list parts for multipart upload ${u.key} (${u.uploadId}):`, err);
          partsTruncated = true;
        }

        return {
          key: u.key,
          uploadId: u.uploadId,
          initiated: u.initiated,
          partsCount,
          totalBytes,
          ...(partsTruncated ? { partsTruncated: true } : {}),
        };
      })
    );
    results.push(...chunkResults);
  }

  for (const u of skipped) {
    results.push({
      key: u.key,
      uploadId: u.uploadId,
      initiated: u.initiated,
      partsCount: 0,
      totalBytes: 0,
      partsTruncated: true,
    });
  }

  return results;
}

/**
 * Copies an R2 object from sourceKey to destinationKey within the bucket.
 */
export async function copyR2Object(sourceKey: string, destinationKey: string): Promise<boolean> {
  const client = getR2Client();
  try {
    const command = new CopyObjectCommand({
      Bucket: R2_BUCKET_NAME,
      CopySource: `${R2_BUCKET_NAME}/${sourceKey}`,
      Key: destinationKey,
    });
    await client.send(command);
    return true;
  } catch (err) {
    console.error(`Failed to copy R2 object from ${sourceKey} to ${destinationKey}:`, err);
    return false;
  }
}

/**
 * Moves an R2 object by copying to destinationKey and deleting sourceKey.
 */
export async function moveR2Object(sourceKey: string, destinationKey: string): Promise<boolean> {
  if (sourceKey === destinationKey) return true;
  const copied = await copyR2Object(sourceKey, destinationKey);
  if (!copied) return false;
  await deleteR2Object(sourceKey);
  return true;
}
