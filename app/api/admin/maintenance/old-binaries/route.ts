import { NextRequest, NextResponse } from "next/server";
import { isAuthoritativeAdmin, requireAdminUser } from "@/lib/auth/session";
import { adminOpRatelimit } from "@/lib/redis/ratelimit";
import { getClientIp, hashClientIp } from "@/lib/security/ip";
import { batchDeleteR2Keys, listClassifiedR2Objects } from "@/lib/storage/maintenance";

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
 * GET: Dry-run scan for outdated binaries in `*.dynamic.ota/old/` across all apps.
 * Strictly excludes `base/`, `base-android/`, `new/` (latest), and regular hosted files.
 */
export async function GET() {
  try {
    const { user } = await requireAdminUser();
    if (!isAuthoritativeAdmin(user.email)) {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }

    const { success: allowed } = await adminOpRatelimit.limit(user.id);
    if (!allowed) {
      return NextResponse.json({ success: false, error: "RATE_LIMITED" }, { status: 429 });
    }

    const allObjects = await listClassifiedR2Objects();
    const oldBinaries = allObjects.filter((obj) => obj.isOldBinary);
    const protectedItems = allObjects.filter((obj) => obj.isProtected);
    const totalBytes = oldBinaries.reduce((sum, item) => sum + item.size, 0);
    const protectedBytes = protectedItems.reduce((sum, item) => sum + item.size, 0);

    const byApp: Record<string, { count: number; bytes: number }> = {};
    for (const item of oldBinaries) {
      const app = item.appName || "other";
      if (!byApp[app]) byApp[app] = { count: 0, bytes: 0 };
      byApp[app].count += 1;
      byApp[app].bytes += item.size;
    }

    return NextResponse.json({
      success: true,
      count: oldBinaries.length,
      totalBytes,
      byApp,
      items: oldBinaries,
      protectedCount: protectedItems.length,
      protectedBytes,
      protectedItems,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

/**
 * POST: Deletes outdated binaries in `*.dynamic.ota/old/` while keeping `base/`, `new/`, and hosted files.
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdminUser();
    if (!isAuthoritativeAdmin(user.email)) {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }

    const { success: allowed } = await adminOpRatelimit.limit(user.id);
    if (!allowed) {
      return NextResponse.json({ success: false, error: "RATE_LIMITED" }, { status: 429 });
    }

    const allObjects = await listClassifiedR2Objects();
    const validOldKeys = new Set(allObjects.filter((o) => o.isOldBinary).map((o) => o.key));

    const body = await req.json().catch(() => ({}));
    const requestedKeys: string[] = Array.isArray(body?.keys)
      ? body.keys.filter((k: unknown): k is string => typeof k === "string" && validOldKeys.has(k))
      : Array.from(validOldKeys);

    if (requestedKeys.length === 0) {
      return NextResponse.json({
        success: true,
        deletedCount: 0,
        freedBytes: 0,
        deletedKeys: [],
        errors: [],
      });
    }

    const knownSizes = new Map<string, number>();
    for (const obj of allObjects) {
      if (validOldKeys.has(obj.key)) {
        knownSizes.set(obj.key, obj.size);
      }
    }

    const ipHash = hashClientIp(getClientIp(req.headers));
    const result = await batchDeleteR2Keys(requestedKeys, user.id, ipHash, knownSizes);

    return NextResponse.json({
      success: result.errors.length === 0,
      ...result,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
