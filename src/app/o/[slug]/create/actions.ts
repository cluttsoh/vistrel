"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { countdownHtml } from "@/lib/design/countdown-html";
import { loadBrand, loadCanvasSizes } from "@/lib/design/data";
import { PACKS, shelfFor, TEMPLATES } from "@/lib/design/templates";
import type { DesignDoc, FontKey, WidgetLayer } from "@/lib/design/types";
import { fontFile } from "@/lib/design/widgets";
import { queueScreenUpdate } from "@/lib/content/data";
import { checkDoc } from "@/lib/design/validate";
import { isMoving } from "@/lib/design/motion";
import { createAdminClient } from "@/lib/supabase/admin";
import { discardUploads, isLibraryFilePath } from "@/lib/storage/discard";
import { loadOrg } from "@/lib/tenant";

export interface RenderedPart {
  part: number;
  label: string;
  storagePath: string;
  md5: string;
  bytes: number;
  widthPx: number;
  heightPx: number;
  /** a looping MP4 for designs with movement; a JPEG otherwise */
  kind?: "image" | "video";
  durationMs?: number;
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
const fontCache = new Map<FontKey, string | null>();

/** The widget font as base64, read from our own site's public folder. */
async function fontBase64(font: FontKey): Promise<string | null> {
  if (fontCache.has(font)) return fontCache.get(font)!;
  let out: string | null = null;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    if (host) {
      const res = await fetch(`${proto}://${host}${fontFile(font)}`);
      if (res.ok) out = Buffer.from(await res.arrayBuffer()).toString("base64");
    }
  } catch {
    out = null;
  }
  if (out) fontCache.set(font, out);
  return out;
}

/**
 * Writes each countdown's little web page for the panel and records it on the
 * layer. Anything the browser sent in `html` is thrown away first, so a design
 * can only ever point at a page we wrote into this organization's folder.
 * Returns false if a page couldn't be stored (the design still saves; the
 * panel then shows the countdown as it was at save time).
 */
async function writeCountdownPages(doc: DesignDoc, orgId: string, timeZone: string): Promise<boolean> {
  const admin = createAdminClient();
  let ok = true;
  for (const l of doc.layers) {
    if (l.kind !== "widget") continue;
    delete (l as WidgetLayer).html;
    if (l.widget !== "countdown" || l.hidden) continue;
    const html = countdownHtml(l, timeZone, await fontBase64(l.font));
    if (!html) continue;
    const body = Buffer.from(html, "utf8");
    const md5 = createHash("md5").update(body).digest("hex");
    const path = `${orgId}/widgets/${md5}.html`;
    const { error } = await admin.storage
      .from("media")
      .upload(path, body, { contentType: "text/html", upsert: true, cacheControl: "31536000" });
    if (error) {
      ok = false;
      continue;
    }
    l.html = { path, md5, bytes: body.length };
  }
  return ok;
}

