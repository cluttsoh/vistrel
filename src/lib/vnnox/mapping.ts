// Pure translation from Vistrel's vendor-neutral shapes to NovaCloud Open
// Platform request bodies. Field names follow the official OpenAPI pages at
// developer-en.vnnox.com (checked 2026-12-16):
//   POST /v2/player/program/normal            "Common Solutions"
//   POST /v2/player/emergency-program/page    "Single-Page Emergency Insertion"
// Kept free of I/O so it can be unit tested without the network.

import {
  PlayerPlatformError,
  type EmergencyInput,
  type ProgramSlide,
  type ProgramWindow,
  type PublishProgramInput,
} from "./types";

export interface VnnoxPlan {
  /** 0 = Sunday ... 6 = Saturday. */
  weekDays: number[];
  /** HH:MM:SS, player local time. */
  startTime: string;
  endTime: string;
}

export interface VnnoxSchedule {
  startDate: string;
  endDate: string;
  plans: VnnoxPlan[];
}

export interface VnnoxMediaWidget {
  name: string;
  type: "PICTURE" | "GIF" | "VIDEO";
  md5: string;
  size: number;
  /** Milliseconds. */
  duration: number;
  url: string;
  zIndex: number;
  layout: { x: string; y: string; width: string; height: string };
  inAnimation: { type: string; duration: number };
}

export interface VnnoxPage {
  name: string;
  /** Empty or missing = loops all day, every day. */
  schedules?: VnnoxSchedule[];
  widgets: VnnoxMediaWidget[];
}

export interface VnnoxNormalProgramBody {
  playerIds: string[];
  schedule?: VnnoxSchedule;
  noticeUrl?: string;
  pages: VnnoxPage[];
}

export interface VnnoxEmergencyBody {
  playerIds: string[];
  attribute: {
    spotsType: "IMMEDIATELY";
    normalProgramStatus: "PAUSE" | "NORMAL";
    duration: number;
  };
  page: { name: string; widgets: VnnoxMediaWidget[] };
}

/** Pages that should only play after the planned horizon run until this date. */
export const FAR_FUTURE = "2099-12-31";
/** VNNOX caps an emergency insertion at 24 hours. */
export const MAX_EMERGENCY_MS = 24 * 60 * 60 * 1000;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const FULL = { x: "0%", y: "0%", width: "100%", height: "100%" };

export function widgetForSlide(slide: ProgramSlide, name: string): VnnoxMediaWidget {
  const { media } = slide;
  const isGif = media.kind === "image" && /\.gif$/i.test(new URL(media.url).pathname);
  const duration =
    media.kind === "video" && media.durationMs ? media.durationMs : Math.round(slide.durationSeconds * 1000);
  return {
    name,
    type: media.kind === "video" ? "VIDEO" : isGif ? "GIF" : "PICTURE",
    md5: media.md5.toLowerCase(),
    size: media.sizeBytes,
    duration,
    url: media.url,
    zIndex: 1,
    layout: FULL,
    // The open docs only name NONE and RANDOM; the fade effect's name is not
    // published, so fades are sent as a cut until we can read it off a player.
    inAnimation: { type: "NONE", duration: 0 },
  };
}

/** Percent of the canvas, trimmed so VNNOX gets short strings like "33.3333%". */
function pct(part: number, whole: number): string {
  return `${Number(((part / whole) * 100).toFixed(4))}%`;
}

/**
 * The widgets of one page. Normally one full-screen picture; for a chained
 * wall, one picture per screen side by side (same duration, so they change
 * together).
 */
export function widgetsForSlide(slide: ProgramSlide, name: string, canvasWidthPx: number): VnnoxMediaWidget[] {
  if (!slide.tiles || slide.tiles.length === 0) return [widgetForSlide(slide, name)];
  const duration = Math.round(slide.durationSeconds * 1000);
  return slide.tiles.map((tile, i) => ({
    ...widgetForSlide({ ...slide, media: tile.media, tiles: undefined }, `${name} · ${i + 1}`.slice(0, 100)),
    duration,
    layout: { x: pct(tile.xPx, canvasWidthPx), y: "0%", width: pct(tile.widthPx, canvasWidthPx), height: "100%" },
  }));
}

/** One page per slide: widgets on one page are layers, not a sequence. */
function pagesFor(name: string, slides: ProgramSlide[], canvasWidthPx: number, schedules?: VnnoxSchedule[]): VnnoxPage[] {
  return slides.map((slide, i) => ({
    name: `${name} ${i + 1}`.slice(0, 100),
    ...(schedules ? { schedules } : {}),
    widgets: widgetsForSlide(slide, `${name} ${i + 1}`.slice(0, 100), canvasWidthPx),
  }));
}

// ---------- dates and times ----------

