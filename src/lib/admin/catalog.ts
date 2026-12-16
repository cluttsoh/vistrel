import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

// Panel product catalog: Vistrel-branded models and the OEM sources behind them.
// Both tables are service-only, so staff pages read them here after their own
// role check. Everything degrades to "not ready" until panel_catalog.sql is pasted.

export interface PanelSource {
  id: string;
  model_id: string;
  vendor_name: string;
  vendor_model: string;
  controller_platform: "novastar" | "huidu";
  controller_model: string | null;
  pixel_pitch_mm: number | null;
  width_px: number | null;
  height_px: number | null;
  viewable_width_mm: number | null;
  viewable_height_mm: number | null;
  diagonal_in: number | null;
  brightness_nits: string | null;
  max_power_w: number | null;
  weight_kg: number | null;
  surface: string | null;
  unit_cost_usd: number | null;
  cost_notes: string | null;
  specs: Record<string, string>;
  notes: string | null;
  is_current: boolean;
  created_at: string;
}

export interface PanelModel {
  id: string;
  code: string;
  name: string;
  line: string;
  tier: string | null;
  pitch_label: string | null;
  summary: string | null;
  status: "active" | "retired";
  sort_order: number;
}

export interface Inventory {
  total: number;
  inStock: number;
  assigned: number;
}

export interface CatalogModel extends PanelModel {
  current: PanelSource | null;
  sources: PanelSource[];
  inventory: Inventory;
}

export interface Catalog {
  /** False until panel_catalog.sql has been applied to the database. */
  dbReady: boolean;
  models: CatalogModel[];
  /** Registered panels that aren't linked to a catalog model yet. */
  unlinked: Inventory;
}

const SOURCE_COLUMNS =
  "id, model_id, vendor_name, vendor_model, controller_platform, controller_model, pixel_pitch_mm, width_px, height_px, " +
  "viewable_width_mm, viewable_height_mm, diagonal_in, brightness_nits, max_power_w, weight_kg, surface, unit_cost_usd, " +
  "cost_notes, specs, notes, is_current, created_at";

/** Missing table or column: the catalog migration hasn't been pasted yet. */
export function isCatalogMissing(error: { code?: string } | null | undefined): boolean {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error?.code ?? "");
}

function emptyInventory(): Inventory {
  return { total: 0, inStock: 0, assigned: 0 };
}

export async function loadCatalog(options: { includeRetired?: boolean } = {}): Promise<Catalog> {
  const admin = createAdminClient();
  let modelQuery = admin.from("panel_models").select("id, code, name, line, tier, pitch_label, summary, status, sort_order");
  if (!options.includeRetired) modelQuery = modelQuery.eq("status", "active");
  const [models, sources, panels] = await Promise.all([
    modelQuery.order("sort_order").order("name"),
    admin.from("panel_model_sources").select(SOURCE_COLUMNS).order("created_at"),
    admin.from("panels").select("model_id, org_id, serial_number"),
  ]);
  if (isCatalogMissing(models.error) || isCatalogMissing(sources.error) || isCatalogMissing(panels.error)) {
    return { dbReady: false, models: [], unlinked: emptyInventory() };
  }

  const counts = new Map<string, Inventory>();
  const unlinked = emptyInventory();
  for (const p of (panels.data ?? []) as { model_id: string | null; org_id: string | null; serial_number: string }[]) {
    // Demo churches' simulated screens aren't hardware.
    if (p.serial_number.startsWith("DEMO-")) continue;
    const inv = p.model_id ? counts.get(p.model_id) ?? emptyInventory() : unlinked;
    inv.total += 1;
    if (p.org_id) inv.assigned += 1;
    else inv.inStock += 1;
    if (p.model_id) counts.set(p.model_id, inv);
  }

  const all = (sources.data ?? []) as unknown as PanelSource[];
  return {
    dbReady: true,
    unlinked,
    models: ((models.data ?? []) as PanelModel[]).map((m) => {
      const mine = all.filter((s) => s.model_id === m.id);
      return { ...m, sources: mine, current: mine.find((s) => s.is_current) ?? null, inventory: counts.get(m.id) ?? emptyInventory() };
    }),
  };
}

/** The model and its current source, for filling in a registration. */
export async function loadModelForRegistration(modelId: string): Promise<{ model: PanelModel; source: PanelSource | null } | null> {
  const admin = createAdminClient();
  const { data: model, error } = await admin
    .from("panel_models")
    .select("id, code, name, line, tier, pitch_label, summary, status, sort_order")
    .eq("id", modelId)
    .maybeSingle();
  if (error || !model) return null;
  const { data: source } = await admin
    .from("panel_model_sources")
    .select(SOURCE_COLUMNS)
    .eq("model_id", modelId)
    .eq("is_current", true)
    .maybeSingle();
  return { model: model as PanelModel, source: (source as unknown as PanelSource | null) ?? null };
}

export async function loadSource(sourceId: string): Promise<PanelSource | null> {
  const { data } = await createAdminClient().from("panel_model_sources").select(SOURCE_COLUMNS).eq("id", sourceId).maybeSingle();
  return (data as unknown as PanelSource | null) ?? null;
}

/** "Vistrel Poster Pro P1.5 · VP-P15" */
export function modelLabel(m: Pick<PanelModel, "name" | "code">): string {
  return `${m.name} · ${m.code}`;
}

export function sourceLabel(s: Pick<PanelSource, "vendor_name" | "vendor_model">): string {
  return `${s.vendor_name} ${s.vendor_model}`;
}

export function controllerLabel(s: Pick<PanelSource, "controller_platform" | "controller_model">): string {
  const brand = s.controller_platform === "huidu" ? "Huidu" : "NovaStar";
  return s.controller_model ? `${brand} ${s.controller_model}` : brand;
}

export function sizeLabel(s: Pick<PanelSource, "width_px" | "height_px">): string | null {
  return s.width_px && s.height_px ? `${s.width_px}×${s.height_px}` : null;
}

export function money(value: number | null): string | null {
  return value == null ? null : `$${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** "Key: value" lines <-> specs object, for the free-form specs box. */
export function parseSpecLines(text: string): Record<string, string> {
  const specs: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim();
    if (key && value) specs[key.slice(0, 60)] = value.slice(0, 500);
  }
  return specs;
}

export function specLines(specs: Record<string, string> | null | undefined): string {
  return Object.entries(specs ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n");
}
