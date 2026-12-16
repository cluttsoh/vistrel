"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { queueScreenUpdate } from "@/lib/content/data";
import { checkDoc, ownPath } from "@/lib/design/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadOrg } from "@/lib/tenant";

export interface RenderedPart {
  part: number;
  label: string;
  storagePath: string;
  md5: string;
  bytes: number;
  widthPx: number;
  heightPx: number;
}

export interface SaveDesignInput {
  slug: string;
  designId: string | null;
  name: string;
  templateId: string | null;
  width: number;
  height: number;
  doc: unknown;
  parts: RenderedPart[];
}

/**
 * Saves the design and the images the browser rendered from it. Each image is
 * a normal library graphic, so playlists and schedules pick it up unchanged.
 * Saving again replaces the images in place: screens that show them update.
 */
export async function saveDesign(input: SaveDesignInput): Promise<{ id?: string; error?: string }> {
  const { supabase, org, userId, canUpload } = await loadOrg(input.slug);
  const admin = createAdminClient();
  const uploaded = input.parts.map((p) => p.storagePath).filter((p) => ownPath(p, org.id));
  const fail = async (error: string) => {
    if (uploaded.length) await admin.storage.from("media").remove(uploaded);
    return { error };
  };

  if (!canUpload) return fail("You don't have permission to make graphics.");
  if (input.parts.length < 1 || input.parts.length > 12) return fail("Nothing to save.");
  if (uploaded.length !== input.parts.length) return fail("An image isn't in your library folder.");
  const checked = checkDoc(input.doc, org.id, input.width, input.height);
  if (!checked.doc) return fail(checked.error ?? "The design couldn't be read.");
  const name = input.name.trim().slice(0, 120) || "Untitled design";

  // 1. The design itself (RLS: members create; editors or the maker change it).
  let designId = input.designId;
  if (designId) {
    const { data, error } = await supabase
      .from("designs")
      .update({ name, doc: checked.doc })
      .eq("id", designId)
      .eq("org_id", org.id)
      .select("id, parts, width_px, height_px")
      .maybeSingle();
    if (error || !data) return fail("You can't change this design. Ask an editor, or save a copy.");
    if (data.parts !== input.parts.length || data.width_px !== input.width || data.height_px !== input.height) {
      return fail("The design size doesn't match.");
    }
  } else {
    const { data, error } = await supabase
      .from("designs")
      .insert({
        org_id: org.id,
        name,
        template_id: input.templateId?.slice(0, 60) ?? null,
        width_px: input.width,
        height_px: input.height,
        parts: input.parts.length,
        doc: checked.doc,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error || !data) return fail("The design couldn't be saved. Please try again.");
    designId = data.id as string;
  }

  // 2. One library image per screen, replaced in place on later saves.
  const { data: existing } = await supabase
    .from("media")
    .select("id, storage_path, design_part")
    .eq("design_id", designId);
  const oldFiles: string[] = [];
  const replaced: string[] = [];
  for (const p of input.parts) {
    const title = input.parts.length > 1 ? `${name} (${p.part + 1} of ${input.parts.length}, ${p.label})`.slice(0, 120) : name;
    const row = {
      storage_path: p.storagePath,
      kind: "image" as const,
      mime_type: "image/jpeg",
      width_px: p.widthPx,
      height_px: p.heightPx,
      bytes: p.bytes,
      md5: /^[a-f0-9]{32}$/.test(p.md5) ? p.md5 : null,
      title,
    };
    const prev = (existing ?? []).find((m) => m.design_part === p.part);
    if (prev) {
      const { error } = await supabase.from("media").update(row).eq("id", prev.id);
      if (error) return fail("The image couldn't be updated. Ask an editor to save this design.");
      oldFiles.push(prev.storage_path);
      replaced.push(prev.id);
    } else {
      const { error } = await supabase.from("media").insert({
        ...row,
        org_id: org.id,
        uploaded_by: userId,
        design_id: designId,
        design_part: p.part,
      });
      if (error) return fail("The image couldn't be added to your library.");
    }
  }
  uploaded.length = 0; // saved: keep the new files

  const stale = oldFiles.filter((f) => ownPath(f, org.id));
  if (stale.length) await admin.storage.from("media").remove(stale);

  if (replaced.length) {
    const { count } = await supabase
      .from("playlist_items")
      .select("id", { count: "exact", head: true })
      .in("media_id", replaced);
    if (count) await queueScreenUpdate(org.id, "design updated", userId);
  }

  revalidatePath(`/o/${input.slug}/library`);
  revalidatePath(`/o/${input.slug}/create`);
  return { id: designId };
}

export async function deleteDesign(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org } = await loadOrg(slug);
  // The images stay in the library; they just can't be edited as a design any more.
  const { data, error } = await supabase
    .from("designs")
    .delete()
    .eq("id", String(formData.get("id")))
    .eq("org_id", org.id)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("You don't have permission to delete this design.");
  revalidatePath(`/o/${slug}/create`);
  revalidatePath(`/o/${slug}/library`);
}

export async function duplicateDesign(formData: FormData) {
  const slug = String(formData.get("slug"));
  const { supabase, org, userId, canUpload } = await loadOrg(slug);
  if (!canUpload) throw new Error("You don't have permission to make graphics.");
  const { data: src } = await supabase
    .from("designs")
    .select("name, template_id, width_px, height_px, parts, doc")
    .eq("id", String(formData.get("id")))
    .eq("org_id", org.id)
    .maybeSingle();
  if (!src) throw new Error("That design is gone.");
  const { data, error } = await supabase
    .from("designs")
    .insert({ ...src, name: `Copy of ${src.name}`.slice(0, 120), org_id: org.id, created_by: userId })
    .select("id")
    .single();
  if (error || !data) throw new Error("The copy couldn't be made.");
  revalidatePath(`/o/${slug}/create`);
  redirect(`/o/${slug}/create/${data.id}`);
}
