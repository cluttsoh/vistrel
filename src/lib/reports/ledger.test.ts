import { describe, expect, it } from "vitest";
import type { ScheduleRule } from "../schedule/resolve";
import { countPlays, countWindow, screenOffAt, MAX_SPAN_MS, type CountInput, type PlaylistForCount } from "./ledger";

const rule = (over: Partial<ScheduleRule>): ScheduleRule => ({
  id: "r1",
  kind: "default",
  playlistId: "welcome",
  name: null,
  priority: 0,
  daysOfWeek: null,
  startTime: null,
  endTime: null,
  startDate: null,
  endDate: null,
  target: "panel",
  createdAt: "2026-12-01T00:00:00Z",
  ...over,
});

const playlists = new Map<string, PlaylistForCount>([
  ["welcome", { name: "Welcome", items: [
    { mediaId: "m-hello", title: "Hello", durationSeconds: 10 },
    { mediaId: "m-give", title: "Give", durationSeconds: 20 },
  ] }],
  ["sunday", { name: "Sunday", items: [{ mediaId: "m-sermon", title: "Sermon series", durationSeconds: 15 }] }],
]);

// Sunday 13 Dec 2026, 10:00 Eastern = 15:00 UTC.
const base = (over: Partial<CountInput> = {}): CountInput => ({
  from: new Date("2026-12-13T15:00:00Z"),
  to: new Date("2026-12-13T15:05:00Z"),
  timeZone: "America/New_York",
  rules: [rule({})],
  playlists,
  emergencies: [],
  offlineSince: null,
  power: [],
  manualOff: false,
  ...over,
});

const sum = (rows: ReturnType<typeof countPlays>, f: (r: (typeof rows)[number]) => boolean, k: "seconds" | "plays") =>
  rows.filter(f).reduce((s, r) => s + r[k], 0);

describe("countPlays", () => {
  it("splits a playlist's time by slide length and counts loops", () => {
    const rows = countPlays(base());
    // 300 s of a 30 s loop = 10 loops; Hello gets a third of the time.
    const hello = rows.find((r) => r.mediaId === "m-hello")!;
    const give = rows.find((r) => r.mediaId === "m-give")!;
    expect(hello.plays).toBeCloseTo(10);
    expect(give.plays).toBeCloseTo(10);
    expect(hello.seconds).toBeCloseTo(100);
    expect(give.seconds).toBeCloseTo(200);
    expect(hello.hour).toBe("2026-12-13T15:00:00.000Z");
    expect(hello.label).toBe("Hello");
  });

  it("follows the plan when a service block starts mid-stretch", () => {
    const rows = countPlays(base({
      from: new Date("2026-12-13T14:58:00Z"), // 9:58 am
      to: new Date("2026-12-13T15:03:00Z"),
      rules: [rule({}), rule({ id: "r2", kind: "weekly", playlistId: "sunday", daysOfWeek: [0], startTime: "10:00", endTime: "12:00" })],
    }));
    expect(sum(rows, (r) => r.playlistId === "welcome", "seconds")).toBeCloseTo(120);
    expect(sum(rows, (r) => r.playlistId === "sunday", "seconds")).toBeCloseTo(180);
    expect(rows.find((r) => r.mediaId === "m-sermon")!.plays).toBeCloseTo(12);
    // Pieces land in the right UTC hour.
    expect(new Set(rows.map((r) => r.hour))).toEqual(new Set(["2026-12-13T14:00:00.000Z", "2026-12-13T15:00:00.000Z"]));
  });

  it("puts emergencies, outages and blacked-out time in their own rows, not plays", () => {
    const start = Date.parse("2026-12-13T15:02:00Z");
    const emergency = countPlays(base({ emergencies: [{ id: "e1", label: "Severe weather", start, end: null }] }));
    expect(sum(emergency, (r) => r.kind === "emergency", "seconds")).toBeCloseTo(180);
    expect(sum(emergency, (r) => r.kind === "content", "seconds")).toBeCloseTo(120);

    const offline = countPlays(base({ offlineSince: Date.parse("2026-12-13T14:00:00Z") }));
    expect(offline).toEqual([expect.objectContaining({ kind: "offline", seconds: 300, plays: 0 })]);

    const off = countPlays(base({ power: [{ action: "off", percent: null, weekdays: [0], time: "09:00" }] }));
    expect(off).toEqual([expect.objectContaining({ kind: "off", seconds: 300 })]);

    const idle = countPlays(base({ rules: [] }));
    expect(idle).toEqual([expect.objectContaining({ kind: "idle", seconds: 300 })]);
  });

  it("never credits more than the longest stretch", () => {
    const rows = countPlays(base({ to: new Date("2026-12-13T18:00:00Z") }));
    expect(sum(rows, () => true, "seconds")).toBeCloseTo(MAX_SPAN_MS / 1000);
  });
});

describe("screenOffAt", () => {
  const power = [
    { action: "off" as const, percent: null, weekdays: [0, 1, 2, 3, 4, 5, 6], time: "22:00" },
    { action: "on" as const, percent: null, weekdays: [1, 2, 3, 4, 5], time: "07:00" },
  ];
  it("uses the latest on/off time, looking back over days", () => {
    expect(screenOffAt(power, "2026-12-14", 8 * 60)).toBe(false); // Monday 8 am: on since 7
    expect(screenOffAt(power, "2026-12-14", 23 * 60)).toBe(true); // Monday 11 pm
    expect(screenOffAt(power, "2026-12-13", 9 * 60)).toBe(true); // Sunday: no 7 am on, still off from Saturday night
    expect(screenOffAt([], "2026-12-13", 9 * 60)).toBeNull();
  });
});

describe("countWindow", () => {
  const now = new Date("2026-12-13T15:00:00Z");
  it("waits five minutes between counts and caps long gaps", () => {
    expect(countWindow(null, now)).toBeNull();
    expect(countWindow("2026-12-13T14:58:00Z", now)).toBeNull();
    expect(countWindow("2026-12-13T14:55:00Z", now)?.from.toISOString()).toBe("2026-12-13T14:55:00.000Z");
    expect(countWindow("2026-12-13T09:00:00Z", now)?.from.toISOString()).toBe("2026-12-13T14:45:00.000Z");
  });
});
