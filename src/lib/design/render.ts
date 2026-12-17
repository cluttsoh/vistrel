/**
 * Draws a DesignDoc onto a 2D canvas. The same code paints the editor, the
 * template thumbnails and the final image saved to the library, so a preview
 * can never differ from what the panel shows.
 *
 * Only plain Canvas 2D features are used (no ctx.filter, no letterSpacing
 * property) so Safari and iPad draw the same picture as Chrome.
 */
import qrcode from "qrcode-generator";
import { fontInfo, initials, type ArrowLayer, type ArtLayer, type Brand, type DesignDoc, type ImageLayer, type Layer, type PictureAdjust, type Paint, type QrLayer, type ShapeLayer, type TextLayer, type WidgetLayer } from "./types";
import {
  clockText,
  countdownCells,
  countdownValue,
  dateText,
  fitSize,
  playerStandInFont,
  weatherKey,
  weatherText,
  widgetLayout,
  type Rect,
  type WeatherNow,
} from "./widgets";
import { drawMotion, loopPos, photoMove } from "./motion";

type Ctx = CanvasRenderingContext2D;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RenderAssets {
  /** decoded pictures keyed by storage path; the logo is keyed by its path too */
  images: Map<string, CanvasImageSource & { width: number; height: number }>;
  brand: Pick<Brand, "name" | "logoPath" | "headingFont">;
  noise?: CanvasImageSource;
  /** what live widgets show: the moment, the church's time zone, today's weather */
  live?: {
    now: Date;
    timeZone: string;
    weather?: Record<string, WeatherNow>;
    /** drawing the picture the panel plays: leave out values the player draws on a see-through layer */
    forPanel?: boolean;
  };
}

export function fontString(l: Pick<TextLayer, "font" | "weight" | "italic">, size: number): string {
  const f = fontInfo(l.font);
  const italic = l.italic && f.italic ? "italic " : "";
  return `${italic}${Math.round(l.weight)} ${size.toFixed(2)}px "${f.family}", sans-serif`;
}

// ---------------------------------------------------------------------------
// Paint
// ---------------------------------------------------------------------------
export function makePaint(ctx: Ctx, p: Paint, b: Box): string | CanvasGradient {
  if (p.kind === "solid") return p.color;
  let g: CanvasGradient;
  if (p.kind === "linear") {
    const a = (p.angle * Math.PI) / 180;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const len = Math.abs(b.w * dx) + Math.abs(b.h * dy);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
  } else {
    const cx = b.x + p.cx * b.w;
    const cy = b.y + p.cy * b.h;
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, p.r * Math.max(b.w, b.h)));
  }
  for (const s of p.stops) g.addColorStop(Math.min(1, Math.max(0, s.at)), s.color);
  return g;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------
export interface TextLayout {
  lines: string[];
  size: number;
  lineGap: number;
  height: number;
  spacing: number;
}

function measure(ctx: Ctx, s: string, spacing: number): number {
  if (!spacing) return ctx.measureText(s).width;
  let w = 0;
  for (const ch of s) w += ctx.measureText(ch).width;
  return w + spacing * Math.max(0, [...s].length - 1);
}

function wrap(ctx: Ctx, text: string, width: number, spacing: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/ +/);
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (line && measure(ctx, test, spacing) > width) {
        out.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    out.push(line);
  }
  return out;
}

/** Wraps to the box width, and shrinks the type if one word is wider than the box. */
export function layoutText(ctx: Ctx, l: TextLayer): TextLayout {
  const text = l.uppercase ? l.text.toUpperCase() : l.text;
  let size = Math.max(4, l.size);
  for (let i = 0; i < 40; i++) {
    ctx.font = fontString(l, size);
    const spacing = (l.letterSpacing ?? 0) * size;
    const widest = Math.max(0, ...text.split(/\s+/).map((w) => measure(ctx, w, spacing)));
    if (widest <= l.w || size <= 6) break;
    size *= 0.94;
  }
  ctx.font = fontString(l, size);
  const spacing = (l.letterSpacing ?? 0) * size;
  const lines = wrap(ctx, text, l.w, spacing);
  const lineGap = size * l.lineHeight;
  // Height: every line's advance, but the last line only needs its glyph height.
  const height = Math.max(size, lineGap * (lines.length - 1) + size * Math.max(1, Math.min(1.25, l.lineHeight)));
  return { lines, size, lineGap, height, spacing };
}

function drawTextLine(ctx: Ctx, s: string, x: number, y: number, spacing: number, align: TextLayer["align"]) {
  if (!spacing) {
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
    return;
  }
  const total = measure(ctx, s, spacing);
  let cx = align === "left" ? x : align === "center" ? x - total / 2 : x - total;
  ctx.textAlign = "left";
  for (const ch of s) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function drawText(ctx: Ctx, l: TextLayer, lay: TextLayout) {
  ctx.font = fontString(l, lay.size);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = l.color;
  const ax = l.align === "left" ? l.x : l.align === "center" ? l.x + l.w / 2 : l.x + l.w;
  // Put the first baseline about 0.8em below the top so the box hugs the caps.
  const extra = (lay.size * Math.max(1, Math.min(1.25, l.lineHeight)) - lay.size) / 2;
  const top = l.y + extra + lay.size * 0.8;
  const passes = l.glow ? 2 : 1;
  for (let p = 0; p < passes; p++) {
    if (l.glow && p === 0) {
      ctx.shadowColor = l.glow.color;
      ctx.shadowBlur = l.glow.blur;
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    }
    lay.lines.forEach((line, i) => drawTextLine(ctx, line, ax, top + i * lay.lineGap, lay.spacing, l.align));
  }
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
}

// ---------------------------------------------------------------------------
// Shapes, glows, arrows, QR
// ---------------------------------------------------------------------------
function roundRect(ctx: Ctx, b: Box, r: number) {
  const rr = Math.max(0, Math.min(r, b.w / 2, b.h / 2));
  ctx.beginPath();
  ctx.moveTo(b.x + rr, b.y);
  ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, rr);
  ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, rr);
  ctx.arcTo(b.x, b.y + b.h, b.x, b.y, rr);
  ctx.arcTo(b.x, b.y, b.x + b.w, b.y, rr);
  ctx.closePath();
}

