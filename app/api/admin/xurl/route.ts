import { NextRequest, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis/client";
import { adminOpRatelimit } from "@/lib/redis/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAdminUser();

    // Rate Limit
    const { success: allowed } = await adminOpRatelimit.limit(user.id);
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: "RATE_LIMITED", message: "Admin rate limit exceeded." },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10) || 20));
    const searchQuery = searchParams.get("q")?.trim() || "";
    const statusFilter = searchParams.get("status")?.trim() || "";

    const adminClient = createAdminClient();

    let mappingsQuery = adminClient
      .from("xurl_mappings")
      .select(
        "id, share_link_id, xurl_id, xurl_short_url, target_url, status, retry_count, last_error, created_at, updated_at",
        { count: "exact" }
      );

    if (searchQuery) {
      const safeQ = searchQuery.replace(/[,()]/g, "");
      mappingsQuery = mappingsQuery.or(
        `xurl_short_url.ilike.%${safeQ}%,last_error.ilike.%${safeQ}%`
      );
    }

    if (statusFilter && statusFilter !== "all") {
      mappingsQuery = mappingsQuery.eq("status", statusFilter);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const [isQuotaCooldown, isRateLimited, mappingsRes, countRes] = await Promise.all([
      redis.get("circuit:xurl:cooldown"),
      redis.get("circuit:xurl:ratelimit"),
      mappingsQuery.order("created_at", { ascending: false }).range(from, to),
      adminClient.from("xurl_mappings").select("id", { count: "exact", head: true }),
    ]);

    if (mappingsRes.error) {
      console.error("[Admin XURL API] Query error:", mappingsRes.error);
      return NextResponse.json({ success: false, error: "DATABASE_ERROR" }, { status: 500 });
    }

    const rawMappings = mappingsRes.data || [];
    let activeCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    const formattedMappings = rawMappings.map((m) => {
      if (m.status === "active") activeCount++;
      else if (m.status === "pending") pendingCount++;
      else if (m.status === "failed") failedCount++;

      return {
        id: m.id,
        share_link_id: m.share_link_id,
        status: m.status as "pending" | "active" | "failed",
        short_url: m.xurl_short_url ?? null,
        attempts: Number(m.retry_count ?? 0),
        last_error: m.last_error ?? null,
        created_at: m.created_at,
        updated_at: m.updated_at,
      };
    });

    const totalCount = mappingsRes.count || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return NextResponse.json(
      {
        success: true,
        circuitBreaker: {
          isQuotaCooldown: Boolean(isQuotaCooldown),
          isRateLimited: Boolean(isRateLimited),
        },
        stats: {
          totalMappings: countRes.count || 0,
          sampleActive: activeCount,
          samplePending: pendingCount,
          sampleFailed: failedCount,
        },
        mappings: formattedMappings,
        recentMappings: formattedMappings,
        page,
        pageSize,
        totalCount,
        totalPages,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=10, stale-while-revalidate=30",
        },
      }
    );
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Internal Server Error";
    if (errorMsg === "UNAUTHENTICATED") {
      return NextResponse.json({ success: false, error: "UNAUTHENTICATED" }, { status: 401 });
    }
    if (errorMsg.includes("FORBIDDEN")) {
      return NextResponse.json({ success: false, error: "FORBIDDEN" }, { status: 403 });
    }
    console.error("[Admin XURL API] Error:", errorMsg);
    return NextResponse.json({ success: false, error: "INTERNAL_SERVER_ERROR" }, { status: 500 });
  }
}
