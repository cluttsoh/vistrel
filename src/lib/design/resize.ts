/**
 * Series kits: one design becomes the same design at other sizes (a portrait
 * poster, a wide wall of screens, social posts), kept as a linked set.
 *
 * Resizing keeps the design's look rather than stretching it:
 * - full-bleed pieces (scenery, big glows, full-width bars) stretch to the new
 *   canvas, so the background always fills it;
 * - everything else is one block, scaled as a unit so nothing overlaps, and
 *   placed where it sat before (centred stays centred, top stays top);
 * - on a much wider canvas, centred text gets wider lines instead of a thin
 *   column.
 *
 * Every layer in a set carries a `link` key shared by its copies, so later
 * changes to words, colours and pictures can be sent to the whole set.
 */
import { newId, type DesignDoc, type Layer, type TextLayer } from "./types";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Measures a layer's real box (text height depends on fonts). */
export type Measure = (l: Layer) => Box;

export interface SetTarget {
  key: string;
  label: string;
  width: number;
  height: number;
  partWidths: number[];
  partLabels: string[];
  social?: boolean;
}

/** Sizes for sharing online: they're saved for download, not sent to screens. */
export const SOCIAL_SIZES: SetTarget[] = [
  { key: "social:square", label: "Instagram post (square)", width: 1080, height: 1080, partWidths: [1080], partLabels: ["Square post"], social: true },
  { key: "social:portrait", label: "Instagram and Facebook post (tall)", width: 1080, height: 1350, partWidths: [1080], partLabels: ["Tall post"], social: true },
  { key: "social:story", label: "Story or Reel", width: 1080, height: 1920, partWidths: [1080], partLabels: ["Story"], social: true },
  { key: "social:wide", label: "Wide (Facebook event, YouTube, slides)", width: 1920, height: 1080, partWidths: [1920], partLabels: ["Wide"], social: true },
];

const defaultMeasure: Measure = (l) => ({ x: l.x, y: l.y, w: l.w, h: l.h });

/** Covers (nearly) the whole width or height: stretches with the canvas. */
export function isFullBleed(b: Box, W: number, H: number): boolean {
  const wide = b.w >= W * 0.9 && b.x <= W * 0.06;
  const tall = b.h >= H * 0.9 && b.y <= H * 0.06;
  return wide || tall;
}

/** Hangs well over an edge (a corner glow, a cropped circle). */
function isOffEdge(b: Box, W: number, H: number): boolean {
  const out = Math.max(0, -b.x) + Math.max(0, b.x + b.w - W) + Math.max(0, -b.y) + Math.max(0, b.y + b.h - H);
  return out > Math.min(b.w, b.h) * 0.25;
}

/** Gives every layer a link key (its own id the first time). */
export function withLinks(doc: DesignDoc): DesignDoc {
  if (doc.layers.every((l) => l.link)) return doc;
  return { ...doc, layers: doc.layers.map((l) => (l.link ? l : { ...l, link: l.id })) };
}

function scaleLayer(l: Layer, s: number): Partial<Layer> {
  const p: Record<string, unknown> = {};
  switch (l.kind) {
    case "text":
      p.size = l.size * s;
      if (l.glow) p.glow = { ...l.glow, blur: l.glow.blur * s };
      break;
    case "shape":
      if (l.radius) p.radius = l.radius * s;
      if (l.stroke) p.stroke = { ...l.stroke, width: Math.max(1, l.stroke.width * s) };
      break;
    case "image":
      if (l.radius) p.radius = l.radius * s;
      break;
    case "widget":
      p.radius = l.radius * s;
      delete p.html;
      break;
  }
  return p as Partial<Layer>;
}

/**
 * The design at a new size. `measure` gives real text heights (pass the
 * editor's layerBox); without it the stored box is used.
 */
