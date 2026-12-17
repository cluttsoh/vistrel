/**
 * Packs Vistrel publishes from Admin. A staff member makes a design in the
 * normal editor (in the demo church, or a church that agreed to share one)
 * and adds it to a pack. The design is stored once, at the size it was made,
 * with the brand kit it was made in. For each church it is then:
 *
 * - recoloured: any colour that was the maker's brand colour becomes the
 *   church's matching brand colour (optional per design; seasonal looks with
 *   their own palette keep it), and brand fonts follow the same way;
 * - renamed: the maker's church name becomes this church's name;
 * - resized to the church's screen or wall with the series-kit resizer.
 *
 * The logo is already a placeholder in every design ({type:"logo"}), so each
 * church's own logo drops in. Plain TypeScript, no server imports.
 */
import { packTemplates } from "./catalog";
import { resizeDoc } from "./resize";
import { isMonthDay } from "./seasons";
import type { Pack, Season, Shelf, Template, TemplateCategory } from "./templates";
import { CATEGORIES } from "./templates";
import type { Brand, DesignDoc, Layer } from "./types";
import { docPaths, isCustomFontKey, isFontKey } from "./types";

export interface LibraryPack {
  id: string; // uuid
  name: string;
  short: string;
  blurb: string;
  season: Season | null;
  shelves: Shelf[];
  published: boolean;
  sort: number;
}

export interface LibraryItem {
  id: string; // uuid
  packId: string;
  name: string;
  category: TemplateCategory;
  doc: DesignDoc;
  /** the brand kit the design was made in, for recolouring */
  sourceBrand: Brand | null;
  recolor: boolean;
  sort: number;
}

/** Staff settings for a built-in pack: hide it, or move its dates. */
export interface PackSetting {
  packKey: string;
  hidden: boolean;
  season: Season | null;
}

export const LIB_TEMPLATE = "lib:";
export const LIB_PACK = "p:";

export function isLibraryTemplateId(id: string | null | undefined): id is string {
  return typeof id === "string" && id.startsWith(LIB_TEMPLATE) && /^lib:[0-9a-f-]{36}$/i.test(id);
}

/** Reads a season from the database (jsonb), dropping anything malformed. */
export function readSeason(v: unknown): Season | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (isMonthDay(r.from) && isMonthDay(r.to)) return { from: r.from, to: r.to };
  if (Array.isArray(r.easter) && r.easter.length === 2) {
    const [a, b] = r.easter.map(Number);
    if (Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a <= 120 && b <= 120) return { easter: [a, b] };
  }
  return null;
}

export function isCategory(v: unknown): v is TemplateCategory {
  return typeof v === "string" && CATEGORIES.some((c) => c.id === v);
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The maker's brand kit as stored with a library design (null if unusable). */
export function readBrand(v: unknown): Brand | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const colors = ["primary", "secondary", "accent", "dark", "light"] as const;
  if (!colors.every((k) => typeof r[k] === "string" && HEX.test(r[k] as string))) return null;
  return {
    name: typeof r.name === "string" ? r.name.slice(0, 120) : "",
    tagline: typeof r.tagline === "string" ? r.tagline.slice(0, 200) : "",
    primary: r.primary as string,
    secondary: r.secondary as string,
    accent: r.accent as string,
    dark: r.dark as string,
    light: r.light as string,
    headingFont: isFontKey(r.headingFont) ? r.headingFont : "fraunces",
    bodyFont: isFontKey(r.bodyFont) ? r.bodyFont : "inter",
    logoPath: null,
  };
}
const norm = (c: string) => c.trim().toUpperCase();

/** Maps the maker's brand colours to the church's, exact matches only. */
export function colorMap(from: Brand, to: Brand): Map<string, string> {
  const m = new Map<string, string>();
  for (const k of ["primary", "secondary", "accent", "dark", "light"] as const) {
    if (HEX.test(from[k]) && HEX.test(to[k]) && !m.has(norm(from[k]))) m.set(norm(from[k]), to[k]);
  }
  return m;
}

