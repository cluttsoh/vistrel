// Play reports: works out what a screen showed over a stretch of time, from
// what Vistrel knows (the plan in force, on/off times, online status and any
// emergency). Pure functions, shared by the publish worker and tests.
//
// Playlists loop, so each graphic gets its share of the time by its slide
// length, and "plays" is how many times the loop came round. Time a screen
// was offline is kept apart and never counted as plays: we can't confirm what
// it showed. When NovaStar play logs are switched on, imported rows replace
// these estimates hour by hour (see play_report in the database).
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import { activeRule, addDays, localMoment, toMinutes, type ScheduleRule } from "../schedule/resolve";
import type { PowerRule } from "../health/rules";

export type PlayKind = "content" | "emergency" | "idle" | "off" | "offline";

export interface PlaylistForCount {
  name: string;
  items: { mediaId: string; title: string | null; durationSeconds: number }[];
}

export interface EmergencyForCount {
  id: string;
  label: string;
  /** Epoch ms. */
  start: number;
  /** Epoch ms; null = still on. */
  end: number | null;
}

export interface CountInput {
  from: Date;
  to: Date;
  timeZone: string;
  rules: ScheduleRule[];
  playlists: Map<string, PlaylistForCount>;
  emergencies: EmergencyForCount[];
  /** Epoch ms the current outage began; null = online. */
  offlineSince: number | null;
  /** The screen's on/off times (brightness rules are ignored). */
  power: PowerRule[];
  /** Screen switched off by hand (used only when there are no on/off times). */
  manualOff: boolean;
}

export interface PlayEntry {
  /** Start of the UTC hour, ISO. */
  hour: string;
  kind: PlayKind;
  playlistId: string | null;
  mediaId: string | null;
  emergencyId: string | null;
  label: string | null;
  seconds: number;
  plays: number;
}

/** Longest stretch credited in one go: a worker that was down doesn't invent plays. */
export const MAX_SPAN_MS = 15 * 60_000;
/** How often each screen is counted. */
export const COUNT_EVERY_MS = 5 * 60_000;

/** Is the screen blacked out by its on/off times at this local moment? null = no on/off times. */
export function screenOffAt(power: PowerRule[], date: string, minutes: number): boolean | null {
  const onOff = power.filter((r) => r.action === "on" || r.action === "off");
  if (onOff.length === 0) return null;
  // The most recent on/off event at or before now, looking back a week.
  for (let back = 0; back <= 7; back++) {
    const day = addDays(date, -back);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    let best: { at: number; off: boolean } | null = null;
    for (const r of onOff) {
      if (!r.weekdays.includes(dow)) continue;
      const at = toMinutes(r.time);
      if (at === null || (back === 0 && at > minutes)) continue;
      if (!best || at >= best.at) best = { at, off: r.action === "off" };
    }
    if (best) return best.off;
  }
  return null;
}

const hourOf = (ms: number) => new Date(Math.floor(ms / 3_600_000) * 3_600_000).toISOString();

export function countPlays(input: CountInput): PlayEntry[] {
  const out = new Map<string, PlayEntry>();
  const add = (e: Omit<PlayEntry, "seconds" | "plays">, seconds: number, plays: number) => {
    if (seconds <= 0) return;
    const key = [e.hour, e.kind, e.playlistId, e.mediaId, e.emergencyId].join("|");
    const row = out.get(key);
    if (row) {
      row.seconds += seconds;
      row.plays += plays;
    } else out.set(key, { ...e, seconds, plays });
  };

  const start = input.from.getTime();
  const end = Math.min(input.to.getTime(), start + MAX_SPAN_MS);
  // Minute-sized pieces on whole minutes, so none crosses an hour.
  let t = start;
  while (t < end) {
    const next = Math.min(end, (Math.floor(t / 60_000) + 1) * 60_000);
    const seconds = (next - t) / 1000;
    const hour = hourOf(t);
    const none = { hour, playlistId: null, mediaId: null, emergencyId: null, label: null };

    const emergency = input.emergencies.find((e) => e.start <= t && (e.end === null || t < e.end));
    if (input.offlineSince !== null && input.offlineSince <= t) {
      add({ ...none, kind: "offline" }, seconds, 0);
    } else if (emergency) {
      add({ ...none, kind: "emergency", emergencyId: emergency.id, label: emergency.label }, seconds, 0);
    } else {
      const local = localMoment(new Date(t), input.timeZone);
      const off = screenOffAt(input.power, local.date, local.minutes) ?? input.manualOff;
      const rule = off ? null : activeRule(input.rules, local);
      const playlist = rule ? input.playlists.get(rule.playlistId) : undefined;
      const total = playlist?.items.reduce((s, i) => s + Math.max(1, i.durationSeconds), 0) ?? 0;
      if (off) add({ ...none, kind: "off" }, seconds, 0);
      else if (!rule || !playlist || total === 0) add({ ...none, kind: "idle" }, seconds, 0);
      else {
        for (const item of playlist.items) {
          const share = Math.max(1, item.durationSeconds) / total;
          add(
            { ...none, kind: "content", playlistId: rule.playlistId, mediaId: item.mediaId, label: item.title ?? playlist.name },
            seconds * share,
            seconds / total,
          );
        }
      }
    }
    t = next;
  }
  return [...out.values()];
}

/** Where to count from: never before the last mark, never further back than MAX_SPAN_MS. */
export function countWindow(countedUntil: string | null, now: Date): { from: Date; to: Date } | null {
  const nowMs = now.getTime();
  if (!countedUntil) return null; // first sighting: start the clock now
  const last = Date.parse(countedUntil);
  if (Number.isNaN(last) || nowMs - last < COUNT_EVERY_MS) return null;
  return { from: new Date(Math.max(last, nowMs - MAX_SPAN_MS)), to: now };
}
