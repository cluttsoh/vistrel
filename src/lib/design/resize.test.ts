import { describe, expect, it } from "vitest";
import { resizeDoc, syncFromSource, withLinks } from "./resize";
import { findTemplate, TEMPLATES } from "./templates";
import { DEFAULT_BRAND, type DesignDoc, type Layer, type TextLayer } from "./types";

const brand = { ...DEFAULT_BRAND, name: "Cedar Ridge" };
const wall = { width: 5760, height: 1080, partWidths: [1920, 1920, 1920], partLabels: ["Left", "Middle", "Right"] };
const square = { width: 1080, height: 1080, partWidths: [1080], partLabels: ["Square"] };

function overlaps(a: Layer, b: Layer) {
  return a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
}

describe("series kits: resizing", () => {
  it("keeps every template inside the new canvas, at every size", () => {
    for (const t of TEMPLATES) {
      const doc = t.build(1080, 1920, brand, {});
      for (const target of [wall, square]) {
        const out = resizeDoc(doc, target);
        expect(out.width).toBe(target.width);
        for (const l of out.layers) {
          if (l.hidden || l.kind === "glow") continue;
          const orig = doc.layers.find((o) => o.id === l.id)!;
          if (orig.x < -orig.w * 0.1 || orig.x + orig.w > 1080 + orig.w * 0.1 || orig.y + orig.h > 1920 + orig.h * 0.1) continue;
          expect(l.x, `${t.id} ${l.name}`).toBeGreaterThanOrEqual(-target.width * 0.06);
          expect(l.x + l.w, `${t.id} ${l.name}`).toBeLessThanOrEqual(target.width * 1.06);
          expect(l.y + l.h, `${t.id} ${l.name}`).toBeLessThanOrEqual(target.height * 1.06);
        }
      }
    }
  });

  it("doesn't make new overlaps between things that didn't touch", () => {
    const doc: DesignDoc = {
      version: 1, width: 1080, height: 1920, background: { kind: "solid", color: "#000" },
      layers: [
        { id: "a", kind: "shape", shape: "rect", fill: { kind: "solid", color: "#fff" }, x: 140, y: 300, w: 800, h: 300 },
        { id: "b", kind: "shape", shape: "rect", fill: { kind: "solid", color: "#fff" }, x: 140, y: 700, w: 800, h: 300 },
        { id: "c", kind: "shape", shape: "rect", fill: { kind: "solid", color: "#fff" }, x: 140, y: 1100, w: 800, h: 300 },
      ],
    };
    const out = resizeDoc(doc, wall);
    expect(overlaps(out.layers[0], out.layers[1])).toBe(false);
    expect(overlaps(out.layers[1], out.layers[2])).toBe(false);
  });

  it("stretches full-bleed scenery and splits walls into screens", () => {
    const doc: DesignDoc = {
      version: 1, width: 1080, height: 1920, background: { kind: "solid", color: "#000" },
      layers: [{ id: "hills", kind: "art", art: "hills", colors: ["#000"], x: 0, y: 1150, w: 1080, h: 770 }],
    };
    const out = resizeDoc(doc, wall);
    expect(out.layers[0].w).toBe(5760);
    expect(out.screens?.map((s) => s.width)).toEqual([1920, 1920, 1920]);
    expect(resizeDoc(out, square).screens).toBeUndefined();
  });

  it("gives centred headlines longer lines on a wide wall", () => {
    const doc = findTemplate(TEMPLATES[0].id)!.build(1080, 1920, brand, {});
    const out = resizeDoc(doc, wall);
    const before = doc.layers.find((l): l is TextLayer => l.kind === "text" && l.align === "center");
    if (!before) return;
    const after = out.layers.find((l) => l.id === before.id) as TextLayer;
    expect(after.w / after.size).toBeGreaterThan(before.w / before.size);
  });
});

describe("series kits: sending changes to the set", () => {
  const base: DesignDoc = withLinks({
    version: 1, width: 1080, height: 1920, background: { kind: "solid", color: "#111111" },
    layers: [
      { id: "t", kind: "text", text: "Advent", font: "fraunces", weight: 600, size: 120, lineHeight: 1, align: "center", color: "#fff", x: 90, y: 600, w: 900, h: 120 },
      { id: "s", kind: "shape", shape: "rect", fill: { kind: "solid", color: "#C98A2E" }, x: 90, y: 900, w: 900, h: 200 },
    ],
  });
  const wide = resizeDoc(base, wall);

  it("copies words and colours but keeps each size's layout", () => {
    const edited: DesignDoc = {
      ...base,
      background: { kind: "solid", color: "#222222" },
      layers: base.layers.map((l) => (l.kind === "text" ? { ...l, text: "Advent: week two", color: "#FFD700", x: 0, size: 200 } : l)),
    };
    const out = syncFromSource(edited, wide);
    const t = out.layers.find((l) => l.link === "t") as TextLayer;
    const before = wide.layers.find((l) => l.link === "t") as TextLayer;
    expect(t.text).toBe("Advent: week two");
    expect(t.color).toBe("#FFD700");
    expect(t.x).toBe(before.x);
    expect(t.size).toBe(before.size);
    expect(out.background).toEqual({ kind: "solid", color: "#222222" });
    expect(out.width).toBe(5760);
  });

  it("adds new layers and removes deleted ones", () => {
    const edited: DesignDoc = {
      ...base,
      layers: [base.layers[0], { id: "n", kind: "glow", color: "#fff", strength: 0.5, x: 300, y: 300, w: 400, h: 400 }],
    };
    const out = syncFromSource(edited, wide);
    expect(out.layers.map((l) => l.link)).toEqual(["t", "n"]);
    const n = out.layers[1];
    expect(n.x).toBeGreaterThan(0);
    expect(n.x + n.w).toBeLessThanOrEqual(5760);
  });
});
