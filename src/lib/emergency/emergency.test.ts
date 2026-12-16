import { describe, expect, it } from "vitest";
import type { Wall } from "../schedule/walls";
import { emergencyDoc, PRESETS } from "./presets";
import { emergencyOutputs, neededSizes, sliceFor } from "./targets";

const screens = [
  { id: "a", name: "Lobby left", widthPx: 1080, heightPx: 1920 },
  { id: "b", name: "Lobby right", widthPx: 1080, heightPx: 1920 },
  { id: "c", name: "Café", widthPx: 1080, heightPx: 1920 },
  { id: "d", name: "Kids wing", widthPx: 720, heightPx: 1280 },
];
const lobby = (wiring: Wall["wiring"]): Wall => ({
  id: "g1",
  name: "Lobby pair",
  wiring,
  members: [
    { panelId: "b", position: 1, widthPx: 1080, heightPx: 1920 },
    { panelId: "a", position: 0, widthPx: 1080, heightPx: 1920 },
  ],
});

describe("emergency outputs", () => {
  it("sends a chained wall one wide picture through its first screen", () => {
    const out = emergencyOutputs(screens, [lobby("chained")]);
    expect(out.map((o) => [o.playerPanelId, o.sizeKey, o.panelIds])).toEqual([
      ["a", "2160x1920", ["a", "b"]],
      ["c", "1080x1920", ["c"]],
      ["d", "720x1280", ["d"]],
    ]);
    expect(neededSizes(out).map((s) => s.key)).toEqual(["2160x1920", "1080x1920", "720x1280"]);
    expect(sliceFor("b", out, [lobby("chained")])).toEqual({ sizeKey: "2160x1920", offsetPx: 1080, canvasWidthPx: 2160 });
  });

  it("treats screens with their own players separately", () => {
    const out = emergencyOutputs(screens, [lobby("separate")]);
    expect(out).toHaveLength(4);
    expect(neededSizes(out)).toHaveLength(2);
    expect(sliceFor("b", out, [])).toEqual({ sizeKey: "1080x1920", offsetPx: 0, canvasWidthPx: 1080 });
  });
});

describe("emergency pictures", () => {
  it("draws every preset at the screen's exact size", () => {
    for (const p of PRESETS) {
      const doc = emergencyDoc(1080, 1920, { preset: p.id, headline: "", message: p.message, footer: "Cedar Ridge" });
      expect([doc.width, doc.height]).toEqual([1080, 1920]);
      const head = doc.layers.find((l) => l.name === "Headline");
      expect(head && head.kind === "text" ? head.text : "").toBe(p.headline);
      for (const l of doc.layers) {
        expect(l.x).toBeGreaterThanOrEqual(0);
        expect(l.x + l.w).toBeLessThanOrEqual(1080 + 0.01);
        expect(l.y).toBeGreaterThanOrEqual(0);
        expect(l.y).toBeLessThan(1920);
      }
    }
  });

  it("keeps long custom text inside a wide wall", () => {
    const doc = emergencyDoc(3240, 1920, { preset: "custom", headline: "Parking lot flooding", message: "x ".repeat(120), footer: "" });
    const msg = doc.layers.find((l) => l.name === "Message");
    expect(msg && msg.x + msg.w).toBeLessThanOrEqual(3240);
  });
});
