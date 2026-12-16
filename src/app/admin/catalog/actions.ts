"use server";

// Panel catalog: Vistrel models and the OEM sources behind them.
// Owners and support edit models; only platform owners see or change costs.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeStaffAudit } from "@/lib/admin/accounts";
import { isCatalogMissing, parseSpecLines } from "@/lib/admin/catalog";

const DB_UPDATE_NEEDED = "The panel catalog needs its database update (panel_catalog.sql). Paste it in Supabase > SQL Editor, then try again.";

function back(path: string, kind: "error" | "notice", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(message)}`);
}

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function num(formData: FormData, key: string): number | null {
  const raw = str(formData, key).replace(/[$,]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function int(formData: FormData, key: string): number | null {
  const n = num(formData, key);
  return n == null ? null : Math.round(n);
}

function friendly(error: { code?: string; message: string }, page: string): never {
  if (isCatalogMissing(error)) back(page, "error", DB_UPDATE_NEEDED);
  if (error.code === "23505") back(page, "error", "That name or code is already used by another model.");
  if (error.code === "23514") back(page, "error", "Check the values: codes use capital letters, numbers and dashes; sizes are pixels.");
  back(page, "error", error.message);
}

// ---------------------------------------------------------------------------
// Models (the Vistrel names)
// ---------------------------------------------------------------------------

export async function saveModel(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = str(formData, "id");
  const page = id ? `/admin/catalog/${id}` : "/admin/catalog";
  const name = str(formData, "name");
  const code = str(formData, "code").toUpperCase().replace(/\s+/g, "-");
  if (!name || !code) back(page, "error", "A model needs a name and a code.");
  const values = {
    name,
    code,
    line: str(formData, "line") || "poster",
    tier: str(formData, "tier") || null,
    pitch_label: str(formData, "pitch_label") || null,
    summary: str(formData, "summary") || null,
    sort_order: int(formData, "sort_order") ?? 0,
    updated_at: new Date().toISOString(),
  };
  const admin = createAdminClient();
  const { data, error } = id
    ? await admin.from("panel_models").update(values).eq("id", id).select("id").single()
    : await admin.from("panel_models").insert(values).select("id").single();
  if (error) friendly(error, page);

  // Panels keep the model name as text for the church screens: keep it in step.
  if (id) await admin.from("panels").update({ model: name }).eq("model_id", id);
  await writeStaffAudit({ orgId: null, actorId: userId, action: id ? "catalog.model_update" : "catalog.model_create", entityType: "panel_models", entityId: data.id, details: { name, code } }, admin);
  revalidatePath("/admin/catalog");
  back(`/admin/catalog/${data.id}`, "notice", id ? "Saved." : `${name} added. Now add who builds it.`);
}

export async function setModelStatus(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const id = str(formData, "id");
  const status = str(formData, "status") === "retired" ? "retired" : "active";
  const admin = createAdminClient();
  const { error } = await admin.from("panel_models").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) friendly(error, `/admin/catalog/${id}`);
  await writeStaffAudit({ orgId: null, actorId: userId, action: `catalog.model_${status}`, entityType: "panel_models", entityId: id }, admin);
  revalidatePath("/admin/catalog");
  back(`/admin/catalog/${id}`, "notice", status === "retired" ? "Retired: it no longer shows when registering panels. Existing panels keep it." : "Back in the catalog.");
}

// ---------------------------------------------------------------------------
// Sources (who builds a model for us, staff only)
// ---------------------------------------------------------------------------

export async function saveSource(formData: FormData) {
  const { userId, staffRole } = await requireStaff("platform_owner", "support");
  const modelId = str(formData, "model_id");
  const id = str(formData, "id");
  const page = `/admin/catalog/${modelId}`;
  const vendorName = str(formData, "vendor_name");
  const vendorModel = str(formData, "vendor_model");
  if (!vendorName || !vendorModel) back(page, "error", "Add the vendor and their model number.");

  const values: Record<string, unknown> = {
    model_id: modelId,
    vendor_name: vendorName,
    vendor_model: vendorModel,
    controller_platform: str(formData, "controller_platform") === "huidu" ? "huidu" : "novastar",
    controller_model: str(formData, "controller_model") || null,
    pixel_pitch_mm: num(formData, "pixel_pitch_mm"),
    width_px: int(formData, "width_px"),
    height_px: int(formData, "height_px"),
    viewable_width_mm: int(formData, "viewable_width_mm"),
    viewable_height_mm: int(formData, "viewable_height_mm"),
    diagonal_in: num(formData, "diagonal_in"),
    brightness_nits: str(formData, "brightness_nits") || null,
    max_power_w: int(formData, "max_power_w"),
    weight_kg: num(formData, "weight_kg"),
    surface: str(formData, "surface") || null,
    specs: parseSpecLines(str(formData, "specs")),
    notes: str(formData, "notes") || null,
    updated_at: new Date().toISOString(),
  };
  // Costs are owner-only: support never sees the field, so never overwrite it.
  if (staffRole === "platform_owner") {
    values.unit_cost_usd = num(formData, "unit_cost_usd");
    values.cost_notes = str(formData, "cost_notes") || null;
  }

  const admin = createAdminClient();
  let sourceId = id;
  if (id) {
    const { error } = await admin.from("panel_model_sources").update(values).eq("id", id).eq("model_id", modelId);
    if (error) friendly(error, page);
  } else {
    // The first source of a model becomes its current one.
    const { count } = await admin.from("panel_model_sources").select("id", { count: "exact", head: true }).eq("model_id", modelId).eq("is_current", true);
    const { data, error } = await admin.from("panel_model_sources").insert({ ...values, is_current: (count ?? 0) === 0 }).select("id").single();
    if (error) friendly(error, page);
    sourceId = data.id;
  }
  await writeStaffAudit({ orgId: null, actorId: userId, action: id ? "catalog.source_update" : "catalog.source_create", entityType: "panel_model_sources", entityId: sourceId, details: { model_id: modelId, vendor: vendorName, vendor_model: vendorModel } }, admin);
  revalidatePath("/admin/catalog");
  back(page, "notice", id ? "Source saved." : "Source added.");
}

/** Switch supplier: new registrations use this source. Panels already registered keep theirs. */
export async function makeSourceCurrent(formData: FormData) {
  const { userId } = await requireStaff("platform_owner", "support");
  const modelId = str(formData, "model_id");
  const id = str(formData, "id");
  const page = `/admin/catalog/${modelId}`;
  const admin = createAdminClient();
  const { error: clearError } = await admin.from("panel_model_sources").update({ is_current: false }).eq("model_id", modelId).eq("is_current", true);
  if (clearError) friendly(clearError, page);
  const { error } = await admin.from("panel_model_sources").update({ is_current: true }).eq("id", id).eq("model_id", modelId);
  if (error) friendly(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "catalog.source_current", entityType: "panel_model_sources", entityId: id, details: { model_id: modelId } }, admin);
  revalidatePath("/admin/catalog");
  back(page, "notice", "New registrations of this model now use that source. Panels already registered keep theirs.");
}

export async function deleteSource(formData: FormData) {
  const { userId } = await requireStaff("platform_owner");
  const modelId = str(formData, "model_id");
  const id = str(formData, "id");
  const page = `/admin/catalog/${modelId}`;
  const admin = createAdminClient();
  const { count } = await admin.from("panels").select("id", { count: "exact", head: true }).eq("model_source_id", id);
  if ((count ?? 0) > 0) back(page, "error", `${count} registered panel${count === 1 ? " is" : "s are"} built by this source, so it stays for the record. Make another source current instead.`);
  const { error } = await admin.from("panel_model_sources").delete().eq("id", id).eq("model_id", modelId);
  if (error) friendly(error, page);
  await writeStaffAudit({ orgId: null, actorId: userId, action: "catalog.source_delete", entityType: "panel_model_sources", entityId: id, details: { model_id: modelId } }, admin);
  revalidatePath("/admin/catalog");
  back(page, "notice", "Source removed.");
}
