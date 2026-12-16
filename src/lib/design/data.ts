import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SIZE, loadScreens } from "@/lib/content/data";
import { isHex } from "./color";
import { DEFAULT_BRAND, isFontKey, type Brand } from "./types";

export interface CanvasSize {
  /** "1080x1920" for one screen, "g:<group id>" for screens side by side */
  key: string;
  label: string;
  width: number;
  height: number;
  /** pixel width of each screen from left to right (one entry for a single screen) */
  partWidths: number[];
  partLabels: string[];
}

export interface BrandRow {
  display_name: string | null;
  tagline: string | null;
  color_primary: string;
  color_secondary: string;
  color_accent: string;
  color_dark: string;
  color_light: string;
  heading_font: string;
  body_font: string;
  logo_path: string | null;
}

export async function loadBrand(supabase: SupabaseClient, org: { id: string; name: string }): Promise<{ brand: Brand; saved: boolean }> {
  const { data } = await supabase
    .from("brand_kits")
    .select("display_name, tagline, color_primary, color_secondary, color_accent, color_dark, color_light, heading_font, body_font, logo_path")
    .eq("org_id", org.id)
    .maybeSingle<BrandRow>();
  return { brand: brandFromRow(data, org.name), saved: !!data };
}

export function brandFromRow(row: BrandRow | null, orgName: string): Brand {
  const pick = (v: string | undefined, d: string) => (isHex(v) ? v : d);
  return {
    name: row?.display_name?.trim() || orgName,
    tagline: row?.tagline ?? DEFAULT_BRAND.tagline,
    primary: pick(row?.color_primary, DEFAULT_BRAND.primary),
    secondary: pick(row?.color_secondary, DEFAULT_BRAND.secondary),
    accent: pick(row?.color_accent, DEFAULT_BRAND.accent),
    dark: pick(row?.color_dark, DEFAULT_BRAND.dark),
    light: pick(row?.color_light, DEFAULT_BRAND.light),
    headingFont: isFontKey(row?.heading_font) ? row.heading_font : DEFAULT_BRAND.headingFont,
    bodyFont: isFontKey(row?.body_font) ? row.body_font : DEFAULT_BRAND.bodyFont,
    logoPath: row?.logo_path ?? null,
  };
}

/**
 * Canvas sizes a design can be made for: one per distinct screen shape, plus
 * one wide canvas per group of screens hung side by side (same height).
 */
export async function loadCanvasSizes(supabase: SupabaseClient, orgId: string): Promise<CanvasSize[]> {
  const [screens, { data: groups }, { data: members }] = await Promise.all([
    loadScreens(supabase, orgId),
    supabase.from("panel_groups").select("id, name").eq("org_id", orgId).order("name"),
    supabase.from("panel_group_members").select("group_id, panel_id, position").eq("org_id", orgId).order("position"),
  ]);

  const sizes: CanvasSize[] = [];
  for (const s of screens) {
    const key = `${s.widthPx}x${s.heightPx}`;
    const found = sizes.find((z) => z.key === key);
    if (found) found.label = `${found.label.split(" (")[0]}, ${s.name} (${s.widthPx}×${s.heightPx})`;
    else sizes.push({ key, label: `${s.name} (${s.widthPx}×${s.heightPx})`, width: s.widthPx, height: s.heightPx, partWidths: [s.widthPx], partLabels: [s.name] });
  }

  for (const g of groups ?? []) {
    const parts = (members ?? [])
      .filter((m) => m.group_id === g.id)
      .map((m) => screens.find((s) => s.id === m.panel_id))
      .filter((s): s is NonNullable<typeof s> => !!s);
    if (parts.length < 2 || parts.some((p) => p.heightPx !== parts[0].heightPx)) continue;
    const width = parts.reduce((sum, p) => sum + p.widthPx, 0);
    sizes.push({
      key: `g:${g.id}`,
      label: `${g.name}: ${parts.length} screens side by side (${width}×${parts[0].heightPx})`,
      width,
      height: parts[0].heightPx,
      partWidths: parts.map((p) => p.widthPx),
      partLabels: parts.map((p) => p.name),
    });
  }

  if (sizes.length === 0) {
    sizes.push({
      key: `${DEFAULT_SIZE.widthPx}x${DEFAULT_SIZE.heightPx}`,
      label: `Portrait poster (${DEFAULT_SIZE.widthPx}×${DEFAULT_SIZE.heightPx})`,
      width: DEFAULT_SIZE.widthPx,
      height: DEFAULT_SIZE.heightPx,
      partWidths: [DEFAULT_SIZE.widthPx],
      partLabels: ["Poster"],
    });
  }
  return sizes;
}
