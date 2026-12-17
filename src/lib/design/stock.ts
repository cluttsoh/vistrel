/**
 * Free stock photos for the editor. Server only: keys never reach the browser.
 *
 * Two sources, used in this order when their key is set:
 * - Pixabay (pixabay.com/api/docs): free key on signup. Searches must be
 *   cached for 24 hours, pictures may not be hotlinked (we copy the chosen one
 *   into the church's folder), and users must be shown where pictures come
 *   from. The free key gives pictures up to 1280 px; "full API access" gives
 *   larger ones, which are used automatically when the API returns them.
 * - Pexels (pexels.com/api): credit Pexels and the photographer. New keys
 *   were paused in December 2026, so it stays as an option.
 *
 * Photo ids carry their source: "pixabay:123", "pexels:456".
 * Pure helpers are exported for tests; network calls take a fetch function.
 */

export type StockSource = "pixabay" | "pexels";

export interface StockPhoto {
  /** "pixabay:123" or "pexels:456" */
  id: string;
  source: StockSource;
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
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

export function stockSource(env: Env = process.env): StockSource | null {
  if (env.PIXABAY_API_KEY) return "pixabay";
  if (env.PEXELS_API_KEY) return "pexels";
  return null;
}

export function stockConfigured(env: Env = process.env): boolean {
  return stockSource(env) !== null;
}

export const SOURCE_INFO: Record<StockSource, { name: string; url: string }> = {
  pixabay: { name: "Pixabay", url: "https://pixabay.com" },
  pexels: { name: "Pexels", url: "https://www.pexels.com" },
};

export function orientationFor(width: number, height: number): Orientation {
  const r = width / height;
  return r > 1.15 ? "landscape" : r < 0.87 ? "portrait" : "square";
}

export function creditLine(p: Pick<StockPhoto, "photographer" | "source">): string {
  return (p.source === "pixabay" ? `Image by ${p.photographer} from Pixabay` : `Photo by ${p.photographer} on Pexels`).slice(0, 200);
}

/** Only ever download from the source's own image host. */
export function isStockImage(url: string, source: StockSource): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return source === "pexels" ? u.hostname === "images.pexels.com" : u.hostname === "pixabay.com" || u.hostname === "cdn.pixabay.com";
  } catch {
    return false;
  }
}

export function parseStockId(id: string): { source: StockSource; num: string } | null {
  const m = /^(pixabay|pexels):(\d{1,14})$/.exec(id);
  return m ? { source: m[1] as StockSource, num: m[2] } : null;
}

const cache = new Map<string, { at: number; photos: StockPhoto[]; more: boolean }>();
const CACHE_MS = 24 * 60 * 60 * 1000; // Pixabay asks for 24 hours

function remember(key: string, photos: StockPhoto[], more: boolean) {
  if (cache.size > 1000) cache.clear();
  const out = { at: Date.now(), photos, more };
  cache.set(key, out);
  return out;
}

/** Searches the configured source. Results are cached for a day. */
export async function searchStock(query: string, orientation: Orientation | null, page: number, env: Env = process.env, f: Fetch = fetch): Promise<{ photos: StockPhoto[]; more: boolean }> {
  const source = stockSource(env);
  if (!source) throw new Error("not configured");
  const q = query.replace(/\s+/g, " ").trim().slice(0, 80);
  const p = Math.max(1, Math.min(15, page));
  const key = `${source}|${q.toLowerCase()}|${orientation ?? ""}|${p}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const res = source === "pixabay" ? await searchPixabay(q, orientation, p, env, f) : await searchPexels(q, orientation, p, env, f);
  return remember(key, res.photos, res.more);
}

/** One photo by id with the best download URL the key allows. */
export async function getStockPhoto(id: string, canvasW: number, canvasH: number, env: Env = process.env, f: Fetch = fetch): Promise<(StockPhoto & { download: string }) | null> {
  const parsed = parseStockId(id);
  if (!parsed) return null;
  if (parsed.source === "pixabay") {
    if (!env.PIXABAY_API_KEY) return null;
    const url = new URL("https://pixabay.com/api/");
    url.searchParams.set("key", env.PIXABAY_API_KEY);
    url.searchParams.set("id", parsed.num);
    const res = await f(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const hit = ((await res.json()) as { hits?: PixabayHit[] }).hits?.[0];
    if (!hit) return null;
    const download = pixabayDownload(hit, canvasW, canvasH);
    return download && isStockImage(download, "pixabay") ? { ...readPixabay(hit), download } : null;
  }
  if (!env.PEXELS_API_KEY) return null;
  const res = await f(`https://api.pexels.com/v1/photos/${parsed.num}`, { headers: { Authorization: env.PEXELS_API_KEY }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const photo = (await res.json()) as PexelsPhoto;
  if (!photo?.src?.original || !isStockImage(photo.src.original, "pexels")) return null;
  return { ...readPexels(photo), download: pexelsDownload(photo.src.original, photo.width, photo.height, canvasW, canvasH) };
}

