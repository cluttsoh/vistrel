"use server";

// Template library: packs Vistrel publishes to every church.
// Owners and support change packs; installers and read-only staff can look.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { writeStaffAudit } from "@/lib/admin/accounts";
import { PACK_LIST } from "@/lib/design/catalog";
import { brandFromRow, type BrandRow } from "@/lib/design/data";
import { cleanForLibrary, isCategory, libraryPaths, repath } from "@/lib/design/library";
import { isLibraryMissing } from "@/lib/design/library-load";
import { isMonthDay } from "@/lib/design/seasons";
import type { Season, Shelf } from "@/lib/design/templates";
import type { DesignDoc } from "@/lib/design/types";
import { createAdminClient } from "@/lib/supabase/admin";

const DB_UPDATE_NEEDED = "The template library needs its database update (template_library.sql). Paste it in Supabase > SQL Editor, then try again.";
const UUID = /^[0-9a-f-]{36}$/i;
const SHELVES: Shelf[] = ["church", "school", "business"];

function back(path: string, kind: "error" | "notice", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(message)}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function editor() {
  return requireStaff("platform_owner", "support");
}

function fail(error: { code?: string; message: string } | null, page: string): never {
  if (isLibraryMissing(error)) back(page, "error", DB_UPDATE_NEEDED);
  back(page, "error", error?.message ?? "Something went wrong. Please try again.");
}

/** The season from the pack form: any time, fixed dates, or around Easter. */
function readSeasonForm(f: FormData): Season | null | "bad" {
  const kind = str(f, "season_kind");
  if (kind === "anytime") return null;
  if (kind === "easter") {
    const before = Number(str(f, "easter_before"));
    const after = Number(str(f, "easter_after"));
    if (!Number.isInteger(before) || !Number.isInteger(after) || before < 0 || after < 0 || before > 120 || after > 120) return "bad";
    return { easter: [before, after] };
  }
  const pad = (v: string) => v.padStart(2, "0");
  const from = `${pad(str(f, "from_month"))}-${pad(str(f, "from_day"))}`;
  const to = `${pad(str(f, "to_month"))}-${pad(str(f, "to_day"))}`;
  if (!isMonthDay(from) || !isMonthDay(to)) return "bad";
  return { from, to };
}

// ---------------------------------------------------------------------------
// Built-in packs: hide, or change dates
// ---------------------------------------------------------------------------