export function resizeDoc(src: DesignDoc, target: Pick<SetTarget, "width" | "height" | "partWidths" | "partLabels">, measure: Measure = defaultMeasure): DesignDoc {
  const doc = withLinks(src);
  const W = doc.width;
  const H = doc.height;
  const W2 = target.width;
  const H2 = target.height;
  const sx = W2 / W;
  const sy = H2 / H;

  const boxes = new Map(doc.layers.map((l) => [l.id, measure(l)]));
  const bleed = new Set(doc.layers.filter((l) => isFullBleed(boxes.get(l.id)!, W, H)).map((l) => l.id));
  // Soft glows and pieces hanging off the edges are atmosphere, not content.
  const atmosphere = new Set(doc.layers.filter((l) => !bleed.has(l.id) && (l.kind === "glow" || isOffEdge(boxes.get(l.id)!, W, H))).map((l) => l.id));
  const content = doc.layers.filter((l) => !bleed.has(l.id) && !atmosphere.has(l.id) && !l.hidden);

  // The block of everything that isn't background.
  let bx = 0, by = 0, bw = 0, bh = 0;
  if (content.length) {
    const xs = content.map((l) => boxes.get(l.id)!);
    bx = Math.min(...xs.map((b) => b.x));
    by = Math.min(...xs.map((b) => b.y));
    bw = Math.max(1, Math.max(...xs.map((b) => b.x + b.w)) - bx);
    bh = Math.max(1, Math.max(...xs.map((b) => b.y + b.h)) - by);
  }
  const margin = 0.92;
  const groups = planGroups(content, boxes, { W, H, W2, H2, sx, sy, margin, screens: target.partWidths.length, block: { x: bx, y: by, w: bw, h: bh } });
  const groupOf = new Map<string, Group>();
  for (const g of groups) for (const id of g.ids) groupOf.set(id, g);
  const layers: Layer[] = doc.layers.map((l) => {
    const b = boxes.get(l.id)!;
    const m = Math.min(sx, sy);
    if (bleed.has(l.id)) return { ...l, ...scaleLayer(l, m), x: l.x * sx, y: l.y * sy, w: l.w * sx, h: l.h * sy } as Layer;
    if (atmosphere.has(l.id)) {
      // keeps its place on the canvas and its shape, sized to the bigger side
      const g = Math.max(sx, sy);
      const cx = (b.x + b.w / 2) * sx;
      const cy = (b.y + b.h / 2) * sy;
      return { ...l, ...scaleLayer(l, g), x: cx - (l.w * g) / 2, y: cy - (l.h * g) / 2, w: l.w * g, h: l.h * g } as Layer;
    }
    // hidden layers aren't part of the block; they just follow the canvas
    if (l.hidden) return { ...l, ...scaleLayer(l, m), x: l.x * sx, y: l.y * sy, w: l.w * m, h: l.h * m } as Layer;
    const g = groupOf.get(l.id);
    if (!g) return { ...l, ...scaleLayer(l, m), x: l.x * sx, y: l.y * sy, w: l.w * m, h: l.h * m } as Layer;
    const x = g.tx + (l.x - g.box.x) * g.s;
    const y = g.ty + (l.y - g.box.y) * g.s;
    const out = { ...l, ...scaleLayer(l, g.s), x, y, w: l.w * g.s, h: l.h * g.s } as Layer;
    // Much more room across than the group needs: centred text gets longer lines.
    const widen = Math.min(1.7, Math.max(1, (g.slotW / (g.box.w * g.s)) * 0.8));
    if (l.kind === "text" && widen > 1.05 && (l as TextLayer).align === "center" && Math.abs(b.x + b.w / 2 - (g.box.x + g.box.w / 2)) < g.box.w * 0.12) {
      const w2 = Math.min(g.slotW, out.w * widen);
      out.x = out.x + out.w / 2 - w2 / 2;
      out.w = w2;
    }
    return out;
  });

  const out: DesignDoc = { ...doc, width: W2, height: H2, layers };
  if (target.partWidths.length > 1) out.screens = target.partWidths.map((w, i) => ({ width: w, label: target.partLabels[i] ?? `Screen ${i + 1}` }));
  else delete out.screens;
  return out;
}

interface Group {
  ids: string[];
  /** the group's box in the source */
  box: Box;
  /** its top-left in the target, and its scale */
  tx: number;
  ty: number;
  s: number;
  /** width available to it across the target */
  slotW: number;
}

function unionBox(bs: Box[]): Box {
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(1, Math.max(...bs.map((b) => b.x + b.w)) - x), h: Math.max(1, Math.max(...bs.map((b) => b.y + b.h)) - y) };
}

/**
 * Usually one group: the whole block, scaled as a unit. On a canvas far wider
 * than the block (a wall of screens), the block's rows are spread side by side
 * in up to four columns instead of leaving a thin strip in the middle.
 */
