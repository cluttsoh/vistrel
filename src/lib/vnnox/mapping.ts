// Pure translation from Vistrel's vendor-neutral shapes to NovaCloud Open
// Platform request bodies. Field names follow the official OpenAPI pages at
// developer-en.vnnox.com (checked 2026-12-16):
//   POST /v2/player/program/normal            "Common Solutions"
//   POST /v2/player/emergency-program/page    "Single-Page Emergency Insertion"
// Kept free of I/O so it can be unit tested without the network.

import { gmtLabel, WEEK_NAMES } from "../design/widgets";
import {
  PlayerPlatformError,
  type MediaAsset,
  type Overlay,
  type EmergencyInput,
  type ProgramSlide,
  type ProgramWindow,
  type PublishProgramInput,
  type TimedEntry,
  type ScreenScheduleEntry,
  type BrightnessScheduleEntry,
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

type VnnoxLayout = { x: string; y: string; width: string; height: string };

/** DRAWN_DIGITAL_CLOCK: the player keeps time itself. */
export interface VnnoxClockWidget {
  name: string;
  type: "DRAWN_DIGITAL_CLOCK";
  zIndex: number;
  duration: number;
  layout: VnnoxLayout;
  zone: string;
  gmt: string;
  regular: string;
  weekTemplates: string[];
  suffixTemplates: string[];
  textColor: string;
  fontSize: number;
  fontFamily: string[];
  fontStyle: "BOLD" | "NORMAL";
  fontIsUnderline: false;
  backgroundColor: string;
  shadowEnable: false;
}

/** WEATHER: the player fetches it from NovaStar's weather service. */
export interface VnnoxWeatherWidget {
  name: string;
  type: "WEATHER";
  zIndex: number;
  duration: number;
  layout: VnnoxLayout;
  lang: "en";
  address: string;
  latitude: number;
  longitude: number;
  width: number;
  height: number;
  refreshPeriod: number;
  fontSize: number;
  bold: boolean;
  italic: false;
  underline: false;
  color: string;
  tempUnit: 0 | 1;
  unitSymbol: 0 | 1;
  weatherEnable: boolean;
  tempEnable: boolean;
  windEnable: boolean;
  humidEnable: boolean;
  currentTempEnable: boolean;
  isShowInOneLine: boolean;
}

/** HTML with an offline copy: our countdown page, downloaded once. */
export interface VnnoxHtmlWidget {
  name: string;
  type: "HTML";
  zIndex: number;
  duration: number;
  layout: VnnoxLayout;
  url: string;
  offline: { url: string; size: number; md5: string };
}

export type VnnoxWidget = VnnoxMediaWidget | VnnoxClockWidget | VnnoxWeatherWidget | VnnoxHtmlWidget;

export interface VnnoxPage {
  name: string;
  /** Empty or missing = loops all day, every day. */
  schedules?: VnnoxSchedule[];
  widgets: VnnoxWidget[];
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
export function widgetsForSlide(slide: ProgramSlide, name: string, canvasWidthPx: number, at: Date = new Date()): VnnoxWidget[] {
  if (!slide.tiles || slide.tiles.length === 0) {
    const base = widgetForSlide(slide, name);
    return [base, ...overlayWidgets(slide.media, { xPx: 0, widthPx: canvasWidthPx }, canvasWidthPx, name, base.duration, at)];
  }
  const duration = Math.round(slide.durationSeconds * 1000);
  return slide.tiles.flatMap((tile, i) => [
    {
      ...widgetForSlide({ ...slide, media: tile.media, tiles: undefined }, `${name} · ${i + 1}`.slice(0, 100)),
      duration,
      layout: { x: pct(tile.xPx, canvasWidthPx), y: "0%", width: pct(tile.widthPx, canvasWidthPx), height: "100%" },
    },
    ...overlayWidgets(tile.media, tile, canvasWidthPx, `${name} · ${i + 1}`, duration, at),
  ]);
}

const SANS = ["Roboto", "Noto Sans", "sans-serif"];
const SERIF = ["Noto Serif", "Georgia", "serif"];

/**
 * The live values over one picture, placed on the page. The picture sits at
 * `place` (pixels across the canvas) and fills the full height.
 */
export function overlayWidgets(
  media: MediaAsset,
  place: { xPx: number; widthPx: number },
  canvasWidthPx: number,
  name: string,
  duration: number,
  at: Date = new Date(),
): VnnoxWidget[] {
  return (media.overlays ?? []).map((o: Overlay, i) => {
    const layout: VnnoxLayout = {
      x: pct(place.xPx + o.box.x * place.widthPx, canvasWidthPx),
      y: pct(o.box.y, 1),
      width: pct(o.box.w * place.widthPx, canvasWidthPx),
      height: pct(o.box.h, 1),
    };
    const common = { name: `${name} · live ${i + 1}`.slice(0, 100), zIndex: 2 + i, duration, layout };
    if (o.kind === "clock") {
      return {
        ...common,
        type: "DRAWN_DIGITAL_CLOCK",
        zone: o.timeZone,
        gmt: gmtLabel(at, o.timeZone),
        regular: o.format,
        weekTemplates: WEEK_NAMES,
        suffixTemplates: ["AM", "PM"],
        textColor: o.color,
        fontSize: o.fontSizePx,
        fontFamily: o.serif ? SERIF : SANS,
        fontStyle: o.bold ? "BOLD" : "NORMAL",
        fontIsUnderline: false,
        backgroundColor: o.background,
        shadowEnable: false,
      } satisfies VnnoxClockWidget;
    }
    if (o.kind === "weather") {
      return {
        ...common,
        type: "WEATHER",
        lang: "en",
        address: o.place || `${o.lat.toFixed(3)}, ${o.lon.toFixed(3)}`,
        latitude: o.lat,
        longitude: o.lon,
        width: Math.round(o.box.w * place.widthPx),
        height: Math.round(o.box.h * media.heightPx || o.fontSizePx * 2),
        refreshPeriod: 600000,
        fontSize: o.fontSizePx,
        bold: o.bold,
        italic: false,
        underline: false,
        color: o.color,
        tempUnit: o.fahrenheit ? 1 : 0,
        unitSymbol: o.fahrenheit ? 1 : 0,
        weatherEnable: true,
        tempEnable: false,
        windEnable: false,
        humidEnable: false,
        currentTempEnable: true,
        isShowInOneLine: true,
      } satisfies VnnoxWeatherWidget;
    }
    return {
      ...common,
      type: "HTML",
      url: o.url,
      offline: { url: o.url, size: o.sizeBytes, md5: o.md5.toLowerCase() },
    } satisfies VnnoxHtmlWidget;
  });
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

// ---------------------------------------------------------------------------
// Scheduled control (checked 2026-12-16):
//   POST /v2/player/scheduled-control/screen-status  { playerIds, schedules[{startDate, endDate, weekDays, execTime, status}] }
//   POST /v2/player/scheduled-control/brightness     { playerIds, schedules[{startDate, endDate, weekDays, execTime, type: 0, value}] }
// Each call replaces the player's whole list; [] clears it. execTime is player local time.
// ---------------------------------------------------------------------------

/** How long a timetable stays valid on the player. Re-saving any rule renews it. */
export const SCHEDULE_YEARS = 5;

interface ScheduledItemBase {
  startDate: string;
  endDate: string;
  weekDays: number[];
  execTime: string;
}

function timedItem(e: TimedEntry, today: string): ScheduledItemBase {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time)) {
    throw new PlayerPlatformError(`Bad time "${e.time}" (use HH:MM).`, { retryable: false });
  }
  const days = [...new Set(e.weekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  // Yesterday, so a player a time zone behind UTC already counts today.
  const start = addDays(today, -1);
  return {
    startDate: start,
    endDate: addDays(start, 365 * SCHEDULE_YEARS),
    weekDays: days.length === 7 ? [] : days,
    execTime: `${e.time}:00`,
  };
}

export function scheduledScreenBody(playerIds: string[], entries: ScreenScheduleEntry[], today: string) {
  return {
    playerIds,
    schedules: entries.map((e) => ({ ...timedItem(e, today), status: e.on ? "OPEN" : "CLOSE" })),
  };
}

export function scheduledBrightnessBody(playerIds: string[], entries: BrightnessScheduleEntry[], today: string) {
  return {
    playerIds,
    schedules: entries.map((e) => {
      if (!Number.isFinite(e.percent) || e.percent < 0 || e.percent > 100) {
        throw new PlayerPlatformError("Brightness must be 0 to 100.", { retryable: false });
      }
      return { ...timedItem(e, today), type: 0, value: Math.round(e.percent) };
    }),
  };
}
