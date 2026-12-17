/**
 * Starting designs. Each template is authored on a 1080×1920 portrait poster
 * and laid out again for the real screen: type and art scale with the width,
 * spacing follows the height, and wide screens (side-by-side groups) get their
 * own arrangement where it matters. Colours come from the church's brand kit.
 */
import { darken, inkOn, lighten, mix } from "./color";
import { newId, type ArtLayer, type Brand, type DesignDoc, type FontKey, type Layer, type Paint, type TextLayer, type WidgetKind, type WidgetLayer } from "./types";
import { makeWidget } from "./widget-presets";
import { nextEaster, nextWall } from "./widgets";

export type TemplateCategory = "wayfinding" | "welcome" | "seasonal" | "events" | "giving" | "menus";
export type Shelf = "church" | "school" | "business";

export const CATEGORIES: { id: TemplateCategory; label: string }[] = [
  { id: "wayfinding", label: "Wayfinding" },
  { id: "welcome", label: "Welcome" },
  { id: "seasonal", label: "Seasonal" },
  { id: "events", label: "Events" },
  { id: "giving", label: "Giving" },
  { id: "menus", label: "Café & menus" },
];

/** A pack's id: built-in packs use a word ("christmas"), packs Vistrel publishes from Admin use "p:<uuid>". */
export type PackId = string;

/** When a pack shows up on Create: fixed dates each year, or around Easter. */
export type Season =
  | { from: string; to: string } // "MM-DD", may wrap the new year
  | { easter: [number, number] }; // days before and after Easter Sunday

export interface Pack {
  id: PackId;
  name: string;
  /** label on the pack's tab, e.g. "Christmas" */
  short: string;
  blurb: string;
  /** no season = an anytime pack */
  season?: Season;
  /** templates from elsewhere that also belong in this pack */
  include?: string[];
}

/**
 * The first two seasonal packs. The full list, with every season, lives in
 * catalog.ts (PACK_LIST); this stays for the templates below that name them.
 */
export const PACKS: Pack[] = [
  { id: "christmas", short: "Christmas", name: "Christmas pack", season: { from: "11-01", to: "12-26" }, blurb: "Countdown, service times, welcome, offering and wayfinding, all in candlelight and evergreen." },
  { id: "easter", short: "Easter", name: "Easter pack", season: { easter: [42, 1] }, blurb: "Holy Week, Good Friday, a sunrise countdown, the egg hunt and an Easter welcome." },
];

export interface BuildOpts {
  /** the church's time zone, for countdown dates */
  timeZone?: string;
  now?: Date;
  /** screens side by side, left to right (library designs resize to fit them) */
  partWidths?: number[];
}

export interface Template {
  id: string;
  name: string;
  category: TemplateCategory;
  shelves: Shelf[];
  pack?: PackId;
  build: (W: number, H: number, brand: Brand, opts?: BuildOpts) => DesignDoc;
}

interface TextOpts {
  x?: number;
  w?: number;
  size: number;
  font?: "heading" | "body" | FontKey;
  weight?: number;
  color: string;
  align?: TextLayer["align"];
  lh?: number;
  ls?: number;
  upper?: boolean;
  italic?: boolean;
  glow?: string;
  name?: string;
}

/** Layout helpers in poster coordinates (1080 wide, 1920 tall). */
export function canvas(W: number, H: number, brand: Brand, opts: BuildOpts = {}) {
  const k = Math.min(W / 1080, H / 1920);
  const ky = H / 1920;
  const X = (x: number) => W / 2 + (x - 540) * k;
  const Y = (y: number) => y * ky;
  const S = (s: number) => s * k;
  const layers: Layer[] = [];
  const font = (f: TextOpts["font"]): FontKey => (f === "heading" || f === undefined ? brand.headingFont : f === "body" ? brand.bodyFont : f);

  const api = {
    W,
    H,
    k,
    wide: W / H > 1.15,
    layers,
    X,
    Y,
    S,
    text(text: string, y: number, o: TextOpts) {
      const x = o.x ?? 90;
      const w = o.w ?? 900;
      layers.push({
        id: newId(),
        kind: "text",
        name: o.name,
        text,
        x: X(x),
        y: Y(y),
        w: S(w),
        h: S(o.size),
        size: S(o.size),
        font: font(o.font),
        weight: o.weight ?? 600,
        italic: o.italic,
        lineHeight: o.lh ?? 1.04,
        letterSpacing: o.ls ?? 0,
        uppercase: o.upper,
        align: o.align ?? "center",
        color: o.color,
        glow: o.glow ? { color: o.glow, blur: S(o.size * 0.5) } : undefined,
      });
    },
    /** Small tracked capitals above a headline. */
    eyebrow(text: string, y: number, color: string, o: Partial<TextOpts> = {}) {
      api.text(text, y, { size: 30, font: "body", weight: 700, ls: 0.3, upper: true, color, ...o });
    },
    arrow(cx: number, cy: number, size: number, direction: number, color: string, badgeColor: string, badge: "circle" | "square" | "none" = "circle", glow = true) {
      const s = S(size);
      layers.push({ id: newId(), kind: "arrow", name: "Arrow", x: X(cx) - s / 2, y: Y(cy) - s / 2, w: s, h: s, direction, color, badge, badgeColor, badgeGlow: glow, weight: badge === "none" ? 0.09 : 0.075 });
    },
    logo(cx: number, cy: number, size: number, color: string) {
      const s = S(size);
      layers.push({ id: newId(), kind: "image", name: "Logo", src: { type: "logo" }, fit: "contain", x: X(cx) - s / 2, y: Y(cy) - s / 2, w: s, h: s, monogramColor: color });
    },
    rule(cx: number, y: number, w: number, color: string, t = 2) {
      layers.push({ id: newId(), kind: "shape", name: "Line", shape: "rect", fill: { kind: "solid", color }, x: X(cx) - S(w) / 2, y: Y(y), w: S(w), h: Math.max(1, S(t)) });
    },
    rect(x: number, y: number, w: number, h: number, fill: Paint, radius = 0, stroke?: { color: string; width: number }) {
      layers.push({ id: newId(), kind: "shape", name: "Shape", shape: "rect", fill, radius: S(radius), x: X(x), y: Y(y), w: S(w), h: Y(y + h) - Y(y), stroke: stroke ? { color: stroke.color, width: S(stroke.width) } : undefined });
    },
    qr(cx: number, y: number, size: number, value: string, color: string, background: string) {
      const s = S(size);
      layers.push({ id: newId(), kind: "qr", name: "QR code", value, color, background, x: X(cx) - s / 2, y: Y(y), w: s, h: s });
    },
    /** A live card (clock, countdown, weather), centred on cx. */
    widget(kind: WidgetKind, cx: number, y: number, w: number, h: number, o: Partial<WidgetLayer> = {}) {
      const box = { x: X(cx - w / 2), y: Y(y), w: S(w), h: S(h) };
      const tz = opts.timeZone ?? "America/New_York";
      layers.push({ ...makeWidget(kind, box, brand, tz, opts.now), radius: S(o.radius ?? 36), ...o, id: newId() } as WidgetLayer);
    },
    /** An egg, for the egg hunt. */
    egg(cx: number, cy: number, w: number, color: string, band: string, tilt = 0) {
      const ew = S(w);
      const eh = ew * 1.3;
      layers.push({ id: newId(), kind: "shape", name: "Egg", shape: "ellipse", fill: lin(180, [0, lighten(color, 0.25)], [1, color]), x: X(cx) - ew / 2, y: Y(cy) - eh / 2, w: ew, h: eh, rotation: tilt });
      layers.push({ id: newId(), kind: "shape", name: "Egg band", shape: "rect", fill: { kind: "solid", color: band }, radius: S(6), x: X(cx) - ew * 0.42, y: Y(cy) - eh * 0.06, w: ew * 0.84, h: eh * 0.12, rotation: tilt });
    },
    /** A pool of light, in fractions of the whole screen. */
    glow(fx: number, fy: number, fr: number, color: string, strength: number) {
      const r = fr * Math.max(W, H * 0.5625);
      layers.push({ id: newId(), kind: "glow", name: "Glow", color, strength, x: fx * W - r, y: fy * H - r, w: r * 2, h: r * 2 });
    },
    /** Scenery across the full width, from fy to fy+fh of the height. */
    art(art: ArtLayer["art"], fy: number, fh: number, colors: string[], opacity = 1) {
      layers.push({ id: newId(), kind: "art", name: art[0].toUpperCase() + art.slice(1), art, colors, opacity, x: 0, y: fy * H, w: W, h: fh * H });
    },
    doc(background: Paint, grain = 0.06): DesignDoc {
      return { version: 1, width: W, height: H, background, grain, layers };
    },
  };
  return api;
}

