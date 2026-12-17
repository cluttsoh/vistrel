import { describe, expect, it } from "vitest";
import { isMoving, loopSeconds } from "./motion";
import { cleanAdjust } from "./picture";
import { checkDoc } from "./validate";
import { fontInfo, FONTS, isCustomFontKey, type DesignDoc } from "./types";

const ORG = "11111111-1111-1111-1111-111111111111";

describe("picture adjustments", () => {
  it("keeps sensible values and drops defaults", () => {
    expect(cleanAdjust({ zoom: 1, fx: 0.5, fy: 0.5 })).toBeUndefined();
    expect(cleanAdjust({ zoom: 9, fx: -1, flip: true, mono: "yes" })).toEqual({ zoom: 4, fx: 0, flip: true });
    expect(cleanAdjust({ tint: { color: "#C98A2E", amount: 0.6 } })).toEqual({ tint: { color: "#C98A2E", amount: 0.6 } });
    expect(cleanAdjust({ tint: { color: "url(x)", amount: 0.6 } })).toBeUndefined();
    expect(cleanAdjust("nope")).toBeUndefined();
  });
});

describe("video backgrounds", () => {
  const base: DesignDoc = { version: 1, width: 1080, height: 1920, background: { kind: "solid", color: "#000" }, layers: [] } as unknown as DesignDoc;

  it("counts as moving and loops for the clip's length", () => {
    const doc = { ...base, photo: { path: `${ORG}/a.mp4`, dim: 0.3, video: { seconds: 12.34 } } };
    expect(isMoving(base)).toBe(false);
    expect(isMoving(doc)).toBe(true);
    expect(loopSeconds(doc)).toBe(12.3);
    expect(loopSeconds({ ...doc, photo: { ...doc.photo, video: { seconds: 300 } } })).toBe(30);
    expect(loopSeconds({ ...doc, motion: { effect: "snow", seconds: 8, amount: 0.5 } })).toBe(8);
  });

  it("checks the clip's picture lives in the church's folder", () => {
    const ok = checkDoc({ ...base, photo: { path: `${ORG}/a.mp4`, dim: 0.3, video: { seconds: 10, poster: `${ORG}/assets/p.jpg` } } }, ORG, 1080, 1920);
    expect(ok.doc?.photo?.video).toEqual({ seconds: 10, poster: `${ORG}/assets/p.jpg` });
    const bad = checkDoc({ ...base, photo: { path: `${ORG}/a.mp4`, dim: 0.3, video: { seconds: 10, poster: "someone-else/p.jpg" } } }, ORG, 1080, 1920);
    expect(bad.error).toBeTruthy();
    const junk = checkDoc({ ...base, photo: { path: `${ORG}/a.jpg`, dim: 0.3, video: { seconds: "x" } } }, ORG, 1080, 1920);
    expect(junk.doc?.photo?.video).toBeUndefined();
  });
});

describe("church fonts", () => {
  it("recognises uploaded font keys and falls back safely", () => {
    const key = "c:0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(isCustomFontKey(key)).toBe(true);
    expect(isCustomFontKey("c:../../x")).toBe(false);
    expect(fontInfo(key).family).toBe("Vistrel Custom 0f8fad5b");
    expect(fontInfo("nonsense")).toBe(FONTS.inter);
  });
});