function shapePath(ctx: Ctx, l: ShapeLayer) {
  if (l.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(l.x + l.w / 2, l.y + l.h / 2, Math.abs(l.w / 2), Math.abs(l.h / 2), 0, 0, Math.PI * 2);
  } else {
    roundRect(ctx, l, l.radius ?? 0);
  }
}

function drawShape(ctx: Ctx, l: ShapeLayer) {
  shapePath(ctx, l);
  ctx.fillStyle = makePaint(ctx, l.fill, l);
  ctx.fill();
  if (l.stroke && l.stroke.width > 0) {
    ctx.lineWidth = l.stroke.width;
    ctx.strokeStyle = l.stroke.color;
    ctx.stroke();
  }
}

/** rgba() from a hex or rgb colour with a new alpha. */
export function withAlpha(color: string, alpha: number): string {
  const m = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgb = color.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const [r, g, b] = rgb[1].split(",").map((s) => s.trim());
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

function drawGlow(ctx: Ctx, l: Layer & { kind: "glow" }) {
  const cx = l.x + l.w / 2;
  const cy = l.y + l.h / 2;
  const r = Math.max(l.w, l.h) / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(l.w / (2 * r) || 1, l.h / (2 * r) || 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, withAlpha(l.color, l.strength));
  g.addColorStop(0.45, withAlpha(l.color, l.strength * 0.45));
  g.addColorStop(1, withAlpha(l.color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.restore();
}

function drawArrow(ctx: Ctx, l: ArrowLayer) {
  const s = Math.min(l.w, l.h);
  const cx = l.x + l.w / 2;
  const cy = l.y + l.h / 2;
  if (l.badge !== "none") {
    if (l.badgeGlow) {
      ctx.shadowColor = withAlpha(l.badgeColor, 0.6);
      ctx.shadowBlur = s * 0.45;
    }
    ctx.fillStyle = l.badgeColor;
    if (l.badge === "circle") {
      ctx.beginPath();
      ctx.arc(cx, cy, s / 2, 0, Math.PI * 2);
    } else {
      roundRect(ctx, { x: cx - s / 2, y: cy - s / 2, w: s, h: s }, s * 0.18);
    }
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
  }
  const a = l.badge === "none" ? s * 0.46 : s * 0.27;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((l.direction * Math.PI) / 180);
  ctx.strokeStyle = l.color;
  ctx.lineWidth = Math.max(1, s * l.weight);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, a);
  ctx.lineTo(0, -a);
  ctx.moveTo(-a * 0.78, -a + a * 0.78);
  ctx.lineTo(0, -a);
  ctx.lineTo(a * 0.78, -a + a * 0.78);
  ctx.stroke();
  ctx.restore();
}

function drawQr(ctx: Ctx, l: QrLayer) {
  const s = Math.min(l.w, l.h);
  roundRect(ctx, { x: l.x, y: l.y, w: s, h: s }, s * 0.06);
  ctx.fillStyle = l.background;
  ctx.fill();
  let qr: ReturnType<typeof qrcode>;
  try {
    qr = qrcode(0, "M");
    qr.addData(l.value || " ");
    qr.make();
  } catch {
    return;
  }
  const n = qr.getModuleCount();
  const pad = s * 0.08;
  const cell = (s - pad * 2) / n;
  ctx.fillStyle = l.color;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      // Slight overlap avoids hairline seams between modules.
      if (qr.isDark(r, c)) ctx.fillRect(l.x + pad + c * cell, l.y + pad + r * cell, cell + 0.5, cell + 0.5);
    }
  }
}

// ---------------------------------------------------------------------------
// Pictures and the logo
// ---------------------------------------------------------------------------
let pictureScratch: HTMLCanvasElement | OffscreenCanvas | null = null;
function pictureCanvas(w: number, h: number) {
  if (!pictureScratch) pictureScratch = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
  pictureScratch.width = w;
  pictureScratch.height = h;
  return pictureScratch;
}

function drawPicture(ctx: Ctx, img: CanvasImageSource & { width: number; height: number }, b: Box, fit: "contain" | "cover", radius = 0, adj?: PictureAdjust) {
  // A playing <video> reports its picture size separately from its element size.
  const iw = ("videoWidth" in img ? img.videoWidth : img.width) || 1;
  const ih = ("videoHeight" in img ? img.videoHeight : img.height) || 1;
  const zoom = adj?.zoom ?? 1;
  const scale = (fit === "cover" ? Math.max(b.w / iw, b.h / ih) : Math.min(b.w / iw, b.h / ih)) * zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  // Overflow is shared out by the focus point; a smaller picture sits by it too.
  const x = b.x + (b.w - dw) * (adj?.fx ?? 0.5);
  const y = b.y + (b.h - dh) * (adj?.fy ?? 0.5);
  ctx.save();
  if (radius > 0 || fit === "cover" || dw > b.w + 0.5 || dh > b.h + 0.5) {
    roundRect(ctx, b, radius);
    ctx.clip();
  }
  if (adj?.flip) {
    ctx.translate(x + dw / 2, 0);
    ctx.scale(-1, 1);
    ctx.translate(-(x + dw / 2), 0);
  }
  let source: CanvasImageSource = img;
  if (adj?.mono || adj?.tint) {
    // Colour changes are made on a copy, so they only touch the picture's own pixels.
    const m = ctx.getTransform();
    const k = Math.min(1, Math.max(0.05, Math.hypot(m.a, m.b)) * Math.max(dw / iw, dh / ih));
    const c = pictureCanvas(Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k)));
    const g = c.getContext("2d") as CanvasRenderingContext2D | null;
    if (g) {
      g.drawImage(img, 0, 0, c.width, c.height);
      if (adj.mono) {
        g.globalCompositeOperation = "saturation";
        g.fillStyle = "#808080";
        g.fillRect(0, 0, c.width, c.height);
      }
      if (adj.tint) {
        g.globalCompositeOperation = "color";
        g.globalAlpha = adj.tint.amount;
        g.fillStyle = adj.tint.color;
        g.fillRect(0, 0, c.width, c.height);
        g.globalAlpha = 1;
      }
      g.globalCompositeOperation = "destination-in";
      g.drawImage(img, 0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-over";
      source = c;
    }
  }
  ctx.drawImage(source, x, y, dw, dh);
  ctx.restore();
}

