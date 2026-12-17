import { describe, expect, it } from "vitest";
import { MockPlayerPlatform } from "../vnnox/mock";
import { RoutedPlayerPlatform } from "../vnnox/routed";
import { processPublishQueue, retryDelayMs, type PublishJob } from "./worker";

// Tiny fake of the parts of the Supabase client the worker uses.
function fakeDb(jobs: PublishJob[], playerIds: Record<string, string>, demo: string[] = []) {
  const updates: { id: string; values: Record<string, unknown> }[] = [];
  const db = {
    rpc: async () => ({ data: jobs, error: null }),
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://files.test/${path}` }, error: null }),
      }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, panelId: string) => ({
          maybeSingle: async () => ({
            data:
              table === "panel_vnnox" && (playerIds[panelId] || demo.includes(panelId))
                ? { player_id: playerIds[panelId] ?? null, simulated: demo.includes(panelId) }
                : null,
            error: null,
          }),
          order: async () => ({ data: [], error: null }),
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
    // Records the brightness it set, then marks the job done.
    expect(updates[0].values).toEqual({ brightness: 30 });
    expect(updates.at(-1)!.values.status).toBe("succeeded");
  });

  it("fails jobs for panels with no VNNOX player, without retrying", async () => {
    const { db, updates } = fakeDb([job({})], {});
    const live = Object.assign(new MockPlayerPlatform(), { name: "vnnox" as const });
    const res = await processPublishQueue(db, live as never);
    expect(res.failed).toBe(1);
    expect(updates[0].values.status).toBe("failed");
  });

  it("in live mode, sends demo screens to the mock and real ones to VNNOX", async () => {
    const live = new RoutedPlayerPlatform(Object.assign(new MockPlayerPlatform(), { name: "vnnox" as const }));
    const { db } = fakeDb([job({})], {}, ["panel-1"]);
    const res = await processPublishQueue(db, live);
    expect(res.succeeded).toBe(1);
    expect(live.mock.players.get("mock-panel-1")?.brightness).toBe(30);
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

describe("chained walls", () => {
  const wall = {
    id: "g1",
    name: "Lobby wall",
    wiring: "chained" as const,
    members: [
      { panelId: "panel-1", position: 0, widthPx: 1080, heightPx: 1920 },
      { panelId: "panel-2", position: 1, widthPx: 1080, heightPx: 1920 },
    ],
  };
  const draft = { name: "Wall", widthPx: 2160, heightPx: 1920, slides: [], scheduled: [], plannedThrough: "2026-12-23" };

  it("sends a chained wall's program once, to its first screen's player", async () => {
    const platform = new MockPlayerPlatform();
    const built: string[] = [];
    const { db } = fakeDb(
      [
        job({ id: "a", panel_id: "panel-2", kind: "program", payload: {} }),
        job({ id: "b", panel_id: "panel-1", kind: "program", payload: {} }),
      ],
      {},
    );
    const res = await processPublishQueue(db, platform, {
      walls: async () => [wall],
      buildProgram: async (_db, id) => {
        built.push(id);
        return draft;
      },
    });
    expect(res.succeeded).toBe(2);
    expect(built).toEqual(["panel-1"]);
    expect(platform.players.get("mock-panel-1")?.program?.widthPx).toBe(2160);
    expect(platform.players.has("mock-panel-2")).toBe(false);
  });
});

describe("emergency jobs", () => {
  it("signs the stored picture and starts the takeover", async () => {
    const platform = new MockPlayerPlatform();
    const image = { path: "o1/emergency/a1/1080x1920.jpg", md5: "abc", bytes: 1234, width: 1080, height: 1920 };
    const { db } = fakeDb([job({ kind: "emergency", payload: { image, duration_seconds: 1800 } })], {});
    const res = await processPublishQueue(db, platform);
    expect(res.succeeded).toBe(1);
    const em = platform.players.get("mock-panel-1")?.emergency;
    expect(em?.durationSeconds).toBe(1800);
    expect(em?.slides[0].media.url).toBe("https://files.test/o1/emergency/a1/1080x1920.jpg");
  });

  it("skips a takeover whose alert already ended", async () => {
    const platform = new MockPlayerPlatform();
    const image = { path: "o1/e.jpg", md5: "abc", bytes: 1, width: 1080, height: 1920 };
    // The fake returns no alert row, which reads as ended.
    const { db } = fakeDb([job({ kind: "emergency", payload: { alert_id: "a1", image } })], {});
    const res = await processPublishQueue(db, platform);
    expect(res.succeeded).toBe(1);
    expect(platform.players.get("mock-panel-1")?.emergency).toBeUndefined();
  });

  it("cancels a takeover", async () => {
    const platform = new MockPlayerPlatform();
    const { db } = fakeDb([job({ kind: "emergency", payload: { cancel: true } })], {});
    expect((await processPublishQueue(db, platform)).succeeded).toBe(1);
  });
});
