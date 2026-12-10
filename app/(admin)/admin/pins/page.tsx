import { requireAdminUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { PinsManager, OnboardingPinItem } from "@/components/admin/pins-manager";
import { KeyRound } from "lucide-react";

export const dynamic = "force-dynamic";

const PINS_PAGE_SIZE = 20;

export default async function AdminPinsPage() {
  await requireAdminUser();
  const adminClient = createAdminClient();

  // Fetch Page 1 onboarding PINs
  const { data: pins, count, error } = await adminClient
    .from("onboarding_pins")
    .select("id, label, is_active, max_uses, times_used, expires_at, created_at", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(0, PINS_PAGE_SIZE - 1);

  if (error) {
    console.error("Failed to load onboarding pins:", error);
  }

  const totalCount = count || 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PINS_PAGE_SIZE));

  const initialPins: OnboardingPinItem[] = (pins || []).map((p) => {
    let displayLabel = p.label || "";
    let quotaBytes: number | null = null;
    let maxFiles: number | null = null;
    const qMatch = displayLabel.match(/\[quota:(\d+)\]/);
    if (qMatch) {
      quotaBytes = parseInt(qMatch[1], 10);
      displayLabel = displayLabel.replace(/\s*\[quota:\d+\]/, "").trim();
    }
    const fMatch = displayLabel.match(/\[files:(\d+)\]/);
    if (fMatch) {
      maxFiles = parseInt(fMatch[1], 10);
      displayLabel = displayLabel.replace(/\s*\[files:\d+\]/, "").trim();
    }
    return {
      id: p.id,
      label: displayLabel || null,
      quota_bytes: quotaBytes,
      max_files: maxFiles,
      is_active: Boolean(p.is_active),
      max_uses: Number(p.max_uses),
      times_used: Number(p.times_used),
      expires_at: p.expires_at,
      created_at: p.created_at,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 text-xs font-semibold uppercase tracking-wider mb-1">
          <KeyRound className="w-3.5 h-3.5" />
          <span>Access Grants</span>
        </div>
        <h1 className="text-2xl font-bold text-foreground tracking-tight">
          Fast-Track Onboarding PINs
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Create and manage 4-digit invitation PINs. All PINs are stored as Argon2id salted hashes and plaintexts are revealed only once.
        </p>
      </div>

      <PinsManager
        initialPins={initialPins}
        initialTotalCount={totalCount}
        initialTotalPages={totalPages}
      />
    </div>
  );
}
