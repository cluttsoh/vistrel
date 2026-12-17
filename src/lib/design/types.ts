/**
 * A design is a small JSON document drawn onto a canvas at the screen's exact
 * pixels. Every position and size is in real pixels of that canvas, so what
 * the editor shows is exactly what the panel plays.
 */

export const FONTS = {
  fraunces: { label: "Fraunces (warm serif)", family: "Fraunces Variable", italic: true },
  playfair: { label: "Playfair Display (classic serif)", family: "Playfair Display Variable", italic: true },
  montserrat: { label: "Montserrat (clean bold)", family: "Montserrat Variable", italic: false },
  inter: { label: "Inter (simple)", family: "Inter Variable", italic: false },
  grotesk: { label: "Space Grotesk (modern)", family: "Space Grotesk Variable", italic: false },
  archivo: { label: "Archivo (sporty heavy)", family: "Archivo Variable", italic: false },
  bebas: { label: "Bebas Neue (tall caps)", family: "Bebas Neue", italic: false },
  caveat: { label: "Caveat (handwritten)", family: "Caveat Variable", italic: false },
} as const;

export type FontKey = keyof typeof FONTS;
export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

export function isFontKey(v: unknown): v is FontKey {
  return typeof v === "string" && v in FONTS;
}

/** A font the church uploaded: "c:" and its id. */
export type CustomFontKey = `c:${string}`;
export type AnyFontKey = FontKey | CustomFontKey;

export function isCustomFontKey(v: unknown): v is CustomFontKey {
  return typeof v === "string" && /^c:[0-9a-f-]{36}$/i.test(v);
}

/** The CSS family a custom font is loaded under (see components/design/assets). */
export function customFamily(key: CustomFontKey): string {
  return `Vistrel Custom ${key.slice(2, 10)}`;
}

const customLabels = new Map<string, string>();
/** Remembers an uploaded font's name for menus. */
export function registerCustomFont(key: CustomFontKey, label: string) {
  customLabels.set(key, label);
}

/** Label, CSS family and italic support for any font key; unknown keys fall back to Inter. */
export function fontInfo(key: string): { label: string; family: string; italic: boolean } {
  if (key in FONTS) return FONTS[key as FontKey];
  if (isCustomFontKey(key)) return { label: customLabels.get(key) ?? "Your font", family: customFamily(key), italic: false };
  return FONTS.inter;
}

export interface Stop {
  at: number; // 0..1
  color: string; // any CSS color, rgba allowed
}

export type Paint =
  | { kind: "solid"; color: string }
  /** angle in degrees: 180 = top to bottom, 90 = left to right. */
  | { kind: "linear"; angle: number; stops: Stop[] }
  /** centre as fractions of the box; radius as a fraction of the box's larger side. */
  | { kind: "radial"; cx: number; cy: number; r: number; stops: Stop[] };

interface LayerBase {
  id: string;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** degrees, clockwise */
  rotation?: number;
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  /** shared by this layer's copies in the other sizes of a set (see resize.ts) */
  link?: string;
}

export interface TextLayer extends LayerBase {
  kind: "text";
  text: string;
  /** a built-in font, or one the church uploaded ("c:<id>") */
  font: AnyFontKey;
  weight: number;
  italic?: boolean;
  /** font size in px */
  size: number;
  lineHeight: number; // multiple of size
  letterSpacing?: number; // em
  uppercase?: boolean;
  align: "left" | "center" | "right";
  color: string;
  /** soft halo behind the letters */
  glow?: { color: string; blur: number };
  /** h is ignored for text: the block grows with its lines */
}

export interface ShapeLayer extends LayerBase {
  kind: "shape";
  shape: "rect" | "ellipse";
  fill: Paint;
  radius?: number; // px, rect only
  stroke?: { color: string; width: number };
}

/** A soft pool of light: a radial fade to transparent. */
export interface GlowLayer extends LayerBase {
  kind: "glow";
  color: string;
  strength: number; // 0..1 alpha at the centre
}

export interface ArrowLayer extends LayerBase {
  kind: "arrow";
  /** degrees: 0 = up (ahead), 90 = right, 180 = down, 270 = left */
  direction: number;
  color: string;
  /** a disc or rounded square behind the arrow, or none */
  badge: "circle" | "square" | "none";
  badgeColor: string;
  badgeGlow?: boolean;
  weight: number; // stroke width as a fraction of the layer size, e.g. 0.12
}

export type ImageSource = { type: "logo" } | { type: "media"; path: string };

/** Crop, flip and colour for a picture. Every field is optional. */
export interface PictureAdjust {
  /** 1 (as placed) to 4 */
  zoom?: number;
  /** which part stays in view when cropped, 0..1 across and down (0.5 = middle) */
  fx?: number;
  fy?: number;
  flip?: boolean;
  /** black and white */
  mono?: boolean;
  /** a colour wash over the picture; amount 0..1 */
  tint?: { color: string; amount: number };
}

export interface ImageLayer extends LayerBase {
  kind: "image";
  src: ImageSource;
  fit: "contain" | "cover";
  radius?: number;
  adjust?: PictureAdjust;
  /** Shown when there is no logo yet: the brand's initials in a ring. */
  monogramColor?: string;
}

