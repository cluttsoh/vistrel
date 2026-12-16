// Builds the program a screen should hold right now, from the database, for
// the publish worker. Runs with the service role, so it checks nothing itself:
// only the worker calls it.
//
// Relative imports only: bundled by Netlify Functions as well as Next.js.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDays,
  compileWindows,
  defaultRule,
  localMoment,
  ruleFromRow,
  type ScheduleRule,
} from "../schedule/resolve";
import {
  chainedWallOf,
  leadOf,
  slidesForSlot,
  slotsFor,
  wallGeometry,
  type PartRef,
  type Wall,
  type WallSlot,
} from "../schedule/walls";
import {
  PlayerPlatformError,
  type MediaAsset,
  type ProgramSlide,
  type PublishProgramInput,
  type ScheduledProgram,
} from "../vnnox/types";
import type { DesignDoc } from "../design/types";
import { overlayPaths, overlaysForPart } from "./overlays";
import { loadWalls } from "./walls-db";

/** How far ahead each publish plans. A daily refresh keeps it rolling. */
export const PLAN_DAYS = 14;
/** Players download media through signed URLs; keep them valid past the horizon. */
const SIGNED_URL_SECONDS = (PLAN_DAYS + 2) * 24 * 3600;

export const SCHEDULE_COLUMNS =
  "id, kind, playlist_id, name, priority, days_of_week, start_time, end_time, start_date, end_date, panel_id, panel_group_id, created_at";

export type ProgramDraft = Omit<PublishProgramInput, "playerIds">;

/** Schedules that apply to a panel: aimed at it, or at any group it belongs to. */
export async function rulesForPanel(db: SupabaseClient, panelId: string, orgId: string): Promise<ScheduleRule[]> {
  const { data: groups, error: gErr } = await db
    .from("panel_group_members")
    .select("group_id")
    .eq("panel_id", panelId)
    .eq("org_id", orgId);
  if (gErr) throw new Error(gErr.message);
  const groupIds = (groups ?? []).map((g) => g.group_id as string);

  const filter = groupIds.length > 0
    ? `panel_id.eq.${panelId},panel_group_id.in.(${groupIds.join(",")})`
    : `panel_id.eq.${panelId}`;
  const { data, error } = await db.from("schedules").select(SCHEDULE_COLUMNS).eq("org_id", orgId).or(filter);
  if (error) throw new Error(error.message);
  return (data ?? []).map(ruleFromRow);
}

export async function buildProgramForPanel(
  db: SupabaseClient,
  panelId: string,
  now: Date = new Date(),
): Promise<ProgramDraft> {
  const { data: panel, error } = await db
    .from("panels")
    .select("id, org_id, friendly_name, serial_number, width_px, height_px, organizations(time_zone)")
    .eq("id", panelId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!panel?.org_id) throw new PlayerPlatformError("Screen is not assigned to an organization", { retryable: false });

  const timeZone = (panel.organizations as unknown as { time_zone: string } | null)?.time_zone ?? "America/New_York";
  const walls = await loadWalls(db, panel.org_id);
  // A chained wall is one wide canvas played by its first screen.
  const chained = chainedWallOf(panel.id, walls);
  const wall = chained && chained.members.length > 1 && leadOf(chained).panelId === panel.id ? chained : null;

  const rules = await rulesForPanel(db, panel.id, panel.org_id);
  const today = localMoment(now, timeZone).date;
  const windows = compileWindows(rules, today, PLAN_DAYS);
  const base = defaultRule(rules);

  const playlistIds = [...new Set([...(base ? [base.playlistId] : []), ...windows.keys()])];
  const { slides: rawByPlaylist, parts } = await loadSlides(db, playlistIds, timeZone);
  const names = await playlistNames(db, playlistIds);

  const fit = (list: PartSlide[]): ProgramSlide[] =>
    wall ? wallSlides(list, wall, parts) : adapt(list, slotsFor(panel.id, walls), parts);
  const slidesFor = (id: string) => fit(rawByPlaylist.get(id) ?? []);

  const scheduled: ScheduledProgram[] = [...windows.entries()]
    .map(([playlistId, list]) => ({
      name: names.get(playlistId) ?? "Playlist",
      slides: slidesFor(playlistId),
      windows: list.map((w) => ({ startDate: w.date, endDate: w.date, startTime: w.startTime, endTime: w.endTime })),
    }))
    .filter((p) => p.slides.length > 0);

  const size = wall
    ? wallGeometry(wall)
    : { widthPx: panel.width_px ?? 1080, heightPx: panel.height_px ?? 1920 };

  return {
    name: `${wall ? wall.name : (panel.friendly_name ?? panel.serial_number)} · ${today}`,
    widthPx: size.widthPx,
    heightPx: size.heightPx,
    slides: base ? slidesFor(base.playlistId) : [],
    scheduled,
    plannedThrough: addDays(today, PLAN_DAYS - 1),
  };
}

