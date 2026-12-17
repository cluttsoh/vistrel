import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { signPaths } from "@/lib/content/data";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CustomFontKey } from "./types";

/** The church's uploaded fonts with signed URLs, newest first. Empty before the fonts update. */
export async function loadCustomFonts(supabase: SupabaseClient, orgId: string): Promise<{ key: CustomFontKey; label: string; url: string }[]> {
  const { data } = await createAdminClient()
    .from("design_assets")
    .select("id, storage_path, title")
    .eq("org_id", orgId)
    .eq("kind", "font")
    .eq("status", "ready")
    .order("created_at", { ascending: false })
    .limit(40);
  const rows = (data ?? []).filter((r) => r.storage_path);
  const urls = await signPaths(supabase, rows.map((r) => r.storage_path as string));
  return rows
    .filter((r) => urls.get(r.storage_path as string))
    .map((r) => ({ key: `c:${r.id as string}` as CustomFontKey, label: (r.title as string | null) ?? "Your font", url: urls.get(r.storage_path as string)! }));
}
