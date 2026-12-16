// Screen on/off and brightness times, as churches set them per screen.
// Pure functions only (validation, wording, conversion for the player), so
// the worker, server actions and tests share them. Relative imports only.

import type { BrightnessScheduleEntry, ScreenScheduleEntry } from "../vnnox/types";

export type PowerAction = "on" | "off" | "brightness";

export interface PowerRule {
  action: PowerAction;
  /** Brightness only. */
  percent: number | null;
  /** 0 = Sunday. */
  weekdays: number[];
  /** HH:MM, 24-hour, the organization's time zone (= the player's local time). */
  time: string;
}

export const MAX_RULES_PER_SCREEN = 24;
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Cleans up rules from a form. Returns an error a person can act on, or the rules sorted by time. */
export function validateRules(input: unknown): { rules?: PowerRule[]; error?: string } {
  if (!Array.isArray(input)) return { error: "Nothing to save." };
  if (input.length > MAX_RULES_PER_SCREEN) return { error: `A screen can have up to ${MAX_RULES_PER_SCREEN} times.` };
  const rules: PowerRule[] = [];
  for (const raw of input as Partial<PowerRule>[]) {
    const action = raw?.action;
    if (action !== "on" && action !== "off" && action !== "brightness") return { error: "Pick on, off or brightness for each time." };
    const time = String(raw.time ?? "").slice(0, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Each time needs an hour and minute." };
    const weekdays = [...new Set((raw.weekdays ?? []).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    if (weekdays.length === 0) return { error: `Pick at least one day for ${formatTime(time)}.` };
    let percent: number | null = null;
    if (action === "brightness") {
      percent = Math.round(Number(raw.percent));
      if (!Number.isFinite(percent) || percent < 5 || percent > 100) return { error: "Brightness can be 5% to 100%." };
    }
    rules.push({ action, percent, weekdays, time });
  }
  const seen = new Set<string>();
  for (const r of rules) {
    for (const d of r.weekdays) {
      const key = `${r.action === "brightness" ? "b" : "p"}${d}${r.time}`;
      if (seen.has(key)) return { error: `Two ${r.action === "brightness" ? "brightness" : "on/off"} changes at ${formatTime(r.time)} on ${DAY_SHORT[d]}.` };
      seen.add(key);
    }
  }
  rules.sort((a, b) => a.time.localeCompare(b.time) || a.action.localeCompare(b.action));
  return { rules };
}

/** What the player is sent: two separate timetables. */
export function toPlayerSchedules(rules: PowerRule[]): { screen: ScreenScheduleEntry[]; brightness: BrightnessScheduleEntry[] } {
  return {
    screen: rules.filter((r) => r.action !== "brightness").map((r) => ({ weekdays: r.weekdays, time: r.time, on: r.action === "on" })),
    brightness: rules
      .filter((r) => r.action === "brightness" && r.percent !== null)
      .map((r) => ({ weekdays: r.weekdays, time: r.time, percent: r.percent as number })),
  };
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function describeDays(weekdays: number[]): string {
  const d = [...weekdays].sort();
  if (d.length === 7) return "Every day";
  if (d.join() === "1,2,3,4,5") return "Weekdays";
  if (d.join() === "0,6") return "Weekends";
  return d.map((x) => DAY_SHORT[x]).join(", ");
}

export function describeRule(r: PowerRule): string {
  const what = r.action === "on" ? "Screen on" : r.action === "off" ? "Screen off" : `Brightness ${r.percent}%`;
  return `${describeDays(r.weekdays)} at ${formatTime(r.time)}: ${what}`;
}

/** A row from panel_power_rules. */
export interface PowerRuleRow {
  action: string;
  percent: number | null;
  weekdays: number[];
  at_time: string;
}

export function ruleFromRow(r: PowerRuleRow): PowerRule {
  return {
    action: r.action as PowerAction,
    percent: r.percent,
    weekdays: (r.weekdays ?? []).map(Number),
    time: String(r.at_time).slice(0, 5),
  };
}

/** Starting points offered in the editor. */
export const RULE_PRESETS: { label: string; rules: PowerRule[] }[] = [
  {
    label: "Off overnight (10 pm to 6 am)",
    rules: [
      { action: "off", percent: null, weekdays: EVERY_DAY, time: "22:00" },
      { action: "on", percent: null, weekdays: EVERY_DAY, time: "06:00" },
    ],
  },
  {
    label: "Dim in the evening",
    rules: [
      { action: "brightness", percent: 100, weekdays: EVERY_DAY, time: "07:00" },
      { action: "brightness", percent: 50, weekdays: EVERY_DAY, time: "18:00" },
    ],
  },
  {
    label: "Sundays and Wednesdays only",
    rules: [
      { action: "on", percent: null, weekdays: [0, 3], time: "07:00" },
      { action: "off", percent: null, weekdays: [0, 3], time: "21:00" },
    ],
  },
];