function drawImage(ctx: Ctx, l: ImageLayer, assets: RenderAssets) {
  const path = l.src.type === "logo" ? assets.brand.logoPath : l.src.path;
  const img = path ? assets.images.get(path) : undefined;
  if (img) {
    drawPicture(ctx, img, l, l.fit, l.radius, l.adjust);
    return;
  }
  if (l.src.type === "logo") {
    // No logo uploaded yet: the initials in a fine ring, like a seal.
    const s = Math.min(l.w, l.h);
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    const color = l.monogramColor ?? "#FFFFFF";
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.beginPath();
    ctx.arc(cx, cy, s / 2 - ctx.lineWidth, 0, Math.PI * 2);
    ctx.stroke();
    const letters = initials(assets.brand.name);
    ctx.fillStyle = color;
    ctx.font = fontString({ font: assets.brand.headingFont, weight: 600 }, s * (letters.length > 1 ? 0.34 : 0.44));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letters, cx, cy + s * 0.02);
    ctx.textBaseline = "alphabetic";
    return;
  }
  // A library picture that is missing or still loading.
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  roundRect(ctx, l, l.radius ?? 0);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Live widgets (see widgets.ts for how the panel keeps them live)
// ---------------------------------------------------------------------------
function lineIn(ctx: Ctx, text: string, box: Rect, size: number, font: Pick<TextLayer, "font" | "weight" | "italic">, color: string, spacing = 0) {
  ctx.font = fontString(font, size);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  // Shrink if the real face runs wider than the rule of thumb allowed.
  let s = size;
  for (let i = 0; i < 20 && measure(ctx, text, spacing * s) > box.w; i++) {
    s *= 0.94;
    ctx.font = fontString(font, s);
  }
  drawTextLine(ctx, text, box.x + box.w / 2, box.y + box.h / 2 + s * 0.04, spacing * s, "center");
  ctx.textBaseline = "alphabetic";
}

