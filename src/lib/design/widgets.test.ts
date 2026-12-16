import { describe, expect, it } from "vitest";
import { overlaysForPart } from "../publish/overlays";
import { overlayWidgets, widgetsForSlide } from "../vnnox/mapping";
import { countdownHtml } from "./countdown-html";
import { TEMPLATES } from "./templates";
import { DEFAULT_BRAND, type Brand, type DesignDoc, type WidgetLayer } from "./types";
import { makeWidget } from "./widget-presets";
import {
  clockText,
  countdownValue,
  dateText,
  easterDate,
  gmtLabel,
  nextEaster,
  nextWall,
  wallToInstant,
  widgetLayout,
} from "./widgets";

const TZ = "America/New_York";
const brand: Brand = { ...DEFAULT_BRAND, name: "Cedar Ridge Church" };

describe("time zones", () => {
  it("turns a church's wall time into the real moment, in winter and summer", () => {
    expect(wallToInstant("2026-12-24T16:00", TZ)!.toISOString()).toBe("2026-12-24T21:00:00.000Z");
    expect(wallToInstant("2027-07-04T09:30", TZ)!.toISOString()).toBe("2027-07-04T13:30:00.000Z");
    expect(wallToInstant("2026-12-24T16:00", "America/Los_Angeles")!.toISOString()).toBe("2026-12-25T00:00:00.000Z");
  });

  it("labels the offset for VNNOX", () => {
    expect(gmtLabel(new Date("2026-12-16T12:00:00Z"), TZ)).toBe("GMT-05:00");
    expect(gmtLabel(new Date("2027-07-01T12:00:00Z"), TZ)).toBe("GMT-04:00");
  });

  it("formats the clock like the player does", () => {
    const at = new Date("2026-12-16T15:05:00Z"); // 10:05 am in New York, a Wednesday
    expect(clockText(at, TZ, true)).toBe("10:05 AM");
    expect(clockText(at, TZ, false)).toBe("10:05");
    expect(dateText(at, TZ)).toBe("Wednesday 12/16");
  });
});

describe("countdowns", () => {
  const l = { target: "2026-12-24T16:00", units: "days" as const, done: "Merry Christmas" };

  it("counts calendar days, then says Today, then shows the message", () => {
    // Wednesday 18:00 New York -> Thursday Dec 24 is 8 calendar days away.
    expect(countdownValue(l, new Date("2026-12-16T23:00:00Z"), TZ)).toEqual({ kind: "cells", cells: [{ n: "8", unit: "days to go" }] });
    expect(countdownValue(l, new Date("2026-12-23T15:00:00Z"), TZ)).toEqual({ kind: "cells", cells: [{ n: "1", unit: "day to go" }] });
    expect(countdownValue(l, new Date("2026-12-24T14:00:00Z"), TZ)).toEqual({ kind: "text", text: "Today" });
    expect(countdownValue(l, new Date("2026-12-24T21:00:01Z"), TZ)).toEqual({ kind: "text", text: "Merry Christmas" });
  });

  it("shows days, hours and minutes", () => {
    const v = countdownValue({ ...l, units: "dhm" }, new Date("2026-12-23T19:30:00Z"), TZ);
    expect(v).toEqual({ kind: "cells", cells: [{ n: "1", unit: "day" }, { n: "01", unit: "hrs" }, { n: "30", unit: "min" }] });
  });

  it("finds the next Christmas Eve and Easter", () => {
    expect(nextWall(12, 24, "16:00", new Date("2026-12-16T12:00:00Z"), TZ)).toBe("2026-12-24T16:00");
    expect(nextWall(12, 24, "16:00", new Date("2026-12-26T12:00:00Z"), TZ)).toBe("2027-12-24T16:00");
    expect(easterDate(2027)).toEqual({ month: 3, day: 28 });
    expect(easterDate(2028)).toEqual({ month: 4, day: 16 });
    expect(nextEaster(new Date("2026-12-16T12:00:00Z"), TZ, "07:00")).toBe("2027-03-28T07:00");
  });
});

