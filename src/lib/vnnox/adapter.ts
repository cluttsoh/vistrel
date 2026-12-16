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

/**
 * Everything Vistrel Cloud needs from the player platform. Two implementations:
 *   - MockPlayerPlatform: in-memory, used in development and tests
 *   - VnnoxPlayerPlatform: NovaCloud Open Platform over HTTPS
 * Batch calls accept up to 100 players (VNNOX's per-call limit).
 */
export interface PlayerPlatform {
  readonly name: "mock" | "vnnox";

  /** Bind players to our account by serial number before they ship. */
  registerPlayers(serialNumbers: string[]): Promise<RegisteredPlayer[]>;

  /** Publish a playlist (and optional schedule windows) to players. */
  publishProgram(input: PublishProgramInput): Promise<void>;

  /** Interrupt everything with an emergency message, now. */
  startEmergency(input: EmergencyInput): Promise<void>;
  cancelEmergency(playerIds: PlayerId[]): Promise<void>;

  setBrightness(playerIds: PlayerId[], percent: number): Promise<void>;
  setScreenPower(playerIds: PlayerId[], on: boolean): Promise<void>;
  restart(playerIds: PlayerId[]): Promise<void>;

  /**
   * Replace the player's own on/off and brightness timetables. The player runs
   * them in its local time, so they keep working without the internet.
   * An empty list clears that timetable.
   */
  setScreenSchedule(playerIds: PlayerId[], entries: ScreenScheduleEntry[]): Promise<void>;
  setBrightnessSchedule(playerIds: PlayerId[], entries: BrightnessScheduleEntry[]): Promise<void>;

  /**
   * Ask a player for a screenshot. VNNOX answers later at noticeUrl (unsigned),
   * so the URL must carry our own unguessable request token.
   */
  requestScreenshot(playerId: PlayerId, noticeUrl: string): Promise<void>;

  getPlayerStatus(playerIds: PlayerId[]): Promise<PlayerStatus[]>;

  /** Players on our account, for binding serial numbers to player IDs. */
  listPlayers(options?: { start?: number; count?: number }): Promise<{ total: number; players: PlayerSummary[] }>;
}

export const MAX_PLAYERS_PER_CALL = 100;

export function assertBatch(playerIds: PlayerId[]): void {
  if (playerIds.length === 0) throw new Error("No players given.");
  if (playerIds.length > MAX_PLAYERS_PER_CALL) {
    throw new Error(`At most ${MAX_PLAYERS_PER_CALL} players per call (got ${playerIds.length}).`);
  }
}
