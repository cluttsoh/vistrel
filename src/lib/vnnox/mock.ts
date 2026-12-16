import { assertBatch, type PlayerPlatform } from "./adapter";
import type {
  BrightnessScheduleEntry,
  EmergencyInput,
  ScreenScheduleEntry,
  PlayerId,
  PlayerStatus,
  PlayerSummary,
  PublishProgramInput,
  RegisteredPlayer,
} from "./types";

interface MockPlayer {
  playerId: PlayerId;
  serialNumber: string;
  online: boolean;
  brightness: number;
  screenOn: boolean;
  program?: PublishProgramInput;
  emergency?: EmergencyInput;
  screenSchedule?: ScreenScheduleEntry[];
  brightnessSchedule?: BrightnessScheduleEntry[];
}

/**
 * In-memory stand-in for VNNOX. Used when VNNOX_MODE=mock (the default) so the
 * whole app works before we have API credentials or a test player.
 */
export class MockPlayerPlatform implements PlayerPlatform {
  readonly name = "mock" as const;
  readonly players = new Map<PlayerId, MockPlayer>();
  readonly calls: { method: string; args: unknown }[] = [];

  async registerPlayers(serialNumbers: string[]): Promise<RegisteredPlayer[]> {
    this.calls.push({ method: "registerPlayers", args: serialNumbers });
    if (serialNumbers.length > 100) throw new Error("At most 100 serial numbers per call.");
    return serialNumbers.map((serial) => {
      const serialNumber = serial.trim().toUpperCase();
      const playerId = `mock-${serialNumber}`;
      if (!this.players.has(playerId)) {
        this.players.set(playerId, { playerId, serialNumber, online: true, brightness: 80, screenOn: true });
      }
      return { serialNumber, playerId };
    });
  }

  async publishProgram(input: PublishProgramInput): Promise<void> {
    this.calls.push({ method: "publishProgram", args: input });
    this.each(input.playerIds, (p) => (p.program = input));
  }

  async startEmergency(input: EmergencyInput): Promise<void> {
    this.calls.push({ method: "startEmergency", args: input });
    this.each(input.playerIds, (p) => (p.emergency = input));
  }

  async cancelEmergency(playerIds: PlayerId[]): Promise<void> {
    this.calls.push({ method: "cancelEmergency", args: playerIds });
    this.each(playerIds, (p) => (p.emergency = undefined));
  }

  async setBrightness(playerIds: PlayerId[], percent: number): Promise<void> {
    if (percent < 0 || percent > 100) throw new Error("Brightness must be 0 to 100.");
    this.calls.push({ method: "setBrightness", args: { playerIds, percent } });
    this.each(playerIds, (p) => (p.brightness = percent));
  }

  async setScreenPower(playerIds: PlayerId[], on: boolean): Promise<void> {
    this.calls.push({ method: "setScreenPower", args: { playerIds, on } });
    this.each(playerIds, (p) => (p.screenOn = on));
  }

  async restart(playerIds: PlayerId[]): Promise<void> {
    this.calls.push({ method: "restart", args: playerIds });
    this.each(playerIds, () => undefined);
  }

  async setScreenSchedule(playerIds: PlayerId[], entries: ScreenScheduleEntry[]): Promise<void> {
    this.calls.push({ method: "setScreenSchedule", args: { playerIds, entries } });
    this.each(playerIds, (p) => (p.screenSchedule = entries));
  }

  async setBrightnessSchedule(playerIds: PlayerId[], entries: BrightnessScheduleEntry[]): Promise<void> {
    if (entries.some((e) => e.percent < 0 || e.percent > 100)) throw new Error("Brightness must be 0 to 100.");
    this.calls.push({ method: "setBrightnessSchedule", args: { playerIds, entries } });
    this.each(playerIds, (p) => (p.brightnessSchedule = entries));
  }

  async requestScreenshot(playerId: PlayerId, noticeUrl: string): Promise<void> {
    this.calls.push({ method: "requestScreenshot", args: { playerId, noticeUrl } });
    this.each([playerId], () => undefined);
  }

  async getPlayerStatus(playerIds: PlayerId[]): Promise<PlayerStatus[]> {
    assertBatch(playerIds);
    return playerIds.map((id) => {
      const p = this.players.get(id);
      return {
        playerId: id,
        online: p?.online ?? false,
        lastSeenAt: p?.online ? new Date().toISOString() : undefined,
        firmwareVersion: p ? "mock-3.7.0" : undefined,
      };
    });
  }

  async listPlayers({ start = 0, count = 100 } = {}): Promise<{ total: number; players: PlayerSummary[] }> {
    const all = [...this.players.values()].map((p) => ({
      playerId: p.playerId,
      serialNumber: p.serialNumber,
      name: p.serialNumber,
      online: p.online,
      firmwareVersion: "mock-3.7.0",
    }));
    return { total: all.length, players: all.slice(start, start + count) };
  }

  private each(playerIds: PlayerId[], fn: (p: MockPlayer) => void) {
    assertBatch(playerIds);
    for (const id of playerIds) {
      let p = this.players.get(id);
      if (!p) {
        // Each serverless run starts empty, so unknown players are created on demand.
        p = { playerId: id, serialNumber: id.replace(/^mock-/, ""), online: true, brightness: 80, screenOn: true };
        this.players.set(id, p);
      }
      fn(p);
    }
  }
}
