import Link from "next/link";
import { requireAdminUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { redis } from "@/lib/redis/client";
import {
  Users,
  HardDrive,
  FileBox,
  UserCheck,
  KeyRound,
  Globe,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { VercelQuotaCard } from "@/components/admin/vercel-quota-card";

export const dynamic = "force-dynamic";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

interface CachedAdminStats {
  users?: {
    total?: number;
    approved?: number;
    pending?: number;
  };
  storage?: {
    totalCommittedBytes?: number;
    totalReservedBytes?: number;
  };
  files?: {
    total?: number;
    active?: number;
  };
  onboarding?: {
    pendingRequests?: number;
    activePins?: number;
    totalPins?: number;
  };
  xurl?: {
    isQuotaCooldown?: boolean;
    isRateLimited?: boolean;
  };
}

export default async function AdminOverviewPage() {
  await requireAdminUser();
  const adminClient = createAdminClient();

  let totalUsers = 0;
  let approvedCount = 0;
  let pendingUsersCount = 0;
  let totalStorageUsed = 0;
  let totalReservedBytes = 0;
  let activeFilesCount = 0;
  let totalFilesCount = 0;
  let pendingRequests = 0;
  let activePins = 0;
  let totalPins = 0;
  let isQuotaCooldown = false;
  let isRateLimited = false;

  let cachedStats: CachedAdminStats | null = null;
  try {
    cachedStats = await redis.get<CachedAdminStats>("admin:dashboard:stats");
  } catch {}

  if (cachedStats?.users && cachedStats?.storage && cachedStats?.files && cachedStats?.onboarding) {
    totalUsers = Number(cachedStats.users.total || 0);
    approvedCount = Number(cachedStats.users.approved || 0);
    pendingUsersCount = Number(cachedStats.users.pending || 0);
    totalStorageUsed = Number(cachedStats.storage.totalCommittedBytes || 0);
    totalReservedBytes = Number(cachedStats.storage.totalReservedBytes || 0);
    activeFilesCount = Number(cachedStats.files.active || 0);
    totalFilesCount = Number(cachedStats.files.total || 0);
    pendingRequests = Number(cachedStats.onboarding.pendingRequests || 0);
    activePins = Number(cachedStats.onboarding.activePins || 0);
    isQuotaCooldown = Boolean(cachedStats.xurl?.isQuotaCooldown);
    isRateLimited = Boolean(cachedStats.xurl?.isRateLimited);

    if (typeof cachedStats.onboarding.totalPins === "number") {
      totalPins = cachedStats.onboarding.totalPins;
    } else {
      const { count } = await adminClient
        .from("onboarding_pins")
        .select("id", { count: "exact", head: true });
      totalPins = count || activePins;
    }
  } else {
    // Cache miss: use head:true count queries instead of transferring full rows into Node.js
    const [
      totalUsersRes,
      approvedUsersRes,
      pendingUsersRes,
      storageRes,
      activeFilesRes,
      totalFilesRes,
      pendingRequestsRes,
      activePinsRes,
      totalPinsRes,
      cooldownBreaker,
      ratelimitBreaker,
    ] = await Promise.all([
      adminClient.from("profiles").select("id", { count: "exact", head: true }),
      adminClient.from("profiles").select("id", { count: "exact", head: true }).eq("status", "approved"),
      adminClient.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending"),
      adminClient.from("profiles").select("storage_used_bytes, reserved_bytes"),
      adminClient.from("files").select("id", { count: "exact", head: true }).eq("status", "ACTIVE"),
      adminClient.from("files").select("id", { count: "exact", head: true }).neq("status", "PURGED"),
      adminClient.from("access_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
      adminClient.from("onboarding_pins").select("id", { count: "exact", head: true }).eq("is_active", true),
      adminClient.from("onboarding_pins").select("id", { count: "exact", head: true }),
      redis.get("circuit:xurl:cooldown"),
      redis.get("circuit:xurl:ratelimit"),
    ]);

    totalUsers = totalUsersRes.count || 0;
    approvedCount = approvedUsersRes.count || 0;
    pendingUsersCount = pendingUsersRes.count || 0;
    activeFilesCount = activeFilesRes.count || 0;
    totalFilesCount = totalFilesRes.count || 0;
    pendingRequests = pendingRequestsRes.count || 0;
    activePins = activePinsRes.count || 0;
    totalPins = totalPinsRes.count || 0;
    isQuotaCooldown = Boolean(cooldownBreaker);
    isRateLimited = Boolean(ratelimitBreaker);

    for (const p of storageRes.data || []) {
      totalStorageUsed += Number(p.storage_used_bytes || 0);
      totalReservedBytes += Number(p.reserved_bytes || 0);
    }
  }

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Overview Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground mb-2">
          Control Center Overview
        </h1>
        <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
          Authoritative oversight of registered users, storage allocations, access request pipeline, and third-party integrations.
        </p>
      </div>

      {/* Pending Access Requests Banner */}
      {pendingRequests > 0 && (
        <div className="p-4 sm:p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center flex-shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-foreground">
                {pendingRequests} Onboarding {pendingRequests === 1 ? "Request" : "Requests"} Pending Review
              </div>
              <div className="text-xs text-amber-800/80 dark:text-amber-300/80">
                New users waiting for account approval or rejection.
              </div>
            </div>
          </div>
          <Link
            href="/admin/requests"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition shadow-sm shadow-amber-500/20 self-start sm:self-auto cursor-pointer"
          >
            <span>Review Queue</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {/* Primary Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Metric 1: Users */}
        <div className="p-5 rounded-2xl bg-card border border-border text-card-foreground shadow-xs flex flex-col justify-between hover:border-border/80 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground mb-3">
            <span className="text-xs font-medium">Registered Users</span>
            <Users className="w-4 h-4 text-blue-500" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{totalUsers}</div>
            <div className="text-xs text-muted-foreground mt-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">{approvedCount} approved</span>
              {pendingUsersCount > 0 && ` • ${pendingUsersCount} pending`}
            </div>
          </div>
        </div>

        {/* Metric 2: Storage */}
        <div className="p-5 rounded-2xl bg-card border border-border text-card-foreground shadow-xs flex flex-col justify-between hover:border-border/80 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground mb-3">
            <span className="text-xs font-medium">Committed Storage</span>
            <HardDrive className="w-4 h-4 text-purple-500" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{formatBytes(totalStorageUsed)}</div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">
              {totalReservedBytes > 0
                ? `+ ${formatBytes(totalReservedBytes)} reserved`
                : "Zero in-flight reservations"}
            </div>
          </div>
        </div>

        {/* Metric 3: Active Files */}
        <div className="p-5 rounded-2xl bg-card border border-border text-card-foreground shadow-xs flex flex-col justify-between hover:border-border/80 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground mb-3">
            <span className="text-xs font-medium">Active File Objects</span>
            <FileBox className="w-4 h-4 text-emerald-500" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{activeFilesCount}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {totalFilesCount} total historical files
            </div>
          </div>
        </div>

        {/* Metric 4: Active PINs */}
        <div className="p-5 rounded-2xl bg-card border border-border text-card-foreground shadow-xs flex flex-col justify-between hover:border-border/80 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground mb-3">
            <span className="text-xs font-medium">Fast-Track PINs</span>
            <KeyRound className="w-4 h-4 text-amber-500" />
          </div>
          <div>
            <div className="text-2xl font-bold text-foreground">{activePins}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {totalPins} total created PINs
            </div>
          </div>
        </div>
      </div>

      {/* Vercel Hobby Free Quotas & Platform Optimization Card */}
      <VercelQuotaCard />

      {/* Integration & Health Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* XURL Status Card */}
        <div className="p-6 rounded-2xl bg-card border border-border text-card-foreground shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-500" />
              <span>XURL Integration Health</span>
            </h3>
            <Link
              href="/admin/xurl"
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 font-medium flex items-center gap-1 cursor-pointer"
            >
              <span>Inspect</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-muted/40 border border-border/80">
              <div className="text-muted-foreground mb-0.5">24h Quota Circuit Breaker</div>
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                {isQuotaCooldown ? (
                  <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Tripped (403)
                  </span>
                ) : (
                  <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Healthy
                  </span>
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-muted/40 border border-border/80">
              <div className="text-muted-foreground mb-0.5">60s Rate Limit Breaker</div>
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                {isRateLimited ? (
                  <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Throttled (429)
                  </span>
                ) : (
                  <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Normal
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Quick Operations Links */}
        <div className="p-6 rounded-2xl bg-card border border-border text-card-foreground shadow-xs space-y-3">
          <h3 className="text-base font-semibold text-foreground">Administrative Actions</h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Link
              href="/admin/users"
              className="p-3 rounded-xl bg-muted/40 hover:bg-muted border border-border/60 text-muted-foreground hover:text-foreground transition flex items-center justify-between cursor-pointer"
            >
              <span>Manage Quotas</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
            </Link>
            <Link
              href="/admin/pins"
              className="p-3 rounded-xl bg-muted/40 hover:bg-muted border border-border/60 text-muted-foreground hover:text-foreground transition flex items-center justify-between cursor-pointer"
            >
              <span>Create PIN</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
            </Link>
            <Link
              href="/admin/files"
              className="p-3 rounded-xl bg-muted/40 hover:bg-muted border border-border/60 text-muted-foreground hover:text-foreground transition flex items-center justify-between cursor-pointer"
            >
              <span>Global File Audit</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
            </Link>
            <Link
              href="/admin/activity"
              className="p-3 rounded-xl bg-muted/40 hover:bg-muted border border-border/60 text-muted-foreground hover:text-foreground transition flex items-center justify-between cursor-pointer"
            >
              <span>View Audit Logs</span>
              <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
