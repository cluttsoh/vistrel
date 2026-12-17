import { describe, expect, it } from "vitest";
import { describeTemplate } from "./ai-fill";
import { ALL_TEMPLATES, PACK_LIST, packTemplates } from "./catalog";
import { colorMap, instantiate, isLibraryTemplateId, libraryTemplate, mergeLibrary, readBrand, readSeason, type LibraryItem } from "./library";
import { daysUntil, inSeason, orderPacks, seasonLabel, timing, today } from "./seasons";
import { DEFAULT_BRAND, type Brand, type DesignDoc } from "./types";

const brand: Brand = { ...DEFAULT_BRAND, name: "Grace Church" };
const day = (year: number, month: number, d: number) => ({ year, month, day: d });

describe("seasons", () => {
  it("fixed dates, including ones that wrap the new year", () => {
    const xmas = { from: "11-01", to: "12-26" };
    expect(inSeason(xmas, day(2026, 12, 17))).toBe(true);
    expect(inSeason(xmas, day(2026, 12, 27))).toBe(false);
    const ny = { from: "12-20", to: "01-25" };
    expect(inSeason(ny, day(2026, 12, 21))).toBe(true);
    expect(inSeason(ny, day(2027, 1, 10))).toBe(true);
    expect(inSeason(ny, day(2027, 2, 1))).toBe(false);
    expect(daysUntil(ny, day(2026, 12, 17))).toBe(3);
  });

  it("windows around Easter move with Easter", () => {
    const easter = { easter: [42, 1] as [number, number] };
    // Easter 2027 is March 28
    expect(inSeason(easter, day(2027, 3, 28))).toBe(true);
    expect(inSeason(easter, day(2027, 2, 14))).toBe(true); // 42 days before
    expect(inSeason(easter, day(2027, 2, 13))).toBe(false);
    expect(inSeason(easter, day(2027, 3, 30))).toBe(false);
    expect(seasonLabel(easter, day(2026, 12, 17))).toContain("Feb 14 to Mar 29");
  });

  it("anytime packs are always on, and orderPacks puts in-season first", () => {
    expect(timing(undefined, day(2026, 6, 1))).toBe("anytime");
    const packs = [
      { id: "anytime" },
      { id: "summer", season: { from: "06-01", to: "08-31" } },
      { id: "now", season: { from: "12-01", to: "12-31" } },
      { id: "soon", season: { from: "12-28", to: "01-10" } },
    ];
    expect(orderPacks(packs, day(2026, 12, 17)).map((p) => p.id)).toEqual(["now", "soon", "anytime", "summer"]);
  });

  it("today follows the church's time zone", () => {
    const t = new Date("2026-12-18T03:00:00Z");
    expect(today(t, "America/Los_Angeles")).toEqual(day(2026, 12, 17));
    expect(today(t, "Europe/London")).toEqual(day(2026, 12, 18));
  });

  it("reads seasons from the database safely", () => {
    expect(readSeason({ from: "03-01", to: "04-30" })).toEqual({ from: "03-01", to: "04-30" });
    expect(readSeason({ easter: [10, 2] })).toEqual({ easter: [10, 2] });
    expect(readSeason({ from: "13-01", to: "04-30" })).toBeNull();
    expect(readSeason({ easter: [-1, 2] })).toBeNull();
    expect(readSeason("nope")).toBeNull();
  });
});

describe("built-in library", () => {
  it("has unique template ids, and every pack has designs on the church shelf", () => {
    const ids = ALL_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PACK_LIST) {
      expect(packTemplates(p, ALL_TEMPLATES, "church").length, p.id).toBeGreaterThanOrEqual(2);
      for (const id of p.include ?? []) expect(ids, `${p.id} includes ${id}`).toContain(id);
    }
    expect(PACK_LIST.length).toBeGreaterThanOrEqual(14);
  });

  it("every template builds at a portrait poster and at a wall of three, inside the canvas", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    for (const t of ALL_TEMPLATES) {
      for (const [W, H] of [[1080, 1920], [3240, 1920], [1920, 1080]]) {
        const doc = t.build(W, H, brand, { now, timeZone: "America/Chicago", partWidths: W === 3240 ? [1080, 1080, 1080] : [W] });
        expect(doc.width, t.id).toBe(W);
        expect(doc.layers.length, t.id).toBeGreaterThan(2);
        for (const l of doc.layers) {
          if (l.kind !== "text" && l.kind !== "qr" && l.kind !== "widget") continue;
          expect(l.x, `${t.id} ${l.kind}`).toBeGreaterThanOrEqual(-1);
          expect(l.x + l.w, `${t.id} ${l.kind}`).toBeLessThanOrEqual(W + 1);
          expect(l.y, `${t.id} ${l.kind}`).toBeLessThan(H);
        }
        if (W === 1080) expect(describeTemplate(t, doc)).toContain(t.id);
      }
    }
  });

  it("countdowns in the new packs point at a future date", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    for (const id of ["vbs-countdown"]) {
      const doc = ALL_TEMPLATES.find((t) => t.id === id)!.build(1080, 1920, brand, { now });
      const w = doc.layers.find((l) => l.kind === "widget");
      expect(w && "target" in w && w.target).toBe("2027-06-22T09:00");
    }
  });
});