function planGroups(
  content: Layer[],
  boxes: Map<string, Box>,
  o: { W: number; H: number; W2: number; H2: number; sx: number; sy: number; margin: number; screens: number; block: Box; noSpread?: boolean },
): Group[] {
  if (!content.length) return [];
  const { W, H, W2, H2, sx, sy, margin, block } = o;
  const cap = Math.max(sx, sy);
  const targetWide = W2 / H2;
  const blockWide = block.w / block.h;

  // Rows: layers whose heights overlap belong together.
  const sorted = [...content].sort((a, b) => boxes.get(a.id)!.y - boxes.get(b.id)!.y);
  const rows: { ids: string[]; box: Box }[] = [];
  for (const l of sorted) {
    const b = boxes.get(l.id)!;
    const last = rows[rows.length - 1];
    if (last && b.y < last.box.y + last.box.h - Math.min(b.h, last.box.h) * 0.15) {
      last.ids.push(l.id);
      last.box = unionBox([last.box, b]);
    } else rows.push({ ids: [l.id], box: b });
  }

  const spread = !o.noSpread && targetWide >= 2.2 && targetWide >= blockWide * 2.2 && rows.length >= 2;
  if (!spread) {
    const s = Math.min((W2 * margin) / block.w, (H2 * margin) / block.h, cap, Math.max(Math.min(sx, sy) * 1.6, Math.min(sx, sy)));
    // The block's centre keeps its place on the canvas, nudged inside the edges.
    const padX = (W2 * (1 - margin)) / 2;
    const padY = (H2 * (1 - margin)) / 2;
    let tx = ((block.x + block.w / 2) / W) * W2 - (block.w * s) / 2;
    let ty = ((block.y + block.h / 2) / H) * H2 - (block.h * s) / 2;
    tx = Math.min(Math.max(tx, Math.min(padX, (W2 - block.w * s) / 2)), Math.max(W2 - padX - block.w * s, (W2 - block.w * s) / 2));
    ty = Math.min(Math.max(ty, Math.min(padY, (H2 - block.h * s) / 2)), Math.max(H2 - padY - block.h * s, (H2 - block.h * s) / 2));
    return [{ ids: content.map((l) => l.id), box: block, tx, ty, s, slotW: W2 * margin }];
  }

  // Close rows read as one piece (a two-line headline in two layers): join them.
  const pieces: { ids: string[]; box: Box }[] = [];
  for (const r of rows) {
    const last = pieces[pieces.length - 1];
    const gap = last ? r.box.y - (last.box.y + last.box.h) : Infinity;
    if (last && gap < Math.min(r.box.h, last.box.h) * 0.35) {
      last.ids.push(...r.ids);
      last.box = unionBox([last.box, r.box]);
    } else pieces.push({ ids: [...r.ids], box: r.box });
  }
  // Small pieces (a label, a footer line) ride along with their neighbour.
  const tallest = Math.max(...pieces.map((p) => p.box.h));
  const major = (p: { box: Box }) => p.box.h >= tallest * 0.45;
  const units: { ids: string[]; box: Box }[] = [];
  let pending: { ids: string[]; box: Box }[] = [];
  for (const p of pieces) {
    if (major(p) || units.length === 0 && pieces.every((x) => !major(x))) {
      const parts = [...pending, p];
      units.push({ ids: parts.flatMap((x) => x.ids), box: unionBox(parts.map((x) => x.box)) });
      pending = [];
    } else if (units.length === 0) pending.push(p);
    else {
      const u = units[units.length - 1];
      u.ids.push(...p.ids);
      u.box = unionBox([u.box, p.box]);
    }
  }
  if (pending.length) units.push({ ids: pending.flatMap((x) => x.ids), box: unionBox(pending.map((x) => x.box)) });
  if (units.length < 2) {
    return planGroups(content, boxes, { ...o, noSpread: true });
  }

  // How many columns: one per screen on a wall, otherwise by shape; at most 4.
  const k = Math.min(4, units.length, o.screens > 1 ? o.screens : Math.max(2, Math.round(targetWide / Math.max(0.3, blockWide) / 2)));
  // Split the units, in order, into k columns, keeping the tallest column as short as possible.
  const hs = units.map((u) => u.box.h);
  const cuts = bestSplit(hs, k);
  const cols: { ids: string[]; box: Box }[] = cuts.map(([a, b]) => ({ ids: units.slice(a, b).flatMap((u) => u.ids), box: unionBox(units.slice(a, b).map((u) => u.box)) }));

  const slot = (W2 * margin) / cols.length;
  const s = Math.min(...cols.map((c) => Math.min((slot * 0.9) / c.box.w, (H2 * 0.86) / c.box.h)), cap);
  return cols.map((c, i) => {
    const cx = (W2 * (1 - margin)) / 2 + slot * (i + 0.5);
    return { ids: c.ids, box: c.box, s, tx: cx - (c.box.w * s) / 2, ty: (H2 - c.box.h * s) / 2, slotW: slot * 0.95 };
  });
}

