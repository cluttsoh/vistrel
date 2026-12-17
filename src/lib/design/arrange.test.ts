import { describe, expect, it } from "vitest";
import { align, distribute, snapMove, snapTargets, union } from "./arrange";

describe("snapping", () => {
  const targets = snapTargets(1080, 1920, [{ x: 100, y: 500, w: 300, h: 100 }], [540]);

  it("lands a nearby edge or centre on a line and shows the guide", () => {
    const r = snapMove({ x: 104, y: 900, w: 200, h: 50 }, targets, 8);
    expect(r.dx).toBe(-4); // left edge onto the other item's left edge
    expect(r.guides).toContainEqual({ axis: "x", at: 100 });
  });

  it("centres on the canvas", () => {
    const r = snapMove({ x: 437, y: 935, w: 200, h: 50 }, targets, 8);
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(0);
    expect(r.guides).toContainEqual({ axis: "y", at: 960 });
  });

  it("leaves far items alone", () => {
    const r = snapMove({ x: 700, y: 1300, w: 33, h: 33 }, targets, 4);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

describe("align and distribute", () => {
  const boxes = [
    { x: 10, y: 10, w: 100, h: 50 },
    { x: 300, y: 80, w: 50, h: 50 },
    { x: 600, y: 40, w: 80, h: 20 },
  ];

  it("lines several items up with each other", () => {
    const moves = align(boxes, "top", { w: 1080, h: 1920 });
    expect(moves.map((m, i) => boxes[i].y + m.dy)).toEqual([10, 10, 10]);
    const right = align(boxes, "right", { w: 1080, h: 1920 });
    expect(right.map((m, i) => boxes[i].x + boxes[i].w + m.dx)).toEqual([680, 680, 680]);
  });

  it("lines one item up with the canvas", () => {
    const [m] = align([boxes[0]], "center", { w: 1080, h: 1920 });
    expect(boxes[0].x + m.dx + 50).toBe(540);
  });

  it("spaces items with equal gaps, keeping the ends", () => {
    const moves = distribute(boxes, "x");
    const moved = boxes.map((b, i) => ({ ...b, x: b.x + moves[i].dx }));
    expect(moved[0].x).toBe(10);
    expect(moved[2].x).toBe(600);
    const gap1 = moved[1].x - (moved[0].x + moved[0].w);
    const gap2 = moved[2].x - (moved[1].x + moved[1].w);
    expect(gap1).toBeCloseTo(gap2);
    expect(union(moved).w).toBe(670);
  });
});
