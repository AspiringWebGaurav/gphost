import { redirect } from "next/navigation";
import { isAuthoritativeAdmin, requireApprovedUser } from "@/lib/auth/session";
import { listClassifiedR2ObjectsPage } from "@/lib/storage/maintenance";
import { listR2MultipartUploads } from "@/lib/storage/r2";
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

  const [initialPage, initialMultipartUploads] = await Promise.all([
    listClassifiedR2ObjectsPage({ maxKeys: 100 }).catch(() => ({
      objects: [],
      nextCursor: null,
      isTruncated: false,
    })),
    listR2MultipartUploads().catch(() => []),
  ]);
  const initialObjects = initialPage.objects;
  const initialTotalBytes = initialObjects.reduce((sum, obj) => sum + obj.size, 0);
  const initialMultipartBytes = initialMultipartUploads.reduce((sum, u) => sum + u.totalBytes, 0);

  return (
    <R2ExplorerView
      initialObjects={initialObjects}
      initialTotalBytes={initialTotalBytes}
      initialNextCursor={initialPage.nextCursor}
      initialHasMore={initialPage.isTruncated}
      initialMultipartUploads={initialMultipartUploads}
      initialMultipartBytes={initialMultipartBytes}
    />
  );
}
