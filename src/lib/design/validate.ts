import { cleanMotion } from "./motion";
import { cleanAdjust } from "./picture";
import type { DesignDoc } from "./types";

const KINDS = new Set(["text", "shape", "glow", "arrow", "image", "qr", "art", "widget"]);
const MAX_BYTES = 1_000_000;

/**
 * Server-side sanity check of a design the browser sends. The document is only
 * ever drawn by our own renderer, so this guards size and shape, and makes
 * sure every picture it names lives in the organization's own folder.
 */
export function checkDoc(input: unknown, orgId: string, width: number, height: number): { doc?: DesignDoc; error?: string } {
  if (!input || typeof input !== "object") return { error: "The design is empty." };
  const doc = input as DesignDoc;
  if (doc.version !== 1) return { error: "This design was made with a newer version. Reload the page." };
  if (doc.width !== width || doc.height !== height) return { error: "The design size doesn't match." };
  if (!Array.isArray(doc.layers) || doc.layers.length > 300) return { error: "A design holds up to 300 items." };
  if (JSON.stringify(doc).length > MAX_BYTES) return { error: "This design is too large to save." };
  for (const l of doc.layers) {
    if (!l || typeof l !== "object" || !KINDS.has(l.kind) || typeof l.id !== "string") return { error: "The design has an item we don't recognise." };
    if (![l.x, l.y, l.w, l.h].every((n) => typeof n === "number" && Number.isFinite(n))) return { error: "An item has no position." };
    if (l.kind === "image" && l.src?.type === "media" && !ownPath(l.src.path, orgId)) return { error: "A picture isn't from your library." };
    if (l.kind === "image") {
      const adjust = cleanAdjust(l.adjust);
      if (adjust) l.adjust = adjust;
      else delete l.adjust;
    }
  }
  if (doc.photo && !ownPath(doc.photo.path, orgId)) return { error: "The background picture isn't from your library." };
  if (doc.photo?.credit !== undefined) doc.photo.credit = String(doc.photo.credit).slice(0, 160);
  if (doc.photo?.video !== undefined) {
    const v = doc.photo.video as { seconds?: unknown; poster?: unknown } | null;
    const seconds = Number(v?.seconds);
    if (!v || !Number.isFinite(seconds) || seconds <= 0) delete doc.photo.video;
    else {
      if (v.poster !== undefined && !ownPath(v.poster, orgId)) return { error: "The background video's picture isn't from your library." };
      doc.photo.video = { seconds: Math.min(3600, seconds), ...(typeof v.poster === "string" ? { poster: v.poster } : {}) };
    }
  }
  if (doc.photo) {
    const adjust = cleanAdjust(doc.photo.adjust);
    if (adjust) doc.photo.adjust = adjust;
    else delete doc.photo.adjust;
  }
  if (doc.series !== undefined) {
    const sr = doc.series as { id?: unknown; label?: unknown; social?: unknown } | null;
    if (!sr || typeof sr.id !== "string" || !/^[0-9a-f-]{36}$/i.test(sr.id)) delete doc.series;
    else doc.series = { id: sr.id, label: String(sr.label ?? "").slice(0, 60), ...(sr.social === true ? { social: true } : {}) };
  }
  for (const l of doc.layers) if (l.link !== undefined && (typeof l.link !== "string" || l.link.length > 60)) delete l.link;
  const motion = cleanMotion(doc.motion);
  if (motion) doc.motion = motion;
  else delete doc.motion;
  return { doc };
}

export function ownPath(path: unknown, orgId: string): path is string {
  return typeof path === "string" && path.startsWith(`${orgId}/`) && !path.includes("..");
}
