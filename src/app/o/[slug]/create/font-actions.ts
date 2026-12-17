"use server";

import { signPaths } from "@/lib/content/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

export interface CustomFont {
  /** "c:<id>", used as the font of a text item */
  key: `c:${string}`;
  label: string;
  url: string;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Records a font file the browser just uploaded into the church's fonts
 * folder, so everyone at the church can use it in designs.
 */
export async function addFont(input: { slug: string; path: string; name: string }): Promise<{ font?: CustomFont; error?: string }> {
  const { supabase, org, userId, canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "Adding fonts needs a contributor role or higher." };
  if (!new RegExp(`^${org.id}/fonts/${UUID}\\.(woff2|woff|ttf|otf)$`, "i").test(input.path)) return { error: "That file isn't in your fonts folder." };
  const label = input.name.replace(/\.(woff2|woff|ttf|otf)$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Your font";
  const { data, error } = await createAdminClient()
    .from("design_assets")
    .insert({ org_id: org.id, kind: "font", status: "ready", storage_path: input.path, title: label, created_by: userId })
    .select("id")
    .single();
  if (error || !data) return { error: "The font couldn't be saved. If this keeps happening, ask your Vistrel team to run the latest database update." };
  const url = (await signPaths(supabase, [input.path])).get(input.path);
  if (!url) return { error: "The font couldn't be opened." };
  return { font: { key: `c:${data.id as string}`, label, url } };
}
