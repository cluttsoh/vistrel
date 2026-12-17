import { describe, expect, it } from "vitest";
import { applyAnswer, describeTemplate, fitSize, readAnswer, templatesFor } from "./ai-fill";
import { findTemplate } from "./templates";
import { DEFAULT_BRAND, type Brand, type TextLayer, type WidgetLayer } from "./types";

const brand: Brand = { ...DEFAULT_BRAND, name: "Cedar Ridge Church" };

describe("ai-fill", () => {
  it("describes every church template with numbered slots", () => {
    for (const t of templatesFor("church")) {
      const doc = t.build(1080, 1920, brand, { timeZone: "America/New_York" });
      const text = describeTemplate(t, doc);
      expect(text).toContain(t.id);
      if (doc.layers.some((l) => l.kind === "text")) expect(text).toMatch(/text slot \d+/);
    }
  });

  it("ignores unknown templates and junk", () => {
    expect(readAnswer({ templateId: "nope" }, new Set(["event-date"]))).toBeNull();
    expect(readAnswer("x", new Set(["event-date"]))).toBeNull();
    const a = readAnswer({ templateId: "event-date", texts: [{ slot: 1.5, text: "x" }, { slot: 3, text: 9 }], countdowns: "x" }, new Set(["event-date"]));
    expect(a?.texts).toEqual([{ slot: 3, text: "" }]);
    expect(a?.countdowns).toEqual([]);
  });

  it("pours words into the template, hides empty slots and shrinks long ones", () => {
    const t = findTemplate("event-date")!;
    const doc = t.build(1080, 1920, brand);
    const slots = doc.layers.map((l, i) => [l, i] as const).filter(([l]) => l.kind === "text");
    const [headline, hi] = slots.find(([l]) => (l as TextLayer).text.includes("Worship Night"))!;
    const before = (headline as TextLayer).size;
    const [, hidden] = slots[slots.length - 1];
    const out = applyAnswer(doc, {
      templateId: "event-date",
      title: "Fall Festival",
      texts: [
        { slot: hi, text: "Fall Festival and Chili Cook-off Spectacular\nfor the Whole Family" },
        { slot: hidden, text: "" },
      ],
      countdowns: [],
      qr: "",
      note: "",
    });
    const h = out.layers[hi] as TextLayer;
    expect(h.text).toContain("Fall Festival");
    expect(h.size).toBeLessThan(before);
    expect(out.layers[hidden].hidden).toBe(true);
  });

  it("sets countdown targets and QR links only when valid", () => {
    const t = findTemplate("christmas-countdown")!;
    const doc = t.build(1080, 1920, brand, { timeZone: "America/New_York" });
    const ci = doc.layers.findIndex((l) => l.kind === "widget" && l.widget === "countdown");
    expect(ci).toBeGreaterThanOrEqual(0);
    applyAnswer(doc, { templateId: t.id, title: "", texts: [], countdowns: [{ slot: ci, label: "Festival in", target: "2026-10-12T17:00", done: "Today!" }], qr: "javascript:alert(1)", note: "" });
    const w = doc.layers[ci] as WidgetLayer;
    expect(w.target).toBe("2026-10-12T17:00");
    expect(w.label).toBe("Festival in");
    applyAnswer(doc, { templateId: t.id, title: "", texts: [], countdowns: [{ slot: ci, label: "x", target: "Oct 12", done: "" }], qr: "", note: "" });
    expect(w.target).toBe("2026-10-12T17:00");
  });

  it("fitSize keeps sizes that already fit", () => {
    expect(fitSize("Hello there", "Hi", 100)).toBe(100);
    expect(fitSize("Hello", "Hello world", 100)).toBeLessThan(100);
    expect(fitSize("One", "One\nTwo", 100)).toBe(50);
  });
});
