import { describe, expect, it } from "vitest";
import {
  activeRule,
  compileWindows,
  dayTimeline,
  describeRule,
  localMoment,
  rotationIndex,
  zonedToInstant,
  type ScheduleRule,
} from "./resolve";

const rule = (over: Partial<ScheduleRule>): ScheduleRule => ({
  id: "r",
  kind: "weekly",
  playlistId: "p",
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

const welcome = rule({ id: "default", kind: "default", playlistId: "welcome" });
const sundays = rule({ id: "sun", playlistId: "directions", daysOfWeek: [0], startTime: "07:00", endTime: "13:00" });
const advent = rule({
  id: "advent",
  kind: "date_range",
  playlistId: "advent",
  startDate: "2026-12-13",
  endDate: "2026-12-13",
  startTime: "13:00",
  endTime: "21:00",
});
const christmas = rule({
  id: "xmas",
  kind: "date_range",
  playlistId: "christmas",
  startDate: "2026-12-20",
  endDate: "2026-12-24",
  priority: 10,
});

const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return { date, dow: new Date(`${date}T00:00:00Z`).getUTCDay(), minutes: h * 60 + m };
};

describe("activeRule", () => {
  const rules = [welcome, sundays, advent, christmas];

  it("falls back to the default when nothing is planned", () => {
    expect(activeRule(rules, at("2026-12-14", "09:00"))?.id).toBe("default");
  });

  it("plays the weekly block inside its hours only", () => {
    expect(activeRule(rules, at("2026-12-13", "07:00"))?.id).toBe("sun");
    expect(activeRule(rules, at("2026-12-13", "12:59"))?.id).toBe("sun");
    expect(activeRule(rules, at("2026-12-13", "06:59"))?.id).toBe("default");
  });

  it("lets a takeover plan beat the Sunday block", () => {
    expect(activeRule(rules, at("2026-12-20", "08:00"))?.id).toBe("xmas");
    expect(activeRule(rules, at("2026-12-25", "08:00"))?.id).toBe("default");
  });

  it("prefers a one-time plan over a weekly one at the same priority", () => {
    const clash = rule({ ...advent, id: "clash", startTime: "08:00", endTime: "09:00" });
    expect(activeRule([sundays, clash], at("2026-12-13", "08:30"))?.id).toBe("clash");
  });

  it("handles blocks that run past midnight", () => {
    const late = rule({ id: "late", daysOfWeek: [6], startTime: "21:00", endTime: "02:00" });
    expect(activeRule([welcome, late], at("2026-12-19", "23:00"))?.id).toBe("late");
    expect(activeRule([welcome, late], at("2026-12-20", "01:30"))?.id).toBe("late");
    expect(activeRule([welcome, late], at("2026-12-20", "02:00"))?.id).toBe("default");
    expect(activeRule([welcome, late], at("2026-12-19", "01:30"))?.id).toBe("default");
  });

  it("returns nothing when there is no default and nothing planned", () => {
    expect(activeRule([sundays], at("2026-12-14", "09:00"))).toBeNull();
  });
});

describe("dayTimeline", () => {
  it("splits a Sunday into back-to-back blocks", () => {
    const blocks = dayTimeline([welcome, sundays, advent], "2026-12-13").map((s) => [s.start, s.end, s.rule?.id]);
    expect(blocks).toEqual([
      [0, 420, "default"],
      [420, 780, "sun"],
      [780, 1260, "advent"],
      [1260, 1440, "default"],
    ]);
  });
});

describe("compileWindows", () => {
  it("lists concrete windows per playlist and leaves default time out", () => {
    const windows = compileWindows([welcome, sundays, christmas], "2026-12-13", 14);
    expect(windows.get("directions")).toEqual([{ date: "2026-12-13", startTime: "07:00", endTime: "13:00" }]);
    expect(windows.get("christmas")).toHaveLength(5);
    expect(windows.get("christmas")?.[0]).toEqual({ date: "2026-12-20", startTime: "00:00", endTime: "24:00" });
    expect(windows.has("welcome")).toBe(false);
  });
});

describe("rotationIndex", () => {
  const items = [{ durationSeconds: 8 }, { durationSeconds: 4 }];
  it("walks through slides by their durations and loops", () => {
    expect(rotationIndex(items, 0)).toEqual({ index: 0, remaining: 8 });
    expect(rotationIndex(items, 9)).toEqual({ index: 1, remaining: 3 });
    expect(rotationIndex(items, 12)).toEqual({ index: 0, remaining: 8 });
    expect(rotationIndex([], 5).index).toBe(-1);
  });
});

describe("localMoment and wording", () => {
  it("reads the wall clock in the screen's time zone", () => {
    const m = localMoment(new Date("2026-12-13T12:30:00Z"), "America/New_York");
    expect(m).toEqual({ date: "2026-12-13", dow: 0, minutes: 7 * 60 + 30 });
  });

  it("turns a wall-clock time back into an instant", () => {
    expect(zonedToInstant("2026-12-13T07:30", "America/New_York").toISOString()).toBe("2026-12-13T12:30:00.000Z");
    expect(zonedToInstant("2026-07-04T09:00", "America/Chicago").toISOString()).toBe("2026-07-04T14:00:00.000Z");
  });

  it("describes plans in plain words", () => {
    expect(describeRule(sundays)).toBe("Every Sun, 7 am to 1 pm");
    expect(describeRule(christmas)).toBe("Dec 20 to Dec 24, all day");
    expect(describeRule(welcome)).toBe("When nothing else is planned");
  });
});
