import { describe, expect, it } from "vitest";
import { contrast, darken, inkOn, mix } from "./color";
import { blankDoc, TEMPLATES } from "./templates";
import { DEFAULT_BRAND, docPaths, initials, type Brand, type DesignDoc } from "./types";
import { checkDoc } from "./validate";

const ORG = "a0000000-0000-0000-0000-000000000000";
const brand: Brand = { ...DEFAULT_BRAND, name: "Cedar Ridge Church" };
const SIZES = [
  [1080, 1920],
  [640, 1920],
  [3240, 1920],
  [1920, 1080],
];

describe("templates", () => {
  it("have unique ids", () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  for (const t of TEMPLATES) {
    it(`${t.id} builds a valid design at every screen size`, () => {
      for (const [w, h] of SIZES) {
        const doc = t.build(w, h, brand);
        expect(checkDoc(doc, ORG, w, h).error).toBeUndefined();
        expect(doc.layers.length).toBeGreaterThan(2);
        for (const l of doc.layers) {
          // Everything starts on the canvas (glows may spill over the edges).
          if (l.kind === "glow") continue;
          expect(l.x).toBeGreaterThanOrEqual(-1);
          expect(l.x + l.w).toBeLessThanOrEqual(w + 1);
          expect(l.y).toBeGreaterThanOrEqual(-1);
          expect(l.y).toBeLessThan(h);
        }
      }
    });
  }

  it("uses the brand colours", () => {
    const doc = TEMPLATES.find((t) => t.id === "way-three")!.build(1080, 1920, { ...brand, primary: "#123456" });
    expect(JSON.stringify(doc.background)).toContain(darken("#123456", 0.35));
  });

  it("starts blank designs at the requested size", () => {
    const doc = blankDoc(640, 1920, brand);
    expect([doc.width, doc.height]).toEqual([640, 1920]);
  });
});

describe("checkDoc", () => {
  const base = (): DesignDoc => blankDoc(1080, 1920, brand);

  it("rejects pictures from another organization", () => {
    const doc = base();
    doc.layers.push({ id: "p", kind: "image", src: { type: "media", path: "b0000000-0000-0000-0000-000000000000/x.jpg" }, fit: "cover", x: 0, y: 0, w: 10, h: 10 });
    expect(checkDoc(doc, ORG, 1080, 1920).error).toMatch(/library/);
    doc.layers.pop();
    doc.photo = { path: `${ORG}/../b/x.jpg`, dim: 0.4 };
    expect(checkDoc(doc, ORG, 1080, 1920).error).toMatch(/library/);
  });

  it("rejects a size mismatch and unknown items", () => {
    expect(checkDoc(base(), ORG, 1080, 1080).error).toBeDefined();
    const doc = base() as unknown as { layers: unknown[] };
    doc.layers.push({ id: "x", kind: "script", x: 0, y: 0, w: 1, h: 1 });
    expect(checkDoc(doc, ORG, 1080, 1920).error).toBeDefined();
  });

  it("lists the library pictures a design draws", () => {
    const doc = base();
    doc.photo = { path: `${ORG}/bg.jpg`, dim: 0.4 };
    doc.layers.push({ id: "p", kind: "image", src: { type: "media", path: `${ORG}/p.jpg` }, fit: "cover", x: 0, y: 0, w: 10, h: 10 });
    expect(docPaths(doc)).toEqual([`${ORG}/bg.jpg`, `${ORG}/p.jpg`]);
  });
});

describe("colour helpers", () => {
  it("mixes and picks readable ink", () => {
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(inkOn("#FFF4E4")).toBe("#141210");
    expect(inkOn("#123629")).toBe("#FFFFFF");
    expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 0);
  });

  it("makes initials for the logo stand-in", () => {
    expect(initials("Cedar Ridge Church")).toBe("CR");
    expect(initials("The Church of the Redeemer")).toBe("R");
    expect(initials("Lakota East High School")).toBe("LE");
  });
});
