import { describe, expect, it } from "vitest";
import { scheduledBrightnessBody, scheduledScreenBody } from "../vnnox/mapping";
import { MockPlayerPlatform } from "../vnnox/mock";
import { processPublishQueue, type PublishJob } from "../publish/worker";
import { alertDecision, alertEmail, nextHealth, pickRecipients, processAlertEmails, OFFLINE_ALERT_AFTER_MS } from "./check";
import { sendEmail } from "./email";
import { describeRule, toPlayerSchedules, validateRules } from "./rules";
import { acceptableSourceUrl, hashToken, newCallbackToken } from "./screenshots";

const now = new Date("2026-12-20T15:00:00Z");

describe("health state", () => {
  it("marks a screen online and clears the outage", () => {
    const s = nextHealth({ status: "offline", offline_since: "2026-12-20T10:00:00Z", last_seen_at: null }, { online: true }, now);
    expect(s).toEqual({ status: "online", offline_since: null, last_seen_at: now.toISOString() });
  });

  it("keeps the first offline time across checks", () => {
    const first = nextHealth({ status: "online", offline_since: null, last_seen_at: null }, { online: false }, now);
    expect(first.offline_since).toBe(now.toISOString());
    const later = nextHealth(first, { online: false }, new Date(now.getTime() + 300_000));
    expect(later.offline_since).toBe(now.toISOString());
  });

  it("uses the vendor's last-online time when it is earlier", () => {
    const s = nextHealth({ status: "online", offline_since: null, last_seen_at: null }, { online: false, lastSeenAt: "2026-12-20T14:40:00Z" }, now);
    expect(s.offline_since).toBe("2026-12-20T14:40:00.000Z");
  });

  it("reports unknown when no player is linked", () => {
    expect(nextHealth({ status: "online", offline_since: null, last_seen_at: "x" }, null, now).status).toBe("unknown");
  });

  it("opens an alert only after 10 minutes offline, and resolves when back", () => {
    const justNow = { status: "offline" as const, offline_since: new Date(now.getTime() - 60_000).toISOString(), last_seen_at: null };
    const long = { ...justNow, offline_since: new Date(now.getTime() - OFFLINE_ALERT_AFTER_MS).toISOString() };
    expect(alertDecision(justNow, false, now)).toBeNull();
    expect(alertDecision(long, false, now)).toBe("open");
    expect(alertDecision(long, true, now)).toBeNull();
    expect(alertDecision({ status: "online", offline_since: null, last_seen_at: null }, true, now)).toBe("resolve");
  });
});

describe("power rules", () => {
  it("validates and sorts", () => {
    const { rules, error } = validateRules([
      { action: "off", weekdays: [0, 1, 2, 3, 4, 5, 6], time: "22:00" },
      { action: "brightness", percent: 40, weekdays: [5, 1], time: "18:30" },
    ]);
    expect(error).toBeUndefined();
    expect(rules!.map((r) => r.time)).toEqual(["18:30", "22:00"]);
    expect(rules![0].weekdays).toEqual([1, 5]);
    expect(describeRule(rules![0])).toBe("Mon, Fri at 6:30 pm: Brightness 40%");
    expect(describeRule(rules![1])).toBe("Every day at 10 pm: Screen off");
  });

  it("rejects bad input with plain words", () => {
    expect(validateRules([{ action: "off", weekdays: [], time: "22:00" }]).error).toMatch(/at least one day/);
    expect(validateRules([{ action: "brightness", percent: 2, weekdays: [1], time: "22:00" }]).error).toMatch(/5% to 100%/);
    expect(validateRules([{ action: "on", weekdays: [1], time: "25:00" }]).error).toMatch(/hour and minute/);
    expect(
      validateRules([
        { action: "on", weekdays: [1], time: "07:00" },
        { action: "off", weekdays: [1, 2], time: "07:00" },
      ]).error,
    ).toMatch(/Two on\/off changes/);
  });

  it("splits into the player's two timetables and maps to VNNOX bodies", () => {
    const { rules } = validateRules([
      { action: "off", weekdays: [0, 1, 2, 3, 4, 5, 6], time: "22:00" },
      { action: "on", weekdays: [0, 3], time: "07:00" },
      { action: "brightness", percent: 55, weekdays: [6], time: "18:00" },
    ]);
    const { screen, brightness } = toPlayerSchedules(rules!);
    expect(screen).toHaveLength(2);
    const body = scheduledScreenBody(["p1"], screen, "2026-12-20");
    expect(body.schedules[0]).toEqual({ startDate: "2026-12-19", endDate: "2031-12-18", weekDays: [0, 3], execTime: "07:00:00", status: "OPEN" });
    expect(body.schedules[1]).toMatchObject({ weekDays: [], execTime: "22:00:00", status: "CLOSE" });
    const b = scheduledBrightnessBody(["p1"], brightness, "2026-12-20");
    expect(b.schedules).toEqual([{ startDate: "2026-12-19", endDate: "2031-12-18", weekDays: [6], execTime: "18:00:00", type: 0, value: 55 }]);
    expect(scheduledScreenBody(["p1"], [], "2026-12-20").schedules).toEqual([]);
  });
});

