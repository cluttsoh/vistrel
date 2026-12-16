// Emergency messages: the four one-tap presets plus "write your own", drawn
// as design documents so the same renderer that makes every other graphic
// makes the alert picture at each screen's exact size. Colours are fixed
// (not the church's brand kit): an alert must look like an alert.
//
// Pure: no I/O. Relative imports only.

import { newId, type DesignDoc, type Layer, type Paint } from "../design/types";

export type PresetId = "weather" | "lockdown" | "lost" | "evacuate" | "custom";

export interface Preset {
  id: PresetId;
  name: string;
  headline: string;
  message: string;
  top: string;
  bottom: string;
  stripe: string;
  ink: string;
  mark: string;
}

export const PRESETS: Preset[] = [
  {
    id: "weather",
    name: "Severe weather",
    headline: "SEVERE WEATHER",
    message: "Move away from windows to the inside hallways now.",
    top: "#FFB823",
    bottom: "#F29A00",
    stripe: "rgba(20,18,16,0.9)",
    ink: "#141210",
    mark: "!",
  },
  {
    id: "lockdown",
    name: "Lockdown",
    headline: "LOCKDOWN",
    message: "Stay where you are. Lock the doors. Stay quiet.",
    top: "#D23A26",
    bottom: "#A1231A",
    stripe: "rgba(255,255,255,0.85)",
    ink: "#FFFFFF",
    mark: "!",
  },
  {
    id: "lost",
    name: "Lost child",
    headline: "LOST CHILD",
    message: "Please help us find a child. See a greeter or the Kids desk.",
    top: "#1F4C9A",
    bottom: "#102C61",
    stripe: "rgba(255,255,255,0.8)",
    ink: "#FFFFFF",
    mark: "?",
  },
  {
    id: "evacuate",
    name: "Evacuate",
    headline: "EVACUATE",
    message: "Leave by the nearest exit. Meet in the north parking lot.",
    top: "#D23A26",
    bottom: "#A1231A",
    stripe: "rgba(255,255,255,0.85)",
    ink: "#FFFFFF",
    mark: "!",
  },
  {
    id: "custom",
    name: "Your own message",
    headline: "ATTENTION",
    message: "",
    top: "#1E2433",
    bottom: "#0B0F19",
    stripe: "rgba(255,184,35,0.9)",
    ink: "#FFFFFF",
    mark: "!",
  },
];

export function findPreset(id: string): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];
}

export const HEADLINE_MAX = 60;
export const MESSAGE_MAX = 240;

/** Rough line count for wrapped text, so the message sits under the headline. */
function estimateLines(text: string, width: number, size: number, charWidth: number): number {
  const perLine = Math.max(1, Math.floor(width / (size * charWidth)));
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const len = word.length;
    if (used === 0) used = len;
    else if (used + 1 + len <= perLine) used += 1 + len;
    else {
      lines++;
      used = len;
    }
  }
  return lines;
}

/**
 * The alert picture for one screen size (or one chained wall). Portrait
 * posters stack everything; wide walls get bigger type across the middle.
 */
export function emergencyDoc(
  W: number,
  H: number,
  input: { preset: PresetId; headline: string; message: string; footer?: string },
): DesignDoc {
  const p = findPreset(input.preset);
  const wide = W / H > 1.15;
  const k = wide ? H / 1920 : Math.min(W / 1080, H / 1920);
  const contentW = wide ? Math.min(W * 0.86, 2400 * k) : W * 0.86;
  const x = (W - contentW) / 2;
  const layers: Layer[] = [];
  const band = 64 * k;

  layers.push({ id: newId(), kind: "art", name: "Stripes", art: "hazard", colors: [p.stripe], x: 0, y: 0, w: W, h: band });
  layers.push({ id: newId(), kind: "art", name: "Stripes", art: "hazard", colors: [p.stripe], x: 0, y: H - band, w: W, h: band });

  const headline = input.headline.trim().slice(0, HEADLINE_MAX) || p.headline;
  const message = input.message.trim().slice(0, MESSAGE_MAX);
  const headSize = (wide ? 200 : 150) * k;
  const bodySize = (wide ? 84 : 64) * k;
  const headLines = Math.min(3, estimateLines(headline.toUpperCase(), contentW, headSize, 0.66));
  const bodyLines = message ? Math.min(6, estimateLines(message, contentW, bodySize, 0.52)) : 0;

  const markSize = (wide ? 300 : 260) * k;
  const gap1 = 90 * k;
  const gap2 = 56 * k;
  const blockH =
    markSize + gap1 + headLines * headSize * 1.04 + (bodyLines ? gap2 + bodyLines * bodySize * 1.3 : 0);
  let y = Math.max(band + 60 * k, (H - blockH) / 2 - 20 * k);

  layers.push({
    id: newId(),
    kind: "shape",
    name: "Badge",
    shape: "ellipse",
    fill: { kind: "solid", color: "rgba(0,0,0,0)" },
    stroke: { color: p.ink, width: 16 * k },
    x: W / 2 - markSize / 2,
    y,
    w: markSize,
    h: markSize,
  });
  layers.push({
    id: newId(),
    kind: "text",
    name: "Mark",
    text: p.mark,
    font: "archivo",
    weight: 900,
    size: markSize * 0.62,
    lineHeight: 1,
    align: "center",
    color: p.ink,
    x: W / 2 - markSize / 2,
    y: y + markSize * 0.17,
    w: markSize,
    h: markSize * 0.62,
  });
  y += markSize + gap1;

  layers.push({
    id: newId(),
    kind: "text",
    name: "Headline",
    text: headline,
    uppercase: true,
    font: "archivo",
    weight: 900,
    size: headSize,
    lineHeight: 1.04,
    letterSpacing: 0.01,
    align: "center",
    color: p.ink,
    x,
    y,
    w: contentW,
    h: headSize,
  });
  y += headLines * headSize * 1.04 + gap2;

  if (message) {
    layers.push({
      id: newId(),
      kind: "text",
      name: "Message",
      text: message,
      font: "inter",
      weight: 600,
      size: bodySize,
      lineHeight: 1.3,
      align: "center",
      color: p.ink,
      x,
      y,
      w: contentW,
      h: bodySize,
    });
  }

  if (input.footer) {
    const fs = 38 * k;
    layers.push({
      id: newId(),
      kind: "text",
      name: "Footer",
      text: input.footer.slice(0, 80),
      font: "inter",
      weight: 600,
      size: fs,
      lineHeight: 1.2,
      align: "center",
      color: p.ink,
      opacity: 0.8,
      x,
      y: H - band - fs * 2.4,
      w: contentW,
      h: fs,
    });
  }

  const background: Paint = {
    kind: "linear",
    angle: 180,
    stops: [
      { at: 0, color: p.top },
      { at: 1, color: p.bottom },
    ],
  };
  return { version: 1, width: W, height: H, background, grain: 0.03, layers };
}
