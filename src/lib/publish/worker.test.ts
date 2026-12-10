import { describe, expect, it } from "vitest";
import { MockPlayerPlatform } from "../vnnox/mock";
import { processPublishQueue, retryDelayMs, type PublishJob } from "./worker";

// Tiny fake of the parts of the Supabase client the worker uses.
function fakeDb(jobs: PublishJob[], playerIds: Record<string, string>) {
  const updates: { id: string; values: Record<string, unknown> }[] = [];
  const db = {
    rpc: async () => ({ data: jobs, error: null }),
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, panelId: string) => ({
          maybeSingle: async () => ({
            data: table === "panel_vnnox" && playerIds[panelId] ? { player_id: playerIds[panelId] } : null,
            error: null,
          }),
        }),
      }),
      update: (values: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, values });
          return { error: null };
        },
      }),
    }),
  };
  return { db: db as never, updates };
}

const job = (over: Partial<PublishJob>): PublishJob => ({
  id: "j1",
  org_id: "o1",
  panel_id: "panel-1",
  kind: "control",
  attempts: 1,
  payload: { action: "brightness", percent: 30 },
  ...over,
});

describe("publish worker", () => {
  it("sends jobs to the player and marks them succeeded", async () => {
    const platform = new MockPlayerPlatform();
    const { db, updates } = fakeDb([job({})], { "panel-1": "mock-A" });
    const res = await processPublishQueue(db, platform);
    expect(res).toEqual({ claimed: 1, succeeded: 1, failed: 0, retried: 0 });
    expect(platform.players.get("mock-A")?.brightness).toBe(30);
    expect(updates[0].values.status).toBe("succeeded");
  });

  it("fails jobs for panels with no VNNOX player, without retrying", async () => {
    const { db, updates } = fakeDb([job({})], {});
    const live = Object.assign(new MockPlayerPlatform(), { name: "vnnox" as const });
    const res = await processPublishQueue(db, live as never);
    expect(res.failed).toBe(1);
    expect(updates[0].values.status).toBe("failed");
  });

  it("in mock mode, stands in for screens that have no player yet", async () => {
    const platform = new MockPlayerPlatform();
    const { db } = fakeDb([job({})], {});
    const res = await processPublishQueue(db, platform);
    expect(res.succeeded).toBe(1);
    expect(platform.players.get("mock-panel-1")?.brightness).toBe(30);
  });

  it("builds program jobs from the database at send time", async () => {
    const platform = new MockPlayerPlatform();
    const { db, updates } = fakeDb([job({ kind: "program", payload: { reason: "schedule changed" } })], {});
    const draft = {
      name: "Lobby",
      widthPx: 1080,
      heightPx: 1920,
      slides: [],
      scheduled: [],
      plannedThrough: "2026-12-23",
    };
    const res = await processPublishQueue(db, platform, { buildProgram: async () => draft });
    expect(res.succeeded).toBe(1);
    expect(platform.players.get("mock-panel-1")?.program?.name).toBe("Lobby");
    expect(updates[0].values.payload).toMatchObject({ reason: "schedule changed", sent: draft });
  });

  it("backs off 1, 2, 4, 8 minutes", () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([60_000, 120_000, 240_000, 480_000]);
  });
});