function toMinutes(hhmm: string | undefined, fallback: number): number {
  if (!hhmm) return fallback;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

function fmtTime(minutes: number, isEnd: boolean): string {
  if (isEnd && minutes >= 1440) return "23:59:59";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
}

function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function scheduleForWindow(w: ProgramWindow): VnnoxSchedule {
  const single = w.startDate === w.endDate;
  return {
    startDate: w.startDate,
    endDate: w.endDate,
    plans: [
      {
        weekDays: w.weekdays ?? (single ? [dayOfWeek(w.startDate)] : ALL_DAYS),
        startTime: fmtTime(toMinutes(w.startTime, 0), false),
        endTime: fmtTime(toMinutes(w.endTime, 1440), true),
      },
    ],
  };
}

/** Busy minutes per date, from windows that may span several dates. */
function busyByDate(windows: ProgramWindow[], through: string): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  for (const w of windows) {
    const end = w.endDate < through ? w.endDate : through;
    for (let d = w.startDate; d <= end; d = addDays(d, 1)) {
      if (w.weekdays && !w.weekdays.includes(dayOfWeek(d))) continue;
      const list = out.get(d) ?? [];
      list.push([toMinutes(w.startTime, 0), toMinutes(w.endTime, 1440)]);
      out.set(d, list);
    }
  }
  return out;
}

/**
 * When the base playlist may play: every minute of the planned horizon that no
 * scheduled program covers, then all day after the horizon (the worker
 * republishes daily, so the horizon keeps moving). VNNOX has no priorities, so
 * this is how "scheduled beats default" is expressed.
 */
export function baseSchedules(
  scheduledWindows: ProgramWindow[],
  plannedThrough: string,
): VnnoxSchedule[] {
  if (scheduledWindows.length === 0) return [];
  const from = scheduledWindows.map((w) => w.startDate).sort()[0];
  const busy = busyByDate(scheduledWindows, plannedThrough);
  const out: VnnoxSchedule[] = [];
  for (let d = from; d <= plannedThrough; d = addDays(d, 1)) {
    const intervals = (busy.get(d) ?? []).sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    const plans: VnnoxPlan[] = [];
    const dow = dayOfWeek(d);
    for (const [s, e] of intervals) {
      if (s > cursor) plans.push({ weekDays: [dow], startTime: fmtTime(cursor, false), endTime: fmtTime(s, true) });
      cursor = Math.max(cursor, e);
    }
    if (cursor < 1440) plans.push({ weekDays: [dow], startTime: fmtTime(cursor, false), endTime: fmtTime(1440, true) });
    if (plans.length > 0) out.push({ startDate: d, endDate: d, plans });
  }
  out.push({
    startDate: addDays(plannedThrough, 1),
    endDate: FAR_FUTURE,
    plans: [{ weekDays: ALL_DAYS, startTime: "00:00:00", endTime: "23:59:59" }],
  });
  return out;
}

/** Program-level schedule (the base program's optional windows). */
function programSchedule(windows: ProgramWindow[] | undefined): VnnoxSchedule | undefined {
  if (!windows || windows.length === 0) return undefined;
  const { startDate, endDate } = windows[0];
  if (windows.some((w) => w.startDate !== startDate || w.endDate !== endDate)) {
    throw new PlayerPlatformError("VNNOX takes one date range per program; split windows with different dates into scheduled programs.", {
      retryable: false,
    });
  }
  return { startDate, endDate, plans: windows.flatMap((w) => scheduleForWindow(w).plans) };
}

export function normalProgramBody(input: PublishProgramInput, noticeUrl?: string): VnnoxNormalProgramBody {
  const scheduled = (input.scheduled ?? []).filter((p) => p.slides.length > 0 && p.windows.length > 0);
  const allScheduledWindows = scheduled.flatMap((p) => p.windows);

  const pages: VnnoxPage[] = [];
  if (input.slides.length > 0) {
    if (allScheduledWindows.length === 0) {
      pages.push(...pagesFor(input.name, input.slides, input.widthPx));
    } else {
      if (!input.plannedThrough) {
        throw new PlayerPlatformError("plannedThrough is required when scheduled programs are sent.", { retryable: false });
      }
      pages.push(...pagesFor(input.name, input.slides, input.widthPx, baseSchedules(allScheduledWindows, input.plannedThrough)));
    }
  }
  for (const program of scheduled) {
    pages.push(...pagesFor(program.name, program.slides, input.widthPx, program.windows.map(scheduleForWindow)));
  }
  if (pages.length === 0) {
    throw new PlayerPlatformError("Nothing to publish: the program has no slides.", { retryable: false });
  }

  const schedule = programSchedule(input.windows);
  return {
    playerIds: input.playerIds,
    ...(schedule ? { schedule } : {}),
    ...(noticeUrl ? { noticeUrl } : {}),
    pages,
  };
}

export function emergencyBody(input: EmergencyInput): VnnoxEmergencyBody {
  if (input.slides.length !== 1) {
    // One emergency page holds layered widgets, not a slideshow.
    throw new PlayerPlatformError("An emergency message is one graphic (VNNOX plays a single page).", {
      retryable: false,
    });
  }
  const duration = Math.min(
    input.durationSeconds ? input.durationSeconds * 1000 : MAX_EMERGENCY_MS,
    MAX_EMERGENCY_MS,
  );
  return {
    playerIds: input.playerIds,
    attribute: { spotsType: "IMMEDIATELY", normalProgramStatus: "PAUSE", duration },
    page: { name: "Emergency", widgets: [{ ...widgetForSlide(input.slides[0], "Emergency"), duration }] },
  };
}
