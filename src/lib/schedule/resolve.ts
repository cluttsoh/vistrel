// What plays on a screen, and when. Pure functions shared by the browser
// (simulator, Plan ahead page) and the publish worker, so the preview and the
// real panel always agree.
//
// Relative imports only: the publish worker bundles this file for Netlify.

export type ScheduleKind = "default" | "weekly" | "date_range";

/** One row of public.schedules, in the shape the resolver needs. */
export interface ScheduleRule {
  id: string;
  kind: ScheduleKind;
  playlistId: string;
  name: string | null;
  /** Higher wins. "Takes over" plans use a higher number. */
  priority: number;
  /** 0 = Sunday. Null = every day. */
  daysOfWeek: number[] | null;
  /** "HH:MM" or "HH:MM:SS". Both null = all day. End <= start runs past midnight. */
  startTime: string | null;
  endTime: string | null;
  /** "YYYY-MM-DD", inclusive. Null = open ended. */
  startDate: string | null;
  endDate: string | null;
  /** A rule aimed straight at the screen beats one aimed at its group. */
  target: "panel" | "group";
  createdAt: string;
}

/** A moment on the screen's own wall clock. */
export interface LocalMoment {
  date: string; // YYYY-MM-DD
  dow: number; // 0 = Sunday
  minutes: number; // minutes since midnight
}

export interface Segment {
  /** Minutes since midnight, end exclusive (1440 = end of day). */
  start: number;
  end: number;
  rule: ScheduleRule | null;
}

const KIND_RANK: Record<ScheduleKind, number> = { default: 0, weekly: 1, date_range: 2 };