/** Splits heights, in order, into k runs with the smallest tallest run. Returns [start, end) pairs. */
export function bestSplit(hs: number[], k: number): [number, number][] {
  const n = hs.length;
  const pre = [0];
  for (const h of hs) pre.push(pre[pre.length - 1] + h);
  const sum = (a: number, b: number) => pre[b] - pre[a];
  // best[j][i]: smallest tallest run splitting the first i into j runs
  const best: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let j = 1; j <= k; j++) {
    for (let i = j; i <= n; i++) {
      for (let a = j - 1; a < i; a++) {
        const v = Math.max(best[j - 1][a], sum(a, i));
        if (v < best[j][i]) {
          best[j][i] = v;
          from[j][i] = a;
        }
      }
    }
  }
  const out: [number, number][] = [];
  let i = n;
  for (let j = k; j >= 1; j--) {
    const a = from[j][i];
    out.unshift([a, i]);
    i = a;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sending changes to the rest of the set
// ---------------------------------------------------------------------------

/** What travels between sizes: content and colour, never position or size. */
const SHARED: Record<Layer["kind"], string[]> = {
  text: ["text", "font", "weight", "italic", "color", "uppercase", "letterSpacing", "lineHeight", "align"],
  shape: ["shape", "fill"],
  glow: ["color", "strength"],
  arrow: ["direction", "color", "badge", "badgeColor", "badgeGlow", "weight"],
  image: ["src", "fit", "monogramColor", "adjust"],
  qr: ["value", "color", "background"],
  art: ["art", "colors"],
  widget: ["widget", "label", "plate", "border", "valueColor", "labelColor", "font", "weight", "hour12", "showDate", "target", "units", "done", "place", "lat", "lon", "unit"],
};
const ALWAYS = ["opacity", "hidden", "rotation", "name"];

/**
 * The target design with the source's words, colours, pictures, background and
 * movement. Matching layers keep their own place and size; layers new in the
 * source are added at the matching spot; layers removed from it are removed.
 */
export function syncFromSource(source: DesignDoc, target: DesignDoc, measure: Measure = defaultMeasure): DesignDoc {
  const src = withLinks(source);
  const byLink = new Map(target.layers.map((l) => [l.link ?? l.id, l]));
  // Where would a new layer land? Resize the whole source and take its copy.
  let resized: DesignDoc | null = null;
  const resizedLayer = (link: string) => {
    resized ??= resizeDoc(src, { width: target.width, height: target.height, partWidths: target.screens?.map((s) => s.width) ?? [target.width], partLabels: target.screens?.map((s) => s.label) ?? [] }, measure);
    return resized.layers.find((l) => l.link === link);
  };

  const layers: Layer[] = [];
  for (const l of src.layers) {
    const link = l.link ?? l.id;
    const mine = byLink.get(link);
    if (!mine || mine.kind !== l.kind) {
      const placed = resizedLayer(link);
      if (placed) layers.push({ ...placed, id: newId() });
      continue;
    }
    const patch: Record<string, unknown> = {};
    for (const k of [...SHARED[l.kind], ...ALWAYS]) {
      patch[k] = (l as unknown as Record<string, unknown>)[k];
    }
    const merged = { ...mine, ...patch } as Record<string, unknown>;
    for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
    if (l.kind === "text" && l.glow && mine.kind === "text") merged.glow = { ...l.glow, blur: mine.glow?.blur ?? l.glow.blur * (target.height / source.height) };
    if (l.kind === "text" && !l.glow) delete merged.glow;
    layers.push(merged as unknown as Layer);
  }
  return {
    ...target,
    background: src.background,
    photo: src.photo,
    grain: src.grain,
    motion: src.motion,
    layers,
  };
}
