/**
 * Pro layout tools: snapping while dragging, aligning and spacing out items.
 * Pure geometry on boxes, so it is easy to test and shared by the editor.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Guide {
  axis: "x" | "y";
  /** canvas pixels */
  at: number;
}

export function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/**
 * Lines worth snapping to: the canvas edges, centre and a comfortable margin,
 * where one screen meets the next on a wall, and the edges and centres of
 * every other item.
 */
export function snapTargets(W: number, H: number, others: Box[], seams: number[] = []): { x: number[]; y: number[] } {
  const mx = Math.round(W * 0.05);
  const my = Math.round(H * 0.05);
  const x = [0, mx, W / 2, W - mx, W, ...seams];
  const y = [0, my, H / 2, H - my, H];
  for (const b of others) {
    x.push(b.x, b.x + b.w / 2, b.x + b.w);
    y.push(b.y, b.y + b.h / 2, b.y + b.h);
  }
  return { x, y };
}

/**
 * Snaps a moving box: returns how far to shift it so its nearest edge or
 * centre lands on a target line within `threshold`, and the guides to draw.
 */
export function snapMove(box: Box, targets: { x: number[]; y: number[] }, threshold: number): { dx: number; dy: number; guides: Guide[] } {
  const pick = (edges: number[], lines: number[]) => {
    let best: { d: number; at: number } | null = null;
    for (const e of edges) {
      for (const t of lines) {
        const d = t - e;
        if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: t };
      }
    }
    return best;
  };
  const bx = pick([box.x, box.x + box.w / 2, box.x + box.w], targets.x);
  const by = pick([box.y, box.y + box.h / 2, box.y + box.h], targets.y);
  const guides: Guide[] = [];
  if (bx) guides.push({ axis: "x", at: bx.at });
  if (by) guides.push({ axis: "y", at: by.at });
  return { dx: bx?.d ?? 0, dy: by?.d ?? 0, guides };
}

export type AlignHow = "left" | "center" | "right" | "top" | "middle" | "bottom";

/**
 * Moves for lining items up. Several items line up with each other; one item
 * lines up with the canvas. Returns the x/y offset per box, in order.
 */
export function align(boxes: Box[], how: AlignHow, canvas: { w: number; h: number }): { dx: number; dy: number }[] {
  const frame = boxes.length > 1 ? union(boxes) : { x: 0, y: 0, w: canvas.w, h: canvas.h };
  return boxes.map((b) => {
    switch (how) {
      case "left":
        return { dx: frame.x - b.x, dy: 0 };
      case "center":
        return { dx: frame.x + frame.w / 2 - (b.x + b.w / 2), dy: 0 };
      case "right":
        return { dx: frame.x + frame.w - (b.x + b.w), dy: 0 };
      case "top":
        return { dx: 0, dy: frame.y - b.y };
      case "middle":
        return { dx: 0, dy: frame.y + frame.h / 2 - (b.y + b.h / 2) };
      case "bottom":
        return { dx: 0, dy: frame.y + frame.h - (b.y + b.h) };
    }
  });
}

/**
 * Equal gaps between three or more items, keeping the first and last where
 * they are. Returns offsets in the boxes' original order.
 */
export function distribute(boxes: Box[], axis: "x" | "y"): { dx: number; dy: number }[] {
  const out = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 3) return out;
  const pos = (b: Box) => (axis === "x" ? b.x : b.y);
  const size = (b: Box) => (axis === "x" ? b.w : b.h);
  const order = boxes.map((b, i) => ({ b, i })).sort((a, c) => pos(a.b) + size(a.b) / 2 - (pos(c.b) + size(c.b) / 2));
  const first = order[0].b;
  const last = order[order.length - 1].b;
  const span = pos(last) + size(last) - pos(first);
  const total = order.reduce((s, o) => s + size(o.b), 0);
  const gap = (span - total) / (order.length - 1);
  let at = pos(first);
  for (const o of order) {
    const d = at - pos(o.b);
    out[o.i] = axis === "x" ? { dx: d, dy: 0 } : { dx: 0, dy: d };
    at += size(o.b) + gap;
  }
  return out;
}
