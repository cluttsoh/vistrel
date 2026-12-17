/**
 * Reading and copying the Vistrel template library. Takes a service-role
 * client (library tables are not readable by church members directly), so it
 * works in pages, server actions and the AI background function alike.
 *
 * Relative imports and no Next.js APIs, so the Netlify bundler can use it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ALL_TEMPLATES, PACK_LIST } from "./catalog";
import {
  isCategory,
  libraryPaths,
  readBrand,
  mergeLibrary,
  readSeason,
  repath,
  type LibraryItem,
  type LibraryPack,
  type PackSetting,
} from "./library";
import type { Pack, Shelf, Template } from "./templates";
import type { DesignDoc } from "./types";

export interface LibraryRows {
  /** false until the library's database update has been run */
  ready: boolean;
  packs: LibraryPack[];
  items: LibraryItem[];
  settings: PackSetting[];
}

const SHELVES: Shelf[] = ["church", "school", "business"];

export function isLibraryMissing(error: { code?: string } | null | undefined): boolean {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error?.code ?? "");
}

export async function loadLibraryRows(db: SupabaseClient, opts: { publishedOnly?: boolean } = {}): Promise<LibraryRows> {
  let packsQ = db.from("library_packs").select("id, name, short_name, blurb, season, shelves, published, sort");
  if (opts.publishedOnly) packsQ = packsQ.eq("published", true);
  const [packsR, settingsR] = await Promise.all([packsQ, db.from("library_pack_settings").select("pack_key, hidden, season")]);
  if (packsR.error || settingsR.error) return { ready: false, packs: [], items: [], settings: [] };

  const packs: LibraryPack[] = (packsR.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    short: p.short_name ?? "",
    blurb: p.blurb ?? "",
    season: readSeason(p.season),
    shelves: (Array.isArray(p.shelves) ? p.shelves : ["church"]).filter((s: string): s is Shelf => SHELVES.includes(s as Shelf)),
    published: !!p.published,
    sort: p.sort ?? 0,
  }));
  const ids = packs.map((p) => p.id);
  const itemsR = ids.length
    ? await db.from("library_items").select("id, pack_id, name, category, doc, source_brand, recolor, sort").in("pack_id", ids)
    : { data: [], error: null };
  const items: LibraryItem[] = (itemsR.data ?? []).map((i) => ({
    id: i.id,
    packId: i.pack_id,
    name: i.name,
    category: isCategory(i.category) ? i.category : "events",
    doc: i.doc as DesignDoc,
    sourceBrand: readBrand(i.source_brand),
    recolor: i.recolor !== false,
    sort: i.sort ?? 0,
  }));
  const settings: PackSetting[] = (settingsR.data ?? []).map((s) => ({ packKey: s.pack_key, hidden: !!s.hidden, season: readSeason(s.season) }));
  return { ready: true, packs, items, settings };
}

/** Everything one church sees on Create, and every template AI may pick from. */
export async function churchLibrary(db: SupabaseClient, shelf: Shelf): Promise<{ packs: (Pack & { templates: Template[] })[]; templates: Template[]; items: LibraryItem[]; libraryPacks: LibraryPack[]; settings: PackSetting[] }> {
  const rows = await loadLibraryRows(db, { publishedOnly: true }).catch(() => ({ ready: false, packs: [], items: [], settings: [] }) as LibraryRows);
  const merged = mergeLibrary(PACK_LIST, ALL_TEMPLATES, rows.settings, rows.packs, rows.items, shelf);
  return { ...merged, items: rows.items, libraryPacks: rows.packs, settings: rows.settings };
}

/** One published library design by template id ("lib:<uuid>"), with its pack's shelves. */
export async function loadLibraryItem(db: SupabaseClient, itemId: string): Promise<{ item: LibraryItem; shelves: Shelf[] } | null> {
  const { data } = await db
    .from("library_items")
    .select("id, pack_id, name, category, doc, source_brand, recolor, sort, library_packs!inner(published, shelves)")
    .eq("id", itemId)
    .maybeSingle();
  if (!data) return null;
  const pack = (Array.isArray(data.library_packs) ? data.library_packs[0] : data.library_packs) as { published: boolean; shelves: string[] } | null;
  if (!pack?.published) return null;
  return {
    item: {
      id: data.id,
      packId: data.pack_id,
      name: data.name,
      category: isCategory(data.category) ? data.category : "events",
      doc: data.doc as DesignDoc,
      sourceBrand: readBrand(data.source_brand),
      recolor: data.recolor !== false,
      sort: data.sort ?? 0,
    },
    shelves: (pack.shelves ?? ["church"]).filter((s): s is Shelf => SHELVES.includes(s as Shelf)),
  };
}

/**
 * Gives a church its own copy of the pictures a library design uses, so the
 * design saves like any other (designs may only use the church's own files).
 * Copies have fixed names, so opening the same design again reuses them.
 */
export async function copyLibraryPictures(db: SupabaseClient, orgId: string, doc: DesignDoc): Promise<DesignDoc> {
  const map = new Map<string, string>();
  for (const path of libraryPaths(doc)) {
    if (!path.startsWith("library/") || path.includes("..")) continue;
    const dest = `${orgId}/assets/lib-${path.slice("library/".length).replace(/[^A-Za-z0-9._-]/g, "-")}`;
    const { error } = await db.storage.from("media").copy(path, dest);
    // "already exists" is fine: the church has this picture from last time.
    if (!error || /exist|duplicate/i.test(error.message)) map.set(path, dest);
  }
  return repath(doc, map);
}

/** Signed addresses for library pictures, for previews. */
export async function signLibraryPaths(db: SupabaseClient, paths: string[]): Promise<[string, string][]> {
  const lib = [...new Set(paths.filter((p) => p.startsWith("library/")))];
  if (!lib.length) return [];
  const { data } = await db.storage.from("media").createSignedUrls(lib, 3600);
  return (data ?? []).flatMap((d) => (d.signedUrl && d.path ? [[d.path, d.signedUrl] as [string, string]] : []));
}
