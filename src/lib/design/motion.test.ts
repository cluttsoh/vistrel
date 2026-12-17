import { describe, expect, it } from "vitest";
import { cleanMotion, drawMotion, frameCount, loopPos, MOTION_EFFECTS, photoMove } from "./motion";
import type { DesignDoc, MotionEffect } from "./types";

/** A stand-in canvas that records every number it is asked to draw. */
function recorder() {
  const nums: number[] = [];
  const grad = { addColorStop: (_: number, c: string) => nums.push(...(c.match(/[\d.]+/g) ?? []).map(Number)) };
  const ctx = new Proxy(
    {},
    {
      get(_, key) {
        if (key === "createRadialGradient" || key === "createLinearGradient") return (...a: number[]) => (nums.push(...a), grad);
        return (...a: unknown[]) => nums.push(...a.filter((x): x is number => typeof x === "number"));
      },
      set(_, key, v) {
        if (typeof v === "number") nums.push(v);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, nums };
}

const doc = (effect: MotionEffect): DesignDoc => ({
  version: 1,
  width: 1080,
  height: 1920,
  background: { kind: "solid", color: "#000000" },
  layers: [],
  motion: { effect, seconds: 10, amount: 0.7 },
});

describe("movement", () => {
  it("loops without a jump: the end of the loop draws the same as the start", () => {
    for (const { key } of MOTION_EFFECTS) {
      const a = recorder();
      const b = recorder();
      drawMotion(a.ctx, doc(key), 0);
      drawMotion(b.ctx, doc(key), 1);
      expect(b.nums.length).toBe(a.nums.length);
      a.nums.forEach((n, i) => expect(b.nums[i]).toBeCloseTo(n, 3));
      const s = photoMove(doc(key), 0);
      const e = photoMove(doc(key), 1);
      expect(e.scale).toBeCloseTo(s.scale, 6);
      expect(e.dx).toBeCloseTo(s.dx, 6);
    }
  });

  it("moves between the start and the end", () => {
    const a = recorder();
    const b = recorder();
    drawMotion(a.ctx, doc("snow"), 0);
    drawMotion(b.ctx, doc("snow"), 0.3);
    expect(b.nums).not.toEqual(a.nums);
    expect(photoMove(doc("zoom"), 0.5).scale).toBeGreaterThan(1.05);
  });

  it("keeps the panned photo covering the screen", () => {
    const d = doc("pan");
    for (let u = 0; u <= 1; u += 0.05) {
      const m = photoMove(d, u);
      expect(Math.abs(m.dx)).toBeLessThanOrEqual((d.width * (m.scale - 1)) / 2);
    }
  });

  it("cleans what the browser sends", () => {
    expect(cleanMotion(null)).toBeUndefined();
    expect(cleanMotion({ effect: "explode" })).toBeUndefined();
    expect(cleanMotion({ effect: "snow", seconds: 999, amount: 5, color: "red" })).toEqual({ effect: "snow", seconds: 15, amount: 1 });
    expect(cleanMotion({ effect: "rays", seconds: 8, amount: 0.4, color: "#FFAA00" })).toEqual({ effect: "rays", seconds: 8, amount: 0.4, color: "#FFAA00" });
  });

  it("counts frames and loop position", () => {
    expect(frameCount({ effect: "snow", seconds: 10, amount: 1 })).toBe(300);
    expect(loopPos({ effect: "snow", seconds: 10, amount: 1 }, 25)).toBeCloseTo(0.5);
  });
});