function drawWidget(ctx: Ctx, l: WidgetLayer, assets: RenderAssets) {
  const now = assets.live?.now ?? new Date();
  const tz = assets.live?.timeZone ?? "America/New_York";
  roundRect(ctx, l, l.radius);
  ctx.fillStyle = l.plate;
  ctx.fill();
  if (l.border) {
    const bw = Math.max(1, Math.min(l.w, l.h) * 0.012);
    roundRect(ctx, { x: l.x + bw * 2, y: l.y + bw * 2, w: l.w - bw * 4, h: l.h - bw * 4 }, Math.max(0, l.radius - bw * 2));
    ctx.lineWidth = bw;
    ctx.strokeStyle = l.border;
    ctx.stroke();
  }
  const lay = widgetLayout(l);
  if (lay.label) {
    const text = l.label.toUpperCase();
    lineIn(ctx, text, lay.label, lay.labelSize, { font: "inter", weight: 700 }, l.labelColor, 0.22);
  }
  const body = { font: l.font, weight: l.weight };
  if (l.widget === "clock") {
    const face = { font: playerStandInFont(l.font), weight: l.weight >= 600 ? 700 : 400 };
    const t = clockText(now, tz, l.hour12 !== false);
    lineIn(ctx, t, lay.rows[0], fitSize(lay.rows[0], t.length), face, l.valueColor);
    if (lay.rows[1]) {
      const d = dateText(now, tz);
      lineIn(ctx, d, lay.rows[1], fitSize(lay.rows[1], d.length, 0.62), face, l.labelColor);
    }
  } else if (l.widget === "weather") {
    // The player's weather layer has no background of its own, so the saved picture leaves the space clear.
    if (assets.live?.forPanel && l.lat != null && l.lon != null) return;
    const face = { font: playerStandInFont(l.font), weight: l.weight >= 600 ? 700 : 400 };
    const w = assets.live?.weather?.[weatherKey(l)];
    const t = weatherText(w, l.unit);
    lineIn(ctx, t, lay.value, fitSize(lay.value, t.length), face, l.valueColor);
  } else {
    const v = countdownValue(l, now, tz);
    if (v.kind === "text") {
      lineIn(ctx, v.text, lay.value, fitSize(lay.value, v.text.length, 0.7), body, l.valueColor);
    } else {
      const cells = countdownCells(lay.value, v.cells.length);
      const numSize = Math.min(...cells.map((c, i) => fitSize(c.num, Math.max(2, v.cells[i].n.length), 0.92)));
      const unitSize = Math.min(...cells.map((c, i) => fitSize(c.unit, v.cells[i].unit.length + 2, 0.62)));
      cells.forEach((c, i) => {
        lineIn(ctx, v.cells[i].n, c.num, numSize, body, l.valueColor);
        lineIn(ctx, v.cells[i].unit.toUpperCase(), c.unit, unitSize, { font: "inter", weight: 700 }, l.labelColor, 0.18);
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------
function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function ridge(ctx: Ctx, b: Box, points: number[], color: string) {
  ctx.beginPath();
  ctx.moveTo(b.x, b.y + b.h);
  points.forEach((p, i) => ctx.lineTo(b.x + (b.w * i) / (points.length - 1), b.y + b.h * p));
  ctx.lineTo(b.x + b.w, b.y + b.h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 1));

/**
 * Scenery: drawn art clipped to its box, with flips and soft focus. Soft
 * focus draws small and scales up, which every browser does the same way
 * (canvas filters aren't everywhere yet).
 */
function drawArt(ctx: Ctx, l: ArtLayer) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(l.x, l.y, l.w, l.h);
  ctx.clip();
  if (l.flipX || l.flipY) {
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    ctx.translate(cx, cy);
    ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
    ctx.translate(-cx, -cy);
  }
  const soft = clampN(l.blur ?? 0, 0, 1);
  const off = soft > 0.02 ? scratchCanvas(l.w, l.h, 1 / (1 + soft * 14)) : null;
  if (off) {
    const { canvas, ctx: o, f } = off;
    o.scale(f, f);
    o.translate(-l.x, -l.y);
    drawArtBody(o, l);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas as CanvasImageSource, l.x, l.y, l.w, l.h);
  } else {
    drawArtBody(ctx, l);
  }
  ctx.restore();
}

function scratchCanvas(w: number, h: number, f: number): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Ctx; f: number } | null {
  const cw = Math.max(1, Math.round(w * f));
  const ch = Math.max(1, Math.round(h * f));
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof OffscreenCanvas !== "undefined") canvas = new OffscreenCanvas(cw, ch);
  else if (typeof document !== "undefined") {
    canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas?.getContext("2d") as Ctx | null | undefined;
  return canvas && ctx ? { canvas, ctx, f: cw / w } : null;
}

function heart(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.35);
  ctx.bezierCurveTo(x, y - r * 0.2, x - r, y - r * 0.25, x - r, y + r * 0.25);
  ctx.bezierCurveTo(x - r, y + r * 0.7, x - r * 0.2, y + r * 0.95, x, y + r * 1.25);
  ctx.bezierCurveTo(x + r * 0.2, y + r * 0.95, x + r, y + r * 0.7, x + r, y + r * 0.25);
  ctx.bezierCurveTo(x + r, y - r * 0.25, x, y - r * 0.2, x, y + r * 0.35);
  ctx.closePath();
}

function sparkle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.closePath();
}