export async function saveBuiltInPack(formData: FormData) {
  const { userId } = await editor();
  const key = str(formData, "key");
  const page = `/admin/library/${encodeURIComponent(key)}`;
  const pack = PACK_LIST.find((p) => p.id === key);
  if (!pack) back("/admin/library", "error", "That pack doesn't exist.");
  const hidden = formData.get("hidden") === "on";
  const kind = str(formData, "season_kind");
  let season: Season | null = null;
  if (kind !== "default") {
    const s = readSeasonForm(formData);
    if (s === "bad") back(page, "error", "Check the dates: pick a month and a day for both ends.");
    season = s;
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("library_pack_settings")
    .upsert({ pack_key: key, hidden, season, updated_by: userId, updated_at: new Date().toISOString() });
  if (error) fail(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.builtin_pack_updated", entityType: "library_pack", entityId: null, details: { key, hidden, season } }, admin);
  revalidatePath("/admin/library");
  back(page, "notice", hidden ? "Hidden from churches." : "Saved. Churches see the change on their next visit to Create.");
}

// ---------------------------------------------------------------------------
// Packs staff make
// ---------------------------------------------------------------------------

export async function createPack(formData: FormData) {
  const { userId } = await editor();
  const name = str(formData, "name").slice(0, 80);
  if (!name) back("/admin/library", "error", "Give the pack a name.");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("library_packs")
    .insert({ name, short_name: name.slice(0, 30), blurb: "", season: null, shelves: ["church"], published: false, created_by: userId })
    .select("id")
    .single();
  if (error || !data) fail(error, "/admin/library");
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.pack_created", entityType: "library_pack", entityId: data.id, details: { name } }, admin);
  redirect(`/admin/library/${data.id}?notice=${encodeURIComponent("Pack made. Add designs to it, then publish it.")}`);
}

export async function savePack(formData: FormData) {
  const { userId } = await editor();
  const id = str(formData, "id");
  if (!UUID.test(id)) back("/admin/library", "error", "That pack doesn't exist.");
  const page = `/admin/library/${id}`;
  const name = str(formData, "name").slice(0, 80);
  if (!name) back(page, "error", "Give the pack a name.");
  const season = readSeasonForm(formData);
  if (season === "bad") back(page, "error", "Check the dates: pick a month and a day for both ends.");
  const shelves = SHELVES.filter((s) => formData.get(`shelf_${s}`) === "on");
  if (!shelves.length) back(page, "error", "Pick at least one kind of customer to show it to.");
  const sort = Number(str(formData, "sort")) || 0;
  const admin = createAdminClient();
  const { error } = await admin
    .from("library_packs")
    .update({
      name,
      short_name: (str(formData, "short_name") || name).slice(0, 30),
      blurb: str(formData, "blurb").slice(0, 300),
      season,
      shelves,
      sort: Math.max(-999, Math.min(999, Math.round(sort))),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) fail(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.pack_updated", entityType: "library_pack", entityId: id, details: { name, season, shelves } }, admin);
  revalidatePath(page);
  back(page, "notice", "Saved.");
}

export async function setPublished(formData: FormData) {
  const { userId } = await editor();
  const id = str(formData, "id");
  if (!UUID.test(id)) back("/admin/library", "error", "That pack doesn't exist.");
  const page = `/admin/library/${id}`;
  const published = str(formData, "published") === "1";
  const admin = createAdminClient();
  if (published) {
    const { count } = await admin.from("library_items").select("id", { count: "exact", head: true }).eq("pack_id", id);
    if (!count) back(page, "error", "Add at least one design before publishing.");
  }
  const { error } = await admin.from("library_packs").update({ published, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) fail(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: published ? "library.pack_published" : "library.pack_unpublished", entityType: "library_pack", entityId: id }, admin);
  revalidatePath(page);
  back(page, "notice", published ? "Published. Every church sees it on Create while it's in season." : "Taken down. Churches keep any designs they already made from it.");
}

async function removeFiles(admin: ReturnType<typeof createAdminClient>, itemIds: string[]) {
  for (const id of itemIds) {
    const { data } = await admin.storage.from("media").list(`library/${id}`, { limit: 100 });
    const paths = (data ?? []).map((f) => `library/${id}/${f.name}`);
    if (paths.length) await admin.storage.from("media").remove(paths);
  }
}

export async function deletePack(formData: FormData) {
  const { userId } = await editor();
  const id = str(formData, "id");
  if (!UUID.test(id)) back("/admin/library", "error", "That pack doesn't exist.");
  const admin = createAdminClient();
  const { data: items } = await admin.from("library_items").select("id").eq("pack_id", id);
  const { error } = await admin.from("library_packs").delete().eq("id", id);
  if (error) fail(error, `/admin/library/${id}`);
  await removeFiles(admin, (items ?? []).map((i) => i.id));
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.pack_deleted", entityType: "library_pack", entityId: id }, admin);
  revalidatePath("/admin/library");
  back("/admin/library", "notice", "Pack deleted. Churches keep any designs they already made from it.");
}

// ---------------------------------------------------------------------------
// Designs in a pack
// ---------------------------------------------------------------------------

/**
 * Copies a church's design into a pack: the design, the brand kit it was made
 * in (so other churches' colours can replace it) and its pictures (copied
 * under library/, so the pack keeps working if the church deletes them).
 */
export async function addItem(formData: FormData) {
  const { userId } = await editor();
  const packId = str(formData, "pack");
  const designId = str(formData, "design");
  const page = `/admin/library/${packId}`;
  if (!UUID.test(packId) || !UUID.test(designId)) back(page, "error", "Pick a design to add.");
  if (formData.get("consent") !== "on") back(page, "error", "Tick the box to confirm the church is happy for us to share this design.");
  const admin = createAdminClient();

  const { data: design } = await admin.from("designs").select("id, org_id, name, doc").eq("id", designId).maybeSingle();
  if (!design) back(page, "error", "That design no longer exists.");
  const [{ data: org }, { data: kit }, { count }] = await Promise.all([
    admin.from("organizations").select("id, name").eq("id", design.org_id).maybeSingle(),
    admin
      .from("brand_kits")
      .select("display_name, tagline, color_primary, color_secondary, color_accent, color_dark, color_light, heading_font, body_font, logo_path")
      .eq("org_id", design.org_id)
      .maybeSingle<BrandRow>(),
    admin.from("library_items").select("id", { count: "exact", head: true }).eq("pack_id", packId),
  ]);
  const brand = brandFromRow(kit ?? null, org?.name ?? "");
  const sourceBrand = { ...brand, logoPath: null };

  const itemId = crypto.randomUUID();
  let doc = cleanForLibrary(design.doc as DesignDoc);
  const map = new Map<string, string>();
  let n = 0;
  for (const path of libraryPaths(doc)) {
    if (map.has(path) || !path.startsWith(`${design.org_id}/`) || path.includes("..")) continue;
    const ext = (path.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    const dest = `library/${itemId}/${n++}.${ext}`;
    const { error } = await admin.storage.from("media").copy(path, dest);
    if (error) back(page, "error", "A picture in that design couldn't be copied. Check it still opens in the church's editor.");
    map.set(path, dest);
  }
  doc = repath(doc, map);

  const name = (str(formData, "name") || design.name).slice(0, 120);
  const category = isCategory(str(formData, "category")) ? str(formData, "category") : "events";
  const { error } = await admin.from("library_items").insert({
    id: itemId,
    pack_id: packId,
    name,
    category,
    doc,
    source_brand: sourceBrand,
    recolor: formData.get("recolor") === "on",
    source_org_id: design.org_id,
    source_design_id: design.id,
    sort: (count ?? 0) + 1,
    created_by: userId,
  });
  if (error) {
    await removeFiles(admin, [itemId]);
    fail(error, page);
  }
  await writeStaffAudit({ orgId: design.org_id, actorId: userId, action: "library.design_added", entityType: "library_item", entityId: itemId, details: { packId, designId, name } }, admin);
  revalidatePath(page);
  back(page, "notice", `Added “${name}”.`);
}

export async function updateItem(formData: FormData) {
  const { userId } = await editor();
  const id = str(formData, "id");
  const packId = str(formData, "pack");
  const page = `/admin/library/${packId}`;
  if (!UUID.test(id) || !UUID.test(packId)) back(page, "error", "That design isn't in the library.");
  const name = str(formData, "name").slice(0, 120);
  if (!name) back(page, "error", "Give the design a name.");
  const admin = createAdminClient();
  const { error } = await admin
    .from("library_items")
    .update({ name, category: isCategory(str(formData, "category")) ? str(formData, "category") : "events", recolor: formData.get("recolor") === "on", sort: Math.round(Number(str(formData, "sort")) || 0) })
    .eq("id", id)
    .eq("pack_id", packId);
  if (error) fail(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.design_updated", entityType: "library_item", entityId: id, details: { name } }, admin);
  revalidatePath(page);
  back(page, "notice", "Saved.");
}

export async function removeItem(formData: FormData) {
  const { userId } = await editor();
  const id = str(formData, "id");
  const packId = str(formData, "pack");
  const page = `/admin/library/${packId}`;
  if (!UUID.test(id)) back(page, "error", "That design isn't in the library.");
  const admin = createAdminClient();
  const { error } = await admin.from("library_items").delete().eq("id", id).eq("pack_id", packId);
  if (error) fail(error, page);
  await removeFiles(admin, [id]);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "library.design_removed", entityType: "library_item", entityId: id }, admin);
  revalidatePath(page);
  back(page, "notice", "Removed from the pack. Churches keep any copies they already made.");
}
