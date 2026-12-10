import { NextRequest, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminOpRatelimit } from "@/lib/redis/ratelimit";

export const dynamic = "force-dynamic";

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
    const searchQuery = searchParams.get("q")?.trim() || "";
    const statusFilter = searchParams.get("status")?.trim() || "";
    const roleFilter = searchParams.get("role")?.trim() || "";

    const adminClient = createAdminClient();

    let query = adminClient
      .from("profiles")
      .select(
        "id, email, full_name, avatar_url, role, status, quota_bytes, storage_used_bytes, reserved_bytes, can_create_permanent, created_at",
        { count: "exact" }
      );

    if (searchQuery) {
      const safeQ = searchQuery.replace(/[,()]/g, "");
      query = query.or(`email.ilike.%${safeQ}%,full_name.ilike.%${safeQ}%`);
    }

    if (statusFilter && statusFilter !== "all") {
      query = query.eq("status", statusFilter);
    }

    if (roleFilter && roleFilter !== "all") {
      query = query.eq("role", roleFilter);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data: profiles, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("[Admin Users API] Query error:", error);
      return NextResponse.json({ success: false, error: "DATABASE_ERROR" }, { status: 500 });
    }

    const totalCount = count || 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    const formattedUsers = (profiles || []).map((p) => ({
      id: p.id,
      email: p.email,
      full_name: p.full_name,
      avatar_url: p.avatar_url,
      role: p.role as "user" | "admin",
      status: p.status as "pending" | "approved" | "rejected" | "revoked",
      quota_bytes: Number(p.quota_bytes),
      storage_used_bytes: Number(p.storage_used_bytes),
      reserved_bytes: Number(p.reserved_bytes),
      can_create_permanent: Boolean(p.can_create_permanent),
      created_at: p.created_at,
    }));

    return NextResponse.json(
      {
        success: true,
        users: formattedUsers,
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
    console.error("[Admin Users API] Error:", errorMsg);
    return NextResponse.json({ success: false, error: "INTERNAL_SERVER_ERROR" }, { status: 500 });
  }
}