function drawArtBody(ctx: Ctx, l: ArtLayer) {
  const c = (i: number) => l.colors[i] ?? l.colors[l.colors.length - 1] ?? "#ffffff";
  const pick = (r: number) => c(Math.floor(r * Math.max(1, l.colors.length)));
  const rand = seeded(l.seed ? `${l.id}:${l.seed}` : l.id);
  const D = clampN(l.density ?? 1, 0.3, 2.5);
  const Z = clampN(l.scale ?? 1, 0.4, 2.5);
  const S = Math.min(l.w, l.h);
  switch (l.art) {
    case "rays": {
      const ox = l.x + l.w * 0.5;
      const oy = l.y;
      const R = Math.hypot(l.w, l.h) * 1.1;
      const n = Math.max(6, Math.round(22 * D));
      ctx.fillStyle = c(0);
      for (let i = 0; i < n; i++) {
        const a0 = Math.PI * 0.08 + (i / n) * Math.PI * 0.84;
        const a1 = a0 + (Math.PI * 0.84) / n / 2.4;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(a0) * R, oy + Math.sin(a0) * R);
        ctx.lineTo(ox + Math.cos(a1) * R, oy + Math.sin(a1) * R);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "mountains": {
      ridge(ctx, l, [0.3, 0.14, 0.24, 0.04, 0.2, 0.1, 0.22], c(0));
      ridge(ctx, l, [0.42, 0.3, 0.38, 0.24, 0.34, 0.28, 0.36], c(1));
      ridge(ctx, l, [0.58, 0.5, 0.56, 0.46, 0.55, 0.5, 0.54], c(2));
      break;
    }
    case "hills": {
      const hill = (y0: number, amp: number, color: string, phase: number) => {
        ctx.beginPath();
        ctx.moveTo(l.x, l.y + l.h);
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          ctx.lineTo(l.x + t * l.w, l.y + l.h * (y0 + amp * Math.sin(t * Math.PI * 1.6 + phase)));
        }
        ctx.lineTo(l.x + l.w, l.y + l.h);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      };
      hill(0.35, 0.12, c(0), 0.4);
      hill(0.55, 0.1, c(1), 2.2);
      hill(0.75, 0.08, c(2), 4.1);
      break;
    }
    case "waves": {
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.moveTo(l.x, l.y + l.h);
        const y0 = 0.15 + k * 0.22;
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          ctx.lineTo(l.x + t * l.w, l.y + l.h * (y0 + 0.05 * Math.sin(t * Math.PI * 3 + k * 1.3)));
        }
        ctx.lineTo(l.x + l.w, l.y + l.h);
        ctx.closePath();
        ctx.fillStyle = c(k);
        ctx.fill();
      }
      break;
    }
    case "snow": {
      const n = Math.round(((l.w * l.h) / 2600) * D);
      for (let i = 0; i < n; i++) {
        const r = (0.6 + rand() * 2.2) * (Math.min(l.w, l.h) / 500) * Z;
        ctx.fillStyle = withAlpha(c(0), 0.25 + rand() * 0.6);
        ctx.beginPath();
        ctx.arc(l.x + rand() * l.w, l.y + rand() * l.h, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "stars": {
      const n = Math.round(((l.w * l.h) / 9000) * D);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = (0.5 + rand() * 1.6) * (Math.min(l.w, l.h) / 500) * Z;
        ctx.fillStyle = withAlpha(c(0), 0.35 + rand() * 0.6);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        if (rand() > 0.9) {
          ctx.strokeStyle = withAlpha(c(0), 0.5);
          ctx.lineWidth = r * 0.6;
          ctx.beginPath();
          ctx.moveTo(x - r * 5, y);
          ctx.lineTo(x + r * 5, y);
          ctx.moveTo(x, y - r * 5);
          ctx.lineTo(x, y + r * 5);
          ctx.stroke();
        }
      }
      break;
    }
    case "hazard": {
      // Diagonal warning stripes across the band.
      const band = Math.min(l.h, l.w);
      const step = Math.max(8, band * 1.1);
      ctx.fillStyle = c(0);
      for (let x = l.x - l.h; x < l.x + l.w + l.h; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, l.y + l.h);
        ctx.lineTo(x + step / 2, l.y + l.h);
        ctx.lineTo(x + step / 2 + l.h, l.y);
        ctx.lineTo(x + l.h, l.y);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "dots": {
      const step = Math.min(l.w, l.h) / (14 * D);
      for (let y = l.y + step / 2; y < l.y + l.h; y += step) {
        for (let x = l.x + step / 2; x < l.x + l.w; x += step) {
          const t = (y - l.y) / l.h;
          ctx.fillStyle = withAlpha(c(0), 0.5 * (1 - t));
          ctx.beginPath();
          ctx.arc(x, y, step * 0.12 * Z * (1 - t * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "bokeh": {
      // Soft out-of-focus lights, like a lit room behind the lens.
      const n = Math.max(3, Math.round(((l.w * l.h) / 95000) * D));
      const s = Math.min(l.w, l.h) * Z;
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = s * (0.025 + rand() * 0.065);
        const col = c(Math.floor(rand() * Math.max(1, l.colors.length)));
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const a = 0.12 + rand() * 0.26;
        g.addColorStop(0, withAlpha(col, a));
        g.addColorStop(0.7, withAlpha(col, a * 0.75));
        g.addColorStop(0.92, withAlpha(col, a * 0.95));
        g.addColorStop(1, withAlpha(col, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "garland": {
      // Evergreen boughs swagged across the top, with warm bulbs.
      const s = l.w / 1080;
      const swags = Math.max(2, Math.round(l.w / 560));
      const sw = l.w / swags;
      const depth = Math.min(l.h * 0.55, sw * 0.22);
      const at = (t: number) => {
        const k = (t * swags) % 1;
        return l.y + l.h * 0.18 + Math.sin(k * Math.PI) * depth;
      };
      for (let pass = 0; pass < 3; pass++) {
        const col = c(pass === 0 ? 0 : pass === 1 ? 1 : 0);
        const steps = Math.round(l.w / (6 * s));
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const cx = l.x + t * l.w;
          const cy = at(t) + (rand() - 0.5) * 14 * s;
          const len = (26 + rand() * 30) * s * (pass === 2 ? 0.7 : 1);
          const a = (rand() - 0.5) * Math.PI * 1.6 + Math.PI / 2;
          ctx.strokeStyle = withAlpha(col, pass === 2 ? 0.9 : 0.75);
          ctx.lineWidth = (3 + rand() * 3) * s;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
          ctx.stroke();
        }
      }
      const bulbs = swags * 7;
      for (let i = 0; i < bulbs; i++) {
        const t = (i + 0.5) / bulbs;
        const bx = l.x + t * l.w;
        const by = at(t) + 10 * s;
        const r = 9 * s;
        const col = c(2);
        const halo = ctx.createRadialGradient(bx, by, 0, bx, by, r * 6);
        halo.addColorStop(0, withAlpha(col, 0.55));
        halo.addColorStop(1, withAlpha(col, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(bx - r * 6, by - r * 6, r * 12, r * 12);
        ctx.fillStyle = "#FFF6DF";
        ctx.beginPath();
        ctx.arc(bx, by, r * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "blossom": {
      // A flowering branch reaching in from the top corners.
      const s = (Math.min(l.w, l.h * 3.6) / 1080) * Z;
      const branch = (x0: number, y0: number, dir: number) => {
        ctx.strokeStyle = c(0);
        ctx.lineCap = "round";
        let x = x0;
        let y = y0;
        let a = dir > 0 ? 0.35 : Math.PI - 0.35;
        const flowers: [number, number][] = [];
        for (let i = 0; i < 13; i++) {
          const len = (38 + rand() * 22) * s;
          const nx = x + Math.cos(a) * len;
          const ny = y + Math.sin(a) * len;
          ctx.lineWidth = Math.max(1, (14 - i) * 1.6 * s);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(nx, ny);
          ctx.stroke();
          if (i > 2) flowers.push([nx + (rand() - 0.5) * 50 * s, ny + (rand() - 0.5) * 50 * s]);
          if (i > 4 && rand() > 0.4) flowers.push([nx + (rand() - 0.5) * 40 * s, ny + 20 * s]);
          x = nx;
          y = ny;
          a += (rand() - 0.4) * 0.35 * (dir > 0 ? 1 : -1);
        }
        for (const [fx, fy] of flowers) {
          const r = (20 + rand() * 16) * s;
          for (let p = 0; p < 5; p++) {
            const pa = (p / 5) * Math.PI * 2 + rand();
            ctx.fillStyle = withAlpha(c(1), 0.9);
            ctx.beginPath();
            ctx.ellipse(fx + Math.cos(pa) * r * 0.55, fy + Math.sin(pa) * r * 0.55, r * 0.55, r * 0.38, pa, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = c(2);
          ctx.beginPath();
          ctx.arc(fx, fy, r * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      branch(l.x - 10 * s, l.y + l.h * 0.12, 1);
      branch(l.x + l.w + 10 * s, l.y + l.h * 0.3, -1);
      break;
    }
    case "cross": {
      const s = Math.min(l.w, l.h);
      const cx = l.x + l.w / 2;
      const t = s * 0.07;
      ctx.fillStyle = c(0);
      ctx.fillRect(cx - t / 2, l.y, t, l.h);
      ctx.fillRect(cx - s * 0.32, l.y + l.h * 0.28, s * 0.64, t);
      break;
    }
    case "candle": {
      const s = Math.min(l.w, l.h);
      const cx = l.x + l.w / 2;
      const top = l.y + l.h * 0.36;
      const bw = s * 0.2;
      // warm halo
      const halo = ctx.createRadialGradient(cx, top, 0, cx, top, s * 0.6);
      halo.addColorStop(0, withAlpha(c(1), 0.55));
      halo.addColorStop(1, withAlpha(c(1), 0));
      ctx.fillStyle = halo;
      ctx.fillRect(l.x, l.y, l.w, l.h);
      // wax
      const wax = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
      wax.addColorStop(0, "#E2D3B8");
      wax.addColorStop(0.45, c(0));
      wax.addColorStop(1, "#C7B593");
      ctx.fillStyle = wax;
      roundRect(ctx, { x: cx - bw / 2, y: top + s * 0.1, w: bw, h: l.y + l.h - top }, bw * 0.12);
      ctx.fill();
      // wick
      ctx.fillStyle = "#3A2A1A";
      ctx.fillRect(cx - s * 0.006, top + s * 0.05, s * 0.012, s * 0.06);
      // flame
      ctx.shadowColor = withAlpha(c(1), 0.8);
      ctx.shadowBlur = s * 0.15;
      const fl = ctx.createRadialGradient(cx, top + s * 0.02, 0, cx, top, s * 0.11);
      fl.addColorStop(0, "#FFFFFF");
      fl.addColorStop(0.3, "#FFE6A6");
      fl.addColorStop(0.75, c(1));
      fl.addColorStop(1, withAlpha(c(1), 0));
      ctx.fillStyle = fl;
      ctx.beginPath();
      ctx.moveTo(cx, top - s * 0.13);
      ctx.bezierCurveTo(cx + s * 0.07, top - s * 0.02, cx + s * 0.06, top + s * 0.07, cx, top + s * 0.075);
      ctx.bezierCurveTo(cx - s * 0.06, top + s * 0.07, cx - s * 0.07, top - s * 0.02, cx, top - s * 0.13);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      break;
    }
    case "confetti": {
      const n = Math.round(((l.w * l.h) / 14000) * D);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = S * (0.006 + rand() * 0.01) * Z;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rand() * Math.PI);
        ctx.fillStyle = withAlpha(pick(rand()), 0.75 + rand() * 0.25);
        const shape = rand();
        if (shape < 0.45) ctx.fillRect(-r, -r * 0.45, r * 2, r * 0.9);
        else if (shape < 0.8) {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = r * 0.45;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-r * 1.4, 0);
          ctx.bezierCurveTo(-r * 0.5, -r, r * 0.5, r, r * 1.4, 0);
          ctx.stroke();
        }
        ctx.restore();
      }
      break;
    }
    case "watercolor": {
      // Soft washes of colour that bleed into each other.
      const n = Math.round(9 * D);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = S * (0.25 + rand() * 0.35) * Z;
        const col = pick(rand());
        for (let k = 0; k < 4; k++) {
          const jx = x + (rand() - 0.5) * r * 0.4;
          const jy = y + (rand() - 0.5) * r * 0.4;
          const rr = r * (0.6 + rand() * 0.5);
          const g = ctx.createRadialGradient(jx, jy, 0, jx, jy, rr);
          g.addColorStop(0, withAlpha(col, 0.16));
          g.addColorStop(0.6, withAlpha(col, 0.1));
          g.addColorStop(0.9, withAlpha(col, 0.14));
          g.addColorStop(1, withAlpha(col, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(jx, jy, rr, rr * (0.75 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "florals": {
      // Clusters of simple flowers and leaves in the corners.
      const flower = (x: number, y: number, r: number, col: string) => {
        const petals = 5 + Math.floor(rand() * 3);
        const turn = rand() * Math.PI;
        for (let p = 0; p < petals; p++) {
          const a = turn + (p / petals) * Math.PI * 2;
          ctx.fillStyle = withAlpha(col, 0.92);
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.55, r * 0.32, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = c(3);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.24, 0, Math.PI * 2);
        ctx.fill();
      };
      const leaf = (x: number, y: number, r: number, a: number) => {
        ctx.fillStyle = withAlpha(c(2), 0.9);
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r, r * 0.38, a, 0, Math.PI * 2);
        ctx.fill();
      };
      const cluster = (cx: number, cy: number) => {
        const n = Math.round(7 * D);
        for (let i = 0; i < n * 1.4; i++) leaf(cx + (rand() - 0.5) * S * 0.4 * Z, cy + (rand() - 0.5) * S * 0.4 * Z, S * 0.05 * Z, rand() * Math.PI * 2);
        for (let i = 0; i < n; i++) {
          flower(cx + (rand() - 0.5) * S * 0.36 * Z, cy + (rand() - 0.5) * S * 0.36 * Z, S * (0.035 + rand() * 0.04) * Z, c(rand() < 0.5 ? 0 : 1));
        }
      };
      cluster(l.x + S * 0.08, l.y + S * 0.08);
      cluster(l.x + l.w - S * 0.08, l.y + l.h - S * 0.08);
      break;
    }
    case "leaves": {
      const n = Math.round(((l.w * l.h) / 60000) * D);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = S * (0.02 + rand() * 0.025) * Z;
        const a = rand() * Math.PI * 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillStyle = withAlpha(pick(rand()), 0.85);
        ctx.beginPath();
        ctx.moveTo(-r * 1.6, 0);
        ctx.quadraticCurveTo(0, -r, r * 1.6, 0);
        ctx.quadraticCurveTo(0, r, -r * 1.6, 0);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.18)";
        ctx.lineWidth = Math.max(1, r * 0.08);
        ctx.beginPath();
        ctx.moveTo(-r * 1.9, 0);
        ctx.lineTo(r * 1.4, 0);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case "hearts": {
      const n = Math.round(((l.w * l.h) / 45000) * D);
      for (let i = 0; i < n; i++) {
        const r = S * (0.012 + rand() * 0.028) * Z;
        ctx.save();
        ctx.translate(l.x + rand() * l.w, l.y + rand() * l.h);
        ctx.rotate((rand() - 0.5) * 0.8);
        ctx.fillStyle = withAlpha(pick(rand()), 0.35 + rand() * 0.55);
        heart(ctx, 0, -r * 0.5, r);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case "geometric": {
      // Low-poly facets in close shades.
      const cols = Math.max(3, Math.round(6 / Z));
      const cell = l.w / cols;
      const rows = Math.ceil(l.h / cell) + 1;
      const pts: [number, number][][] = [];
      for (let r = 0; r <= rows; r++) {
        pts.push([]);
        for (let q = 0; q <= cols; q++) {
          const edge = q === 0 || q === cols;
          pts[r].push([l.x + q * cell + (edge ? 0 : (rand() - 0.5) * cell * 0.6), l.y + r * cell + (rand() - 0.5) * cell * 0.6]);
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let q = 0; q < cols; q++) {
          const [a, b, d, e] = [pts[r][q], pts[r][q + 1], pts[r + 1][q], pts[r + 1][q + 1]];
          for (const tri of [[a, b, e], [a, e, d]] as [number, number][][]) {
            ctx.fillStyle = withAlpha(pick(rand()), 0.18 + rand() * 0.3 * D);
            ctx.beginPath();
            ctx.moveTo(tri[0][0], tri[0][1]);
            ctx.lineTo(tri[1][0], tri[1][1]);
            ctx.lineTo(tri[2][0], tri[2][1]);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      break;
    }
    case "ribbons": {
      // Flowing lines that sweep across.
      const n = Math.round(5 * D);
      for (let k = 0; k < n; k++) {
        const y0 = l.y + l.h * (0.25 + rand() * 0.5);
        const amp = l.h * (0.12 + rand() * 0.18);
        const ph = rand() * Math.PI * 2;
        ctx.strokeStyle = withAlpha(pick(rand()), 0.35 + rand() * 0.45);
        ctx.lineWidth = S * (0.004 + rand() * 0.012) * Z;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const t = i / 80;
          const x = l.x + t * l.w;
          const y = y0 + Math.sin(t * Math.PI * 1.4 + ph) * amp + Math.sin(t * Math.PI * 3.1 + ph * 2) * amp * 0.25;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      break;
    }
    case "rings": {
      // Thin halos spreading from a point, like ripples or a soft spotlight.
      const cx = l.x + l.w * 0.5;
      const cy = l.y + l.h * 0.38;
      const n = Math.round(9 * D);
      const step = (Math.hypot(l.w, l.h) / 2 / n) * Z;
      for (let i = 1; i <= n; i++) {
        ctx.strokeStyle = withAlpha(c(i % Math.max(1, l.colors.length)), 0.5 * (1 - i / (n + 1)));
        ctx.lineWidth = Math.max(1, S * 0.004);
        ctx.beginPath();
        ctx.arc(cx, cy, step * i, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case "sparkles": {
      const n = Math.round(((l.w * l.h) / 40000) * D);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = S * (0.008 + rand() * 0.03) * Z;
        const col = pick(rand());
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.8);
        g.addColorStop(0, withAlpha(col, 0.45));
        g.addColorStop(1, withAlpha(col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
        ctx.fillStyle = withAlpha(col, 0.9);
        sparkle(ctx, x, y, r);
        ctx.fill();
      }
      break;
    }
    case "clouds": {
      const n = Math.round(5 * D);
      for (let k = 0; k < n; k++) {
        const cx = l.x + rand() * l.w;
        const cy = l.y + l.h * (0.15 + rand() * 0.7);
        const w = S * (0.25 + rand() * 0.25) * Z;
        const col = pick(rand());
        for (let p = 0; p < 7; p++) {
          const px = cx + (rand() - 0.5) * w;
          const py = cy + (rand() - 0.6) * w * 0.25;
          const r = w * (0.18 + rand() * 0.16);
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, withAlpha(col, 0.55));
          g.addColorStop(0.7, withAlpha(col, 0.35));
          g.addColorStop(1, withAlpha(col, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "sunburst": {
      const cx = l.x + l.w / 2;
      const cy = l.y + l.h / 2;
      const R = Math.hypot(l.w, l.h);
      const n = Math.max(8, Math.round(28 * D));
      ctx.fillStyle = c(0);
      for (let i = 0; i < n; i += 2) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * 0.5 * Z);
      g.addColorStop(0, withAlpha(c(1), 0.55));
      g.addColorStop(1, withAlpha(c(1), 0));
      ctx.fillStyle = g;
      ctx.fillRect(l.x, l.y, l.w, l.h);
      break;
    }
    case "fireworks": {
      const n = Math.max(1, Math.round(4 * D));
      for (let k = 0; k < n; k++) {
        const cx = l.x + l.w * (0.15 + rand() * 0.7);
        const cy = l.y + l.h * (0.15 + rand() * 0.55);
        const R = S * (0.12 + rand() * 0.12) * Z;
        const col = pick(rand());
        const rays = 28 + Math.floor(rand() * 16);
        ctx.lineCap = "round";
        for (let i = 0; i < rays; i++) {
          const a = (i / rays) * Math.PI * 2 + rand() * 0.1;
          const r0 = R * (0.2 + rand() * 0.15);
          const r1 = R * (0.75 + rand() * 0.25);
          const g = ctx.createLinearGradient(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          g.addColorStop(0, withAlpha(col, 0));
          g.addColorStop(1, withAlpha(col, 0.95));
          ctx.strokeStyle = g;
          ctx.lineWidth = Math.max(1, S * 0.004 * Z);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          ctx.stroke();
          ctx.fillStyle = withAlpha("#FFFFFF", 0.9);
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, Math.max(1, S * 0.003 * Z), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "brush": {
      // A painted swash, good behind a headline.
      const y0 = l.y + l.h * 0.5;
      const th = l.h * 0.5 * Z;
      const passes = Math.round(26 * D);
      for (let i = 0; i < passes; i++) {
        const off = (rand() - 0.5) * th;
        ctx.strokeStyle = withAlpha(c(0), 0.08 + rand() * 0.12);
        ctx.lineWidth = th * (0.12 + rand() * 0.2);
        ctx.lineCap = "round";
        ctx.beginPath();
        const x0 = l.x + l.w * (0.02 + rand() * 0.05);
        const x1 = l.x + l.w * (0.93 + rand() * 0.05);
        ctx.moveTo(x0, y0 + off + th * 0.08);
        ctx.bezierCurveTo(l.x + l.w * 0.35, y0 + off - th * 0.12, l.x + l.w * 0.65, y0 + off + th * 0.1, x1, y0 + off - th * 0.06);
        ctx.stroke();
      }
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// The whole document
// ---------------------------------------------------------------------------

/** The box each layer really covers (text grows with its lines). */
export function layerBox(ctx: Ctx, l: Layer): Box {
  if (l.kind === "text") return { x: l.x, y: l.y, w: l.w, h: layoutText(ctx, l).height };
  if (l.kind === "qr") {
    const s = Math.min(l.w, l.h);
    return { x: l.x, y: l.y, w: s, h: s };
  }
  return { x: l.x, y: l.y, w: l.w, h: l.h };
}

/**
 * `t` is the moment in seconds for designs with movement (see motion.ts);
 * left out, the first frame is drawn, which is also the still preview.
 */
export function renderDoc(ctx: Ctx, doc: DesignDoc, assets: RenderAssets, opts: { scale?: number; skip?: string; t?: number } = {}) {
  const scale = opts.scale ?? 1;
  const u = doc.motion ? loopPos(doc.motion, opts.t ?? 0) : 0;
  const full: Box = { x: 0, y: 0, w: doc.width, h: doc.height };
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  ctx.fillStyle = makePaint(ctx, doc.background, full);
  ctx.fillRect(0, 0, doc.width, doc.height);

  if (doc.photo) {
    // A video background shows its current frame, or its first-frame picture when still.
    const img = assets.images.get(doc.photo.path) ?? (doc.photo.video?.poster ? assets.images.get(doc.photo.video.poster) : undefined);
    if (img) {
      const mv = photoMove(doc, u);
      ctx.save();
      if (mv.scale !== 1 || mv.dx || mv.dy) {
        ctx.translate(doc.width / 2 + mv.dx, doc.height / 2 + mv.dy);
        ctx.scale(mv.scale, mv.scale);
        ctx.translate(-doc.width / 2, -doc.height / 2);
      }
      drawPicture(ctx, img, full, "cover", 0, doc.photo.adjust);
      ctx.restore();
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.95, Math.max(0, doc.photo.dim))})`;
      ctx.fillRect(0, 0, doc.width, doc.height);
    }
  }

  if (doc.motion) drawMotion(ctx, doc, u);

  for (const l of doc.layers) {
    if (l.hidden || l.id === opts.skip) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity ?? 1;
    const box = layerBox(ctx, l);
    if (l.rotation && l.kind !== "widget") {
      ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
      ctx.rotate((l.rotation * Math.PI) / 180);
      ctx.translate(-(box.x + box.w / 2), -(box.y + box.h / 2));
    }
    switch (l.kind) {
      case "text":
        drawText(ctx, l, layoutText(ctx, l));
        break;
      case "shape":
        drawShape(ctx, l);
        break;
      case "glow":
        drawGlow(ctx, l);
        break;
      case "arrow":
        drawArrow(ctx, l);
        break;
      case "image":
        drawImage(ctx, l, assets);
        break;
      case "qr":
        drawQr(ctx, l);
        break;
      case "art":
        drawArt(ctx, l);
        break;
      case "widget":
        drawWidget(ctx, l, assets);
        break;
    }
    ctx.restore();
  }

  if (doc.grain && assets.noise) {
    const pattern = ctx.createPattern(assets.noise, "repeat");
    if (pattern) {
      ctx.globalAlpha = Math.min(0.5, doc.grain);
      ctx.globalCompositeOperation = "overlay";
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, doc.width, doc.height);
    }
  }
  ctx.restore();
}
