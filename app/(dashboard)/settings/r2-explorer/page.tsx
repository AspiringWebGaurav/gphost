import { redirect } from "next/navigation";
import { isAuthoritativeAdmin, requireApprovedUser } from "@/lib/auth/session";
import { listClassifiedR2Objects } from "@/lib/storage/maintenance";
import { R2ExplorerView } from "@/components/dashboard/r2-explorer-view";

export const dynamic = "force-dynamic";

export default async function R2ExplorerPage() {
  let profile;
  try {
    const auth = await requireApprovedUser();
    profile = auth.profile;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "UNAUTHENTICATED") {
      redirect("/login?next=/settings/r2-explorer");
    }
    redirect("/access-gate");
  }

  if (!isAuthoritativeAdmin(profile.email)) {
    redirect("/settings");
  }

  const initialObjects = await listClassifiedR2Objects().catch(() => []);
  const initialTotalBytes = initialObjects.reduce((sum, obj) => sum + obj.size, 0);

  return (
    <R2ExplorerView
      initialObjects={initialObjects}
      initialTotalBytes={initialTotalBytes}
    />
  );
}
