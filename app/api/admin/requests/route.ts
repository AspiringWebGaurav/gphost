import { NextRequest, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminOpRatelimit } from "@/lib/redis/ratelimit";

export const dynamic = "force-dynamic";

interface RawAccessRequestDb {
  id: string;
  user_id: string;
  status: string;
  created_at: string;
  reason: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  profiles?:
    | { email: string; full_name: string | null }
    | { email: string; full_name: string | null }[]
    | null;
}

export async function GET(req: NextRequest) {
  try {
    const { user: adminUser } = await requireAdminUser();

    const { success: allowed } = await adminOpRatelimit.limit(adminUser.id);
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: "RATE_LIMITED", message: "Admin rate limit exceeded." },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get("pageSize") || "20", 10) || 20));
    const tab = searchParams.get("tab") === "history" ? "history" : "pending";
    const searchQuery = searchParams.get("q")?.trim() || "";

    const adminClient = createAdminClient();

    let matchingUserIds: string[] | null = null;
    if (searchQuery) {
      const safeQ = searchQuery.replace(/[,()]/g, "");
      const { data: matchedProfiles } = await adminClient
        .from("profiles")
        .select("id")
        .or(`email.ilike.%${safeQ}%,full_name.ilike.%${safeQ}%`)
        .limit(200);
      matchingUserIds = (matchedProfiles || []).map((p) => p.id);
      if (matchingUserIds.length === 0) {
        return NextResponse.json(
          {
            success: true,
            requests: [],
            page,
            pageSize,
            totalCount: 0,
            totalPages: 1,
          },
          {
            headers: {
              "Cache-Control": "private, max-age=10, stale-while-revalidate=30",
            },
          }
        );
      }
    }

    let query = adminClient
      .from("access_requests")
      .select(
        `
        id,
        user_id,
        status,
        created_at,
        reason,
        reviewed_at,
        rejection_reason,
        profiles:user_id (email, full_name)
      `,
        { count: "exact" }
      );

    if (tab === "pending") {
      query = query.eq("status", "pending");
    } else {
      query = query.neq("status", "pending");
    }

    if (matchingUserIds) {
      query = query.in("user_id", matchingUserIds);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data: rawRequests, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("[Admin Requests API] Query error:", error);
      return NextResponse.json({ success: false, error: "DATABASE_ERROR" }, { status: 500 });
    }

    const formattedRequests = ((rawRequests as unknown as RawAccessRequestDb[]) || []).map((r) => {
      const profile = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
      return {
        id: r.id,
        user_id: r.user_id,
        email: profile?.email || "Unknown",
        full_name: profile?.full_name || null,
        status: r.status as "pending" | "approved" | "rejected",
        requested_at: r.created_at || new Date().toISOString(),
        notes: r.reason || null,
        reviewed_at: r.reviewed_at,
        rejection_reason: r.rejection_reason,
      };
    });

    const totalCount = count || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return NextResponse.json(
      {
        success: true,
        requests: formattedRequests,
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
    console.error("[Admin Requests API] Error:", errorMsg);
    return NextResponse.json({ success: false, error: "INTERNAL_SERVER_ERROR" }, { status: 500 });
  }
}
