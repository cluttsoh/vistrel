import { describe, expect, it } from "vitest";
import { placeBox, SCENERY, SCENERY_GROUPS } from "./scenery";
import { ART_KINDS, DEFAULT_BRAND } from "./types";

describe("scenery shelf", () => {
  it("has one entry for every kind of scenery the renderer draws", () => {
    expect(new Set(SCENERY.map((s) => s.art))).toEqual(new Set(ART_KINDS));
    expect(SCENERY.length).toBe(ART_KINDS.length);
  });

  it("puts every entry in a known group with starting colours", () => {
    for (const s of SCENERY) {
      expect(SCENERY_GROUPS).toContain(s.group);
      expect(s.colors({ ...DEFAULT_BRAND, name: "Test church" }).length).toBeGreaterThan(0);
    }
  });

  it("places pieces inside the design, also for wide designs", () => {
    for (const [W, H] of [[1080, 1920], [3240, 1920]]) {
      for (const s of SCENERY) {
        const b = placeBox(s.place, W, H, s.art);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(W + 0.001);
        expect(b.y + b.h).toBeLessThanOrEqual(H + 0.001);
      }
    }
  });
});