describe("packs Vistrel publishes", () => {
  const maker: Brand = { ...DEFAULT_BRAND, name: "Demo Church", primary: "#112233", secondary: "#445566", accent: "#778899", headingFont: "playfair" };
  const doc: DesignDoc = {
    version: 1,
    width: 1080,
    height: 1920,
    background: { kind: "linear", angle: 180, stops: [{ at: 0, color: "#112233" }, { at: 1, color: "#000000" }] },
    photo: { path: "library/abc/0.jpg", dim: 0.3 },
    series: { id: "00000000-0000-0000-0000-000000000000", label: "x" },
    layers: [
      { id: "a", kind: "text", text: "Welcome to Demo Church", x: 90, y: 400, w: 900, h: 80, size: 80, font: "playfair", weight: 600, lineHeight: 1, align: "center", color: "#445566", link: "k" },
      { id: "b", kind: "shape", shape: "rect", fill: { kind: "solid", color: "#778899" }, x: 100, y: 900, w: 880, h: 200 },
      { id: "c", kind: "image", src: { type: "logo" }, fit: "contain", x: 480, y: 1700, w: 120, h: 120 },
      { id: "d", kind: "widget", widget: "countdown", label: "", plate: "#112233", radius: 20, valueColor: "#FFFFFF", labelColor: "#FFFFFF", font: "inter", weight: 600, x: 140, y: 1200, w: 800, h: 300, html: { path: "x", md5: "y", bytes: 1 } },
    ],
  };
  const item: LibraryItem = { id: "11111111-1111-1111-1111-111111111111", packId: "22222222-2222-2222-2222-222222222222", name: "Pentecost welcome", category: "seasonal", doc, sourceBrand: maker, recolor: true, sort: 1 };

  it("recolours the maker's brand colours and fonts, and renames the church", () => {
    const out = instantiate(item, 1080, 1920, brand);
    expect(out.background).toMatchObject({ stops: [{ color: brand.primary }, { color: "#000000" }] });
    const text = out.layers[0];
    expect(text.kind === "text" && text.color).toBe(brand.secondary);
    expect(text.kind === "text" && text.font).toBe(brand.headingFont);
    expect(text.kind === "text" && text.text).toBe("Welcome to Grace Church");
    expect(out.layers[1].kind === "shape" && out.layers[1].fill).toEqual({ kind: "solid", color: brand.accent });
    expect(out.series).toBeUndefined();
    expect(out.layers.every((l) => !l.link)).toBe(true);
    expect((out.layers[3] as { html?: unknown }).html).toBeUndefined();
    expect(out.photo?.path).toBe("library/abc/0.jpg");
    // the stored design is untouched
    expect(doc.layers[0].kind === "text" && doc.layers[0].color).toBe("#445566");
  });

  it("keeps its own palette when recolour is off", () => {
    const out = instantiate({ ...item, recolor: false }, 1080, 1920, brand);
    expect(out.layers[0].kind === "text" && out.layers[0].color).toBe("#445566");
    expect(out.layers[0].kind === "text" && out.layers[0].text).toBe("Welcome to Grace Church");
  });

  it("resizes to a wall of screens", () => {
    const out = instantiate(item, 3240, 1920, brand, [1080, 1080, 1080]);
    expect(out.width).toBe(3240);
    for (const l of out.layers) expect(l.x + l.w).toBeLessThanOrEqual(3241);
  });

  it("becomes a template, merges into a church's shelf only when published", () => {
    const t = libraryTemplate(item, ["church"]);
    expect(isLibraryTemplateId(t.id)).toBe(true);
    expect(isLibraryTemplateId("lib:../x")).toBe(false);
    const pack = { id: item.packId, name: "Pentecost", short: "Pentecost", blurb: "", season: null, shelves: ["church" as const], published: true, sort: 0 };
    const on = mergeLibrary(PACK_LIST, ALL_TEMPLATES, [], [pack], [item], "church");
    expect(on.packs.some((p) => p.id === `p:${item.packId}` && p.templates.length === 1)).toBe(true);
    expect(on.templates.some((x) => x.id === t.id)).toBe(true);
    const off = mergeLibrary(PACK_LIST, ALL_TEMPLATES, [], [{ ...pack, published: false }], [item], "church");
    expect(off.templates.some((x) => x.id === t.id)).toBe(false);
    const school = mergeLibrary(PACK_LIST, ALL_TEMPLATES, [], [pack], [item], "school");
    expect(school.templates.some((x) => x.id === t.id)).toBe(false);
  });

  it("staff can hide a built-in pack or move its dates", () => {
    const merged = mergeLibrary(PACK_LIST, ALL_TEMPLATES, [{ packKey: "vbs", hidden: true, season: null }, { packKey: "fall", hidden: false, season: { from: "08-01", to: "08-31" } }], [], [], "church");
    expect(merged.packs.some((p) => p.id === "vbs")).toBe(false);
    expect(merged.packs.find((p) => p.id === "fall")?.season).toEqual({ from: "08-01", to: "08-31" });
  });

  it("reads the stored brand and builds an exact-match colour map", () => {
    expect(readBrand({ primary: "#zzz" })).toBeNull();
    expect(readBrand(maker)?.headingFont).toBe("playfair");
    expect(colorMap(maker, brand).get("#112233")).toBe(brand.primary);
  });
});