export const lin = (angle: number, ...colors: [number, string][]): Paint => ({ kind: "linear", angle, stops: colors.map(([at, color]) => ({ at, color })) });
export const rad = (cx: number, cy: number, r: number, ...colors: [number, string][]): Paint => ({ kind: "radial", cx, cy, r, stops: colors.map(([at, color]) => ({ at, color })) });

export function short(name: string) {
  return name.length > 26 ? name.replace(/\b(Church|Community|Fellowship|Ministries)\b/gi, "").trim() : name;
}

// ---------------------------------------------------------------------------
export const TEMPLATES: Template[] = [
  {
    id: "way-three",
    name: "Three directions",
    category: "wayfinding",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bgTop = darken(b.primary, 0.35);
      c.glow(0.5, 0, 0.75, b.secondary, 0.35);
      c.art("dots", 0.82, 0.18, [lighten(b.secondary, 0.4)], 0.25);
      const rows = [
        { label: "Worship Center", sub: "Doors open 15 minutes before", dir: 0, badge: b.secondary },
        { label: "Kids Check-In", sub: "Nursery to 5th grade", dir: 90, badge: b.accent },
        { label: "Students", sub: "Grades 6 to 12, upstairs", dir: 270, badge: lighten(b.primary, 0.35) },
      ];
      if (c.wide) {
        // Side-by-side screens: one column per direction.
        const n = rows.length;
        const colW = W / n;
        const kk = Math.min(colW / 1080, H / 1920) * 1.25;
        rows.forEach((r, i) => {
          const cx = colW * (i + 0.5);
          const s = 300 * kk;
          c.layers.push({ id: newId(), kind: "arrow", name: "Arrow", x: cx - s / 2, y: H * 0.26, w: s, h: s, direction: r.dir, color: inkOn(r.badge), badge: "circle", badgeColor: r.badge, badgeGlow: true, weight: 0.075 });
          c.layers.push({ id: newId(), kind: "text", name: "Label", text: r.label, x: cx - colW * 0.42, y: H * 0.26 + s + 70 * kk, w: colW * 0.84, h: 110 * kk, size: 110 * kk, font: b.headingFont, weight: 600, lineHeight: 1.0, align: "center", color: b.light });
          c.layers.push({ id: newId(), kind: "text", name: "Detail", text: r.sub, x: cx - colW * 0.42, y: H * 0.26 + s + 330 * kk, w: colW * 0.84, h: 40 * kk, size: 40 * kk, font: b.bodyFont, weight: 500, lineHeight: 1.3, align: "center", color: mix(b.light, b.secondary, 0.35) });
          if (i > 0) c.layers.push({ id: newId(), kind: "shape", name: "Line", shape: "rect", fill: { kind: "solid", color: "rgba(255,255,255,0.16)" }, x: colW * i, y: H * 0.2, w: Math.max(1, 2 * kk), h: H * 0.6 });
        });
        return c.doc(lin(180, [0, bgTop], [1, b.dark]));
      }
      c.logo(540, 200, 150, b.light);
      c.eyebrow(short(b.name), 330, mix(b.light, b.secondary, 0.5));
      rows.forEach((r, i) => {
        const y = 560 + i * 420;
        c.arrow(220, y + 90, 210, r.dir, inkOn(r.badge), r.badge);
        c.text(r.label, y + 30, { x: 360, w: 660, size: 82, align: "left", color: b.light, lh: 0.98 });
        c.text(r.sub, y + 140, { x: 362, w: 660, size: 36, font: "body", weight: 500, align: "left", color: mix(b.light, b.secondary, 0.35), lh: 1.3 });
        if (i < rows.length - 1) c.rule(540, y + 300, 900, "rgba(255,255,255,0.14)", 2);
      });
      c.text(b.tagline, 1800, { size: 32, font: "body", weight: 500, color: mix(b.light, b.dark, 0.3), ls: 0.04 });
      return c.doc(lin(180, [0, bgTop], [0.55, darken(b.primary, 0.6)], [1, b.dark]));
    },
  },
  {
    id: "way-hero",
    name: "One big arrow",
    category: "wayfinding",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const warm = mix(b.secondary, "#8A5E34", 0.4);
      c.glow(0.5, 0, 0.7, "#FFD696", 0.42);
      c.art("rays", 0, 0.7, ["rgba(255,236,200,0.05)"]);
      c.logo(540, 300, 170, mix(b.light, b.accent, 0.4));
      c.eyebrow("Welcome in", 600, b.accent);
      c.text("Worship\nCenter", 680, { size: 220, weight: 500, color: b.light, lh: 0.96, glow: "rgba(255,190,110,0.35)", name: "Place" });
      c.arrow(540, 1300, 300, 0, darken(b.dark, 0.2), b.accent);
      c.rule(540, 1700, 160, withA(b.accent, 0.5));
      c.text(b.tagline, 1745, { size: 44, font: "body", weight: 500, color: mix(b.light, warm, 0.25), ls: 0.03 });
      return c.doc(rad(0.5, 0, 1.25, [0, warm], [0.42, darken(warm, 0.55)], [0.78, darken(warm, 0.85)], [1, darken(warm, 0.9)]));
    },
  },
  {
    id: "way-split",
    name: "Kids and students",
    category: "wayfinding",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const teal = "#2EC4A8";
      const coral = "#FF8A5B";
      const gold = "#F5AF14";
      c.glow(0.75, 0.1, 0.45, teal, 0.5);
      c.glow(0.05, 0.32, 0.35, coral, 0.38);
      c.glow(0.6, 0.85, 0.5, gold, 0.3);
      const half = (top: number, eyebrow: string, label: string, sub: string, dir: number, color: string, ink: string, eyebrowColor: string) => {
        c.eyebrow(eyebrow, top, eyebrowColor);
        c.text(label, top + 70, { size: 124, font: "grotesk", weight: 700, color: "#FFFFFF", lh: 0.95, name: "Label" });
        c.arrow(540, top + 430, 230, dir, ink, color);
        c.text(sub, top + 590, { size: 40, font: "body", weight: 500, color: lighten(color, 0.55) });
      };
      half(170, "Kids", "Kids Check-In", "Nursery to 5th grade", 90, coral, "#FFFFFF", "#8FE5D3");
      c.rule(540, 960, 860, "rgba(255,255,255,0.18)");
      half(1110, "Youth", "Students", "Grades 6 to 12, upstairs", 270, gold, "#2A1B0E", "#F5C25A");
      return c.doc(lin(180, [0, "#10424A"], [0.48, "#0B2D34"], [0.52, "#1A1712"], [1, "#241A10"]));
    },
  },
  {
    id: "welcome-home",
    name: "Welcome home",
    category: "welcome",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("rays", 0, 1, ["rgba(255,255,255,0.10)"]);
      c.glow(0.75, 0.04, 0.5, "#FFF3D6", 0.6);
      c.logo(540, 520, 140, "#FFF0D8");
      c.eyebrow(short(b.name), 640, "#FFF0D8");
      c.text("Welcome", 720, { size: 230, weight: 500, color: "#FFFFFF", lh: 0.95, glow: "rgba(90,40,10,0.35)" });
      c.text("home", 930, { size: 230, weight: 500, italic: true, color: "#FFFFFF", lh: 0.95, glow: "rgba(90,40,10,0.35)" });
      c.text("Coffee in the café", 1660, { size: 50, font: "body", weight: 600, ls: 0.12, upper: true, color: "#F6DCC3" });
      c.text("8:30 am to 12:30 pm", 1740, { size: 40, font: "body", weight: 500, color: "#D9B89A" });
      return c.doc(lin(180, [0, "#FCE6C4"], [0.34, "#F0B676"], [0.62, "#B5643A"], [1, "#3E2419"]));
    },
  },
  {
    id: "service-times",
    name: "Service times",
    category: "welcome",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const deep = darken(b.primary, 0.45);
      c.glow(0.15, 0.1, 0.6, b.primary, 0.6);
      c.glow(0.9, 0.7, 0.5, b.secondary, 0.25);
      c.art("stars", 0, 0.5, ["#FFFFFF"], 0.5);
      c.logo(540, 300, 160, b.light);
      c.eyebrow("Join us this Sunday", 520, b.accent);
      c.text("Gather\nwith us", 600, { size: 190, weight: 500, color: b.light, lh: 0.98 });
      c.rect(190, 1110, 700, 420, { kind: "solid", color: "rgba(255,255,255,0.06)" }, 36, { color: withA(b.accent, 0.45), width: 2 });
      c.text("9:00", 1160, { size: 150, font: "grotesk", weight: 600, color: b.accent });
      c.text("10:45", 1330, { size: 150, font: "grotesk", weight: 600, color: b.accent });
      c.text(short(b.name), 1720, { size: 40, font: "body", weight: 600, ls: 0.16, upper: true, color: mix(b.light, deep, 0.25) });
      return c.doc(lin(165, [0, deep], [1, b.dark]));
    },
  },
  {
    id: "connect",
    name: "First time here?",
    category: "welcome",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bg = darken(b.primary, 0.2);
      c.art("hills", 0.7, 0.3, [darken(b.primary, 0.35), darken(b.primary, 0.5), darken(b.primary, 0.65)]);
      c.glow(0.5, 0.25, 0.55, lighten(b.primary, 0.3), 0.5);
      c.eyebrow("New here?", 260, b.accent);
      c.text("We'd love\nto meet you", 330, { size: 150, weight: 500, color: b.light, lh: 1.0 });
      c.qr(540, 790, 420, "https://example.com/connect", darken(b.primary, 0.55), b.light);
      c.text("Scan to say hello", 1260, { size: 48, font: "body", weight: 600, color: b.light });
      c.text("Stop by the Welcome Center for a free gift", 1340, { size: 38, font: "body", weight: 500, color: mix(b.light, bg, 0.3), w: 760, x: 160, lh: 1.3 });
      c.logo(540, 1800, 120, b.light);
      return c.doc(lin(180, [0, darken(b.primary, 0.55)], [1, bg]));
    },
  },
  {
    id: "christmas-eve",
    name: "Christmas Eve",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("stars", 0, 0.6, ["#FFE9C4"], 0.7);
      c.glow(0.12, 0.12, 0.12, "#FFC46B", 0.55);
      c.glow(0.82, 0.07, 0.15, "#FFD08A", 0.45);
      c.glow(0.86, 0.42, 0.1, "#FFB45A", 0.5);
      c.glow(0.14, 0.5, 0.09, "#FFE2B0", 0.5);
      c.eyebrow("December 24", 230, "#E9B96A");
      c.text("Christmas", 310, { size: 200, weight: 500, italic: true, color: "#FFF3DC", lh: 0.95, glow: "rgba(255,200,120,0.35)" });
      c.text("Eve", 510, { size: 200, weight: 500, italic: true, color: "#FFF3DC", lh: 0.95, glow: "rgba(255,200,120,0.35)" });
      c.text("Candlelight Services", 770, { size: 64, font: "body", weight: 500, ls: 0.06, color: "#E8DCC6" });
      c.text("4:00 · 6:00 · 11:00", 880, { size: 84, font: "grotesk", weight: 600, color: "#F3C677" });
      c.text("Childcare at 4 and 6", 1000, { size: 44, font: "body", weight: 500, color: "#B9B2A6" });
      c.layers.push({ id: newId(), kind: "art", name: "Candle", art: "candle", colors: ["#FFF8EA", "#FFA733"], x: c.X(290), y: c.Y(1180), w: c.S(500), h: H - c.Y(1180) });
      return c.doc(rad(0.5, 1, 1.2, [0, "#3B2A1A"], [0.45, "#16213A"], [1, "#070B16"]));
    },
  },
  {
    id: "advent",
    name: "Advent series",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.6, 0.35, "#FFF1D0", 0.8);
      c.art("mountains", 0.55, 0.45, ["#2B2F33", "#1E2226", "#141619"]);
      c.eyebrow("Advent series", 260, "#E8B98A");
      c.text("Waiting", 340, { size: 210, weight: 500, color: "#FFF1DE", lh: 0.95 });
      c.text("with Hope", 550, { size: 140, weight: 500, italic: true, color: "#F6CF98", lh: 1.0 });
      c.text("Week 3 · Joy", 1700, { size: 50, font: "body", weight: 600, ls: 0.2, upper: true, color: "#E9DCCB" });
      c.text("Isaiah 9:6", 1780, { size: 40, font: "body", weight: 500, color: "#A69C90" });
      return c.doc(lin(180, [0, "#1A2430"], [0.3, "#3A3A3E"], [0.55, "#C9773F"], [0.66, "#F2B465"], [1, "#1B1715"]));
    },
  },
  {
    id: "easter",
    name: "Easter sunrise",
    category: "seasonal",
    shelves: ["church"],
    pack: "easter",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.62, 0.5, "#FFF6D8", 0.9);
      c.art("rays", 0.12, 0.88, ["rgba(255,248,225,0.10)"]);
      c.art("hills", 0.62, 0.38, ["#B98A6A", "#7D5A4A", "#3E2C2A"]);
      c.layers.push({ id: newId(), kind: "art", name: "Cross", art: "cross", colors: ["#3E2C2A"], x: c.X(470), y: c.Y(1020), w: c.S(140), h: c.S(260), opacity: 0.9 });
      c.eyebrow("Easter Sunday", 230, "#8A4E3A");
      c.text("He is", 300, { size: 150, weight: 500, italic: true, color: "#5A2E22", lh: 1.0 });
      c.text("Risen", 450, { size: 240, weight: 600, color: "#4A2018", lh: 0.95 });
      c.text("Sunrise 7:00 · 9:00 · 11:00", 1720, { size: 46, font: "body", weight: 600, color: "#FFF1E4", ls: 0.03 });
      return c.doc(lin(180, [0, "#F7C9B0"], [0.35, "#FBD9A8"], [0.6, "#FFE7B8"], [1, "#E9A879"]));
    },
  },
  {
    id: "thanksgiving",
    name: "Give thanks",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.35, 0.5, "#FFB45A", 0.35);
      c.art("hills", 0.66, 0.34, ["#8C3B1E", "#5E2614", "#331509"]);
      c.logo(540, 260, 130, "#F8DDBB");
      c.eyebrow("This season", 400, "#F5B66B");
      c.text("Give", 470, { size: 230, weight: 500, color: "#FFF0DE", lh: 0.95 });
      c.text("thanks", 680, { size: 230, weight: 500, italic: true, color: "#F7C98F", lh: 0.95 });
      c.text("Thanksgiving Eve service\nWednesday at 7:00 pm", 1000, { size: 50, font: "body", weight: 500, color: "#EBCFAF", lh: 1.4 });
      return c.doc(lin(180, [0, "#3A1A10"], [0.5, "#6E2E15"], [1, "#2A1008"]));
    },
  },
  {
    id: "event-date",
    name: "Event with date",
    category: "events",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bg = darken(b.primary, 0.5);
      c.glow(0.85, 0.15, 0.55, b.secondary, 0.4);
      c.glow(0.1, 0.8, 0.5, b.primary, 0.6);
      c.rect(340, 260, 400, 440, { kind: "solid", color: b.light }, 40);
      c.rect(340, 260, 400, 130, { kind: "solid", color: b.secondary }, 40);
      c.rect(340, 330, 400, 60, { kind: "solid", color: b.secondary }, 0);
      c.text("DEC", 285, { x: 340, w: 400, size: 70, font: "body", weight: 800, ls: 0.12, color: inkOn(b.secondary) });
      c.text("14", 420, { x: 340, w: 400, size: 230, font: "grotesk", weight: 700, color: darken(b.primary, 0.4), lh: 1.0 });
      c.eyebrow(short(b.name), 830, b.accent);
      c.text("Family\nWorship Night", 900, { x: 40, w: 1000, size: 124, weight: 600, color: b.light, lh: 1.0 });
      c.text("Saturday · 6:30 pm · Worship Center", 1200, { size: 44, font: "body", weight: 600, color: b.accent });
      c.text("Songs, stories and hot cocoa for every age. Bring a friend.", 1300, { x: 150, w: 780, size: 42, font: "body", weight: 400, color: mix(b.light, bg, 0.25), lh: 1.4 });
      c.logo(540, 1770, 120, b.light);
      return c.doc(lin(180, [0, darken(b.primary, 0.25)], [1, bg]));
    },
  },
  {
    id: "youth-retreat",
    name: "Winter retreat",
    category: "events",
    shelves: ["church", "school"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("snow", 0, 1, ["#FFFFFF"], 0.8);
      c.art("mountains", 0.62, 0.38, ["#24496A", "#16324B", "#0F2638"]);
      c.eyebrow("The Loft Students", 200, "#0F2638");
      c.text("WINTER\nRETREAT", 280, { size: 210, font: "archivo", weight: 900, color: "#FFFFFF", lh: 0.9, glow: "rgba(15,38,56,0.35)" });
      c.text("Jan 8 to 10", 760, { size: 70, font: "body", weight: 700, color: "#10324C" });
      c.text("Pine Lake Camp", 850, { size: 48, font: "body", weight: 500, color: "#1E4A69" });
      c.qr(540, 1400, 300, "https://example.com/retreat", "#0F2638", "#FFFFFF");
      c.text("Sign up by Dec 20", 1730, { size: 46, font: "body", weight: 600, color: "#D6E9F5" });
      return c.doc(lin(180, [0, "#DCEEF7"], [0.38, "#9CC7E0"], [0.7, "#3E6F93"], [1, "#183650"]));
    },
  },
  {
    id: "baptism",
    name: "Baptism Sunday",
    category: "events",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.2, 0.6, "#BDF3FF", 0.45);
      c.art("waves", 0.58, 0.42, ["rgba(120,210,235,0.35)", "rgba(40,140,190,0.45)", "rgba(15,90,140,0.6)", "rgba(8,50,90,0.85)"]);
      c.eyebrow("Celebrate new life", 300, "#BDEFFF");
      c.text("Baptism", 380, { size: 210, weight: 500, color: "#FFFFFF", lh: 0.95 });
      c.text("Sunday", 590, { size: 160, weight: 500, italic: true, color: "#CFF4FF", lh: 1.0 });
      c.text("Sign up at the Next Steps desk", 870, { size: 46, font: "body", weight: 500, color: "#E3F7FF" });
      c.logo(540, 1760, 120, "#FFFFFF");
      return c.doc(lin(180, [0, "#0D3B5E"], [0.5, "#0F5C86"], [1, "#062338"]));
    },
  },
  {
    id: "sermon-series",
    name: "Sermon series",
    category: "events",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const ground = darken(b.primary, 0.7);
      c.glow(0.5, 0.42, 0.45, b.secondary, 0.45);
      c.art("dots", 0, 0.4, [lighten(b.secondary, 0.3)], 0.35);
      c.eyebrow("New series", 560, b.accent);
      c.text("ROOTED", 640, { size: 260, font: "bebas", weight: 400, ls: 0.06, color: b.light, lh: 0.9 });
      c.text("Growing deep in an anxious world", 900, { x: 160, w: 760, size: 56, weight: 500, italic: true, color: mix(b.light, b.secondary, 0.35), lh: 1.25 });
      c.rule(540, 1120, 120, b.accent, 4);
      c.text("Starts this Sunday", 1170, { size: 44, font: "body", weight: 600, ls: 0.14, upper: true, color: b.light });
      c.logo(540, 1760, 120, b.light);
      return c.doc(rad(0.5, 0.42, 1, [0, darken(b.secondary, 0.55)], [0.6, ground], [1, darken(ground, 0.4)]));
    },
  },
  {
    id: "give-qr",
    name: "Give with joy",
    category: "giving",
    shelves: ["church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const g = mix(b.primary, "#1F5A48", 0.3);
      c.glow(0.5, 0.3, 0.55, lighten(g, 0.2), 0.5);
      c.eyebrow("Generosity", 300, b.accent);
      c.text("Give", 380, { size: 230, weight: 500, color: b.light, lh: 0.95 });
      c.text("with joy", 600, { size: 140, weight: 500, italic: true, color: mix(b.light, b.accent, 0.4), lh: 1.0 });
      c.qr(540, 900, 420, "https://example.com/give", darken(g, 0.5), b.light);
      c.text("Scan to give online", 1370, { size: 46, font: "body", weight: 500, color: mix(b.light, g, 0.25) });
      c.text("or text GIVE to 55555", 1440, { size: 40, font: "body", weight: 500, color: mix(b.light, g, 0.4) });
      c.logo(540, 1770, 120, b.light);
      return c.doc(rad(0.5, 0.3, 1.1, [0, g], [0.55, darken(g, 0.4)], [1, darken(g, 0.7)]));
    },
  },
  {
    id: "cafe-menu",
    name: "Café menu",
    category: "menus",
    shelves: ["church", "school", "business"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0, 0.55, "#FFC48C", 0.3);
      c.eyebrow(short(b.name) + " café", 180, "#D9A877");
      c.text("Winter\nmenu", 250, { size: 180, weight: 500, italic: true, color: "#F6E9DA", lh: 0.95 });
      const items = [
        ["Maple latte", "5.25"],
        ["Gingerbread mocha", "5.75"],
        ["Chai, oat milk", "4.95"],
        ["Hot cocoa", "3.50"],
        ["Cinnamon roll", "3.75"],
      ];
      items.forEach(([name, price], i) => {
        const y = 760 + i * 170;
        c.text(name, y, { x: 120, w: 640, size: 60, font: "body", weight: 600, align: "left", color: "#F6E9DA" });
        c.text(price, y, { x: 760, w: 200, size: 60, font: "grotesk", weight: 600, align: "right", color: "#D9A877" });
        if (i < items.length - 1) c.rule(540, y + 110, 840, "rgba(246,233,218,0.18)");
      });
      c.text("Open 8:30 am to 12:30 pm", 1720, { size: 40, font: "body", weight: 600, ls: 0.16, upper: true, color: "#D9A877" });
      return c.doc(lin(180, [0, "#2A1D16"], [1, "#1A120D"]));
    },
  },
  {
    id: "game-night",
    name: "Game night",
    category: "events",
    shelves: ["school"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const navy = darken(b.primary, 0.5);
      c.glow(0.25, 0, 0.45, "#FFFFFF", 0.35);
      c.glow(0.75, 0, 0.45, "#FFFFFF", 0.3);
      c.logo(540, 280, 200, b.secondary);
      c.eyebrow(short(b.name), 450, b.secondary);
      c.text("GAME\nNIGHT", 530, { size: 230, font: "archivo", weight: 900, italic: true, color: "#FFFFFF", lh: 0.88 });
      c.text("Fri · 7:00 pm", 1000, { size: 70, font: "body", weight: 700, color: "#FFFFFF" });
      c.text("vs. Mason Comets", 1090, { size: 48, font: "body", weight: 500, color: lighten(navy, 0.6) });
      c.rule(540, 1260, 1080, b.secondary, 6);
      c.eyebrow("Student section", 1340, b.secondary);
      c.text("BLACKOUT", 1400, { size: 130, font: "archivo", weight: 900, color: "#FFFFFF" });
      c.text("Tickets at the main office", 1700, { size: 44, font: "body", weight: 600, color: lighten(navy, 0.6) });
      return c.doc(lin(180, [0, darken(b.primary, 0.3)], [0.55, navy], [1, darken(navy, 0.5)]));
    },
  },
  {
    id: "campus-directory",
    name: "Building directory",
    category: "wayfinding",
    shelves: ["school", "business", "church"],
    build(W, H, b) {
      const c = canvas(W, H, b);
      const bg = darken(b.primary, 0.45);
      c.logo(540, 220, 150, b.secondary);
      c.eyebrow(short(b.name), 350, lighten(b.primary, 0.6));
      const rows: [string, number][] = [
        ["Main Office", 0],
        ["Gym & Fieldhouse", 90],
        ["Auditorium", 270],
        ["Library", 0],
      ];
      rows.forEach(([label, dir], i) => {
        const y = 520 + i * 260;
        c.arrow(190, y + 80, 150, dir, i === 0 ? inkOn(b.secondary) : darken(b.primary, 0.5), i === 0 ? b.secondary : "#FFFFFF", "square", false);
        c.text(label, y + 40, { x: 310, w: 680, size: 84, font: "montserrat", weight: 800, align: "left", color: "#FFFFFF", lh: 1.0 });
        if (i < rows.length - 1) c.rule(540, y + 200, 900, "rgba(255,255,255,0.14)");
      });
      c.rect(120, 1580, 840, 190, { kind: "solid", color: "rgba(242,183,5,0.14)" }, 24, { color: withA(b.secondary, 0.5), width: 2 });
      c.text("Visitors, please check in at the office", 1630, { x: 160, w: 760, size: 42, font: "body", weight: 600, color: lighten(b.secondary, 0.4), lh: 1.3 });
      return c.doc(lin(180, [0, darken(b.primary, 0.2)], [1, bg]));
    },
  },

  // ---------------------------------------------------------------------------
  // Christmas pack
  // ---------------------------------------------------------------------------
  {
    id: "christmas-countdown",
    name: "Christmas Eve countdown",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const tz = o.timeZone ?? "America/New_York";
      c.art("stars", 0, 0.55, ["#FFE9C4"], 0.6);
      c.art("bokeh", 0, 1, ["#FFC46B", "#FF9E4A", "#FFE6B0"], 0.4);
      c.glow(0.5, 0.42, 0.42, "#FFB45A", 0.32);
      c.eyebrow("Join us for", 250, "#E9B96A");
      c.text("Christmas Eve", 320, { size: 150, weight: 500, italic: true, color: "#FFF3DC", lh: 1.0, glow: "rgba(255,190,110,0.35)" });
      c.widget("countdown", 540, 640, 840, 420, {
        label: "Candlelight services in",
        target: nextWall(12, 24, "16:00", o.now ?? new Date(), tz),
        units: "days",
        done: "Merry Christmas",
        plate: "#1B130D",
        border: "#8A6331",
        valueColor: "#FFF3DC",
        labelColor: "#E9B96A",
        font: "fraunces",
        weight: 500,
      });
      c.text("December 24", 1170, { size: 54, font: "body", weight: 600, ls: 0.2, upper: true, color: "#E9DCC6" });
      c.text("4:00 · 6:00 · 11:00 pm", 1260, { size: 80, font: "grotesk", weight: 600, color: "#F3C677" });
      c.text("Childcare at 4 and 6. Bring someone you love.", 1390, { x: 160, w: 760, size: 42, font: "body", weight: 500, color: "#B9B2A6", lh: 1.35 });
      c.logo(540, 1760, 120, "#F3E3C6");
      return c.doc(rad(0.5, 1, 1.25, [0, "#3B2414"], [0.45, "#141B2E"], [1, "#060912"]));
    },
  },
  {
    id: "christmas-services",
    name: "Christmas service times",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.35, 0.55, "#FFC46B", 0.22);
      c.art("garland", 0, 0.16, ["#1F4A32", "#2E6B45", "#FFC46B"]);
      c.eyebrow(short(b.name), 400, "#E9B96A");
      c.text("Christmas", 470, { size: 190, weight: 500, italic: true, color: "#FFF3DC", lh: 0.95 });
      c.text("at church", 670, { size: 90, weight: 500, color: "#F6CF98", lh: 1.0 });
      const rows: [string, string][] = [
        ["Christmas Sunday", "Worship · 9:00 & 10:45 am"],
        ["Christmas Eve · December 24", "Candlelight 4:00 · 6:00 · 11:00"],
        ["Christmas Day · December 25", "Family worship · 10:00 am"],
      ];
      rows.forEach(([when, what], i) => {
        const y = 900 + i * 250;
        c.eyebrow(when, y, "#E9B96A", { size: 30 });
        c.text(what, y + 60, { size: 58, font: "body", weight: 600, color: "#FFF3DC" });
        if (i < rows.length - 1) c.rule(540, y + 175, 520, "rgba(233,185,106,0.35)");
      });
      c.logo(540, 1760, 120, "#F3E3C6");
      return c.doc(lin(180, [0, "#123224"], [0.55, "#0B1F16"], [1, "#050D09"]));
    },
  },
  {
    id: "christmas-welcome",
    name: "Merry Christmas welcome",
    category: "seasonal",
    shelves: ["church", "school", "business"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("bokeh", 0, 1, ["#FFC46B", "#FF8A5A", "#FFE6B0"], 0.45);
      c.art("snow", 0, 1, ["#FFFFFF"], 0.35);
      c.glow(0.5, 0.45, 0.5, "#FFB070", 0.28);
      c.logo(540, 300, 140, "#F7DDB0");
      c.eyebrow("Welcome home", 470, "#F2C17A");
      c.text("Merry", 560, { size: 170, weight: 500, italic: true, color: "#FFF0DA", lh: 1.0, glow: "rgba(255,170,110,0.35)" });
      c.text("Christmas", 740, { size: 200, weight: 600, color: "#FFF0DA", lh: 0.95, glow: "rgba(255,170,110,0.35)" });
      c.rule(540, 1030, 140, "#F2C17A", 4);
      c.text("We saved you a seat.\nCoffee and cocoa in the lobby.", 1090, { x: 140, w: 800, size: 50, font: "body", weight: 500, color: "#F3D9C2", lh: 1.4 });
      return c.doc(rad(0.5, 0.4, 1.1, [0, "#6A1A26"], [0.6, "#3A0C14"], [1, "#1A0508"]));
    },
  },
  {
    id: "christmas-give",
    name: "Christmas offering",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("stars", 0, 0.45, ["#FFE9C4"], 0.55);
      c.glow(0.5, 0.2, 0.45, "#FFD08A", 0.3);
      c.eyebrow("Christmas offering", 240, "#E9B96A");
      c.text("Give the gift", 310, { size: 130, weight: 500, color: "#FFF3DC", lh: 1.0 });
      c.text("of hope", 450, { size: 130, weight: 500, italic: true, color: "#F3C677", lh: 1.0 });
      c.rect(250, 680, 580, 760, { kind: "solid", color: "#1B130D" }, 44, { color: "#8A6331", width: 3 });
      c.qr(540, 750, 440, "https://example.com/christmas", "#1B130D", "#FFF6E6");
      c.text("Scan to give", 1240, { size: 60, weight: 600, color: "#FFF3DC" });
      c.text("Point your phone camera here", 1325, { size: 32, font: "body", weight: 500, color: "#E9B96A" });
      c.text("Every gift this Christmas goes to families in our town.", 1540, { x: 160, w: 760, size: 42, font: "body", weight: 500, color: "#B9B2A6", lh: 1.35 });
      c.logo(540, 1770, 110, "#F3E3C6");
      return c.doc(lin(180, [0, "#10182A"], [0.6, "#0A0F1C"], [1, "#05070D"]));
    },
  },
  {
    id: "christmas-way",
    name: "Candlelight this way",
    category: "seasonal",
    shelves: ["church"],
    pack: "christmas",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.art("garland", 0, 0.16, ["#1F4A32", "#2E6B45", "#FFC46B"]);
      c.art("bokeh", 0, 1, ["#FFC46B", "#FFE6B0"], 0.3);
      c.glow(0.5, 0.48, 0.35, "#FFB45A", 0.35);
      c.eyebrow("Candlelight service", 430, "#E9B96A");
      c.arrow(540, 760, 300, 0, "#1B130D", "#F3C677");
      c.text("Worship Center", 1000, { x: 60, w: 960, size: 104, weight: 600, color: "#FFF3DC", lh: 1.0 });
      c.text("Doors open 30 minutes before each service", 1170, { x: 140, w: 800, size: 44, font: "body", weight: 500, color: "#D9C7AE", lh: 1.35 });
      c.logo(540, 1760, 120, "#F3E3C6");
      return c.doc(rad(0.5, 0.5, 1.1, [0, "#2E1E12"], [0.6, "#160F0A"], [1, "#080504"]));
    },
  },

  // ---------------------------------------------------------------------------
  // Easter pack
  // ---------------------------------------------------------------------------
  {
    id: "holy-week",
    name: "Holy Week services",
    category: "seasonal",
    shelves: ["church"],
    pack: "easter",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.05, 0.6, "#FFF4DE", 0.7);
      c.art("blossom", 0, 0.3, ["#5A3A2A", "#F9DDE5", "#E9B44C"], 0.9);
      c.eyebrow("Holy Week", 480, "#9A5A6E");
      c.text("The road", 550, { size: 150, weight: 500, color: "#3D1F33", lh: 1.0 });
      c.text("to Easter", 700, { size: 150, weight: 500, italic: true, color: "#8E3F5C", lh: 1.0 });
      const rows: [string, string][] = [
        ["Palm Sunday", "Worship with palms · 9:00 & 10:45"],
        ["Maundy Thursday", "Communion · 7:00 pm"],
        ["Good Friday", "Service of shadows · 7:00 pm"],
        ["Easter Sunday", "Sunrise 7:00 · 9:00 · 11:00"],
      ];
      rows.forEach(([when, what], i) => {
        const y = 950 + i * 195;
        c.eyebrow(when, y, "#9A5A6E", { size: 28 });
        c.text(what, y + 52, { size: 52, font: "body", weight: 600, color: "#3D1F33" });
        if (i < rows.length - 1) c.rule(540, y + 150, 420, "rgba(61,31,51,0.18)");
      });
      c.logo(540, 1775, 110, "#3D1F33");
      return c.doc(lin(180, [0, "#FBF1EA"], [0.55, "#F6DCD0"], [1, "#EFC2A6"]));
    },
  },
  {
    id: "good-friday",
    name: "Good Friday",
    category: "seasonal",
    shelves: ["church"],
    pack: "easter",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.36, 0.38, "#B3262E", 0.35);
      c.glow(0.5, 0.36, 0.16, "#FFB08A", 0.25);
      c.layers.push({ id: newId(), kind: "art", name: "Cross", art: "cross", colors: ["#E9DCCB"], x: c.X(380), y: c.Y(300), w: c.S(320), h: c.S(520), opacity: 0.92 });
      c.eyebrow("A service of shadows", 980, "#C98A7A");
      c.text("Good Friday", 1050, { size: 150, weight: 500, color: "#F4EADF", lh: 1.0 });
      c.text("It is finished.", 1230, { size: 70, weight: 500, italic: true, color: "#C9B8A8" });
      c.text("Friday · 7:00 pm · Sanctuary", 1420, { size: 48, font: "body", weight: 600, ls: 0.04, color: "#E9DCCB" });
      c.logo(540, 1770, 110, "#E9DCCB");
      return c.doc(rad(0.5, 0.36, 1.1, [0, "#2A0E10"], [0.5, "#120708"], [1, "#050203"]));
    },
  },
  {
    id: "easter-countdown",
    name: "Easter countdown",
    category: "seasonal",
    shelves: ["church"],
    pack: "easter",
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const tz = o.timeZone ?? "America/New_York";
      c.glow(0.5, 0.66, 0.55, "#FFF6D8", 0.9);
      c.art("rays", 0.2, 0.8, ["rgba(255,248,225,0.12)"]);
      c.art("hills", 0.7, 0.3, ["#C89878", "#8D654F", "#4A332C"]);
      c.eyebrow("Easter is coming", 230, "#8A4E3A");
      c.text("He is", 300, { size: 130, weight: 500, italic: true, color: "#5A2E22", lh: 1.0 });
      c.text("Risen", 430, { size: 210, weight: 600, color: "#4A2018", lh: 0.95 });
      c.widget("countdown", 540, 760, 820, 400, {
        label: "Easter Sunday in",
        target: nextEaster(o.now ?? new Date(), tz, "07:00"),
        units: "days",
        done: "He is risen!",
        plate: "#FFF6EA",
        border: "#E3B48E",
        valueColor: "#4A2018",
        labelColor: "#B0623E",
        font: "fraunces",
        weight: 500,
      });
      c.text("Sunrise 7:00 · 9:00 · 11:00", 1720, { size: 46, font: "body", weight: 600, color: "#FFF1E4", ls: 0.03 });
      return c.doc(lin(180, [0, "#F7C9B0"], [0.35, "#FBD9A8"], [0.6, "#FFE7B8"], [1, "#E9A879"]));
    },
  },
  {
    id: "egg-hunt",
    name: "Easter egg hunt",
    category: "seasonal",
    shelves: ["church", "school"],
    pack: "easter",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.2, 0.6, "#FFFFFF", 0.55);
      c.art("blossom", 0, 0.25, ["#6B4A3A", "#FFFFFF", "#F6C343"], 0.85);
      c.eyebrow("Kids, bring a basket", 440, "#2E6E66");
      c.text("EGG\nHUNT", 510, { size: 240, font: "archivo", weight: 900, color: "#1F4D48", lh: 0.88 });
      c.text("Saturday before Easter · 10:00 am", 1050, { size: 50, font: "body", weight: 700, color: "#1F4D48" });
      c.text("Toddlers to 5th grade · Front lawn", 1130, { size: 42, font: "body", weight: 500, color: "#3E7F76" });
      c.art("hills", 0.74, 0.26, ["#9FD8B4", "#7CC59C", "#5BAF82"]);
      c.egg(230, 1560, 180, "#F7A8B8", "#FFFFFF", -14);
      c.egg(430, 1630, 160, "#F6D365", "#F49AAE", 8);
      c.egg(640, 1570, 185, "#9AD0F5", "#FFF1A8", -6);
      c.egg(850, 1640, 160, "#C7A8F2", "#FFFFFF", 12);
      c.logo(540, 1790, 100, "#FFFFFF");
      return c.doc(lin(180, [0, "#E4F6F1"], [0.55, "#CDEFF2"], [1, "#A9DDE8"]));
    },
  },
  {
    id: "easter-welcome",
    name: "He is risen welcome",
    category: "seasonal",
    shelves: ["church"],
    pack: "easter",
    build(W, H, b) {
      const c = canvas(W, H, b);
      c.glow(0.5, 0.45, 0.6, "#FFF8EC", 0.8);
      c.art("blossom", 0, 0.35, ["#5A3A2A", "#F9DDE5", "#E9B44C"], 0.95);
      c.art("hills", 0.82, 0.18, ["#F2C6C6", "#E9AFB3", "#DD99A0"], 0.8);
      c.logo(540, 660, 130, "#7A3E4E");
      c.eyebrow("Happy Easter", 800, "#B06A7E");
      c.text("He is risen", 870, { size: 150, weight: 500, italic: true, color: "#4A2234", lh: 1.0 });
      c.text("He is risen indeed", 1040, { size: 70, weight: 500, color: "#8E3F5C" });
      c.rule(540, 1200, 140, "#D9A0AE", 4);
      c.text("Welcome! We're so glad you're here.\nGuest tent by the front doors.", 1260, { x: 140, w: 800, size: 46, font: "body", weight: 500, color: "#5E3A48", lh: 1.4 });
      return c.doc(lin(180, [0, "#FFF7EF"], [0.6, "#FBE6E3"], [1, "#F4CFCB"]));
    },
  },

  // ---------------------------------------------------------------------------
  // Live lobby board
  // ---------------------------------------------------------------------------
  {
    id: "lobby-live",
    name: "Lobby: time and weather",
    category: "welcome",
    shelves: ["church", "school", "business"],
    build(W, H, b, o = {}) {
      const c = canvas(W, H, b, o);
      const deep = darken(b.primary, 0.62);
      c.glow(0.5, 0.15, 0.55, b.secondary, 0.3);
      c.art("bokeh", 0, 1, [b.accent, b.secondary], 0.25);
      c.logo(540, 280, 150, b.light);
      c.eyebrow(short(b.name), 420, b.accent);
      c.text("Welcome", 490, { size: 190, weight: 500, color: b.light, lh: 1.0 });
      c.widget("clock", 540, 780, 820, 360, { plate: deep, border: mix(b.secondary, deep, 0.35), label: "", showDate: true });
      c.widget("weather", 540, 1190, 820, 230, { plate: deep, border: mix(b.secondary, deep, 0.35), label: "Today" });
      c.text(b.tagline || "Sundays 9:00 and 10:45", 1530, { x: 140, w: 800, size: 50, font: "body", weight: 600, color: mix(b.light, b.accent, 0.3), lh: 1.3 });
      return c.doc(lin(180, [0, darken(b.primary, 0.3)], [1, darken(b.primary, 0.75)]));
    },
  },
];

export function withA(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((x) => x + x).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function findTemplate(id: string | null | undefined): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export function shelfFor(kind: string): Shelf {
  return kind === "school" ? "school" : kind === "business" ? "business" : "church";
}

/** A plain canvas to start from scratch. */
export function blankDoc(W: number, H: number, brand: Brand): DesignDoc {
  const c = canvas(W, H, brand);
  c.glow(0.5, 0.1, 0.6, brand.secondary, 0.3);
  c.text("Your headline", 760, { size: 150, weight: 500, color: brand.light, lh: 1.0 });
  c.text("Add details here", 1000, { size: 50, font: "body", weight: 500, color: mix(brand.light, brand.dark, 0.25) });
  c.logo(540, 1760, 120, brand.light);
  return c.doc(lin(180, [0, darken(brand.primary, 0.35)], [1, brand.dark]));
}
