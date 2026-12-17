import { describe, expect, it } from "vitest";
import { csvCell, formatDuration, resolveRange } from "./range";

const now = new Date("2026-12-17T15:00:00Z"); // Dec 17, 10 am Eastern

describe("resolveRange", () => {
  it("turns presets into local dates and instants", () => {
    const r = resolveRange({}, "America/New_York", now);
    expect([r.key, r.fromDate, r.toDate]).toEqual(["7d", "2026-12-11", "2026-12-17"]);
    expect(r.from.toISOString()).toBe("2026-12-11T05:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-18T05:00:00.000Z");
    expect(resolveRange({ range: "lastmonth" }, "America/New_York", now)).toMatchObject({ fromDate: "2026-11-01", toDate: "2026-11-30" });
    expect(resolveRange({ range: "month" }, "America/New_York", now)).toMatchObject({ fromDate: "2026-12-01", toDate: "2026-12-17" });
  });
  it("keeps picked dates sane", () => {
    expect(resolveRange({ range: "custom", from: "2026-12-20", to: "2026-12-01" }, "America/New_York", now)).toMatchObject({
      fromDate: "2026-12-01",
      toDate: "2026-12-17",
    });
    expect(resolveRange({ from: "2026-12-05", to: "2026-12-06" }, "America/New_York", now).key).toBe("custom");
    expect(resolveRange({ range: "custom", from: "nope" }, "America/New_York", now).fromDate).toBe("2026-12-11");
  });
});

describe("wording", () => {
  it("formats durations and safe CSV cells", () => {
    expect(formatDuration(0)).toBe("none");
    expect(formatDuration(45 * 60)).toBe("45 min");
    expect(formatDuration(3 * 3600 + 20 * 60)).toBe("3 hr 20 min");
    expect(csvCell('Easter "Sunday", 9am')).toBe('"Easter ""Sunday"", 9am"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(12)).toBe("12");
  });
});
