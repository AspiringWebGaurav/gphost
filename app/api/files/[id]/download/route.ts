import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { authenticateRequest } from "@/lib/auth/api-keys";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPresignedGetUrl } from "@/lib/storage/r2";
import { logFileEvent } from "@/lib/telemetry/events";

import { checkOwnerDownloadRateLimit } from "@/lib/redis/ratelimit";

export const dynamic = "force-dynamic";

const idSchema = z.string().uuid();

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authRes = await authenticateRequest(req, "files:read");
    if ("errorResponse" in authRes) return authRes.errorResponse;
    const { userId, profile } = authRes.auth;
    const user = { id: userId, email: profile.email };
    const { id: fileId } = await params;

    const parseId = idSchema.safeParse(fileId);
    if (!parseId.success) {
      return NextResponse.json({ error: "Invalid file ID format" }, { status: 400 });
    }

    // Anti-abuse rate limiting: max 3 per 6s, max 30 per min
    const rateLimitResult = await checkOwnerDownloadRateLimit(user.id, fileId);
    if (!rateLimitResult.success) {
      return NextResponse.json(
        {
          error: rateLimitResult.error || "Too many download requests. Please wait a moment.",
          code: "RATE_LIMITED",
          retryAfter: rateLimitResult.retryAfterSeconds || 3,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimitResult.retryAfterSeconds || 3),
          },
        }
      );
    }

    const adminClient = createAdminClient();

    const { data: file, error: fileErr } = await adminClient
      .from("files")
      .select("id, user_id, sanitized_name, r2_key, status, byte_size, mime_type")
      .eq("id", fileId)
      .single();

    if (fileErr || !file) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const isOwner = file.user_id === user.id;
    const isAdmin = profile.role === "admin";
    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: "Access denied: not file owner" }, { status: 403 });
    }

    if (file.status === "PURGED") {
      return NextResponse.json(
        { error: "File has been permanently purged from storage." },
        { status: 410 }
      );
    }

    // In-Process OTA Binary Guard: OTA binary containers cannot be downloaded via web UI
    const filenameLower = (file.sanitized_name || "").toLowerCase();
    const r2KeyLower = (file.r2_key || "").toLowerCase();
    const isBinaryContainer =
      filenameLower.endsWith(".bin") ||
      r2KeyLower.includes(".dynamic.ota/new") ||
      r2KeyLower.includes(".dynamic.ota/old");

    if (isBinaryContainer) {
      return NextResponse.json(
        {
          error: "Binary container downloads are disabled in the web UI. This OTA artifact is strictly consumed in-process by the application updater daemon.",
          code: "BINARY_DOWNLOAD_DISABLED",
        },
        { status: 403 }
      );
    }

    // Check if a specific historical version is requested
    const versionParam = req.nextUrl.searchParams.get("version");
    if (versionParam) {
      const vNum = parseInt(versionParam, 10);
      if (!isNaN(vNum) && vNum > 0) {
        const { data: vRecord } = await adminClient
          .from("file_versions")
          .select("id, version_number, r2_key, byte_size, metadata")
          .eq("file_id", fileId)
          .eq("version_number", vNum)
          .maybeSingle();

        if (vRecord) {
          const vMeta = (vRecord.metadata || {}) as Record<string, unknown>;
          const vFilename = (vMeta.filename as string) || file.sanitized_name;
          const vMime = (vMeta.mime_type as string) || file.mime_type;
          const downloadUrl = await createPresignedGetUrl(
            vRecord.r2_key,
            vFilename,
            50,
            vMime
          );
          after(async () => {
      await logFileEvent({ fileId: file.id, eventType: "download", req });
    });
          const shouldRedirect = req.nextUrl.searchParams.get("redirect") === "true";
          if (shouldRedirect) {
            return NextResponse.redirect(downloadUrl, { status: 302 });
          }
          return NextResponse.json({
            success: true,
            version: vRecord.version_number,
            downloadUrl,
            filename: vFilename,
            byte_size: vRecord.byte_size,
          });
        } else {
          return NextResponse.json(
            { error: `Version ${vNum} not found for this file` },
            { status: 404 }
          );
        }
      }
    }

    // Generate short-lived presigned download URL directly from Cloudflare R2 (50-second TTL)
    const downloadUrl = await createPresignedGetUrl(
      file.r2_key,
      file.sanitized_name,
      50,
      file.mime_type
    );
    after(async () => {
      await logFileEvent({ fileId: file.id, eventType: "download", req });
    });

    const shouldRedirect = req.nextUrl.searchParams.get("redirect") === "true";
    if (shouldRedirect) {
      return NextResponse.redirect(downloadUrl, { status: 302 });
    }

    return NextResponse.json({
      success: true,
      downloadUrl,
      filename: file.sanitized_name,
      byte_size: file.byte_size,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Internal Server Error";
    if (errorMsg === "UNAUTHENTICATED") {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (errorMsg.startsWith("ACCESS_DENIED")) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }
    console.error("Unhandled error in GET /api/files/[id]/download:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
