import { describe, expect, it } from "vitest";
import { assignableAt, canManageAt, canPublishAt, homeCampus, placesFor, roleAt, usableAt, type Access } from "./access";

const campuses = [{ id: "n", name: "North" }, { id: "s", name: "South" }];

describe("campus roles", () => {
  const northEditor: Access[] = [{ role: "editor", campusId: "n" }];
  const owner: Access[] = [{ role: "owner", campusId: null }];
  const mixed: Access[] = [{ role: "contributor", campusId: null }, { role: "editor", campusId: "s" }];

  it("a campus editor publishes only at their campus", () => {
    expect(canPublishAt(northEditor, "n")).toBe(true);
    expect(canPublishAt(northEditor, "s")).toBe(false);
    expect(canPublishAt(northEditor, null)).toBe(false);
  });
  it("church-wide roles reach every campus", () => {
    expect(canPublishAt(owner, "s")).toBe(true);
    expect(canPublishAt(owner, null)).toBe(true);
    expect(roleAt(mixed, "s")).toBe("editor");
    expect(roleAt(mixed, "n")).toBe("contributor");
  });
  it("staff assisting can publish anywhere", () => {
    expect(canPublishAt([], "n", true)).toBe(true);
  });
  it("home campus and places", () => {
    expect(homeCampus(northEditor)).toBe("n");
    expect(homeCampus(owner)).toBeNull();
    expect(placesFor(northEditor, campuses)).toEqual(["n"]);
    expect(placesFor(owner, campuses)).toEqual([null, "n", "s"]);
    expect(placesFor(mixed, campuses, { publish: true })).toEqual(["s"]);
  });
  it("usable from a campus", () => {
    expect(usableAt(null, false, "n")).toBe(true);
    expect(usableAt("s", true, "n")).toBe(true);
    expect(usableAt("s", false, "n")).toBe(false);
    expect(usableAt("s", false, null)).toBe(false);
    expect(usableAt("n", false, "n")).toBe(true);
  });
});

describe("campus management", () => {
  const northAdmin: Access[] = [{ role: "admin", campusId: "n" }];
  it("a campus admin manages only their campus", () => {
    expect(canManageAt(northAdmin, "n")).toBe(true);
    expect(canManageAt(northAdmin, "s")).toBe(false);
    expect(canManageAt(northAdmin, null)).toBe(false);
    expect(canManageAt([{ role: "editor", campusId: null }], "n")).toBe(false);
  });
  it("roles they may give", () => {
    expect(assignableAt(northAdmin, "n")).toEqual(["editor", "contributor"]);
    expect(assignableAt(northAdmin, null)).toEqual([]);
    expect(assignableAt([{ role: "owner", campusId: null }], "s")).toEqual(["owner", "admin", "editor", "contributor"]);
  });
});
