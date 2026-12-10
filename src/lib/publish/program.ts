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
  PlayerPlatformError,
  type ProgramSlide,
  type PublishProgramInput,
  type ScheduledProgram,
} from "../vnnox/types";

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
  const rules = await rulesForPanel(db, panel.id, panel.org_id);
  const today = localMoment(now, timeZone).date;
  const windows = compileWindows(rules, today, PLAN_DAYS);
  const base = defaultRule(rules);

  const playlistIds = [...new Set([...(base ? [base.playlistId] : []), ...windows.keys()])];
  const slidesByPlaylist = await loadSlides(db, playlistIds);
  const names = await playlistNames(db, playlistIds);

  const scheduled: ScheduledProgram[] = [...windows.entries()]
    .map(([playlistId, list]) => ({
      name: names.get(playlistId) ?? "Playlist",
      slides: slidesByPlaylist.get(playlistId) ?? [],
      windows: list.map((w) => ({ startDate: w.date, endDate: w.date, startTime: w.startTime, endTime: w.endTime })),
    }))
    .filter((p) => p.slides.length > 0);

  return {
    name: `${panel.friendly_name ?? panel.serial_number} · ${today}`,
    widthPx: panel.width_px ?? 1080,
    heightPx: panel.height_px ?? 1920,
    slides: base ? (slidesByPlaylist.get(base.playlistId) ?? []) : [],
    scheduled,
    plannedThrough: addDays(today, PLAN_DAYS - 1),
  };
}

async function playlistNames(db: SupabaseClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const { data, error } = await db.from("playlists").select("id, name").in("id", ids);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((p) => [p.id as string, p.name as string]));
}

interface ItemRow {
  playlist_id: string;
  position: number;
  duration_seconds: number;
  transition: "cut" | "fade";
  media: {
    storage_path: string;
    kind: "image" | "video";
    md5: string | null;
    bytes: number | null;
    width_px: number | null;
    height_px: number | null;
    duration_ms: number | null;
  } | null;
}

async function loadSlides(db: SupabaseClient, playlistIds: string[]) {
  const out = new Map<string, ProgramSlide[]>();
  if (playlistIds.length === 0) return out;

  const { data, error } = await db
    .from("playlist_items")
    .select("playlist_id, position, duration_seconds, transition, media(storage_path, kind, md5, bytes, width_px, height_px, duration_ms)")
    .in("playlist_id", playlistIds)
    .order("position");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ItemRow[];

  const paths = [...new Set(rows.map((r) => r.media?.storage_path).filter(Boolean) as string[])];
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed, error: sErr } = await db.storage.from("media").createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (sErr) throw new Error(sErr.message);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  for (const r of rows) {
    if (!r.media) continue;
    const url = urls.get(r.media.storage_path);
    if (!url) continue;
    const list = out.get(r.playlist_id) ?? [];
    list.push({
      durationSeconds: r.duration_seconds,
      transition: r.transition,
      media: {
        url,
        md5: r.media.md5 ?? "",
        sizeBytes: r.media.bytes ?? 0,
        kind: r.media.kind,
        widthPx: r.media.width_px ?? 0,
        heightPx: r.media.height_px ?? 0,
        durationMs: r.media.duration_ms ?? undefined,
      },
    });
    out.set(r.playlist_id, list);
  }
  return out;
}
