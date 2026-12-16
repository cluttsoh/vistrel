/**
 * Live widgets: clock, countdown and weather.
 *
 * Panels play pictures that NovaStar players download ahead of time, so a
 * value that changes cannot live inside the picture. Instead:
 *
 *  - The card (colour, border, label) is drawn into the saved image, with the
 *    current value as a stand-in so library thumbnails look right.
 *  - On the panel, the player draws the live value over the value area, on
 *    exactly the card's colour, so the stand-in is covered:
 *      clock     -> VNNOX DRAWN_DIGITAL_CLOCK (keeps time on the player, offline)
 *      weather   -> VNNOX WEATHER (the player fetches it from NovaStar's service)
 *      countdown -> VNNOX HTML: a tiny self-contained page we write on save,
 *                   with the card's own font embedded, ticking on the player
 *
 * Everything here is plain TypeScript with relative imports: the publish worker
 * (a Netlify function) uses it as well as the editor.
 */
import { FONTS, type FontKey, type WidgetLayer } from "./types";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WidgetLayout {
  label: Rect | null;
  labelSize: number;
  /** where the live value goes; the player draws over exactly this area */
  value: Rect;
  /** clock only: the time row and the date row inside `value` */
  rows: Rect[];
}

/** Clock and weather are drawn by the player in its own system font. */
export function playerFontIsSerif(font: FontKey): boolean {
  return font === "fraunces" || font === "playfair";
}
/** The font the editor uses to stand in for the player's system font. */
export function playerStandInFont(font: FontKey): FontKey {
  return playerFontIsSerif(font) ? "playfair" : "inter";
}

export function widgetLayout(l: Pick<WidgetLayer, "x" | "y" | "w" | "h" | "label" | "radius" | "widget" | "showDate">): WidgetLayout {
  const short = Math.min(l.w, l.h);
  const pad = Math.max(short * 0.09, l.radius * 0.45);
  const hasLabel = l.label.trim().length > 0;
  const labelSize = Math.max(8, Math.min(l.h * 0.12, l.w * 0.06));
  const label = hasLabel ? { x: l.x + pad, y: l.y + pad * 0.85, w: l.w - pad * 2, h: labelSize * 1.25 } : null;
  const top = label ? label.y + label.h + labelSize * 0.35 : l.y + pad;
  const value = { x: l.x + pad, y: top, w: Math.max(1, l.w - pad * 2), h: Math.max(1, l.y + l.h - pad - top) };
  let rows: Rect[] = [value];
  if (l.widget === "clock" && l.showDate) {
    const th = value.h * 0.66;
    rows = [
      { x: value.x, y: value.y, w: value.w, h: th },
      { x: value.x, y: value.y + th, w: value.w, h: value.h - th },
    ];
  }
  return { label, labelSize, value, rows };
}

/**
 * Font size that fits `chars` characters on one line of a box. A rule of thumb
 * rather than a measurement, so the player overlay (which can't measure) and
 * the editor's stand-in come out the same size.
 */
export function fitSize(box: Rect, chars: number, fill = 0.78): number {
  return Math.max(6, Math.min(box.h * fill, box.w / (Math.max(1, chars) * 0.56)));
}

// ---------------------------------------------------------------------------
// Time zones
// ---------------------------------------------------------------------------
interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function wallClock(at: Date, timeZone: string): WallParts {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    }).formatToParts(at);
  } catch {
    return wallClock(at, "UTC");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
  };
}

