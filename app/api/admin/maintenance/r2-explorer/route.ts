import { NextRequest, NextResponse } from "next/server";
import { isAuthoritativeAdmin, requireAdminUser } from "@/lib/auth/session";
import { adminOpRatelimit } from "@/lib/redis/ratelimit";
import { getClientIp, hashClientIp } from "@/lib/security/ip";
import {
  batchAbortR2MultipartUploads,
  batchDeleteR2Keys,
  listClassifiedR2ObjectsPage,
} from "@/lib/storage/maintenance";
import { listR2MultipartUploads } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

function handleAuthError(err: unknown) {
  const msg = err instanceof Error ? err.message : "Internal Server Error";
  if (msg === "UNAUTHENTICATED") {
    return NextResponse.json({ success: false, error: "UNAUTHENTICATED" }, { status: 401 });
  }
  if (msg.includes("FORBIDDEN")) {
    return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
  }
  return NextResponse.json({ success: false, error: "INTERNAL_SERVER_ERROR", message: msg }, { status: 500 });
}

/**
 * GET: Lists a cursor-paginated page of objects (maxKeys=100) in the Cloudflare R2 bucket
 * cross-referenced with Supabase metadata.
 */
export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAdminUser();
    if (!isAuthoritativeAdmin(user.email)) {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }

    const { success: allowed } = await adminOpRatelimit.limit(user.id);
    if (!allowed) {
      return NextResponse.json({ success: false, error: "RATE_LIMITED" }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor")?.trim() || null;
    const maxKeys = Math.min(200, Math.max(1, parseInt(searchParams.get("maxKeys") || "100", 10) || 100));

    const [page, multipartUploads] = await Promise.all([
      listClassifiedR2ObjectsPage({ cursor, maxKeys }),
      cursor ? Promise.resolve(null) : listR2MultipartUploads(),
    ]);
    const objects = page.objects;
    const totalBytes = objects.reduce((sum, obj) => sum + obj.size, 0);
    const totalMultipartBytes = multipartUploads
      ? multipartUploads.reduce((sum, u) => sum + u.totalBytes, 0)
      : undefined;

    return NextResponse.json({
      success: true,
      totalObjects: objects.length,
      totalBytes,
      objects,
      nextCursor: page.nextCursor,
      hasMore: page.isTruncated,
      ...(multipartUploads !== null
        ? {
            multipartUploads,
            totalMultipartUploads: multipartUploads.length,
            totalMultipartBytes,
          }
        : {}),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * DELETE: Batch-deletes selected R2 object keys from Cloudflare R2 and purges any linked DB records.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { user } = await requireAdminUser();
    if (!isAuthoritativeAdmin(user.email)) {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }

    const { success: allowed } = await adminOpRatelimit.limit(user.id);
    if (!allowed) {
      return NextResponse.json({ success: false, error: "RATE_LIMITED" }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const keys: string[] = Array.isArray(body?.keys)
      ? body.keys.filter((k: unknown): k is string => typeof k === "string" && k.trim().length > 0)
      : [];
    const multipartUploads: Array<{ key: string; uploadId: string }> = Array.isArray(body?.multipartUploads)
      ? body.multipartUploads.filter(
          (u: unknown): u is { key: string; uploadId: string } =>
            typeof u === "object" &&
            u !== null &&
            typeof (u as { key?: unknown }).key === "string" &&
            (u as { key: string }).key.trim().length > 0 &&
            typeof (u as { uploadId?: unknown }).uploadId === "string" &&
            (u as { uploadId: string }).uploadId.trim().length > 0
        )
      : [];

    if (keys.length === 0 && multipartUploads.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "NO_KEYS_PROVIDED",
          message: "Select at least one R2 object or incomplete multipart upload to remove.",
        },
        { status: 400 }
      );
    }

    const knownSizes = new Map<string, number>();
    if (body?.keySizes && typeof body.keySizes === "object" && !Array.isArray(body.keySizes)) {
      for (const [k, v] of Object.entries(body.keySizes as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
          knownSizes.set(k.trim(), v);
        }
      }
    }

    const ipHash = hashClientIp(getClientIp(req.headers));
    const [deleteRes, abortRes] = await Promise.all([
      keys.length > 0
        ? batchDeleteR2Keys(keys, user.id, ipHash, knownSizes)
        : Promise.resolve({ deletedCount: 0, freedBytes: 0, deletedKeys: [] as string[], errors: [] as string[] }),
      multipartUploads.length > 0
        ? batchAbortR2MultipartUploads(multipartUploads)
        : Promise.resolve({ abortedCount: 0, errors: [] as string[] }),
    ]);

    const errors = [...deleteRes.errors, ...abortRes.errors];

    return NextResponse.json({
      success: errors.length === 0,
      deletedCount: deleteRes.deletedCount,
      freedBytes: deleteRes.freedBytes,
      deletedKeys: deleteRes.deletedKeys,
      abortedCount: abortRes.abortedCount,
      errors,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