// ---------------------------------------------------------------------------
// Pixabay
// ---------------------------------------------------------------------------
export interface PixabayHit {
  id: number;
  pageURL: string;
  tags?: string;
  previewURL?: string;
  webformatURL: string;
  largeImageURL: string;
  fullHDURL?: string;
  imageURL?: string;
  imageWidth: number;
  imageHeight: number;
  user: string;
  user_id: number;
}

export function readPixabay(h: PixabayHit): StockPhoto {
  return {
    id: `pixabay:${h.id}`,
    source: "pixabay",
    thumb: h.webformatURL.replace("_640", "_340"),
    width: h.imageWidth,
    height: h.imageHeight,
    alt: (h.tags ?? "").slice(0, 160),
    photographer: h.user,
    photographerUrl: `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/`,
    pageUrl: h.pageURL,
    avgColor: null,
  };
}

/** The largest picture the key allows, but no bigger than the canvas needs. */
export function pixabayDownload(h: PixabayHit, canvasW: number, canvasH: number): string | null {
  const need = Math.max(canvasW, canvasH);
  if (h.imageURL && need > 1920) return h.imageURL;
  if (h.fullHDURL && need > 1280) return h.fullHDURL;
  return h.largeImageURL || h.fullHDURL || h.imageURL || null;
}

async function searchPixabay(q: string, orientation: Orientation | null, page: number, env: Env, f: Fetch) {
  const url = new URL("https://pixabay.com/api/");
  url.searchParams.set("key", env.PIXABAY_API_KEY ?? "");
  if (q) url.searchParams.set("q", q);
  else url.searchParams.set("editors_choice", "true");
  url.searchParams.set("image_type", "photo");
  url.searchParams.set("safesearch", "true");
  url.searchParams.set("per_page", "30");
  url.searchParams.set("page", String(page));
  if (orientation === "portrait") url.searchParams.set("orientation", "vertical");
  if (orientation === "landscape") url.searchParams.set("orientation", "horizontal");
  const res = await f(url, { signal: AbortSignal.timeout(8000) });
  if (res.status === 429) throw new Error("busy");
  if (!res.ok) throw new Error(`pixabay ${res.status}`);
  const j = (await res.json()) as { hits?: PixabayHit[]; totalHits?: number };
  const photos = (j.hits ?? []).map(readPixabay);
  return { photos, more: page * 30 < Math.min(500, j.totalHits ?? 0) };
}

// ---------------------------------------------------------------------------
// Pexels
// ---------------------------------------------------------------------------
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

export function readPexels(p: PexelsPhoto): StockPhoto {
  return {
    id: `pexels:${p.id}`,
    source: "pexels",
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

/** The original, resized by Pexels to cover the canvas sharply. */
export function pexelsDownload(original: string, photoW: number, photoH: number, canvasW: number, canvasH: number): string {
  const cover = Math.max(canvasW / photoW, canvasH / photoH);
  const w = Math.min(photoW, Math.max(1200, Math.ceil(photoW * cover * 1.1)), 5000);
  const u = new URL(original);
  u.search = "";
  u.searchParams.set("auto", "compress");
  u.searchParams.set("cs", "tinysrgb");
  u.searchParams.set("w", String(Math.round(w)));
  return u.toString();
}

async function searchPexels(q: string, orientation: Orientation | null, page: number, env: Env, f: Fetch) {
  const url = new URL(q ? "https://api.pexels.com/v1/search" : "https://api.pexels.com/v1/curated");
  if (q) url.searchParams.set("query", q);
  if (orientation && q) url.searchParams.set("orientation", orientation);
  url.searchParams.set("per_page", "30");
  url.searchParams.set("page", String(page));
  const res = await f(url, { headers: { Authorization: env.PEXELS_API_KEY ?? "" }, signal: AbortSignal.timeout(8000) });
  if (res.status === 429) throw new Error("busy");
  if (!res.ok) throw new Error(`pexels ${res.status}`);
  const j = (await res.json()) as { photos?: PexelsPhoto[]; next_page?: string };
  return { photos: (j.photos ?? []).map(readPexels), more: !!j.next_page };
}
