import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPlayerPlatform, isSimulatedPlayer, MockPlayerPlatform, RoutedPlayerPlatform, VnnoxPermissionError, VnnoxPlayerPlatform } from "../index";
import { RateLimitBudgetExceeded, RateLimiter } from "../rate-limit";
import { buildAuthHeaders, checksum } from "../signing";

describe("signing", () => {
  it("checksums AppSecret + Nonce + CurTime with SHA-256", () => {
    const expected = createHash("sha256").update("secretabc1700000000").digest("hex");
    expect(checksum("secret", "abc", "1700000000")).toBe(expected);
  });

  it("builds headers with CurTime in UTC seconds", () => {
    const h = buildAuthHeaders("key", "secret", new Date(1_700_000_000_500), "abc");
    expect(h).toEqual({
      AppKey: "key",
      Nonce: "abc",
      CurTime: "1700000000",
      CheckSum: checksum("secret", "abc", "1700000000"),
    });
  });
});

describe("rate limiter", () => {
  it("waits once the per-second limit is reached", async () => {
    let t = 0;
    const waits: number[] = [];
    const limiter = new RateLimiter({
      perSecond: 2,
      perHour: 100,
      now: () => t,
      sleep: async (ms) => {
        waits.push(ms);
        t += ms;
      },
    });
    await limiter.acquire();
    await limiter.acquire();
    await limiter.acquire();
    expect(waits).toEqual([1000]);
    expect(limiter.usedThisHour).toBe(3);
  });

  it("refuses once the hourly budget is spent", async () => {
    let t = 0;
    const limiter = new RateLimiter({ perSecond: 100, perHour: 2, now: () => t, sleep: async () => {} });
    await limiter.acquire();
    await limiter.acquire();
    await expect(limiter.acquire()).rejects.toBeInstanceOf(RateLimitBudgetExceeded);
    t += 3_600_001;
    await expect(limiter.acquire()).resolves.toBeUndefined();
  });
});

describe("platform selection", () => {
  it("defaults to the mock", () => {
    expect(createPlayerPlatform({}).name).toBe("mock");
  });

  it("needs credentials for live mode", () => {
    expect(() => createPlayerPlatform({ VNNOX_MODE: "live" })).toThrow(/VNNOX_APP_KEY/);
    expect(createPlayerPlatform({ VNNOX_MODE: "live", VNNOX_APP_KEY: "k", VNNOX_APP_SECRET: "s" }).name).toBe("vnnox");
  });
});

describe("mock platform", () => {
  it("registers players and tracks state", async () => {
    const mock = new MockPlayerPlatform();
    const [p] = await mock.registerPlayers([" tu15p-3f8a2c "]);
    expect(p).toEqual({ serialNumber: "TU15P-3F8A2C", playerId: "mock-TU15P-3F8A2C" });
    await mock.setBrightness([p.playerId!], 40);
    expect(mock.players.get(p.playerId!)?.brightness).toBe(40);
    const [status] = await mock.getPlayerStatus([p.playerId!]);
    expect(status.online).toBe(true);
  });

  it("rejects batches over 100 players", async () => {
    const mock = new MockPlayerPlatform();
    const ids = Array.from({ length: 101 }, (_, i) => `p${i}`);
    await expect(mock.restart(ids)).rejects.toThrow(/100/);
  });
});

describe("live platform transport", () => {
  it("signs requests and reports calls", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const calls: unknown[] = [];
    const platform = new VnnoxPlayerPlatform({
      appKey: "key",
      appSecret: "secret",
      onCall: (c) => {
        calls.push(c);
      },
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: init.headers as Record<string, string> });
        return new Response(JSON.stringify({ status: 0 }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    await platform.request("POST", "/v2/test", { a: 1 });
    expect(seen[0].url).toBe("https://open-us.vnnox.com/v2/test");
    expect(seen[0].headers.AppKey).toBe("key");
    expect(seen[0].headers.CheckSum).toBe(checksum("secret", seen[0].headers.Nonce, seen[0].headers.CurTime));
    expect(calls).toHaveLength(1);
  });

  it("turns 403 INSUFFICIENT_PERMISSIONS into a non-retryable permission error", async () => {
    const calls: { vendorCode?: string }[] = [];
    const platform = new VnnoxPlayerPlatform({
      appKey: "k",
      appSecret: "s",
      onCall: (c) => {
        calls.push(c);
      },
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({ error: { code: "INSUFFICIENT_PERMISSIONS", message: "No permission to call advanced API" } }),
          { status: 403 },
        )) as unknown as typeof fetch,
    });
    const err = await platform.setBrightness(["p1"], 50).catch((e) => e);
    expect(err).toBeInstanceOf(VnnoxPermissionError);
    expect(err.options.retryable).toBe(false);
    expect(calls[0].vendorCode).toBe("INSUFFICIENT_PERMISSIONS");
  });
});

describe("live mode with demo screens", () => {
  it("live mode routes real players to VNNOX and mock- players to the mock", async () => {
    const sent: { url: string; body: unknown }[] = [];
    const live = new VnnoxPlayerPlatform({
      appKey: "k",
      appSecret: "s",
      fetchImpl: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ success: [], fail: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const routed = new RoutedPlayerPlatform(live);
    expect(routed.name).toBe("vnnox");
    await routed.setBrightness(["abc123", "mock-panel-9"], 30);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ playerIds: ["abc123"], value: 30 });
    expect(routed.mock.players.get("mock-panel-9")?.brightness).toBe(30);
    expect(isSimulatedPlayer("mock-panel-9")).toBe(true);
    expect(isSimulatedPlayer("abc123")).toBe(false);
  });

  it("createPlayerPlatform wraps live mode in the router", () => {
    const p = createPlayerPlatform({ VNNOX_MODE: "live", VNNOX_APP_KEY: "k", VNNOX_APP_SECRET: "s" });
    expect(p).toBeInstanceOf(RoutedPlayerPlatform);
  });
});