describe("alert emails", () => {
  it("emails owners and admins by default, honours opt-in and opt-out", () => {
    const to = pickRecipients(
      [
        { user_id: "a", role: "owner", email: "Owner@x.org" },
        { user_id: "b", role: "admin", email: "admin@x.org" },
        { user_id: "c", role: "editor", email: "editor@x.org" },
        { user_id: "d", role: "editor", email: "keen@x.org" },
      ],
      [
        { user_id: "b", email_offline: false },
        { user_id: "d", email_offline: true },
      ],
      ["staff@vistrel.cloud"],
    );
    expect(to.sort()).toEqual(["keen@x.org", "owner@x.org", "staff@vistrel.cloud"]);
  });

  it("writes one email per church", () => {
    const org = { name: "Cedar Ridge", slug: "cedar", time_zone: "America/New_York" };
    const row = (name: string) => ({
      id: name,
      org_id: "o",
      panel_id: name,
      started_at: "2026-12-20T14:00:00Z",
      resolved_at: null,
      panels: { friendly_name: name, serial_number: "SN" },
      organizations: org,
    });
    const m = alertEmail(org, [row("Lobby <left>"), row("Kids hall")], [], "https://vistrel.cloud");
    expect(m.subject).toBe("2 screens are offline at Cedar Ridge");
    expect(m.text).toContain("Lobby <left> has been offline since Sun 9:00 AM.");
    expect(m.text).toContain("https://vistrel.cloud/o/cedar/panels");
    expect(m.html).toContain("Lobby &lt;left&gt;");
  });

  it("records 'not set up' instead of retrying when email has no provider", async () => {
    const updates: unknown[] = [];
    const chain = (data: unknown[]) => {
      const q: Record<string, unknown> = {};
      for (const k of ["select", "is", "not", "eq", "in"]) q[k] = () => q;
      q.limit = async () => ({ data, error: null });
      return q;
    };
    const db = {
      from: () => ({
        ...chain([{ id: "al1", org_id: "o", panel_id: "p", started_at: now.toISOString(), resolved_at: null, panels: null, organizations: null }]),
        update: (v: unknown) => ({ in: async () => updates.push(v) }),
      }),
    };
    const res = await processAlertEmails(db as never, now, { env: {} });
    expect(res.emailed).toBe(0);
    expect(updates[0]).toMatchObject({ email_error: expect.stringMatching(/isn't set up/) });
  });

  it("sends through Resend when configured", async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const res = await sendEmail({ to: "a@x.org", subject: "s", text: "t", html: "h" }, { RESEND_API_KEY: "k", ALERT_EMAIL_FROM: "Vistrel <a@v.cloud>" }, fake);
    expect(res.ok).toBe(true);
    expect(sent!.url).toBe("https://api.resend.com/emails");
    expect(sent!.body).toMatchObject({ to: ["a@x.org"], from: "Vistrel <a@v.cloud>" });
  });
});

describe("snapshots", () => {
  it("issues unguessable tokens and stores only the hash", () => {
    const { token, hash } = newCallbackToken();
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });

  it("accepts only public https picture links", () => {
    expect(acceptableSourceUrl("https://novacloud.oss-us-west-1.aliyuncs.com/shot.jpg?sig=1")).toBeTruthy();
    expect(acceptableSourceUrl("http://example.com/a.jpg")).toBeNull();
    expect(acceptableSourceUrl("https://localhost/a.jpg")).toBeNull();
    expect(acceptableSourceUrl("https://10.0.0.5/a.jpg")).toBeNull();
    expect(acceptableSourceUrl(42)).toBeNull();
  });
});

describe("worker: timetable jobs", () => {
  it("sends the saved times to the player as two timetables", async () => {
    const job: PublishJob = { id: "j1", org_id: "o1", panel_id: "panel-1", kind: "control", attempts: 1, payload: { action: "schedule" } };
    const updates: Record<string, unknown>[] = [];
    const rules = [
      { action: "off", percent: null, weekdays: [0, 1, 2, 3, 4, 5, 6], at_time: "22:00:00" },
      { action: "brightness", percent: 50, weekdays: [0], at_time: "18:00:00" },
    ];
    const db = {
      rpc: async () => ({ data: [job], error: null }),
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: table === "panel_power_rules" ? rules : [], error: null }),
          }),
        }),
        update: (values: Record<string, unknown>) => ({
          eq: async () => {
            updates.push(values);
            return { error: null };
          },
        }),
      }),
    };
    const platform = new MockPlayerPlatform();
    const res = await processPublishQueue(db as never, platform, { walls: async () => [] });
    expect(res.succeeded).toBe(1);
    const p = platform.players.get("mock-panel-1")!;
    expect(p.screenSchedule).toEqual([{ weekdays: [0, 1, 2, 3, 4, 5, 6], time: "22:00", on: false }]);
    expect(p.brightnessSchedule).toEqual([{ weekdays: [0], time: "18:00", percent: 50 }]);
  });
});
