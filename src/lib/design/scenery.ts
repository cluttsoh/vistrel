// The scenery shelf: every drawn background piece, its starting colours and
// where it lands when added. Shared by the editor's picker and its previews.

import { darken, lighten, mix } from "./color";
import type { ArtKind, Brand } from "./types";

export type SceneryGroup = "Light & sparkle" | "Nature" | "Paint & pattern" | "Seasons" | "Church";
export const SCENERY_GROUPS: SceneryGroup[] = ["Light & sparkle", "Nature", "Paint & pattern", "Seasons", "Church"];

/** Where a piece goes when added: over the whole design, a band, or centred. */
export type Placement = "full" | "top" | "bottom" | "middle" | "centre-tall" | "centre-small";

export interface SceneryItem {
  art: ArtKind;
  label: string;
  group: SceneryGroup;
  place: Placement;
  colors: (b: Brand) => string[];
  /** Pieces that scatter (snow, confetti...) get Amount and Shuffle controls. */
  scatter?: boolean;
}

export const SCENERY: SceneryItem[] = [
  { art: "bokeh", label: "Soft lights", group: "Light & sparkle", place: "full", scatter: true, colors: () => ["#FFD08A", "#FFB45A", "#FFF1D0"] },
  { art: "sparkles", label: "Sparkles", group: "Light & sparkle", place: "full", scatter: true, colors: () => ["#FFF6DA", "#FFE08A", "#FFFFFF"] },
  { art: "rays", label: "Light rays", group: "Light & sparkle", place: "full", colors: () => ["rgba(255,255,255,0.08)"] },
  { art: "sunburst", label: "Sunburst", group: "Light & sparkle", place: "full", colors: (b) => ["rgba(255,255,255,0.06)", lighten(b.secondary, 0.4)] },
  { art: "rings", label: "Halo rings", group: "Light & sparkle", place: "full", colors: () => ["#FFFFFF", "#FFE7B0"] },
  { art: "stars", label: "Stars", group: "Light & sparkle", place: "full", scatter: true, colors: () => ["#FFF3DC"] },

  { art: "mountains", label: "Mountains", group: "Nature", place: "bottom", colors: () => ["#2B2F33", "#1E2226", "#141619"] },
  { art: "hills", label: "Rolling hills", group: "Nature", place: "bottom", colors: (b) => [darken(b.primary, 0.35), darken(b.primary, 0.5), darken(b.primary, 0.65)] },
  { art: "waves", label: "Water", group: "Nature", place: "bottom", colors: () => ["rgba(120,210,235,0.35)", "rgba(40,140,190,0.45)", "rgba(15,90,140,0.6)", "rgba(8,50,90,0.85)"] },
  { art: "clouds", label: "Clouds", group: "Nature", place: "full", scatter: true, colors: () => ["#FFFFFF", "#F3F6FB"] },
  { art: "florals", label: "Flowers", group: "Nature", place: "full", scatter: true, colors: () => ["#F6B6C8", "#FFFFFF", "#7FA37A", "#F2C14E"] },
  { art: "blossom", label: "Blossom branch", group: "Nature", place: "full", colors: () => ["#5A3A2A", "#FBE3EA", "#F2C14E"] },
  { art: "leaves", label: "Falling leaves", group: "Nature", place: "full", scatter: true, colors: () => ["#D9822B", "#B5441B", "#E9B949", "#8C5A2B"] },

  { art: "watercolor", label: "Watercolour", group: "Paint & pattern", place: "full", scatter: true, colors: (b) => [lighten(b.primary, 0.3), lighten(b.secondary, 0.3), lighten(b.accent, 0.2)] },
  { art: "brush", label: "Brush stroke", group: "Paint & pattern", place: "middle", colors: (b) => [b.accent] },
  { art: "ribbons", label: "Flowing lines", group: "Paint & pattern", place: "full", scatter: true, colors: (b) => [lighten(b.secondary, 0.3), b.accent, "#FFFFFF"] },
  { art: "geometric", label: "Facets", group: "Paint & pattern", place: "full", colors: (b) => [lighten(b.primary, 0.25), b.primary, darken(b.primary, 0.3), mix(b.primary, b.secondary, 0.5)] },
  { art: "dots", label: "Dot pattern", group: "Paint & pattern", place: "full", colors: (b) => [lighten(b.secondary, 0.3)] },
  { art: "confetti", label: "Confetti", group: "Paint & pattern", place: "full", scatter: true, colors: () => ["#FF5FA2", "#FFC93C", "#3BC9DB", "#7B61FF", "#FFFFFF"] },
  { art: "hearts", label: "Hearts", group: "Paint & pattern", place: "full", scatter: true, colors: () => ["#FF6B8B", "#FFB3C6", "#FFFFFF"] },

  { art: "snow", label: "Snow", group: "Seasons", place: "full", scatter: true, colors: () => ["#FFFFFF"] },
  { art: "garland", label: "Evergreen garland", group: "Seasons", place: "top", colors: () => ["#1F4A32", "#2E6B45", "#FFC46B"] },
  { art: "fireworks", label: "Fireworks", group: "Seasons", place: "full", scatter: true, colors: () => ["#FFD166", "#EF476F", "#4CC9F0", "#FFFFFF"] },

  { art: "cross", label: "Cross", group: "Church", place: "centre-small", colors: (b) => [b.light] },
  { art: "candle", label: "Candle", group: "Church", place: "centre-tall", colors: () => ["#FFF8EA", "#FFA733"] },
  { art: "hazard", label: "Warning stripes", group: "Church", place: "bottom", colors: () => ["rgba(255,184,35,0.9)"] },
];

export function sceneryItem(art: ArtKind): SceneryItem {
  return SCENERY.find((s) => s.art === art) ?? SCENERY[0];
}

/** The box a piece fills on a W×H design. k = W/1080, for sizes made at poster scale. */
export function placeBox(place: Placement | "left" | "right", W: number, H: number, art?: ArtKind): { x: number; y: number; w: number; h: number } {
  const k = Math.min(W, H * 0.5625) / 1080;
  switch (place) {
    case "full":
      return { x: 0, y: 0, w: W, h: H };
    case "top":
      return { x: 0, y: 0, w: W, h: art === "garland" ? H * 0.2 : H * 0.4 };
    case "bottom":
      return art === "hazard" ? { x: 0, y: H - 80 * k, w: W, h: 80 * k } : { x: 0, y: H * 0.6, w: W, h: H * 0.4 };
    case "middle":
      return { x: W * 0.05, y: H * 0.36, w: W * 0.9, h: H * 0.2 };
    case "left":
      return { x: 0, y: 0, w: W * 0.5, h: H };
    case "right":
      return { x: W * 0.5, y: 0, w: W * 0.5, h: H };
    case "centre-tall":
      return { x: (W - 460 * k) / 2, y: (H - 700 * k) / 2, w: 460 * k, h: 700 * k };
    case "centre-small":
      return { x: (W - 160 * k) / 2, y: (H - 300 * k) / 2, w: 160 * k, h: 300 * k };
  }
}
