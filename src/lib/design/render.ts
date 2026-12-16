/**
 * Draws a DesignDoc onto a 2D canvas. The same code paints the editor, the
 * template thumbnails and the final image saved to the library, so a preview
 * can never differ from what the panel shows.
 *
 * Only plain Canvas 2D features are used (no ctx.filter, no letterSpacing
 * property) so Safari and iPad draw the same picture as Chrome.
 */
import qrcode from "qrcode-generator";
import { FONTS, initials, type ArrowLayer, type ArtLayer, type Brand, type DesignDoc, type ImageLayer, type Layer, type Paint, type QrLayer, type ShapeLayer, type TextLayer } from "./types";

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
}

export function fontString(l: Pick<TextLayer, "font" | "weight" | "italic">, size: number): string {
  const f = FONTS[l.font] ?? FONTS.inter;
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
function drawPicture(ctx: Ctx, img: CanvasImageSource & { width: number; height: number }, b: Box, fit: "contain" | "cover", radius = 0) {
  const iw = img.width || 1;
  const ih = img.height || 1;
  const scale = fit === "cover" ? Math.max(b.w / iw, b.h / ih) : Math.min(b.w / iw, b.h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.save();
  if (radius > 0 || fit === "cover") {
    roundRect(ctx, b, radius);
    ctx.clip();
  }
  ctx.drawImage(img, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh);
  ctx.restore();
}

function drawImage(ctx: Ctx, l: ImageLayer, assets: RenderAssets) {
  const path = l.src.type === "logo" ? assets.brand.logoPath : l.src.path;
  const img = path ? assets.images.get(path) : undefined;
  if (img) {
    drawPicture(ctx, img, l, l.fit, l.radius);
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

function drawArt(ctx: Ctx, l: ArtLayer) {
  const c = (i: number) => l.colors[i] ?? l.colors[l.colors.length - 1] ?? "#ffffff";
  const rand = seeded(l.id);
  ctx.save();
  ctx.beginPath();
  ctx.rect(l.x, l.y, l.w, l.h);
  ctx.clip();
  switch (l.art) {
    case "rays": {
      const ox = l.x + l.w * 0.5;
      const oy = l.y;
      const R = Math.hypot(l.w, l.h) * 1.1;
      const n = 22;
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
      const n = Math.round((l.w * l.h) / 2600);
      for (let i = 0; i < n; i++) {
        const r = (0.6 + rand() * 2.2) * (Math.min(l.w, l.h) / 500);
        ctx.fillStyle = withAlpha(c(0), 0.25 + rand() * 0.6);
        ctx.beginPath();
        ctx.arc(l.x + rand() * l.w, l.y + rand() * l.h, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "stars": {
      const n = Math.round((l.w * l.h) / 9000);
      for (let i = 0; i < n; i++) {
        const x = l.x + rand() * l.w;
        const y = l.y + rand() * l.h;
        const r = (0.5 + rand() * 1.6) * (Math.min(l.w, l.h) / 500);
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
      const step = Math.min(l.w, l.h) / 14;
      for (let y = l.y + step / 2; y < l.y + l.h; y += step) {
        for (let x = l.x + step / 2; x < l.x + l.w; x += step) {
          const t = (y - l.y) / l.h;
          ctx.fillStyle = withAlpha(c(0), 0.5 * (1 - t));
          ctx.beginPath();
          ctx.arc(x, y, step * 0.12 * (1 - t * 0.7), 0, Math.PI * 2);
          ctx.fill();
        }
      }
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
  }
  ctx.restore();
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

export function renderDoc(ctx: Ctx, doc: DesignDoc, assets: RenderAssets, opts: { scale?: number; skip?: string } = {}) {
  const scale = opts.scale ?? 1;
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
    const img = assets.images.get(doc.photo.path);
    if (img) {
      drawPicture(ctx, img, full, "cover");
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.95, Math.max(0, doc.photo.dim))})`;
      ctx.fillRect(0, 0, doc.width, doc.height);
    }
  }

  for (const l of doc.layers) {
    if (l.hidden || l.id === opts.skip) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity ?? 1;
    const box = layerBox(ctx, l);
    if (l.rotation) {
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