describe("countdown page", () => {
  const w = makeWidget("countdown", { x: 100, y: 600, w: 840, h: 420 }, brand, TZ, new Date("2026-12-16T12:00:00Z"));

  it("is self-contained, sized to the value area, and escapes what people type", () => {
    const html = countdownHtml({ ...w, label: "<script>x</script>", done: "</script><b>hi" }, TZ, "AAAA")!;
    const { value } = widgetLayout(w);
    expect(html).toContain(`width:${Math.round(value.w)}px`);
    expect(html).toContain("data:font/woff2;base64,AAAA");
    expect(html).not.toMatch(/<script>x/);
    expect(html.match(/<\/script>/g)!.length).toBe(1); // only our own closing tag
    expect(html).not.toMatch(/src=["']?https?:/); // nothing fetched from the network
    expect(html).toContain(String(wallToInstant(w.target!, TZ)!.getTime()));
  });

  it("refuses a design colour that isn't a colour", () => {
    const html = countdownHtml({ ...w, plate: "red;}</style><script>" }, TZ, null)!;
    expect(html).toContain("background:#000000");
  });
});

function docWith(widgets: WidgetLayer[], width = 1080, screens?: DesignDoc["screens"]): DesignDoc {
  return { version: 1, width, height: 1920, background: { kind: "solid", color: "#000" }, layers: widgets, screens };
}

describe("overlays", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const clock = makeWidget("clock", { x: 130, y: 780, w: 820, h: 360 }, brand, TZ, now);
  const weather = { ...makeWidget("weather", { x: 130, y: 1190, w: 820, h: 230 }, brand, TZ, now), place: "Columbus, Ohio" };
  const countdown = { ...makeWidget("countdown", { x: 1300, y: 600, w: 600, h: 300 }, brand, TZ, now), html: { path: "org/widgets/abc.html", md5: "ABC", bytes: 1234 } };

  it("makes a time row and a date row for the clock, and a weather area", () => {
    const o = overlaysForPart(docWith([clock, weather]), 0, TZ, new Map());
    expect(o.map((x) => x.kind)).toEqual(["clock", "clock", "weather"]);
    const [time, date] = o;
    if (time.kind !== "clock" || date.kind !== "clock") throw new Error("clock expected");
    expect(time.format).toBe("$hh:$mm $N");
    expect(date.format).toBe("$E $MM/$dd");
    expect(time.background).toBe(clock.plate);
    expect(time.box.y).toBeLessThan(date.box.y);
    expect(time.box.x).toBeGreaterThan(130 / 1080);
  });

  it("puts each widget on the screen its centre is on, measured from that screen", () => {
    const doc = docWith([clock, countdown], 2160, [{ width: 1080, label: "Left" }, { width: 1080, label: "Right" }]);
    const signed = new Map([["org/widgets/abc.html", "https://signed/abc.html"]]);
    expect(overlaysForPart(doc, 0, TZ, signed).map((x) => x.kind)).toEqual(["clock", "clock"]);
    const right = overlaysForPart(doc, 1, TZ, signed);
    expect(right).toHaveLength(1);
    expect(right[0].kind).toBe("web");
    expect(right[0].box.x).toBeGreaterThan(0.2);
    expect(right[0].box.x).toBeLessThan(0.3);
  });

  it("skips a countdown without its page (it then plays as saved)", () => {
    expect(overlaysForPart(docWith([{ ...countdown, x: 100, html: undefined }]), 0, TZ, new Map())).toEqual([]);
  });

  it("becomes VNNOX clock, weather and HTML widgets above the picture", () => {
    const signed = new Map([["org/widgets/abc.html", "https://signed/abc.html"]]);
    const overlays = overlaysForPart(docWith([clock, weather, { ...countdown, x: 200 }]), 0, TZ, signed);
    const media = { url: "https://f.test/a.jpg", md5: "AA", sizeBytes: 10, kind: "image" as const, widthPx: 1080, heightPx: 1920, overlays };
    const widgets = widgetsForSlide({ media, durationSeconds: 10, transition: "cut" }, "Lobby 1", 1080, now);
    expect(widgets.map((w) => w.type)).toEqual(["PICTURE", "DRAWN_DIGITAL_CLOCK", "DRAWN_DIGITAL_CLOCK", "WEATHER", "HTML"]);
    expect(widgets.every((w) => w.duration === 10000)).toBe(true);
    const c = widgets[1] as Extract<(typeof widgets)[number], { type: "DRAWN_DIGITAL_CLOCK" }>;
    expect(c.zone).toBe(TZ);
    expect(c.gmt).toBe("GMT-05:00");
    expect(c.zIndex).toBeGreaterThan(1);
    const wx = widgets[3] as Extract<(typeof widgets)[number], { type: "WEATHER" }>;
    expect([wx.tempUnit, wx.unitSymbol, wx.address]).toEqual([1, 1, "Columbus, Ohio"]);
    const html = widgets[4] as Extract<(typeof widgets)[number], { type: "HTML" }>;
    expect(html.offline).toEqual({ url: "https://signed/abc.html", size: 1234, md5: "abc" });
  });

  it("places overlays on the right tile of a chained wall", () => {
    const o = overlaysForPart(docWith([clock]), 0, TZ, new Map());
    const media = { url: "https://f.test/b.jpg", md5: "BB", sizeBytes: 10, kind: "image" as const, widthPx: 1080, heightPx: 1920, overlays: o };
    const [time] = overlayWidgets(media, { xPx: 1080, widthPx: 1080 }, 2160, "Wall", 8000, now);
    expect(parseFloat(time.layout.x)).toBeGreaterThan(50);
    expect(parseFloat(time.layout.width)).toBeLessThan(50);
  });
});

describe("seasonal packs", () => {
  it("have Christmas and Easter sets with live countdowns", () => {
    const christmas = TEMPLATES.filter((t) => t.pack === "christmas");
    const easter = TEMPLATES.filter((t) => t.pack === "easter");
    expect(christmas.length).toBeGreaterThanOrEqual(6);
    expect(easter.length).toBeGreaterThanOrEqual(5);
    const cd = TEMPLATES.find((t) => t.id === "easter-countdown")!.build(1080, 1920, brand, { timeZone: TZ, now: new Date("2026-12-16T12:00:00Z") });
    const w = cd.layers.find((l) => l.kind === "widget") as WidgetLayer;
    expect(w.target).toBe("2027-03-28T07:00");
  });
});