function swapColors<T>(value: T, map: Map<string, string>): T {
  if (typeof value === "string") return (map.get(norm(value)) ?? value) as T;
  if (Array.isArray(value)) return value.map((v) => swapColors(v, map)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = k === "text" || k === "id" || k === "link" || k === "path" ? v : swapColors(v, map);
    return out as T;
  }
  return value;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strips what only made sense in the maker's own church. */
export function cleanForLibrary(doc: DesignDoc): DesignDoc {
  const d = structuredClone(doc);
  delete d.series;
  delete d.screens;
  d.layers = d.layers.map((l) => {
    const c = { ...l } as Layer & { html?: unknown };
    delete c.link;
    if (c.kind === "widget") delete c.html;
    return c as Layer;
  });
  return d;
}

/** Every library picture a stored design uses (they live under library/). */
export function libraryPaths(doc: DesignDoc): string[] {
  return docPaths(doc);
}

/** Points pictures at new paths (e.g. the church's own copies). */
export function repath(doc: DesignDoc, map: Map<string, string>): DesignDoc {
  if (doc.photo && map.has(doc.photo.path)) doc.photo = { ...doc.photo, path: map.get(doc.photo.path)! };
  const poster = doc.photo?.video?.poster;
  if (doc.photo?.video && poster && map.has(poster)) doc.photo = { ...doc.photo, video: { ...doc.photo.video, poster: map.get(poster)! } };
  for (const l of doc.layers) if (l.kind === "image" && l.src.type === "media" && map.has(l.src.path)) l.src = { type: "media", path: map.get(l.src.path)! };
  return doc;
}

/** One stored design, made for this church at this size. */
export function instantiate(item: Pick<LibraryItem, "doc" | "sourceBrand" | "recolor">, W: number, H: number, brand: Brand, partWidths?: number[]): DesignDoc {
  let doc = cleanForLibrary(item.doc);
  const src = item.sourceBrand;
  if (src) {
    if (item.recolor) {
      doc = swapColors(doc, colorMap(src, brand));
      for (const l of doc.layers) {
        if (l.kind !== "text" && l.kind !== "widget") continue;
        if (l.font === src.headingFont && isFontKey(brand.headingFont)) l.font = brand.headingFont;
        else if (l.font === src.bodyFont && isFontKey(brand.bodyFont)) l.font = brand.bodyFont;
      }
    }
    const name = src.name?.trim();
    if (name && name !== brand.name) {
      const re = new RegExp(escapeRe(name), "gi");
      for (const l of doc.layers) if (l.kind === "text") l.text = l.text.replace(re, brand.name);
    }
  }
  // Fonts the maker's church uploaded aren't available to other churches.
  for (const l of doc.layers) if ((l.kind === "text" || l.kind === "widget") && isCustomFontKey(l.font)) l.font = brand.headingFont;
  if (doc.width !== W || doc.height !== H) {
    const parts = partWidths && partWidths.length ? partWidths : [W];
    doc = resizeDoc(doc, { width: W, height: H, partWidths: parts, partLabels: parts.map((_, i) => `Screen ${i + 1}`) });
    doc.layers = doc.layers.map((l) => {
      const c = { ...l };
      delete c.link;
      return c;
    });
  }
  doc.width = W;
  doc.height = H;
  return doc;
}

/** A stored design as a template, so Create, the editor and AI treat it like any other. */
export function libraryTemplate(item: LibraryItem, shelves: Shelf[]): Template {
  return {
    id: `${LIB_TEMPLATE}${item.id}`,
    name: item.name,
    category: item.category,
    shelves,
    pack: `${LIB_PACK}${item.packId}`,
    build: (W, H, brand, opts) => instantiate(item, W, H, brand, opts?.partWidths),
  };
}

export function libraryPackInfo(p: LibraryPack): Pack {
  return { id: `${LIB_PACK}${p.id}`, name: p.name, short: p.short || p.name, blurb: p.blurb, season: p.season ?? undefined };
}

/** What a church sees: built-in packs (minus hidden ones, with staff dates) and published packs. */
export function mergeLibrary(
  builtInPacks: Pack[],
  builtInTemplates: Template[],
  settings: PackSetting[],
  packs: LibraryPack[],
  items: LibraryItem[],
  shelf: Shelf,
): { packs: (Pack & { templates: Template[] })[]; templates: Template[] } {
  const set = new Map(settings.map((s) => [s.packKey, s]));
  const libTemplates = packs
    .filter((p) => p.published && p.shelves.includes(shelf))
    .flatMap((p) => items.filter((i) => i.packId === p.id).sort((a, b) => a.sort - b.sort).map((i) => libraryTemplate(i, p.shelves)));
  const templates = [...builtInTemplates, ...libTemplates];
  const out: (Pack & { templates: Template[] })[] = [];
  for (const p of builtInPacks) {
    const s = set.get(p.id);
    if (s?.hidden) continue;
    const pack = { ...p, season: s?.season ?? p.season };
    const ts = packTemplates(pack, templates, shelf);
    if (ts.length) out.push({ ...pack, templates: ts });
  }
  for (const p of [...packs].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) {
    if (!p.published || !p.shelves.includes(shelf)) continue;
    const info = libraryPackInfo(p);
    const ts = libTemplates.filter((t) => t.pack === info.id);
    if (ts.length) out.push({ ...info, templates: ts });
  }
  return { packs: out, templates };
}
