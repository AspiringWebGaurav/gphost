import { redirect } from "next/navigation";
import { isAuthoritativeAdmin, requireApprovedUser } from "@/lib/auth/session";
import { listUserApiKeys } from "@/lib/auth/api-keys";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { ApiKeysManager } from "@/components/dashboard/settings/api-keys/api-keys-manager";
import { XurlSettingsCard } from "@/components/dashboard/settings/xurl/xurl-settings-card";
import { GdprComplianceCard } from "@/components/dashboard/settings/gdpr/gdpr-compliance-card";
import { MaintenanceModeCard } from "@/components/dashboard/maintenance-mode-card";
import { SettingsTabs, type SettingsTabId } from "@/components/dashboard/settings-tabs";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set<SettingsTabId>(["profile", "api-keys", "xurl", "privacy", "owner"]);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  let profile, user;
  try {
    const auth = await requireApprovedUser();
    profile = auth.profile;
    user = auth.user;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "UNAUTHENTICATED") {
      redirect("/login?next=/settings");
    }
    redirect("/access-gate");
  }

  // Pre-fetch active API keys on server to eliminate client mount network roundtrips
  const initialKeys = await listUserApiKeys(user.id).catch(() => []);
  const isOwner = isAuthoritativeAdmin(profile.email);
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const rawTab = resolvedSearchParams?.tab as SettingsTabId | undefined;
  const initialTab: SettingsTabId =
    rawTab && VALID_TABS.has(rawTab) && (rawTab !== "owner" || isOwner)
      ? rawTab
      : "profile";

  return (
    <SettingsTabs
      isOwner={isOwner}
      initialTab={initialTab}
      profileContent={
        <SettingsForm
          initialProfile={{
            email: profile.email,
            full_name: profile.full_name,
            avatar_url: profile.avatar_url,
            role: profile.role,
            status: profile.status,
            quota_bytes: profile.quota_bytes,
            can_create_permanent: profile.can_create_permanent,
            created_at: profile.created_at,
          }}
        />
      }
      apiKeysContent={<ApiKeysManager initialKeys={initialKeys} />}
      xurlContent={<XurlSettingsCard />}
      privacyContent={
        <GdprComplianceCard
          storageUsedBytes={profile.storage_used_bytes || 0}
          quotaBytes={profile.quota_bytes || 0}
          role={profile.role}
          memberSince={profile.created_at}
        />
      }
      ownerContent={isOwner ? <MaintenanceModeCard /> : null}
    />
  );
}
