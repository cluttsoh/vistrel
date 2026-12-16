import { randomUUID } from "node:crypto";
import { assertBatch, type PlayerPlatform } from "./adapter";
import { emergencyBody, normalProgramBody, scheduledBrightnessBody, scheduledScreenBody } from "./mapping";
import { RateLimiter, VNNOX_LIMITS } from "./rate-limit";
import { buildAuthHeaders } from "./signing";
import {
  PlayerPlatformError,
  VnnoxPermissionError,
  type CallRecord,
  type BrightnessScheduleEntry,
  type EmergencyInput,
  type ScreenScheduleEntry,
  type PlayerId,
  type PlayerStatus,
  type PlayerSummary,
  type PublishProgramInput,
  type RegisteredPlayer,
} from "./types";

export interface VnnoxConfig {
  appKey: string;
  appSecret: string;
  /** US region by default. */
  baseUrl?: string;
  timeoutMs?: number;
  limiter?: RateLimiter;
  /** Called after every HTTP exchange (we write these to vnnox_call_log). */
  onCall?: (call: CallRecord) => void | Promise<void>;
  fetchImpl?: typeof fetch;
}

/** Batch endpoints answer with the player IDs that were and were not sent. */
interface SendResult {
  success?: unknown[];
  fail?: unknown[];
}

interface PlayerRow {
  playerId: string;
  sn?: string | null;
  name?: string;
  version?: string;
  ip?: string;
  lastOnlineTime?: string;
  onlineStatus?: number;
}

/**
 * NovaCloud Open Platform (VNNOX) over HTTPS. Request bodies follow the
 * official OpenAPI pages (developer-en.vnnox.com, checked 2026-12-16); see
 * mapping.ts for the program and emergency bodies.
 *
 * Access levels: player list and status are "basic" and work with any AppKey.
 * Publishing, emergency insertion, real-time controls and adding players are
 * "advanced" and answer 403 INSUFFICIENT_PERMISSIONS until the account passes
 * enterprise authentication (business license upload).
 */
