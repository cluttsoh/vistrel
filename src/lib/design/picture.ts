import type { PictureAdjust } from "./types";

/** Keeps a picture adjustment within sensible bounds. */
export function cleanAdjust(a: unknown): PictureAdjust | undefined {
  if (!a || typeof a !== "object") return undefined;
  const v = a as Record<string, unknown>;
  const num = (x: unknown, lo: number, hi: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : undefined);
  const out: PictureAdjust = {};
  const zoom = num(v.zoom, 1, 4);
  if (zoom && zoom !== 1) out.zoom = zoom;
  const fx = num(v.fx, 0, 1);
  if (fx !== undefined && fx !== 0.5) out.fx = fx;
  const fy = num(v.fy, 0, 1);
  if (fy !== undefined && fy !== 0.5) out.fy = fy;
  if (v.flip === true) out.flip = true;
  if (v.mono === true) out.mono = true;
  const t = v.tint as Record<string, unknown> | undefined;
  const amount = t ? num(t.amount, 0, 1) : undefined;
  if (t && typeof t.color === "string" && /^(#[0-9a-f]{3,8}|rgba?\([0-9., ]+\))$/i.test(t.color) && amount) out.tint = { color: t.color, amount };
  return Object.keys(out).length ? out : undefined;
}
