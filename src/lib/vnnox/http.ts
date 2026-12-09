import { randomUUID } from "node:crypto";
import { assertBatch, type PlayerPlatform } from "./adapter";
import { RateLimiter, VNNOX_LIMITS } from "./rate-limit";
import { buildAuthHeaders } from "./signing";
import {
  NotImplementedYetError,
  PlayerPlatformError,
  type CallRecord,
  type EmergencyInput,
  type PlayerId,
  type PlayerStatus,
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

/**
 * NovaCloud Open Platform (VNNOX) over HTTPS.
 *
 * Status: the transport is done (signing, rate limit, timeouts, error
 * mapping, call logging). The request bodies for each endpoint are NOT mapped
 * yet: we have no API credentials or test T/TU player, and the field names
 * must be checked against real responses. Each method names its endpoint and
 * throws NotImplementedYetError until then. See docs/vnnox.md.
 */
export class VnnoxPlayerPlatform implements PlayerPlatform {
  readonly name = "vnnox" as const;
  private readonly baseUrl: string;
  private readonly limiter: RateLimiter;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: VnnoxConfig) {
    this.baseUrl = (config.baseUrl ?? "https://open-us.vnnox.com").replace(/\/$/, "");
    this.limiter = config.limiter ?? new RateLimiter(VNNOX_LIMITS);
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  // POST /v2/player/iot-add: up to 100 serial numbers, main account only.
  async registerPlayers(_serialNumbers: string[]): Promise<RegisteredPlayer[]> {
    throw new NotImplementedYetError("registerPlayers (POST /v2/player/iot-add)");
  }

  // POST /v2/player/program/normal: pages -> widgets, media by URL + md5 + size,
  // schedule as date range plus weekday/time slots, in one call.
  async publishProgram(input: PublishProgramInput): Promise<void> {
    assertBatch(input.playerIds);
    throw new NotImplementedYetError("publishProgram (POST /v2/player/program/normal)");
  }

  // POST /v2/player/emergency-program/page (plays immediately, optional duration).
  async startEmergency(input: EmergencyInput): Promise<void> {
    assertBatch(input.playerIds);
    throw new NotImplementedYetError("startEmergency (POST /v2/player/emergency-program/page)");
  }

  async cancelEmergency(playerIds: PlayerId[]): Promise<void> {
    assertBatch(playerIds);
    throw new NotImplementedYetError("cancelEmergency (emergency program cancel endpoint)");
  }

  async setBrightness(playerIds: PlayerId[], _percent: number): Promise<void> {
    assertBatch(playerIds);
    throw new NotImplementedYetError("setBrightness (real-time control)");
  }

  async setScreenPower(playerIds: PlayerId[], _on: boolean): Promise<void> {
    assertBatch(playerIds);
    throw new NotImplementedYetError("setScreenPower (real-time control)");
  }

  async restart(playerIds: PlayerId[]): Promise<void> {
    assertBatch(playerIds);
    throw new NotImplementedYetError("restart (real-time control)");
  }

  async requestScreenshot(_playerId: PlayerId, _noticeUrl: string): Promise<void> {
    throw new NotImplementedYetError("requestScreenshot (screenshot with noticeUrl callback)");
  }

  async getPlayerStatus(playerIds: PlayerId[]): Promise<PlayerStatus[]> {
    assertBatch(playerIds);
    throw new NotImplementedYetError("getPlayerStatus (player list / online status)");
  }

  /**
   * Signed request to VNNOX. Every method above will go through here once its
   * body is mapped. Exposed for the bench test script.
   */
  async request<T = unknown>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    await this.limiter.acquire();
    const requestId = randomUUID();
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 15_000);

    let statusCode: number | undefined;
    let parsed: unknown;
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

      if (res.status === 429) {
        throw new PlayerPlatformError("VNNOX rate limit hit", { retryable: true, statusCode, raw: parsed });
      }
      if (!res.ok) {
        throw new PlayerPlatformError(`VNNOX HTTP ${res.status}`, {
          retryable: res.status >= 500,
          statusCode,
          raw: parsed,
        });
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
        durationMs: Date.now() - started,
        requestId,
        response: parsed,
      });
    }
  }
}
