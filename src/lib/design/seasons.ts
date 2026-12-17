/**
 * Seasons: when a template pack shows up on a church's Create page. A season
 * is either fixed calendar dates each year (it may wrap the new year, e.g.
 * Dec 20 to Jan 20) or a window around Easter, which moves every year.
 *
 * Everything works on the church's own calendar date (its time zone), as a
 * day number within a year, so "in season" never flickers at midnight UTC.
 */
import type { Season } from "./templates";
import { easterDate } from "./widgets";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MD = /^(\d{2})-(\d{2})$/;

export interface Day {
  year: number;
  month: number; // 1..12
  day: number;
}

/** Today's date in a time zone. */
export function today(now: Date, timeZone: string): Day {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  }
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** Days since 1970-01-01 for a calendar date (no time zones involved). */
function serial(d: Day): number {
  return Math.floor(Date.UTC(d.year, d.month - 1, d.day) / 86_400_000);
}

function fromSerial(n: number): Day {
  const t = new Date(n * 86_400_000);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

export function isMonthDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = MD.exec(v);
  if (!m) return false;
  const month = Number(m[1]);
  const day = Number(m[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(2024, month, 0)).getUTCDate();
}

function md(v: string, year: number): Day {
  const [month, day] = v.split("-").map(Number);
  // Feb 29 in a normal year counts as Feb 28.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, day: Math.min(day, last) };
}

/** The season's [start, end] windows (as day serials) that touch the given year. */
function windows(s: Season, year: number): [number, number][] {
  const out: [number, number][] = [];
  for (const y of [year - 1, year, year + 1]) {
    if ("easter" in s) {
      const e = easterDate(y);
      const sunday = serial({ year: y, ...e });
      out.push([sunday - Math.max(0, s.easter[0]), sunday + Math.max(0, s.easter[1])]);
    } else {
      const a = serial(md(s.from, y));
      let b = serial(md(s.to, y));
      if (b < a) b = serial(md(s.to, y + 1)); // wraps the new year
      out.push([a, b]);
    }
  }
  return out;
}

/** Is the season on today? No season means "anytime", which is always on. */
export function inSeason(s: Season | undefined, day: Day): boolean {
  if (!s) return true;
  const t = serial(day);
  return windows(s, day.year).some(([a, b]) => t >= a && t <= b);
}

/** Days until the season next starts (0 if it is on now). Anytime packs: 0. */
export function daysUntil(s: Season | undefined, day: Day): number {
  if (!s) return 0;
  const t = serial(day);
  let best = Infinity;
  for (const [a, b] of windows(s, day.year)) {
    if (t >= a && t <= b) return 0;
    if (a > t) best = Math.min(best, a - t);
  }
  return best === Infinity ? 366 : best;
}

/** The current or next window, as dates. */
export function nextWindow(s: Season, day: Day): { start: Day; end: Day } {
  const t = serial(day);
  const all = windows(s, day.year).sort((x, y) => x[0] - y[0]);
  const w = all.find(([, b]) => b >= t) ?? all[all.length - 1];
  return { start: fromSerial(w[0]), end: fromSerial(w[1]) };
}

const fmt = (d: Day) => `${MONTHS[d.month - 1]} ${d.day}`;

/** "Nov 1 to Dec 26", or "Mar 8 to Apr 6 this year" for Easter windows. */
export function seasonLabel(s: Season | undefined, day: Day): string {
  if (!s) return "Any time of year";
  if ("easter" in s) {
    const w = nextWindow(s, day);
    return `${fmt(w.start)} to ${fmt(w.end)} (moves with Easter)`;
  }
  return `${fmt(md(s.from, 2025))} to ${fmt(md(s.to, 2025))}`;
}

export type PackTiming = "now" | "soon" | "anytime" | "later";

/** How a pack sits today: in season, starting within `soonDays`, anytime, or later. */
export function timing(s: Season | undefined, day: Day, soonDays = 45): PackTiming {
  if (!s) return "anytime";
  const d = daysUntil(s, day);
  return d === 0 ? "now" : d <= soonDays ? "soon" : "later";
}

/**
 * Packs in the order a church should see them: in season (ending soonest
 * first), then coming soon (starting soonest first), then anytime packs, then
 * everything else by when it next starts.
 */
export function orderPacks<T extends { season?: Season }>(packs: T[], day: Day): T[] {
  const rank: Record<PackTiming, number> = { now: 0, soon: 1, anytime: 2, later: 3 };
  const t = serial(day);
  const key = (p: T) => {
    const tm = timing(p.season, day);
    if (tm === "now") return nextWindow(p.season!, day).end;
    return null;
  };
  return packs
    .map((p, i) => ({ p, i, tm: timing(p.season, day), until: daysUntil(p.season, day), end: key(p) }))
    .sort((a, b) => {
      if (rank[a.tm] !== rank[b.tm]) return rank[a.tm] - rank[b.tm];
      if (a.tm === "now" && a.end && b.end) return serial(a.end) - t - (serial(b.end) - t);
      if (a.tm === "soon" || a.tm === "later") return a.until - b.until || a.i - b.i;
      return a.i - b.i;
    })
    .map((x) => x.p);
}

/** "Starts Nov 10" or "In season until Dec 26", for a pack's tab. */
export function timingNote(s: Season | undefined, day: Day): string {
  if (!s) return "Any time";
  const w = nextWindow(s, day);
  return inSeason(s, day) ? `Until ${fmt(w.end)}` : `From ${fmt(w.start)}`;
}
