import { describe, expect, it } from "vitest";
import { PlayerPlatformError, VnnoxPermissionError } from "../vnnox/types";
import { matchPlayers, registrationOutcome } from "./registry";

const now = new Date("2026-12-16T18:00:00Z");

describe("registrationOutcome", () => {
  it("marks mock registrations as simulated without inventing player IDs", () => {
    const out = registrationOutcome("mock", ["SN1"], { players: [{ serialNumber: "SN1", playerId: "mock-SN1" }] }, now);
    expect(out.get("SN1")).toEqual({ registration: "simulated", registration_error: null, registered_at: now.toISOString() });
  });

  it("records added players and any ID VNNOX already knows", () => {
    const out = registrationOutcome("vnnox", ["SN1", "SN2"], { players: [{ serialNumber: "SN1", playerId: "p1" }, { serialNumber: "SN2" }] }, now);
    expect(out.get("SN1")).toMatchObject({ registration: "added", player_id: "p1" });
    expect(out.get("SN2")).toMatchObject({ registration: "added" });
    expect(out.get("SN2")).not.toHaveProperty("player_id");
  });

  it("parks panels while NovaStar enterprise approval is pending", () => {
    const out = registrationOutcome("vnnox", ["SN1"], { error: new VnnoxPermissionError("403") }, now);
    expect(out.get("SN1")?.registration).toBe("waiting_approval");
  });

  it("fails on refusals and keeps retryable errors queued", () => {
    const refused = registrationOutcome("vnnox", ["SN1"], { error: new PlayerPlatformError("VNNOX did not add: SN1", { retryable: false }) }, now);
    expect(refused.get("SN1")).toEqual({ registration: "failed", registration_error: "VNNOX did not add: SN1" });
    const flaky = registrationOutcome("vnnox", ["SN1"], { error: new Error("timeout") }, now);
    expect(flaky.get("SN1")).toEqual({ registration: "queued", registration_error: "timeout" });
  });
});

describe("matchPlayers", () => {
  it("matches serials case-insensitively and skips players without an ID", () => {
    const players = [
      { playerId: "p1", serialNumber: "abc123", name: "", online: true },
      { playerId: "", serialNumber: "XYZ", name: "", online: false },
    ];
    const out = matchPlayers(["ABC123", "XYZ", "NOPE"], players);
    expect([...out.keys()]).toEqual(["ABC123"]);
    expect(out.get("ABC123")?.playerId).toBe("p1");
  });
});