/** Minutes east of UTC for a zone at a moment, e.g. -300 for New York in winter. */
export function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const w = wallClock(at, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** "GMT-05:00" for VNNOX's clock widget. */
export function gmtLabel(at: Date, timeZone: string): string {
  const m = zoneOffsetMinutes(at, timeZone);
  const sign = m < 0 ? "-" : "+";
  const a = Math.abs(m);
  return `GMT${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/** "2026-12-24T16:00" in a zone -> the real moment. */
export function wallToInstant(wall: string, timeZone: string): Date | null {
  const m = wall.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Two passes settle the offset, also across a daylight-saving change.
  let t = guess - zoneOffsetMinutes(new Date(guess), timeZone) * 60000;
  t = guess - zoneOffsetMinutes(new Date(t), timeZone) * 60000;
  return new Date(t);
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------
export function clockText(now: Date, timeZone: string, hour12: boolean): string {
  const w = wallClock(now, timeZone);
  const mm = String(w.minute).padStart(2, "0");
  if (!hour12) return `${String(w.hour).padStart(2, "0")}:${mm}`;
  const h = w.hour % 12 === 0 ? 12 : w.hour % 12;
  return `${String(h).padStart(2, "0")}:${mm} ${w.hour < 12 ? "AM" : "PM"}`;
}

/** What the player's clock shows on the date row: "Wednesday 12/16". */
export function dateText(now: Date, timeZone: string): string {
  const w = wallClock(now, timeZone);
  return `${DAY_NAMES[w.weekday] ?? ""} ${String(w.month).padStart(2, "0")}/${String(w.day).padStart(2, "0")}`;
}

/** VNNOX clock format strings matching clockText / dateText. */
export function clockFormat(hour12: boolean): string {
  return hour12 ? "$hh:$mm $N" : "$HH:$mm";
}
export const DATE_FORMAT = "$E $MM/$dd";
export const WEEK_NAMES = DAY_NAMES;

export type CountdownValue = { kind: "cells"; cells: { n: string; unit: string }[] } | { kind: "text"; text: string };

/**
 * The countdown at a moment. "days" counts calendar days in the church's time
 * zone (Thursday to Saturday is 2 days), then "Today" on the day itself.
 */
export function countdownValue(l: Pick<WidgetLayer, "target" | "units" | "done">, now: Date, timeZone: string): CountdownValue {
  const at = l.target ? wallToInstant(l.target, timeZone) : null;
  if (!at) return { kind: "text", text: "Set a date" };
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return { kind: "text", text: l.done?.trim() || "Happening now" };
  if (l.units === "dhm") {
    const mins = Math.floor(ms / 60000);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    return {
      kind: "cells",
      cells: [
        { n: String(d), unit: d === 1 ? "day" : "days" },
        { n: String(h).padStart(2, "0"), unit: "hrs" },
        { n: String(m).padStart(2, "0"), unit: "min" },
      ],
    };
  }
  const a = wallClock(now, timeZone);
  const b = wallClock(at, timeZone);
  const days = Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
  if (days <= 0) return { kind: "text", text: "Today" };
  return { kind: "cells", cells: [{ n: String(days), unit: days === 1 ? "day to go" : "days to go" }] };
}

/** One countdown cell's number and unit boxes inside the value area. */
export function countdownCells(value: Rect, count: number): { num: Rect; unit: Rect }[] {
  const gap = count > 1 ? value.w * 0.05 : 0;
  const cw = (value.w - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => {
    const x = value.x + i * (cw + gap);
    return {
      num: { x, y: value.y, w: cw, h: value.h * 0.72 },
      unit: { x, y: value.y + value.h * 0.72, w: cw, h: value.h * 0.28 },
    };
  });
}

export interface WeatherNow {
  temp: number;
  code: number;
}

/** WMO weather code (Open-Meteo) -> a short word, as the player shows it. */
export function weatherWord(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Storms";
}

export function weatherKey(l: Pick<WidgetLayer, "lat" | "lon" | "unit">): string {
  return `${(l.lat ?? 0).toFixed(3)},${(l.lon ?? 0).toFixed(3)},${l.unit ?? "F"}`;
}

export function weatherText(w: WeatherNow | undefined, unit: "F" | "C" = "F"): string {
  if (!w) return unit === "F" ? "72° Partly cloudy" : "22° Partly cloudy";
  return `${Math.round(w.temp)}° ${weatherWord(w.code)}`;
}

/** The next time a calendar date comes round, as a local wall time string. */
export function nextWall(month: number, day: number, time: string, now: Date, timeZone: string): string {
  const w = wallClock(now, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  let year = w.year;
  if (w.month > month || (w.month === month && w.day > day)) year += 1;
  return `${year}-${pad(month)}-${pad(day)}T${time}`;
}

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easterDate(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const L = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * L) / 451);
  const month = Math.floor((h + L - 7 * m + 114) / 31);
  const day = ((h + L - 7 * m + 114) % 31) + 1;
  return { month, day };
}

export function nextEaster(now: Date, timeZone: string, time = "09:00"): string {
  const w = wallClock(now, timeZone);
  let e = easterDate(w.year);
  let year = w.year;
  if (w.month > e.month || (w.month === e.month && w.day > e.day)) {
    year += 1;
    e = easterDate(year);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(e.month)}-${pad(e.day)}T${time}`;
}

export function fontFile(font: FontKey): string {
  const files: Record<FontKey, string> = {
    fraunces: "fraunces",
    playfair: "playfair-display",
    montserrat: "montserrat",
    inter: "inter",
    grotesk: "space-grotesk",
    archivo: "archivo",
    bebas: "bebas-neue",
    caveat: "caveat",
  };
  return `/widget-fonts/${files[font] ?? "inter"}.woff2`;
}

export function fontFamily(font: FontKey): string {
  return (FONTS[font] ?? FONTS.inter).family;
}