export class VnnoxPlayerPlatform implements PlayerPlatform {
  readonly name = "vnnox" as const;
  private readonly baseUrl: string;
  private readonly limiter: RateLimiter;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: VnnoxConfig) {
    this.baseUrl = (config.baseUrl || "https://open-us.vnnox.com").replace(/\/$/, "");
    this.limiter = config.limiter ?? new RateLimiter(VNNOX_LIMITS);
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  // POST /v2/player/iot-add (primary account only). Players land on a pending
  // list and get a player ID when they first come online.
  async registerPlayers(serialNumbers: string[]): Promise<RegisteredPlayer[]> {
    const sns = serialNumbers.map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (sns.length === 0) throw new Error("No serial numbers given.");
    if (sns.length > 100) throw new Error(`At most 100 serial numbers per call (got ${sns.length}).`);
    const res = await this.request<{ data?: SendResult } & SendResult>("POST", "/v2/player/iot-add", { sns });
    const { success = [], fail = [] } = res?.data ?? res ?? {};
    const failed = new Set(fail.map(snOf));
    const added = new Set(success.map(snOf));
    const refused = sns.filter((sn) => failed.has(sn) || (!added.has(sn) && added.size > 0));
    if (refused.length > 0) {
      throw new PlayerPlatformError(`VNNOX did not add: ${refused.join(", ")}`, { retryable: false, raw: res });
    }
    // Some may already be online and have an ID.
    const known = await this.request<PlayerRow[]>("POST", "/v2/player/current/online-status", { playerSns: sns }).catch(
      () => [] as PlayerRow[],
    );
    const idBySn = new Map((Array.isArray(known) ? known : []).filter((r) => r.sn).map((r) => [r.sn!.toUpperCase(), r.playerId]));
    return sns.map((serialNumber) => ({ serialNumber, playerId: idBySn.get(serialNumber) }));
  }

  async publishProgram(input: PublishProgramInput): Promise<void> {
    assertBatch(input.playerIds);
    const res = await this.request<SendResult>("POST", "/v2/player/program/normal", normalProgramBody(input));
    assertSent(res, input.playerIds, "Program");
  }

  async startEmergency(input: EmergencyInput): Promise<void> {
    assertBatch(input.playerIds);
    const res = await this.request<SendResult>("POST", "/v2/player/emergency-program/page", emergencyBody(input));
    assertSent(res, input.playerIds, "Emergency message");
  }

  async cancelEmergency(playerIds: PlayerId[]): Promise<void> {
    assertBatch(playerIds);
    const res = await this.request<SendResult>("POST", "/v2/player/emergency-program/cancel", { playerIds });
    assertSent(res, playerIds, "Emergency cancel");
  }

  async setBrightness(playerIds: PlayerId[], percent: number): Promise<void> {
    assertBatch(playerIds);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error("Brightness must be 0 to 100.");
    const res = await this.request<SendResult>("POST", "/v2/player/real-time-control/brightness", {
      playerIds,
      value: Math.round(percent),
    });
    assertSent(res, playerIds, "Brightness");
  }

  // Uses Screen Status (OPEN = normal, CLOSE = black screen) rather than Screen
  // Power: the power endpoint needs a relay configured as "Screen Power" in
  // NovaLCT/ViPlex, which poster panels normally don't have.
  async setScreenPower(playerIds: PlayerId[], on: boolean): Promise<void> {
    assertBatch(playerIds);
    const res = await this.request<SendResult>("POST", "/v2/player/real-time-control/screen-status", {
      playerIds,
      status: on ? "OPEN" : "CLOSE",
    });
    assertSent(res, playerIds, on ? "Screen on" : "Screen off");
  }

  async restart(playerIds: PlayerId[]): Promise<void> {
    assertBatch(playerIds);
    const res = await this.request<SendResult>("POST", "/v2/player/real-time-control/reboot", { playerIds });
    assertSent(res, playerIds, "Restart");
  }

  async setScreenSchedule(playerIds: PlayerId[], entries: ScreenScheduleEntry[]): Promise<void> {
    assertBatch(playerIds);
    const body = scheduledScreenBody(playerIds, entries, utcToday());
    const res = await this.request<SendResult>("POST", "/v2/player/scheduled-control/screen-status", body);
    assertSent(res, playerIds, "Screen on/off times");
  }

  async setBrightnessSchedule(playerIds: PlayerId[], entries: BrightnessScheduleEntry[]): Promise<void> {
    assertBatch(playerIds);
    const body = scheduledBrightnessBody(playerIds, entries, utcToday());
    const res = await this.request<SendResult>("POST", "/v2/player/scheduled-control/brightness", body);
    assertSent(res, playerIds, "Brightness times");
  }

  // Result arrives as POST JSON { playerId, playerTime, screenShotUrl } at
  // noticeUrl (unsigned; the image URL expires after 2 hours; answer within 3s).
  async requestScreenshot(playerId: PlayerId, noticeUrl: string): Promise<void> {
    const res = await this.request<SendResult>("POST", "/v2/player/real-time-control/screen-capture", {
      playerIds: [playerId],
      noticeUrl,
    });
    assertSent(res, [playerId], "Screenshot request");
  }

  // POST /v2/player/current/online-status (basic).
  async getPlayerStatus(playerIds: PlayerId[]): Promise<PlayerStatus[]> {
    assertBatch(playerIds);
    const rows = await this.request<PlayerRow[]>("POST", "/v2/player/current/online-status", { playerIds });
    const byId = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.playerId, r]));
    return playerIds.map((playerId) => {
      const r = byId.get(playerId);
      return { playerId, online: r?.onlineStatus === 1, lastSeenAt: r?.lastOnlineTime };
    });
  }

  // GET /v2/player/list (basic).
  async listPlayers({ start = 0, count = 100 } = {}): Promise<{ total: number; players: PlayerSummary[] }> {
    const res = await this.request<{ total?: number; rows?: PlayerRow[] }>(
      "GET",
      `/v2/player/list?start=${start}&count=${count}`,
    );
    const players = (res?.rows ?? []).map((r) => ({
      playerId: r.playerId,
      serialNumber: r.sn ?? "",
      name: r.name ?? "",
      online: r.onlineStatus === 1,
      lastSeenAt: r.lastOnlineTime,
      firmwareVersion: r.version,
      ip: r.ip,
    }));
    return { total: res?.total ?? players.length, players };
  }

  /**
   * Signed request to VNNOX. Every method above goes through here. Exposed for
   * scripts/vnnox-check.mjs-style diagnostics.
   */
  async request<T = unknown>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    await this.limiter.acquire();
    const requestId = randomUUID();
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 15_000);

    let statusCode: number | undefined;
    let parsed: unknown;
    let vendorCode: string | undefined;
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(this.config.appKey, this.config.appSecret),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      statusCode = res.status;
      const text = await res.text();
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        parsed = text;
      }

      const vendor = vendorError(parsed);
      vendorCode = vendor?.code;
      if (res.status === 403 || vendor?.code === "INSUFFICIENT_PERMISSIONS") {
        throw new VnnoxPermissionError(
          `VNNOX refused ${path}: ${vendor?.message ?? "no permission"}. The account needs enterprise authentication for this call.`,
          parsed,
        );
      }
      if (res.status === 429) {
        throw new PlayerPlatformError("VNNOX rate limit hit", { retryable: true, statusCode, raw: parsed });
      }
      if (!res.ok) {
        throw new PlayerPlatformError(
          `VNNOX HTTP ${res.status}${vendor ? ` ${vendor.code}: ${vendor.message}` : ""}`,
          { retryable: res.status >= 500, statusCode, vendorCode, raw: parsed },
        );
      }
      return parsed as T;
    } catch (err) {
      if (err instanceof PlayerPlatformError) throw err;
      throw new PlayerPlatformError(`VNNOX request failed: ${(err as Error).message}`, {
        retryable: true,
        statusCode,
      });
    } finally {
      clearTimeout(timer);
      await this.config.onCall?.({
        method,
        endpoint: path,
        statusCode,
        vendorCode,
        durationMs: Date.now() - started,
        requestId,
        response: parsed,
      });
    }
  }
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function vendorError(parsed: unknown): { code: string; message: string } | undefined {
  const err = (parsed as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  if (!err || typeof err !== "object") return undefined;
  return { code: String(err.code ?? "UNKNOWN"), message: String(err.message ?? "") };
}

function snOf(entry: unknown): string {
  if (typeof entry === "string") return entry.toUpperCase();
  const e = entry as { snCode?: string; sn?: string } | null;
  return (e?.snCode ?? e?.sn ?? "").toUpperCase();
}

/** VNNOX answers 200 even when some players were not sent; treat that as a retryable failure. */
function assertSent(res: SendResult | undefined, playerIds: PlayerId[], what: string): void {
  const failed = (res?.fail ?? []).map(String);
  if (failed.length > 0) {
    throw new PlayerPlatformError(`${what} not delivered to ${failed.length} of ${playerIds.length} player(s): ${failed.join(", ")}`, {
      retryable: true,
      raw: res,
    });
  }
}
