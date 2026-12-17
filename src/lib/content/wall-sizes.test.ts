import { describe, expect, it } from "vitest";
import { px, screenShapes, seamMargin, sliceOffsets, wallProblem, wallSizeChart } from "./wall-sizes";

describe("wallSizeChart", () => {
  it("multiplies the width and keeps the height", () => {
    const chart = wallSizeChart(1080, 1920);
    expect(chart).toHaveLength(6);
    expect(chart[0]).toEqual({ count: 1, widthPx: 1080, heightPx: 1920 });
    expect(chart[1]).toEqual({ count: 2, widthPx: 2160, heightPx: 1920 });
    expect(chart[5]).toEqual({ count: 6, widthPx: 6480, heightPx: 1920 });
  });
});

describe("screenShapes", () => {
  it("groups by size and names the model", () => {
    const shapes = screenShapes([
      { model: "Vistrel Poster Pro P1.8", name: "Lobby left", widthPx: 1080, heightPx: 1920 },
      { model: "Vistrel Poster Pro P1.8", name: "Lobby right", widthPx: 1080, heightPx: 1920 },
      { model: null, name: "Café", widthPx: 640, heightPx: 1920 },
    ]);
    expect(shapes).toEqual([
      { label: "Vistrel Poster Pro P1.8", widthPx: 1080, heightPx: 1920, screens: 2 },
      { label: "Café", widthPx: 640, heightPx: 1920, screens: 1 },
    ]);
  });

  it("falls back to screen names, shortened", () => {
    const [s] = screenShapes(["A", "B", "C", "D"].map((name) => ({ name, widthPx: 1, heightPx: 2 })));
    expect(s.label).toBe("A, B and 2 more");
  });
});

describe("wallProblem", () => {
  it("allows same height, even different widths", () => {
    expect(wallProblem([{ name: "A", heightPx: 1920 }, { name: "B", heightPx: 1920 }])).toBeNull();
  });
  it("names the screen that doesn't match", () => {
    expect(wallProblem([{ name: "A", heightPx: 1920 }, { name: "B", heightPx: 1280 }])).toMatch(/^B is 1280px tall/);
  });
});

describe("helpers", () => {
  it("formats sizes and offsets", () => {
    expect(px(6480, 1920)).toBe("6,480 × 1,920");
    expect(sliceOffsets([1080, 640, 1080])).toEqual([0, 1080, 1720]);
    expect(seamMargin(1080)).toBe(54);
  });
});
