import type { PlayerPlatform } from "./adapter";
import { MockPlayerPlatform } from "./mock";
import type {
  BrightnessScheduleEntry,
  EmergencyInput,
  PlayerId,
  PlayerStatus,
  PlayerSummary,
  PublishProgramInput,
  RegisteredPlayer,
  ScreenScheduleEntry,
} from "./types";

/** Player IDs the mock answers for. Real VNNOX IDs are 32-char hex, never this. */
export const SIMULATED_PREFIX = "mock-";

export function isSimulatedPlayer(playerId: PlayerId): boolean {
  return playerId.startsWith(SIMULATED_PREFIX);
}

export function simulatedPlayerId(panelId: string): PlayerId {
  return `${SIMULATED_PREFIX}${panelId}`;
}

/**
 * Live mode with demo screens: real players go to VNNOX, simulated ones
 * ("mock-<panel id>", used for panels staff mark as demo screens) go to the
 * in-memory mock. Reports itself as "vnnox" so the rest of the app treats the
 * account as live; callers ask isSimulatedPlayer() per screen.
 */
export class RoutedPlayerPlatform implements PlayerPlatform {
  readonly name = "vnnox" as const;
  readonly mock = new MockPlayerPlatform();

  constructor(private readonly live: PlayerPlatform) {}

  private async split(playerIds: PlayerId[], run: (p: PlayerPlatform, ids: PlayerId[]) => Promise<void>) {
    const sim = playerIds.filter(isSimulatedPlayer);
    const real = playerIds.filter((id) => !isSimulatedPlayer(id));
    if (real.length > 0) await run(this.live, real);
    if (sim.length > 0) await run(this.mock, sim);
  }

  registerPlayers(serialNumbers: string[]): Promise<RegisteredPlayer[]> {
    return this.live.registerPlayers(serialNumbers);
  }

  listPlayers(options?: { start?: number; count?: number }): Promise<{ total: number; players: PlayerSummary[] }> {
    return this.live.listPlayers(options);
  }

  publishProgram(input: PublishProgramInput) {
    return this.split(input.playerIds, (p, playerIds) => p.publishProgram({ ...input, playerIds }));
  }

  startEmergency(input: EmergencyInput) {
    return this.split(input.playerIds, (p, playerIds) => p.startEmergency({ ...input, playerIds }));
  }

  cancelEmergency(playerIds: PlayerId[]) {
    return this.split(playerIds, (p, ids) => p.cancelEmergency(ids));
  }

  setBrightness(playerIds: PlayerId[], percent: number) {
    return this.split(playerIds, (p, ids) => p.setBrightness(ids, percent));
  }

  setScreenPower(playerIds: PlayerId[], on: boolean) {
    return this.split(playerIds, (p, ids) => p.setScreenPower(ids, on));
  }

  restart(playerIds: PlayerId[]) {
    return this.split(playerIds, (p, ids) => p.restart(ids));
  }

  setScreenSchedule(playerIds: PlayerId[], entries: ScreenScheduleEntry[]) {
    return this.split(playerIds, (p, ids) => p.setScreenSchedule(ids, entries));
  }

  setBrightnessSchedule(playerIds: PlayerId[], entries: BrightnessScheduleEntry[]) {
    return this.split(playerIds, (p, ids) => p.setBrightnessSchedule(ids, entries));
  }

  requestScreenshot(playerId: PlayerId, noticeUrl: string) {
    return (isSimulatedPlayer(playerId) ? this.mock : this.live).requestScreenshot(playerId, noticeUrl);
  }

  async getPlayerStatus(playerIds: PlayerId[]): Promise<PlayerStatus[]> {
    const out = new Map<PlayerId, PlayerStatus>();
    await this.split(playerIds, async (p, ids) => {
      for (const s of await p.getPlayerStatus(ids)) out.set(s.playerId, s);
    });
    return playerIds.map((id) => out.get(id) ?? { playerId: id, online: false });
  }
}