export async function saveDesign(input: SaveDesignInput): Promise<{ id?: string; error?: string; warning?: string }> {
  const { supabase, org, userId, canUpload, homeCampusId, needsApproval } = await loadOrg(input.slug);
  const uploaded = input.parts.map((p) => p.storagePath).filter((p) => isLibraryFilePath(p, org.id));
  const fail = async (error: string) => {
    if (uploaded.length) await discardUploads(org.id, uploaded);
    return { error };
  };

  if (!canUpload) return fail("You don't have permission to make graphics.");
  const social = !!(input.doc && typeof input.doc === "object" && (input.doc as DesignDoc).series?.social);
  if (social ? input.parts.length !== 0 : input.parts.length < 1 || input.parts.length > 12) return fail("Nothing to save.");
  if (uploaded.length !== input.parts.length) return fail("An image isn't in your library folder.");
  const checked = checkDoc(input.doc, org.id, input.width, input.height);
  if (!checked.doc) return fail(checked.error ?? "The design couldn't be read.");
  const name = input.name.trim().slice(0, 120) || "Untitled design";
  for (const p of input.parts) {
    const video = p.kind === "video";
    if (video !== /\.mp4$/i.test(p.storagePath)) return fail("A saved file has the wrong type.");
    if (video && (!isMoving(checked.doc) || !(Number(p.durationMs) > 0 && Number(p.durationMs) <= 120_000))) return fail("The video is missing its length.");
  }
  const pagesOk = await writeCountdownPages(checked.doc, org.id, org.time_zone || "America/New_York");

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
    if ((!social && data.parts !== input.parts.length) || data.width_px !== input.width || data.height_px !== input.height) {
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
        parts: Math.max(1, input.parts.length),
        doc: checked.doc,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error || !data) return fail("The design couldn't be saved. Please try again.");
    designId = data.id as string;
  }

  // Sizes for sharing online keep only the design; they're downloaded, not sent to screens.
  if (social) {
    revalidatePath(`/o/${input.slug}/create`);
    return { id: designId };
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
    const video = p.kind === "video";
    const row = {
      storage_path: p.storagePath,
      kind: video ? ("video" as const) : ("image" as const),
      mime_type: video ? "video/mp4" : "image/jpeg",
      duration_ms: video ? Math.round(Number(p.durationMs)) : null,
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
        // Campus members' graphics belong to their campus; church-wide ones to the shared library.
        ...(homeCampusId ? { campus_id: homeCampusId } : {}),
      });
      if (error) return fail("The image couldn't be added to your library.");
    }
  }
  uploaded.length = 0; // saved: keep the new files

  if (oldFiles.length) await discardUploads(org.id, oldFiles);

  if (replaced.length) {
    const { count } = await supabase
      .from("playlist_items")
      .select("id", { count: "exact", head: true })
      .in("media_id", replaced);
    if (count) await queueScreenUpdate(org.id, "design updated", userId);
  }

  revalidatePath(`/o/${input.slug}/library`);
  revalidatePath(`/o/${input.slug}/create`);
  if (needsApproval) {
    return { id: designId, warning: "Saved. An editor approves it before it can go on screens." };
  }
  return pagesOk
    ? { id: designId }
    : { id: designId, warning: "Saved. The countdown will tick live on screens after one quick database update; until then it shows the number as of today." };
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
    // A copy starts its own life: it leaves the original's set.
    .insert({ ...src, doc: { ...(src.doc as DesignDoc), series: undefined }, name: `Copy of ${src.name}`.slice(0, 120), org_id: org.id, created_by: userId })
    .select("id")
    .single();
  if (error || !data) throw new Error("The copy couldn't be made.");
  revalidatePath(`/o/${slug}/create`);
  redirect(`/o/${slug}/create/${data.id}`);
}

/**
 * Adds every design of a seasonal pack to "Your designs" at one screen size,
 * in the church's colours. They go to the library when each is opened and
 * saved, after the church puts in its own times.
 */
export async function addPack(formData: FormData) {
  const slug = String(formData.get("slug"));
  const packId = String(formData.get("pack"));
  const sizeKey = String(formData.get("size"));
  const { supabase, org, userId, canUpload } = await loadOrg(slug);
  if (!canUpload) throw new Error("You don't have permission to make graphics.");
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new Error("That pack doesn't exist.");
  const [{ brand }, sizes] = await Promise.all([loadBrand(supabase, org), loadCanvasSizes(supabase, org.id)]);
  const size = sizes.find((s) => s.key === sizeKey) ?? sizes[0];
  const shelf = shelfFor(org.kind);
  const templates = TEMPLATES.filter((t) => t.pack === pack.id && t.shelves.includes(shelf));
  const rows = templates.map((t) => {
    const doc = t.build(size.width, size.height, brand, { timeZone: org.time_zone || undefined });
    if (size.partWidths.length > 1) doc.screens = size.partWidths.map((w, i) => ({ width: w, label: size.partLabels[i] }));
    return {
      org_id: org.id,
      name: t.name,
      template_id: t.id,
      width_px: size.width,
      height_px: size.height,
      parts: size.partWidths.length,
      doc,
      created_by: userId,
    };
  });
  if (rows.length) {
    const { error } = await supabase.from("designs").insert(rows);
    if (error) throw new Error("The pack couldn't be added. Please try again.");
  }
  revalidatePath(`/o/${slug}/create`);
  redirect(`/o/${slug}/create?added=${pack.id}`);
}
