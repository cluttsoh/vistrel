// Decides how to ask Canva for an export so it comes out right for a screen.
// Pure functions (unit-tested).

export type ImportKind = "image" | "video";
export type Fit = "fill" | "fit" | "original";

export interface PngFormat {
  type: "png";
  width?: number;
  height?: number;
  pages?: number[];
}
export interface Mp4Format {
  type: "mp4";
  quality: string;
  pages?: number[];
}

const MIN = 40;
const MAX = 25000;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n)));

/**
 * Pictures: Canva keeps the design's shape and scales to the one side we give.
 * We pick the side that makes the export at least cover the screen ("fill")
 * or fit inside it ("fit"), so the browser only ever trims or letterboxes and
 * never has to blow a small export up. "original" asks for the design's own
 * size.
 */
export function pngFormat(opts: {
  fit: Fit;
  screen: { widthPx: number; heightPx: number };
  /** Design shape, from its thumbnail. Unknown = assume the screen's shape. */
  design?: { width: number; height: number } | null;
  pages?: number[];
}): PngFormat {
  const pages = opts.pages?.length ? { pages: opts.pages } : {};
  if (opts.fit === "original") return { type: "png", ...pages };
  const { widthPx: sw, heightPx: sh } = opts.screen;
  const d = opts.design && opts.design.width > 0 && opts.design.height > 0 ? opts.design : { width: sw, height: sh };
  const designWider = d.width / d.height > sw / sh;
  // Cover: a wider design is matched on height (sides get trimmed).
  // Fit: a wider design is matched on width (top/bottom get a soft background).
  const matchHeight = opts.fit === "fill" ? designWider : !designWider;
  return matchHeight ? { type: "png", height: clamp(sh), ...pages } : { type: "png", width: clamp(sw), ...pages };
}

/** Videos: Canva picks among fixed sizes; take the smallest that is at least as sharp as the screen. */
export function mp4Format(opts: { screen: { widthPx: number; heightPx: number }; pages?: number[] }): Mp4Format {
  const { widthPx: w, heightPx: h } = opts.screen;
  const orientation = h > w ? "vertical" : "horizontal";
  const short = Math.min(w, h);
  const res = short <= 480 ? "480p" : short <= 720 ? "720p" : short <= 1080 ? "1080p" : "4k";
  return { type: "mp4", quality: `${orientation}_${res}`, ...(opts.pages?.length ? { pages: opts.pages } : {}) };
}

/** Canva page numbers are 1-based; keep only sensible, unique ones. */
export function cleanPages(pages: unknown, pageCount?: number | null): number[] {
  if (!Array.isArray(pages)) return [];
  const max = pageCount && pageCount > 0 ? pageCount : 500;
  return [...new Set(pages.map(Number).filter((p) => Number.isInteger(p) && p >= 1 && p <= max))].sort((a, b) => a - b).slice(0, 20);
}

/** Library title for one imported page. */
export function importTitle(designTitle: string | null | undefined, page: number | null, pageCount: number): string {
  const base = (designTitle ?? "").trim() || "Canva design";
  return (pageCount > 1 && page ? `${base} (page ${page})` : base).slice(0, 120);
}
