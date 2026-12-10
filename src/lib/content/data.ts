import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { ruleFromRow, type ScheduleRule } from "@/lib/schedule/resolve";
import { SCHEDULE_COLUMNS } from "@/lib/publish/program";
import { createAdminClient } from "@/lib/supabase/admin";
import { enqueueProgramRefresh } from "@/lib/publish/enqueue";

/** Browser previews read media through short-lived signed URLs. */
const PREVIEW_URL_SECONDS = 3600;

export interface SimSlide {
  url: string;
  kind: "image" | "video";
  durationSeconds: number;
  transition: "cut" | "fade";
}

export interface SimPlaylist {
  id: string;
  name: string;
  slides: SimSlide[];
}

export interface ScreenInfo {
  id: string;
  name: string;
  widthPx: number;
  heightPx: number;
  status: "online" | "offline" | "unknown";
  campus: string | null;
  groupIds: string[];
}

export const DEFAULT_SIZE = { widthPx: 1080, heightPx: 1920 };

/** Signs many storage paths at once. Missing files are simply left out. */
export async function signPaths(supabase: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data } = await supabase.storage.from("media").createSignedUrls(unique, PREVIEW_URL_SECONDS);
  for (const s of data ?? []) if (s.path && s.signedUrl) out.set(s.path, s.signedUrl);
  return out;
}

export async function loadScreens(supabase: SupabaseClient, orgId: string): Promise<ScreenInfo[]> {
  const [{ data: panels }, { data: members }] = await Promise.all([
    supabase
      .from("panels")
      .select("id, friendly_name, serial_number, status, width_px, height_px, campuses(name)")
      .eq("org_id", orgId)
      .order("friendly_name"),
    supabase.from("panel_group_members").select("group_id, panel_id").eq("org_id", orgId),
  ]);
  return (panels ?? []).map((p) => ({
    id: p.id,
    name: p.friendly_name ?? p.serial_number,
    widthPx: p.width_px ?? DEFAULT_SIZE.widthPx,
    heightPx: p.height_px ?? DEFAULT_SIZE.heightPx,
    status: p.status as ScreenInfo["status"],
    campus: (p.campuses as unknown as { name: string } | null)?.name ?? null,
    groupIds: (members ?? []).filter((m) => m.panel_id === p.id).map((m) => m.group_id as string),
  }));
}

export interface ScheduleRow {
  id: string;
  kind: string;
  playlist_id: string;
  name: string | null;
  priority: number;
  days_of_week: number[] | null;
  start_time: string | null;
  end_time: string | null;
  start_date: string | null;
  end_date: string | null;
  panel_id: string | null;
  panel_group_id: string | null;
  created_at: string;
}

export async function loadScheduleRows(supabase: SupabaseClient, orgId: string): Promise<ScheduleRow[]> {
  const { data } = await supabase.from("schedules").select(SCHEDULE_COLUMNS).eq("org_id", orgId);
  return (data ?? []) as ScheduleRow[];
}

/** The rules that reach one screen: aimed at it, or at a group it is in. */
export function rulesForScreen(rows: ScheduleRow[], screen: ScreenInfo): ScheduleRule[] {
  return rows
    .filter((r) => r.panel_id === screen.id || (r.panel_group_id && screen.groupIds.includes(r.panel_group_id)))
    .map(ruleFromRow);
}

/** Playlists with their slides and preview URLs. Pass ids to load only some. */
export async function loadPlaylists(
  supabase: SupabaseClient,
  orgId: string,
  ids?: string[],
): Promise<Record<string, SimPlaylist>> {
  let q = supabase.from("playlists").select("id, name").eq("org_id", orgId);
  if (ids) {
    if (ids.length === 0) return {};
    q = q.in("id", ids);
  }
  const { data: lists } = await q;
  const listIds = (lists ?? []).map((l) => l.id as string);
  if (listIds.length === 0) return {};

  const { data: items } = await supabase
    .from("playlist_items")
    .select("playlist_id, position, duration_seconds, transition, media(storage_path, kind)")
    .in("playlist_id", listIds)
    .order("position");
  const rows = (items ?? []) as unknown as {
    playlist_id: string;
    duration_seconds: number;
    transition: "cut" | "fade";
    media: { storage_path: string; kind: "image" | "video" } | null;
  }[];
  const urls = await signPaths(supabase, rows.map((r) => r.media?.storage_path ?? ""));

  const out: Record<string, SimPlaylist> = {};
  for (const l of lists ?? []) out[l.id] = { id: l.id, name: l.name, slides: [] };
  for (const r of rows) {
    const url = r.media ? urls.get(r.media.storage_path) : undefined;
    if (!url || !r.media) continue;
    out[r.playlist_id]?.slides.push({
      url,
      kind: r.media.kind,
      durationSeconds: r.duration_seconds,
      transition: r.transition,
    });
  }
  return out;
}

/**
 * After a change the user already made through RLS, queue the screens to
 * receive the new program. Never fails the user's action: the daily refresh
 * catches anything missed.
 */
export async function queueScreenUpdate(orgId: string, reason: string, userId: string, panelIds?: string[]) {
  try {
    await enqueueProgramRefresh(createAdminClient(), orgId, { reason, requestedBy: userId, panelIds });
  } catch (err) {
    console.error("queueScreenUpdate failed", err);
  }
}
