/**
 * Free stock photos from Pexels (pexels.com/api). Server only: the key never
 * reaches the browser. Pexels asks apps to credit Pexels and the photographer;
 * the picker shows both, and the credit is kept with the photo.
 *
 * Pure helpers are exported for tests; network calls take a fetch function.
 */

export interface StockPhoto {
  id: string;
  /** small preview for the picker grid */
  thumb: string;
  width: number;
  height: number;
  alt: string;
  photographer: string;
  photographerUrl: string;
  pageUrl: string;
  avgColor: string | null;
}

export type Orientation = "portrait" | "landscape" | "square";

export function stockConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.PEXELS_API_KEY;
}

export function orientationFor(width: number, height: number): Orientation {
  const r = width / height;
  return r > 1.15 ? "landscape" : r < 0.87 ? "portrait" : "square";
}

interface PexelsPhoto {
  id: number;
  width: number;
  height: number;
  url: string;
  alt?: string | null;
  avg_color?: string | null;
  photographer: string;
  photographer_url: string;
  src: Record<string, string>;
}

export function readPhoto(p: PexelsPhoto): StockPhoto {
  return {
    id: String(p.id),
    thumb: p.src.medium ?? p.src.small ?? p.src.original,
    width: p.width,
    height: p.height,
    alt: (p.alt ?? "").slice(0, 160),
    photographer: p.photographer,
    photographerUrl: p.photographer_url,
    pageUrl: p.url,
    avgColor: p.avg_color ?? null,
  };
}

export function creditLine(p: Pick<StockPhoto, "photographer">): string {
  return `Photo by ${p.photographer} on Pexels`.slice(0, 200);
}

/** Only ever download from Pexels' own image host. */
export function isPexelsImage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "images.pexels.com";
  } catch {
    return false;
  }
}

/**
 * The original photo, resized by Pexels so it covers the canvas sharply
 * without downloading a 40-megapixel file.
 */
export function downloadUrl(original: string, photoW: number, photoH: number, canvasW: number, canvasH: number): string {
  const cover = Math.max(canvasW / photoW, canvasH / photoH);
  const w = Math.min(photoW, Math.max(1200, Math.ceil(photoW * cover * 1.1)), 5000);
  const u = new URL(original);
  u.search = "";
  u.searchParams.set("auto", "compress");
  u.searchParams.set("cs", "tinysrgb");
  u.searchParams.set("w", String(Math.round(w)));
  return u.toString();
}

type Fetch = typeof fetch;

const cache = new Map<string, { at: number; photos: StockPhoto[]; more: boolean }>();
const CACHE_MS = 30 * 60 * 1000;

/** Searches Pexels. Results are cached for half an hour: the free key allows 200 searches an hour. */
export async function searchPexels(
  query: string,
  orientation: Orientation | null,
  page: number,
  env: Record<string, string | undefined> = process.env,
  f: Fetch = fetch,
): Promise<{ photos: StockPhoto[]; more: boolean }> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 80);
  const key = `${q.toLowerCase()}|${orientation ?? ""}|${page}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const url = new URL(q ? "https://api.pexels.com/v1/search" : "https://api.pexels.com/v1/curated");
  if (q) url.searchParams.set("query", q);
  if (orientation && q) url.searchParams.set("orientation", orientation);
  url.searchParams.set("per_page", "30");
  url.searchParams.set("page", String(Math.max(1, Math.min(50, page))));
  const res = await f(url, { headers: { Authorization: env.PEXELS_API_KEY ?? "" }, signal: AbortSignal.timeout(8000) });
  if (res.status === 429) throw new Error("busy");
  if (!res.ok) throw new Error(`pexels ${res.status}`);
  const j = (await res.json()) as { photos?: PexelsPhoto[]; next_page?: string };
  const out = { at: Date.now(), photos: (j.photos ?? []).map(readPhoto), more: !!j.next_page };
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

/** One photo by id, with its original URL. */
export async function getPexelsPhoto(id: string, env: Record<string, string | undefined> = process.env, f: Fetch = fetch): Promise<(StockPhoto & { original: string }) | null> {
  if (!/^\d{1,12}$/.test(id)) return null;
  const res = await f(`https://api.pexels.com/v1/photos/${id}`, { headers: { Authorization: env.PEXELS_API_KEY ?? "" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const p = (await res.json()) as PexelsPhoto;
  if (!p?.src?.original || !isPexelsImage(p.src.original)) return null;
  return { ...readPhoto(p), original: p.src.original };
}