/** A slide plus, for designs made for screens side by side, which slice it is. */
type PartSlide = ProgramSlide & { ref?: PartRef };
/** Every slice of each multi-screen design, by design id, left to right. */
type PartMap = Map<string, MediaAsset[]>;

function strip({ ref: _ref, ...slide }: PartSlide): ProgramSlide {
  void _ref;
  return slide;
}

function adapt(list: PartSlide[], slots: WallSlot[], parts: PartMap): ProgramSlide[] {
  return slidesForSlot(
    list,
    slots,
    (s) => s.ref ?? null,
    (s, designId, part) => {
      const media = parts.get(designId)?.[part];
      return media ? { ...s, media } : null;
    },
  ).map(strip);
}

/** One page per slide with each screen's picture side by side on the wide canvas. */
function wallSlides(list: PartSlide[], wall: Wall, parts: PartMap): ProgramSlide[] {
  const { offsets } = wallGeometry(wall);
  const ordered = [...wall.members].sort((a, b) => a.position - b.position);
  const perScreen = ordered.map((_, i) => adapt(list, [{ groupId: wall.id, size: ordered.length, position: i }], parts));
  return perScreen[0].map((first, k) => ({
    ...first,
    tiles: ordered.map((m, i) => ({ media: perScreen[i][k].media, xPx: offsets[i], widthPx: m.widthPx })),
  }));
}

async function playlistNames(db: SupabaseClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const { data, error } = await db.from("playlists").select("id, name").in("id", ids);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((p) => [p.id as string, p.name as string]));
}

interface MediaRow {
  storage_path: string;
  kind: "image" | "video";
  md5: string | null;
  bytes: number | null;
  width_px: number | null;
  height_px: number | null;
  duration_ms: number | null;
  design_id?: string | null;
  design_part?: number | null;
  /** Only approved graphics reach screens. Missing before the approvals update. */
  approval_status?: "approved" | "pending" | "rejected";
}

const approved = (m: MediaRow) => !m.approval_status || m.approval_status === "approved";

interface ItemRow {
  playlist_id: string;
  position: number;
  duration_seconds: number;
  transition: "cut" | "fade";
  media: MediaRow | null;
}

const MEDIA_COLUMNS = "storage_path, kind, md5, bytes, width_px, height_px, duration_ms";

/** Saved design documents by id, for their live widgets. Empty if they can't be read. */
async function loadDesignDocs(db: SupabaseClient, ids: string[]): Promise<Map<string, DesignDoc>> {
  const out = new Map<string, DesignDoc>();
  if (ids.length === 0) return out;
  const { data, error } = await db.from("designs").select("id, doc").in("id", ids);
  if (error) return out; // pictures still play; only the live values are missing
  for (const d of data ?? []) if (d.doc && typeof d.doc === "object") out.set(d.id as string, d.doc as DesignDoc);
  return out;
}

