import { describe, expect, it } from "vitest";
import { widgetsForSlide } from "../vnnox/mapping";
import { chainedLeadFor, slidesForSlot, slotsFor, wallGeometry, type PartRef, type Wall } from "./walls";

interface S {
  id: string;
  ref?: PartRef;
}
const refOf = (s: S) => s.ref ?? null;
const swap = (s: S, designId: string, part: number): S => ({ ...s, id: `${designId}#${part}` });
const part = (designId: string, p: number, parts = 3): S => ({ id: `${designId}#${p}`, ref: { designId, part: p, parts } });

const wall: Wall = {
  id: "g1",
  name: "Lobby",
  wiring: "separate",
  members: [
    { panelId: "c", position: 2, widthPx: 1080, heightPx: 1920 },
    { panelId: "a", position: 0, widthPx: 1080, heightPx: 1920 },
    { panelId: "b", position: 1, widthPx: 720, heightPx: 1920 },
  ],
};

describe("walls", () => {
  it("finds each screen's place from the left", () => {
    expect(slotsFor("b", [wall])).toEqual([{ groupId: "g1", size: 3, position: 1 }]);
    expect(slotsFor("x", [wall])).toEqual([]);
  });

  it("measures the wide canvas", () => {
    expect(wallGeometry(wall)).toEqual({ widthPx: 2880, heightPx: 1920, offsets: [0, 1080, 1800] });
  });

  it("gives each screen its own slice, whichever slice is in the playlist", () => {
    const list = [{ id: "plain" }, part("d", 0)];
    expect(slidesForSlot(list, slotsFor("c", [wall]), refOf, swap).map((s) => s.id)).toEqual(["plain", "d#2"]);
  });

  it("counts several slices of one design in a row once, so screens stay in step", () => {
    const list = [part("d", 0), part("d", 1), part("d", 2), { id: "plain" }];
    for (const id of ["a", "b", "c"]) {
      expect(slidesForSlot(list, slotsFor(id, [wall]), refOf, swap)).toHaveLength(2);
    }
  });

  it("leaves slices alone on screens that aren't part of a wall that size", () => {
    const list = [part("d", 0, 2), part("d", 1, 2)];
    expect(slidesForSlot(list, slotsFor("a", [wall]), refOf, swap).map((s) => s.id)).toEqual(["d#0", "d#1"]);
  });

  it("knows which screen drives a chained wall", () => {
    const chained = { ...wall, wiring: "chained" as const };
    expect(chainedLeadFor("b", [chained])).toBe("a");
    expect(chainedLeadFor("a", [chained])).toBeNull();
    expect(chainedLeadFor("b", [wall])).toBeNull();
  });
});

describe("VNNOX pages for a chained wall", () => {
  const media = (n: number) => ({ url: `https://f.test/${n}.jpg`, md5: "AB", sizeBytes: 1, kind: "image" as const, widthPx: 1080, heightPx: 1920 });
  it("places one picture per screen side by side", () => {
    const widgets = widgetsForSlide(
      {
        media: media(0),
        durationSeconds: 8,
        transition: "cut",
        tiles: [
          { media: media(0), xPx: 0, widthPx: 1080 },
          { media: media(1), xPx: 1080, widthPx: 720 },
          { media: media(2), xPx: 1800, widthPx: 1080 },
        ],
      },
      "Wall 1",
      2880,
    );
    expect(widgets.map((w) => w.layout)).toEqual([
      { x: "0%", y: "0%", width: "37.5%", height: "100%" },
      { x: "37.5%", y: "0%", width: "25%", height: "100%" },
      { x: "62.5%", y: "0%", width: "37.5%", height: "100%" },
    ]);
    expect(widgets.every((w) => w.duration === 8000)).toBe(true);
    expect((widgets[1] as { url: string }).url).toBe("https://f.test/1.jpg");
  });
});
