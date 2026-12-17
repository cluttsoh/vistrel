import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { isFreshUploadPath } from "./paths";

export { isFreshUploadPath, isLibraryFilePath } from "./paths";

/**
 * Deletes files a browser just uploaded for a save that then failed.
 *
 * This runs with the service role, so it must never become a way for someone
 * (a contributor, a campus editor) to delete files they couldn't delete
 * themselves. Only paths shaped like a fresh upload are considered, and any
 * file a library graphic, the brand kit or an emergency message still points
 * at is kept. A caller can therefore only ever remove leftovers.
 */
export async function discardUploads(orgId: string, paths: (string | null | undefined)[]): Promise<void> {
  const candidates = [...new Set(paths.filter((p): p is string => typeof p === "string" && isFreshUploadPath(p, orgId)))];
  if (candidates.length === 0) return;
  const admin = createAdminClient();
  const [{ data: media }, { data: brand }, { data: alerts }] = await Promise.all([
    admin.from("media").select("storage_path").eq("org_id", orgId).in("storage_path", candidates),
    admin.from("brand_kits").select("logo_path").eq("org_id", orgId).in("logo_path", candidates),
    candidates.some((p) => p.startsWith(`${orgId}/emergency/`))
      ? admin.from("emergency_alerts").select("images").eq("org_id", orgId)
      : Promise.resolve({ data: [] as { images: unknown }[] }),
  ]);
  const used = new Set<string>();
  for (const r of media ?? []) used.add(r.storage_path as string);
  for (const r of brand ?? []) if (r.logo_path) used.add(r.logo_path as string);
  for (const a of alerts ?? []) {
    for (const img of Object.values((a.images ?? {}) as Record<string, { path?: unknown }>)) {
      if (typeof img?.path === "string") used.add(img.path);
    }
  }
  const gone = candidates.filter((p) => !used.has(p));
  if (gone.length) await admin.storage.from("media").remove(gone);
}