async function loadSlides(db: SupabaseClient, playlistIds: string[], timeZone = "America/New_York") {
  const out = new Map<string, PartSlide[]>();
  const parts: PartMap = new Map();
  if (playlistIds.length === 0) return { slides: out, parts };

  // media.design_id / design_part come with the graphics editor migration; read without them if it isn't applied.
  const query = (cols: string) =>
    db
      .from("playlist_items")
      .select(`playlist_id, position, duration_seconds, transition, media(${cols})`)
      .in("playlist_id", playlistIds)
      .order("position");
  let res = await query(`${MEDIA_COLUMNS}, design_id, design_part, approval_status`);
  if (res.error) res = await query(`${MEDIA_COLUMNS}, design_id, design_part`);
  if (res.error) res = await query(MEDIA_COLUMNS);
  if (res.error) throw new Error(res.error.message);
  // A contributor's graphic stays off screens until an editor approves it.
  const rows = ((res.data ?? []) as unknown as ItemRow[]).filter((r) => r.media && approved(r.media));

  // Every slice of each design that appears, so each screen can get its own.
  const designIds = [...new Set(rows.map((r) => r.media?.design_id).filter(Boolean) as string[])];
  let siblings: MediaRow[] = [];
  if (designIds.length > 0) {
    const sib = (cols: string) => db.from("media").select(cols).in("design_id", designIds);
    let sres = await sib(`${MEDIA_COLUMNS}, design_id, design_part, approval_status`);
    if (sres.error) sres = await sib(`${MEDIA_COLUMNS}, design_id, design_part`);
    if (sres.error) throw new Error(sres.error.message);
    siblings = ((sres.data ?? []) as unknown as MediaRow[]).filter(approved);
  }

  const docs = await loadDesignDocs(db, designIds);
  const paths = [
    ...new Set(
      [
        ...rows.map((r) => r.media?.storage_path),
        ...siblings.map((m) => m.storage_path),
        ...[...docs.values()].flatMap(overlayPaths),
      ].filter(Boolean) as string[],
    ),
  ];
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed, error: sErr } = await db.storage.from("media").createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (sErr) throw new Error(sErr.message);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const asset = (m: MediaRow): MediaAsset | null => {
    const url = urls.get(m.storage_path);
    if (!url) return null;
    const doc = m.design_id ? docs.get(m.design_id) : undefined;
    const overlays = doc ? overlaysForPart(doc, m.design_part ?? 0, timeZone, urls) : [];
    return {
      ...(overlays.length ? { overlays } : {}),
      url,
      md5: m.md5 ?? "",
      sizeBytes: m.bytes ?? 0,
      kind: m.kind,
      widthPx: m.width_px ?? 0,
      heightPx: m.height_px ?? 0,
      durationMs: m.duration_ms ?? undefined,
    };
  };

  const partCount = new Map<string, number>();
  for (const m of siblings) {
    if (!m.design_id || m.design_part == null) continue;
    const a = asset(m);
    const list = parts.get(m.design_id) ?? [];
    if (a) list[m.design_part] = a;
    parts.set(m.design_id, list);
    partCount.set(m.design_id, Math.max(partCount.get(m.design_id) ?? 0, m.design_part + 1));
  }

  for (const r of rows) {
    if (!r.media) continue;
    const media = asset(r.media);
    if (!media) continue;
    const list = out.get(r.playlist_id) ?? [];
    const n = r.media.design_id ? (partCount.get(r.media.design_id) ?? 1) : 1;
    list.push({
      durationSeconds: r.duration_seconds,
      transition: r.transition,
      media,
      ...(r.media.design_id && r.media.design_part != null && n > 1
        ? { ref: { designId: r.media.design_id, part: r.media.design_part, parts: n } }
        : {}),
    });
    out.set(r.playlist_id, list);
  }
  return { slides: out, parts };
}
