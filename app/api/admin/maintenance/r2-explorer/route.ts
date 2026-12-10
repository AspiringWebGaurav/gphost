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
 * GET: Lists all objects in the Cloudflare R2 bucket cross-referenced with Supabase metadata.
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

    const objects = await listClassifiedR2Objects();
    const totalBytes = objects.reduce((sum, obj) => sum + obj.size, 0);

    return NextResponse.json({
      success: true,
      totalObjects: objects.length,
      totalBytes,
      objects,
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

    if (keys.length === 0) {
      return NextResponse.json(
        { success: false, error: "NO_KEYS_PROVIDED", message: "Select at least one R2 object to delete." },
        { status: 400 }
      );
    }

    const ipHash = hashClientIp(getClientIp(req.headers));
    const result = await batchDeleteR2Keys(keys, user.id, ipHash);

    return NextResponse.json({
      success: result.errors.length === 0,
      ...result,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
