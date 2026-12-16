// Vendor-neutral shapes the rest of the app uses. Nothing outside src/lib/vnnox
// should know VNNOX field names, so another player platform (LAN SDK, a
// different vendor) can replace it behind the same PlayerPlatform interface.

export type PlayerId = string;

export interface MediaAsset {
  /** Signed HTTPS URL the player downloads from (we host all media). */
  url: string;
  md5: string;
  sizeBytes: number;
  kind: "image" | "video";
  widthPx: number;
  heightPx: number;
  /** Video length; images use the slide duration instead. */
  durationMs?: number;
  /** Live values the player draws over parts of this picture (clock, weather, countdown). */
  overlays?: Overlay[];
}

/** Fractions (0..1) of the picture an overlay covers. */
export interface OverlayBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface OverlayText {
  box: OverlayBox;
  /** font size in pixels of the picture */
  fontSizePx: number;
  color: string;
  serif: boolean;
  bold: boolean;
}

export type Overlay =
  | (OverlayText & { kind: "clock"; format: string; timeZone: string; background: string })
  | (OverlayText & { kind: "weather"; place: string; lat: number; lon: number; fahrenheit: boolean })
  | { kind: "web"; box: OverlayBox; url: string; md5: string; sizeBytes: number };

export interface ProgramSlide {
  media: MediaAsset;
  durationSeconds: number;
  transition: "cut" | "fade";
  /**
   * For one player driving several daisy-chained screens: one picture per
   * screen, placed side by side on the wide canvas. When set, `media` is the
   * first tile and the tiles are what plays.
   */
  tiles?: SlideTile[];
}

export interface SlideTile {
  media: MediaAsset;
  /** Left edge and width on the program canvas, in pixels. */
  xPx: number;
  widthPx: number;
}

export interface ProgramWindow {
  /** ISO dates (YYYY-MM-DD) in the panel's time zone. */
  startDate: string;
  endDate: string;
  /** 0 = Sunday. Omit for every day. */
  weekdays?: number[];
  /** HH:MM, 24-hour. Omit for all day. */
  startTime?: string;
  endTime?: string;
}

/** A playlist that plays only inside its windows, ahead of the base slides. */
export interface ScheduledProgram {
  name: string;
  slides: ProgramSlide[];
  /**
   * Concrete, non-overlapping windows (each a single date with start and end
   * time; endTime "24:00" means midnight at the end of that day). Vistrel
   * resolves priorities before publishing, so the player never has to.
   */
  windows: ProgramWindow[];
}

export interface PublishProgramInput {
  playerIds: PlayerId[];
  name: string;
  widthPx: number;
  heightPx: number;
  /** The base program: plays whenever no scheduled program is in its window. */
  slides: ProgramSlide[];
  /** Omit to play until replaced. */
  windows?: ProgramWindow[];
  /**
   * Scheduled programs for the coming days (maps to extra pages with their own
   * schedule in VNNOX POST /v2/player/program/normal). Republished daily so the
   * horizon keeps moving forward.
   */
  scheduled?: ScheduledProgram[];
  /** Last date (YYYY-MM-DD, panel time zone) the scheduled windows cover. */
  plannedThrough?: string;
}

export interface EmergencyInput {
  playerIds: PlayerId[];
  slides: ProgramSlide[];
  /** Omit to play until cancelled. */
  durationSeconds?: number;
}

/**
 * A time of day the player acts on its own (player-local time), every week on
 * the given days. Sent to the player as a whole list: an empty list clears it.
 */
export interface TimedEntry {
  /** 0 = Sunday. */
  weekdays: number[];
  /** HH:MM, 24-hour. */
  time: string;
}
export type ScreenScheduleEntry = TimedEntry & { on: boolean };
export type BrightnessScheduleEntry = TimedEntry & { percent: number };

export interface PlayerStatus {
  playerId: PlayerId;
  online: boolean;
  lastSeenAt?: string;
  firmwareVersion?: string;
  widthPx?: number;
  heightPx?: number;
}

export interface RegisteredPlayer {
  serialNumber: string;
  /**
   * Known once the player has connected to the cloud. VNNOX puts a newly added
   * serial number on a pending list and only assigns the ID when the device
   * first comes online, so look it up later with listPlayers().
   */
  playerId?: PlayerId;
}

/** A player on our VNNOX account (GET /v2/player/list). */
export interface PlayerSummary {
  playerId: PlayerId;
  serialNumber: string;
  name: string;
  online: boolean;
  lastSeenAt?: string;
  firmwareVersion?: string;
  ip?: string;
}

/** One HTTP exchange with the vendor, for the call log and dashboards. */
export interface CallRecord {
  method: string;
  endpoint: string;
  statusCode?: number;
  vendorCode?: string;
  durationMs: number;
  requestId: string;
  response?: unknown;
}

export class PlayerPlatformError extends Error {
  constructor(
    message: string,
    readonly options: { retryable: boolean; statusCode?: number; vendorCode?: string; raw?: unknown },
  ) {
    super(message);
    this.name = "PlayerPlatformError";
  }
}

/**
 * VNNOX refused an "advanced" endpoint (publish, emergency, controls, add
 * player) because the account has not passed enterprise authentication.
 */
export class VnnoxPermissionError extends PlayerPlatformError {
  constructor(message: string, raw?: unknown) {
    super(message, { retryable: false, statusCode: 403, vendorCode: "INSUFFICIENT_PERMISSIONS", raw });
    this.name = "VnnoxPermissionError";
  }
}