export function toMinutes(time: string | null): number | null {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export function formatMinutes(min: number): string {
  if (min >= 1440) return "24:00";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Calendar maths on plain YYYY-MM-DD strings (no time zones involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The screen's local date, weekday and minute for an instant. */
export function localMoment(at: Date, timeZone: string): LocalMoment {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return { date, dow: dayOfWeek(date), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

function dayAllowed(rule: ScheduleRule, date: string): boolean {
  if (rule.startDate && date < rule.startDate) return false;
  if (rule.endDate && date > rule.endDate) return false;
  if (rule.daysOfWeek && rule.daysOfWeek.length > 0 && !rule.daysOfWeek.includes(dayOfWeek(date))) {
    return false;
  }
  return true;
}

/** Does the rule cover this moment? Default rules always do. */
export function ruleMatches(rule: ScheduleRule, at: LocalMoment): boolean {
  if (rule.kind === "default") return true;
  const s = toMinutes(rule.startTime);
  const e = toMinutes(rule.endTime);
  if (s === null || e === null || s === e) return dayAllowed(rule, at.date);
  if (s < e) return dayAllowed(rule, at.date) && at.minutes >= s && at.minutes < e;
  // Overnight block, e.g. 21:00 to 02:00: the part after midnight belongs to the day it started.
  if (at.minutes >= s) return dayAllowed(rule, at.date);
  if (at.minutes < e) return dayAllowed(rule, addDays(at.date, -1));
  return false;
}

/** Ordering when several rules cover the same moment. Positive = a wins. */
export function compareRules(a: ScheduleRule, b: ScheduleRule): number {
  return (
    a.priority - b.priority ||
    KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
    (a.target === "panel" ? 1 : 0) - (b.target === "panel" ? 1 : 0) ||
    // Newest plan wins a tie: the last thing someone set is what they expect to see.
    a.createdAt.localeCompare(b.createdAt)
  );
}

export function activeRule(rules: ScheduleRule[], at: LocalMoment): ScheduleRule | null {
  let best: ScheduleRule | null = null;
  for (const rule of rules) {
    if (!ruleMatches(rule, at)) continue;
    if (!best || compareRules(rule, best) > 0) best = rule;
  }
  return best;
}

/** The whole day as back-to-back blocks, each with the rule that wins it. */
export function dayTimeline(rules: ScheduleRule[], date: string): Segment[] {
  const cuts = new Set<number>([0, 1440]);
  for (const r of rules) {
    const s = toMinutes(r.startTime);
    const e = toMinutes(r.endTime);
    if (s !== null) cuts.add(s);
    if (e !== null) cuts.add(e);
  }
  const points = [...cuts].filter((m) => m >= 0 && m <= 1440).sort((a, b) => a - b);
  const dow = dayOfWeek(date);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const rule = activeRule(rules, { date, dow, minutes: start });
    const last = segments[segments.length - 1];
    if (last && last.rule?.id === rule?.id) last.end = end;
    else segments.push({ start, end, rule });
  }
  return segments;
}

export interface CompiledWindow {
  date: string;
  startTime: string;
  endTime: string;
}

/**
 * Flattens the plan for the next `days` days into concrete windows per
 * playlist. Time covered by the default rule (or nothing) is left out: the
 * player falls back to its base program there.
 */
export function compileWindows(
  rules: ScheduleRule[],
  fromDate: string,
  days: number,
): Map<string, CompiledWindow[]> {
  const out = new Map<string, CompiledWindow[]>();
  for (let i = 0; i < days; i++) {
    const date = addDays(fromDate, i);
    for (const seg of dayTimeline(rules, date)) {
      if (!seg.rule || seg.rule.kind === "default") continue;
      const list = out.get(seg.rule.playlistId) ?? [];
      list.push({ date, startTime: formatMinutes(seg.start), endTime: formatMinutes(seg.end) });
      out.set(seg.rule.playlistId, list);
    }
  }
  return out;
}

/** The default rule for a screen, if one is set. */
export function defaultRule(rules: ScheduleRule[]): ScheduleRule | null {
  return rules.filter((r) => r.kind === "default").sort(compareRules).at(-1) ?? null;
}

/** Maps a public.schedules row (snake_case from Supabase) to a rule. */
export function ruleFromRow(row: {
  id: string;
  kind: string;
  playlist_id: string;
  name: string | null;
  priority: number;
  days_of_week: number[] | null;
  start_time: string | null;
  end_time: string | null;
  start_date: string | null;
  end_date: string | null;
  panel_id: string | null;
  created_at: string;
}): ScheduleRule {
  return {
    id: row.id,
    kind: row.kind as ScheduleKind,
    playlistId: row.playlist_id,
    name: row.name,
    priority: row.priority,
    daysOfWeek: row.days_of_week,
    startTime: row.start_time,
    endTime: row.end_time,
    startDate: row.start_date,
    endDate: row.end_date,
    target: row.panel_id ? "panel" : "group",
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------------
// Playlist rotation
// ---------------------------------------------------------------------------

export interface RotationItem {
  durationSeconds: number;
}

/**
 * Which slide is up at a moment. Rotation is anchored to local midnight, so
 * every viewer (and every screen showing the same playlist) stays in step.
 */
export function rotationIndex(items: RotationItem[], secondsIntoDay: number): { index: number; remaining: number } {
  const total = items.reduce((sum, i) => sum + Math.max(1, i.durationSeconds), 0);
  if (items.length === 0 || total === 0) return { index: -1, remaining: 0 };
  let t = ((secondsIntoDay % total) + total) % total;
  for (let i = 0; i < items.length; i++) {
    const d = Math.max(1, items[i].durationSeconds);
    if (t < d) return { index: i, remaining: d - t };
    t -= d;
  }
  return { index: 0, remaining: items[0].durationSeconds };
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatClock(min: number | null): string {
  if (min === null) return "";
  const m = min % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mm === 0 ? `${h12} ${suffix}` : `${h12}:${String(mm).padStart(2, "0")} ${suffix}`;
}

function formatDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** "Every Sun, 7 am to 1 pm" / "Dec 20 to Dec 24, all day" / "When nothing else is planned". */
export function describeRule(rule: ScheduleRule): string {
  if (rule.kind === "default") return "When nothing else is planned";
  const parts: string[] = [];
  const days = rule.daysOfWeek && rule.daysOfWeek.length > 0 && rule.daysOfWeek.length < 7
    ? [...rule.daysOfWeek].sort().map((d) => DAY_NAMES[d]).join(", ")
    : null;
  if (rule.kind === "weekly") {
    parts.push(days ? `Every ${days}` : "Every day");
    if (rule.startDate || rule.endDate) {
      if (rule.startDate && rule.endDate) parts.push(`${formatDate(rule.startDate)} to ${formatDate(rule.endDate)}`);
      else if (rule.startDate) parts.push(`from ${formatDate(rule.startDate)}`);
      else if (rule.endDate) parts.push(`until ${formatDate(rule.endDate)}`);
    }
  } else {
    const range = rule.startDate === rule.endDate
      ? formatDate(rule.startDate ?? "")
      : `${formatDate(rule.startDate ?? "")} to ${formatDate(rule.endDate ?? "")}`;
    parts.push(range);
    if (days) parts.push(`on ${days}`);
  }
  const s = toMinutes(rule.startTime);
  const e = toMinutes(rule.endTime);
  parts.push(s === null || e === null || s === e ? "all day" : `${formatClock(s)} to ${formatClock(e)}`);
  return parts.join(", ");
}

/** "YYYY-MM-DDTHH:MM" on the screen's wall clock → the instant it names. */
export function zonedToInstant(local: string, timeZone: string): Date {
  const asUtc = new Date(`${local.slice(0, 16)}:00Z`);
  if (Number.isNaN(asUtc.getTime())) throw new Error("Invalid date");
  // Shift by the zone's offset at that moment (twice, to settle across DST changes).
  let guess = asUtc.getTime();
  for (let i = 0; i < 2; i++) {
    const m = localMoment(new Date(guess), timeZone);
    const shown = Date.parse(`${m.date}T${formatMinutes(m.minutes)}:00Z`);
    guess += asUtc.getTime() - shown;
  }
  return new Date(guess);
}
