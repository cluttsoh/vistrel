"use server";

import { revalidatePath } from "next/cache";
import { queueScreenUpdate } from "@/lib/content/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

export interface NewMedia {
  slug: string;
  storagePath: string;
  kind: "image" | "video";
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
  durationMs: number | null;
  bytes: number;
  md5: string;
  title: string;
}

const MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4"]);

/** Records a file the browser already uploaded to the org's storage folder. */
export async function registerMedia(input: NewMedia): Promise<{ error?: string }> {
  const { supabase, org, userId, canUpload } = await loadOrg(input.slug);
  if (!canUpload) return { error: "You don't have permission to upload." };
  if (!input.storagePath.startsWith(`${org.id}/`) || input.storagePath.includes("..")) {
    return { error: "That file isn't in your library folder." };
  }
  if (!MIME.has(input.mimeType)) return { error: "Use JPG, PNG, WebP, GIF or MP4." };

  // RLS: members of this org only; uploaded_by must be the caller.
  const { error } = await supabase.from("media").insert({
    org_id: org.id,
    storage_path: input.storagePath,
    kind: input.kind,
    mime_type: input.mimeType,
    width_px: input.widthPx,
    height_px: input.heightPx,
    duration_ms: input.durationMs,
    bytes: input.bytes,
    md5: /^[a-f0-9]{32}$/.test(input.md5) ? input.md5 : null,
    title: input.title.trim().slice(0, 120) || null,
    uploaded_by: userId,
  });
  if (error) {
    // Don't leave an orphaned file behind.
    await createAdminClient().storage.from("media").remove([input.storagePath]);
    return { error: "The upload couldn't be saved. Please try again." };
  }
  revalidatePath(`/o/${input.slug}/library`);
  return {};
}

export async function renameMedia(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase } = await loadOrg(slug);
  const title = String(formData.get("title") ?? "").trim().slice(0, 120);
  const { error } = await supabase.from("media").update({ title: title || null }).eq("id", String(formData.get("id")));
  if (error) throw new Error("You don't have permission to rename this graphic.");
  revalidatePath(`/o/${slug}/library`);
}

export async function deleteMedia(formData: FormData) {
  const slug = String(formData.get("slug"));
  const id = String(formData.get("id"));
  const { supabase, org, userId } = await loadOrg(slug);

  const { count } = await supabase
    .from("playlist_items")
    .select("id", { count: "exact", head: true })
    .eq("media_id", id);

  // RLS decides: editors and up, or the contributor who uploaded it.
  const { data, error } = await supabase.from("media").delete().eq("id", id).select("storage_path").maybeSingle();
  if (error || !data) throw new Error("You don't have permission to delete this graphic.");

  // The row is gone (and its slides with it), so the file can go too.
  if (data.storage_path.startsWith(`${org.id}/`)) {
    await createAdminClient().storage.from("media").remove([data.storage_path]);
  }
  if (count) await queueScreenUpdate(org.id, "graphic deleted", userId);
  revalidatePath(`/o/${slug}/library`);
  revalidatePath(`/o/${slug}/playlists`);
}
