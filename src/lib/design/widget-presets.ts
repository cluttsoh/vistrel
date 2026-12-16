/** Ready-made widget cards in the church's brand colours. */
import { darken, inkOn, mix } from "./color";
import { newId, type Brand, type WidgetKind, type WidgetLayer } from "./types";
import { nextWall } from "./widgets";

export interface WidgetBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A new widget card. The plate is always a solid colour: the panel draws the
 * live value on that exact colour, so it blends in seamlessly.
 */
export function makeWidget(kind: WidgetKind, box: WidgetBox, brand: Brand, timeZone: string, now = new Date()): WidgetLayer {
  const plate = darken(brand.primary, 0.55);
  const base = {
    id: newId(),
    kind: "widget" as const,
    widget: kind,
    ...box,
    plate,
    border: mix(brand.secondary, plate, 0.35),
    radius: Math.min(box.w, box.h) * 0.12,
    valueColor: brand.light,
    labelColor: brand.accent,
    font: brand.headingFont,
    weight: 600,
  };
  if (kind === "clock") return { ...base, name: "Clock", label: "", hour12: true, showDate: true };
  if (kind === "weather") return { ...base, name: "Weather", label: "Today", place: "", lat: 39.96, lon: -83.0, unit: "F" };
  return {
    ...base,
    name: "Countdown",
    label: "Christmas Eve in",
    target: nextWall(12, 24, "16:00", now, timeZone),
    units: "days",
    done: "Merry Christmas",
  };
}

/** Plate colours that read well on dark and light designs. */
export function platePresets(brand: Brand): { name: string; plate: string; value: string; label: string; border?: string }[] {
  const deep = darken(brand.primary, 0.55);
  return [
    { name: "Deep brand", plate: deep, value: brand.light, label: brand.accent, border: mix(brand.secondary, deep, 0.35) },
    { name: "Warm night", plate: "#1A120C", value: "#FFF1DC", label: "#E9B96A", border: "#6B4A26" },
    { name: "Cream", plate: "#FBF3E6", value: "#2A1B12", label: "#A0642C", border: "#E3CDAE" },
    { name: "Brand colour", plate: brand.secondary, value: inkOn(brand.secondary), label: inkOn(brand.secondary) },
    { name: "Ink", plate: "#0B0D12", value: "#FFFFFF", label: "#9AA3B2" },
  ];
}
