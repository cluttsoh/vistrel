import { describe, expect, it } from "vitest";
import { VnnoxPlayerPlatform } from "../http";
import { baseSchedules, emergencyBody, normalProgramBody } from "../mapping";
import type { ProgramSlide, PublishProgramInput } from "../types";

const image: ProgramSlide = {
  media: {
    url: "https://cdn.example.com/a/welcome.png?token=1",
    md5: "ABCDEF0123456789ABCDEF0123456789",
    sizeBytes: 2048,
    kind: "image",
    widthPx: 1080,
    heightPx: 1920,
  },
  durationSeconds: 8,
  transition: "cut",
};
const video: ProgramSlide = {
  media: { ...image.media, url: "https://cdn.example.com/a/clip.mp4", kind: "video", durationMs: 15_000 },
  durationSeconds: 10,
  transition: "fade",
};

function fakeFetch(responses: unknown[]) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    sent.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(responses.shift() ?? { success: [], fail: [] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { sent, impl };
}

describe("program body", () => {
  it("sends one full-screen page per slide, with lowercase md5 and ms durations", () => {
    const body = normalProgramBody({ playerIds: ["p1"], name: "Lobby", widthPx: 1080, heightPx: 1920, slides: [image, video] });
    expect(body.schedule).toBeUndefined();
    expect(body.pages).toHaveLength(2);
    expect(body.pages[0].schedules).toBeUndefined();
    expect(body.pages[0].widgets).toEqual([
      expect.objectContaining({
        type: "PICTURE",
        md5: "abcdef0123456789abcdef0123456789",
        size: 2048,
        duration: 8000,
        layout: { x: "0%", y: "0%", width: "100%", height: "100%" },
      }),
    ]);
    expect(body.pages[1].widgets[0]).toMatchObject({ type: "VIDEO", duration: 15_000 });
  });

  it("gives the base playlist every gap the scheduled programs leave, then all day after the horizon", () => {
    const input: PublishProgramInput = {
      playerIds: ["p1"],
      name: "Lobby",
      widthPx: 1080,
      heightPx: 1920,
      slides: [image],
      plannedThrough: "2026-12-21",
      scheduled: [
        {
          name: "Sunday service",
          slides: [video],
          // 2026-12-20 is a Sunday.
          windows: [{ startDate: "2026-12-20", endDate: "2026-12-20", startTime: "08:00", endTime: "12:30" }],
        },
      ],
    };
    const body = normalProgramBody(input);
    const [base, sunday] = body.pages;
    expect(sunday.schedules).toEqual([
      { startDate: "2026-12-20", endDate: "2026-12-20", plans: [{ weekDays: [0], startTime: "08:00:00", endTime: "12:30:00" }] },
    ]);
    expect(base.schedules).toEqual([
      {
        startDate: "2026-12-20",
        endDate: "2026-12-20",
        plans: [
          { weekDays: [0], startTime: "00:00:00", endTime: "08:00:00" },
          { weekDays: [0], startTime: "12:30:00", endTime: "23:59:59" },
        ],
      },
      { startDate: "2026-12-21", endDate: "2026-12-21", plans: [{ weekDays: [1], startTime: "00:00:00", endTime: "23:59:59" }] },
      { startDate: "2026-12-22", endDate: "2099-12-31", plans: [{ weekDays: [0, 1, 2, 3, 4, 5, 6], startTime: "00:00:00", endTime: "23:59:59" }] },
    ]);
  });

  it("drops a day from the base schedule when scheduled programs fill it", () => {
    const s = baseSchedules([{ startDate: "2026-12-20", endDate: "2026-12-20", startTime: "00:00", endTime: "24:00" }], "2026-12-20");
    expect(s).toHaveLength(1);
    expect(s[0].startDate).toBe("2026-12-21");
  });
});

describe("emergency body", () => {
  it("pauses the normal program and caps at 24 hours", () => {
    const body = emergencyBody({ playerIds: ["p1"], slides: [image] });
    expect(body.attribute).toEqual({ spotsType: "IMMEDIATELY", normalProgramStatus: "PAUSE", duration: 86_400_000 });
    expect(body.page.widgets[0]).toMatchObject({ type: "PICTURE", duration: 86_400_000 });
    expect(emergencyBody({ playerIds: ["p1"], slides: [image], durationSeconds: 600 }).attribute.duration).toBe(600_000);
  });

  it("refuses more than one graphic", () => {
    expect(() => emergencyBody({ playerIds: ["p1"], slides: [image, image] })).toThrow(/one graphic/);
  });
});

describe("live endpoints", () => {
  it("hits the documented paths with the documented fields", async () => {
    const { sent, impl } = fakeFetch([]);
    const p = new VnnoxPlayerPlatform({ appKey: "k", appSecret: "s", fetchImpl: impl });
    await p.setBrightness(["p1"], 42.4);
    await p.setScreenPower(["p1"], false);
    await p.restart(["p1"]);
    await p.cancelEmergency(["p1"]);
    await p.requestScreenshot("p1", "https://vistrel.cloud/api/vnnox/callback?t=abc");
    expect(sent.map((s) => [s.url.replace("https://open-us.vnnox.com", ""), s.body])).toEqual([
      ["/v2/player/real-time-control/brightness", { playerIds: ["p1"], value: 42 }],
      ["/v2/player/real-time-control/screen-status", { playerIds: ["p1"], status: "CLOSE" }],
      ["/v2/player/real-time-control/reboot", { playerIds: ["p1"] }],
      ["/v2/player/emergency-program/cancel", { playerIds: ["p1"] }],
      ["/v2/player/real-time-control/screen-capture", { playerIds: ["p1"], noticeUrl: "https://vistrel.cloud/api/vnnox/callback?t=abc" }],
    ]);
  });

  it("treats players in fail[] as a retryable failure", async () => {
    const { impl } = fakeFetch([{ success: [], fail: ["p1"] }]);
    const p = new VnnoxPlayerPlatform({ appKey: "k", appSecret: "s", fetchImpl: impl });
    const err = await p.restart(["p1"]).catch((e) => e);
    expect(err.message).toMatch(/not delivered/);
    expect(err.options.retryable).toBe(true);
  });

  it("maps the player list and status", async () => {
    const row = { playerId: "abc", sn: "2KKA02B12N0A10000151", name: "Lobby", version: "V2.4.0", ip: "1.2.3.4", lastOnlineTime: "2026-12-16 09:00:00", onlineStatus: 1 };
    const { sent, impl } = fakeFetch([{ pageInfo: { start: 0, count: 100 }, total: 1, rows: [row] }, [row]]);
    const p = new VnnoxPlayerPlatform({ appKey: "k", appSecret: "s", fetchImpl: impl });
    const list = await p.listPlayers();
    expect(sent[0]).toMatchObject({ method: "GET", url: "https://open-us.vnnox.com/v2/player/list?start=0&count=100" });
    expect(list).toEqual({
      total: 1,
      players: [{ playerId: "abc", serialNumber: "2KKA02B12N0A10000151", name: "Lobby", online: true, lastSeenAt: "2026-12-16 09:00:00", firmwareVersion: "V2.4.0", ip: "1.2.3.4" }],
    });
    expect(await p.getPlayerStatus(["abc", "zzz"])).toEqual([
      { playerId: "abc", online: true, lastSeenAt: "2026-12-16 09:00:00" },
      { playerId: "zzz", online: false, lastSeenAt: undefined },
    ]);
  });

  it("adds players by serial number and reads back IDs for ones already online", async () => {
    const { sent, impl } = fakeFetch([
      { logid: 1, status: 0, data: { fail: [], success: [{ snCode: "SN1" }, { snCode: "SN2" }] } },
      [{ playerId: "id1", sn: "SN1", onlineStatus: 1 }],
    ]);
    const p = new VnnoxPlayerPlatform({ appKey: "k", appSecret: "s", fetchImpl: impl });
    expect(await p.registerPlayers([" sn1 ", "SN2"])).toEqual([
      { serialNumber: "SN1", playerId: "id1" },
      { serialNumber: "SN2", playerId: undefined },
    ]);
    expect(sent[0].body).toEqual({ sns: ["SN1", "SN2"] });
  });
});