export interface QrLayer extends LayerBase {
  kind: "qr";
  value: string;
  color: string;
  background: string;
}

/** Light rays, mountains, waves and other drawn scenery. */
export interface ArtLayer extends LayerBase {
  kind: "art";
  art: ArtKind;
  colors: string[];
  /** How many pieces (snow, confetti, lights...): 0.3 to 2.5, default 1. */
  density?: number;
  /** How big each piece is: 0.4 to 2.5, default 1. */
  scale?: number;
  /** Soft focus, 0 to 1 (a fraction of the layer's short side, at most 3%). */
  blur?: number;
  flipX?: boolean;
  flipY?: boolean;
  /** Changes the random scatter ("Shuffle"). The same seed always draws the same. */
  seed?: number;
}

export const ART_KINDS = [
  "rays", "mountains", "waves", "candle", "snow", "stars", "hills", "cross", "dots", "hazard", "bokeh", "garland", "blossom",
  "confetti", "watercolor", "florals", "leaves", "hearts", "geometric", "ribbons", "rings", "sparkles", "clouds", "sunburst", "fireworks", "brush",
] as const;
export type ArtKind = (typeof ART_KINDS)[number];

export type WidgetKind = "clock" | "countdown" | "weather";

/**
 * A live card: a clock, a countdown or today's weather. The card (plate,
 * border, label) is drawn into the saved image like any layer. The changing
 * value is drawn there too as a stand-in, and on the panel the player draws
 * the live value over it (see lib/design/widgets.ts for how).
 */
export interface WidgetLayer extends LayerBase {
  kind: "widget";
  widget: WidgetKind;
  /** small capitals above the value, e.g. "Christmas Eve in"; may be empty */
  label: string;
  /** solid card colour: the live value is drawn on exactly this colour */
  plate: string;
  border?: string;
  radius: number;
  valueColor: string;
  labelColor: string;
  font: FontKey;
  weight: number;
  // clock
  hour12?: boolean;
  showDate?: boolean;
  // countdown: local wall time in the organization's time zone, "2026-12-24T16:00"
  target?: string;
  units?: "days" | "dhm";
  /** shown once the moment arrives */
  done?: string;
  // weather
  place?: string;
  lat?: number;
  lon?: number;
  unit?: "F" | "C";
  /** the countdown's little web page for the player, written on save */
  html?: { path: string; md5: string; bytes: number };
}

export type Layer = TextLayer | ShapeLayer | GlowLayer | ArrowLayer | ImageLayer | QrLayer | ArtLayer | WidgetLayer;
export type LayerKind = Layer["kind"];

export interface DesignDoc {
  version: 1;
  width: number;
  height: number;
  background: Paint;
  /** A picture from the library under everything, darkened so words read. */
  /** The picture (or looping video clip, when `video` is set) behind everything. */
  photo?: { path: string; dim: number; credit?: string; adjust?: PictureAdjust; video?: { seconds: number; poster?: string } };
  /** Gentle movement: the design saves as a looping video instead of a picture. */
  motion?: Motion;
  /** Fine film grain: keeps big gradients from banding on LED panels. */
  grain?: number;
  layers: Layer[];
  /** One size of a linked set (series kit): the same design at other sizes. */
  series?: { id: string; label: string; social?: boolean };
  /** Screens side by side, left to right: each saves as its own image. */
  screens?: { width: number; label: string }[];
}

export type MotionEffect = "zoom" | "pan" | "drift" | "snow" | "lights" | "stars" | "sparkles" | "rays";

export interface Motion {
  effect: MotionEffect;
  /** loop length; the video plays this long each time it comes up */
  seconds: number;
  /** 0.2..1: how much it moves, or how many flakes and lights */
  amount: number;
  /** flakes, lights, sparkles and rays are drawn in this colour */
  color?: string;
}

export interface Brand {
  name: string;
  tagline: string;
  primary: string;
  secondary: string;
  accent: string;
  dark: string;
  light: string;
  headingFont: FontKey;
  bodyFont: FontKey;
  /** storage path of the logo, or null for the initials monogram */
  logoPath: string | null;
}

export const DEFAULT_BRAND: Omit<Brand, "name"> = {
  tagline: "Sundays 9:00 and 10:45",
  primary: "#254D42",
  secondary: "#C98A2E",
  accent: "#F3C677",
  dark: "#140E0A",
  light: "#FFF4E4",
  headingFont: "fraunces",
  bodyFont: "inter",
  logoPath: null,
};

export function initials(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["the", "of", "and", "church", "a"].includes(w.toLowerCase()));
  const picked = (words.length ? words : name.split(/\s+/)).slice(0, 2);
  return picked.map((w) => w[0]?.toUpperCase() ?? "").join("") || "V";
}

/** Every library picture a design draws, so the page can sign their URLs. */
export function docPaths(doc: DesignDoc): string[] {
  const out: string[] = [];
  if (doc.photo) out.push(doc.photo.path);
  if (doc.photo?.video?.poster) out.push(doc.photo.video.poster);
  for (const l of doc.layers) if (l.kind === "image" && l.src.type === "media") out.push(l.src.path);
  return out;
}

let counter = 0;
export function newId(prefix = "l"): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
